//! Importação de um banco do sistema antigo (Access) para SQLite.
//!
//! O banco Access é primeiro exportado por `tools/exportar-access.ps1` para uma
//! pasta com `schema.json` + um `<tabela>.jsonl` por tabela. Este módulo recria
//! cada tabela no SQLite com os mesmos nomes de tabelas e colunas e copia os
//! registros, mantendo os ids originais.

use rusqlite::{params_from_iter, Connection};
use serde::Deserialize;
use std::fs::File;
use std::io::{BufRead, BufReader};
use std::path::Path;

#[derive(Debug, Deserialize)]
pub struct TabelaExportada {
    pub tabela: String,
    pub linhas: u64,
    pub colunas: Vec<ColunaExportada>,
    pub indices: Vec<IndiceExportado>,
}

#[derive(Debug, Deserialize)]
pub struct ColunaExportada {
    pub nome: String,
    pub tipo: String,
    pub nulo: bool,
}

#[derive(Debug, Deserialize)]
pub struct IndiceExportado {
    pub nome: String,
    pub primaria: bool,
    pub unico: bool,
    pub colunas: Vec<String>,
}

#[derive(Debug, thiserror::Error)]
pub enum ErroMigracao {
    #[error("erro de leitura em {0}: {1}")]
    Io(String, std::io::Error),
    #[error("JSON inválido em {0}: {1}")]
    Json(String, serde_json::Error),
    #[error("banco de dados: {0}")]
    Sql(#[from] rusqlite::Error),
    #[error("tabela {tabela}: esperadas {esperadas} linhas, importadas {importadas}")]
    Contagem { tabela: String, esperadas: u64, importadas: u64 },
}

/// Resultado por tabela, para mostrar ao usuário.
#[derive(Debug, serde::Serialize)]
pub struct TabelaImportada {
    pub tabela: String,
    pub linhas: u64,
}

fn q(nome: &str) -> String {
    format!("\"{}\"", nome.replace('"', "\"\""))
}

/// Tipo SQLite para um tipo do Access (nome como o driver ODBC informa).
fn tipo_sqlite(tipo_access: &str) -> &'static str {
    match tipo_access {
        "COUNTER" | "INTEGER" | "SMALLINT" | "BYTE" | "BIT" => "INTEGER",
        "DOUBLE" | "REAL" | "CURRENCY" | "DECIMAL" | "NUMERIC" => "REAL",
        // shortcut: binários chegam como texto "base64:..."; o único campo binário (biometria) está fora do escopo.
        "LONGBINARY" | "VARBINARY" | "BINARY" => "TEXT",
        // DATETIME vira texto ISO-8601 "AAAA-MM-DDTHH:MM:SS", entendido pelas funções de data do SQLite.
        _ => "TEXT",
    }
}

/// `CREATE TABLE` + `CREATE INDEX` equivalentes à tabela exportada.
pub fn ddl(t: &TabelaExportada) -> Vec<String> {
    let pk = t.indices.iter().find(|i| i.primaria);
    let pk_simples_autoinc = pk.filter(|p| {
        p.colunas.len() == 1
            && t.colunas.iter().any(|c| c.nome == p.colunas[0] && c.tipo == "COUNTER")
    });
    let mut cols: Vec<String> = t
        .colunas
        .iter()
        .map(|c| {
            let mut s = format!("{} {}", q(&c.nome), tipo_sqlite(&c.tipo));
            if pk_simples_autoinc.is_some_and(|p| p.colunas[0] == c.nome) {
                s.push_str(" PRIMARY KEY AUTOINCREMENT");
            } else if c.tipo == "BIT" {
                // No Access, Sim/Não nunca é nulo e começa como Falso.
                s.push_str(" NOT NULL DEFAULT 0");
            } else if !c.nulo {
                // Colunas BIT do Access nunca são nulas; os demais NOT NULL também são preservados.
                s.push_str(" NOT NULL");
            }
            s
        })
        .collect();
    if let (Some(p), None) = (pk, pk_simples_autoinc) {
        cols.push(format!(
            "PRIMARY KEY ({})",
            p.colunas.iter().map(|c| q(c)).collect::<Vec<_>>().join(", ")
        ));
    }
    let mut out = vec![format!("CREATE TABLE {} (\n  {}\n)", q(&t.tabela), cols.join(",\n  "))];
    for i in t.indices.iter().filter(|i| !i.primaria) {
        out.push(format!(
            "CREATE {}INDEX {} ON {} ({})",
            if i.unico { "UNIQUE " } else { "" },
            q(&format!("{}__{}", t.tabela, i.nome)),
            q(&t.tabela),
            i.colunas.iter().map(|c| q(c)).collect::<Vec<_>>().join(", ")
        ));
    }
    out
}

fn json_para_sql(v: &serde_json::Value) -> rusqlite::types::Value {
    use rusqlite::types::Value as V;
    match v {
        serde_json::Value::Null => V::Null,
        serde_json::Value::Bool(b) => V::Integer(*b as i64),
        serde_json::Value::Number(n) => match n.as_i64() {
            Some(i) => V::Integer(i),
            None => V::Real(n.as_f64().unwrap_or_default()),
        },
        serde_json::Value::String(s) => V::Text(s.clone()),
        other => V::Text(other.to_string()),
    }
}

/// Importa a pasta exportada para o banco SQLite `destino`, que deve ser novo
/// (ou vazio). Tudo acontece numa transação: ou importa tudo, ou nada.
pub fn importar(pasta: &Path, destino: &mut Connection) -> Result<Vec<TabelaImportada>, ErroMigracao> {
    let schema_path = pasta.join("schema.json");
    let schema_txt = std::fs::read_to_string(&schema_path)
        .map_err(|e| ErroMigracao::Io(schema_path.display().to_string(), e))?;
    let tabelas: Vec<TabelaExportada> = serde_json::from_str(schema_txt.trim_start_matches('\u{feff}'))
        .map_err(|e| ErroMigracao::Json("schema.json".into(), e))?;

    let tx = destino.transaction()?;
    let mut resultado = Vec::with_capacity(tabelas.len());
    for t in &tabelas {
        for sql in ddl(t) {
            tx.execute(&sql, [])?;
        }
        let nomes: Vec<&str> = t.colunas.iter().map(|c| c.nome.as_str()).collect();
        let insert = format!(
            "INSERT INTO {} ({}) VALUES ({})",
            q(&t.tabela),
            nomes.iter().map(|c| q(c)).collect::<Vec<_>>().join(", "),
            vec!["?"; nomes.len()].join(", ")
        );
        let mut stmt = tx.prepare(&insert)?;
        let arq = pasta.join(format!("{}.jsonl", t.tabela));
        let leitor = BufReader::new(File::open(&arq).map_err(|e| ErroMigracao::Io(arq.display().to_string(), e))?);
        let mut n = 0u64;
        for linha in leitor.lines() {
            let linha = linha.map_err(|e| ErroMigracao::Io(arq.display().to_string(), e))?;
            if linha.trim().is_empty() {
                continue;
            }
            let obj: serde_json::Map<String, serde_json::Value> = serde_json::from_str(linha.trim_start_matches('\u{feff}'))
                .map_err(|e| ErroMigracao::Json(arq.display().to_string(), e))?;
            let valores = nomes.iter().map(|c| json_para_sql(obj.get(*c).unwrap_or(&serde_json::Value::Null)));
            stmt.execute(params_from_iter(valores))?;
            n += 1;
        }
        if n != t.linhas {
            return Err(ErroMigracao::Contagem { tabela: t.tabela.clone(), esperadas: t.linhas, importadas: n });
        }
        resultado.push(TabelaImportada { tabela: t.tabela.clone(), linhas: n });
    }
    tx.commit()?;
    Ok(resultado)
}

#[cfg(test)]
mod testes {
    use super::*;

    fn pasta_exemplo() -> tempdir::Dir {
        let d = tempdir::Dir::new();
        std::fs::write(
            d.0.join("schema.json"),
            r#"[{"tabela":"funcionarios","linhas":2,"colunas":[
                {"nome":"id","tipo":"COUNTER","tamanho":10,"nulo":false},
                {"nome":"nome","tipo":"VARCHAR","tamanho":50,"nulo":true},
                {"nome":"admissao","tipo":"DATETIME","tamanho":19,"nulo":true},
                {"nome":"invisivel","tipo":"BIT","tamanho":1,"nulo":false}],
              "indices":[{"nome":"PrimaryKey","primaria":true,"unico":true,"colunas":["id"]},
                         {"nome":"IX_nome","primaria":false,"unico":false,"colunas":["nome"]}]},
              {"tabela":"feriados_departamentos","linhas":1,"colunas":[
                {"nome":"feriado_id","tipo":"INTEGER","tamanho":10,"nulo":true},
                {"nome":"departamento_id","tipo":"INTEGER","tamanho":10,"nulo":true}],
              "indices":[{"nome":"PrimaryKey","primaria":true,"unico":true,"colunas":["feriado_id","departamento_id"]}]}]"#,
        )
        .unwrap();
        std::fs::write(
            d.0.join("funcionarios.jsonl"),
            "{\"id\":7,\"nome\":\"Fulano \\\"Teste\\\"\",\"admissao\":\"2020-03-01T00:00:00\",\"invisivel\":false}\n\
             {\"id\":9,\"nome\":null,\"admissao\":null,\"invisivel\":true}\n",
        )
        .unwrap();
        std::fs::write(d.0.join("feriados_departamentos.jsonl"), "{\"feriado_id\":1,\"departamento_id\":2}\n").unwrap();
        d
    }

    #[test]
    fn importa_tabelas_mantendo_ids_e_tipos() {
        let d = pasta_exemplo();
        let mut cn = Connection::open_in_memory().unwrap();
        let r = importar(&d.0, &mut cn).unwrap();
        assert_eq!(r.len(), 2);
        let (nome, adm, inv): (String, String, i64) = cn
            .query_row("SELECT nome, admissao, invisivel FROM funcionarios WHERE id = 7", [], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })
            .unwrap();
        assert_eq!(nome, "Fulano \"Teste\"");
        assert_eq!(adm, "2020-03-01T00:00:00");
        assert_eq!(inv, 0);
        // id autoincremento continua depois do maior id importado
        cn.execute("INSERT INTO funcionarios (nome, invisivel) VALUES ('novo', 0)", []).unwrap();
        assert_eq!(cn.last_insert_rowid(), 10);
        // chave primária composta preservada
        assert!(cn.execute("INSERT INTO feriados_departamentos VALUES (1, 2)", []).is_err());
    }

    #[test]
    fn contagem_divergente_desfaz_tudo() {
        let d = pasta_exemplo();
        std::fs::write(d.0.join("feriados_departamentos.jsonl"), "").unwrap();
        let mut cn = Connection::open_in_memory().unwrap();
        assert!(matches!(importar(&d.0, &mut cn), Err(ErroMigracao::Contagem { .. })));
        let n: i64 = cn
            .query_row("SELECT count(*) FROM sqlite_master WHERE type = 'table'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 0);
    }

    /// Teste com a exportação real (opcional): defina PONTO_EXPORT=<pasta>.
    #[test]
    fn importa_exportacao_real_se_disponivel() {
        let Ok(p) = std::env::var("PONTO_EXPORT") else { return };
        let mut cn = Connection::open_in_memory().unwrap();
        let r = importar(Path::new(&p), &mut cn).unwrap();
        let total: u64 = r.iter().map(|t| t.linhas).sum();
        eprintln!("{} tabelas, {} linhas", r.len(), total);
        assert!(r.len() > 90);
    }

    /// Pasta temporária mínima, sem dependência extra.
    mod tempdir {
        pub struct Dir(pub std::path::PathBuf);
        impl Dir {
            pub fn new() -> Self {
                use std::sync::atomic::{AtomicU32, Ordering};
                static N: AtomicU32 = AtomicU32::new(0);
                let p = std::env::temp_dir().join(format!(
                    "ponto-livre-teste-{}-{}",
                    std::process::id(),
                    N.fetch_add(1, Ordering::SeqCst)
                ));
                std::fs::create_dir_all(&p).unwrap();
                Dir(p)
            }
        }
        impl Drop for Dir {
            fn drop(&mut self) {
                let _ = std::fs::remove_dir_all(&self.0);
            }
        }
    }
}
