//! Abertura do banco SQLite e CRUD genérico por tabela.
//!
//! As telas de cadastro editam linhas de tabelas diretamente; em vez de um
//! comando por tela, há um CRUD genérico que valida tabela e colunas contra o
//! próprio schema do banco (nada de SQL montado com nomes vindos de fora sem
//! checagem).

use rusqlite::{params_from_iter, types::Value, Connection, OptionalExtension};
use serde_json::{Map, Value as Json};
use std::path::Path;

/// Schema completo de um banco novo (mesmos nomes de tabelas e colunas do sistema antigo).
pub const SCHEMA: &str = include_str!("schema.sql");

#[derive(Debug, thiserror::Error)]
pub enum ErroDb {
    #[error("banco de dados: {0}")]
    Sql(#[from] rusqlite::Error),
    #[error("tabela desconhecida: {0}")]
    Tabela(String),
    #[error("coluna desconhecida em {0}: {1}")]
    Coluna(String, String),
    #[error("registro inválido: {0}")]
    Registro(String),
}

/// Abre (ou cria) o banco. Um arquivo novo recebe o schema completo.
pub fn abrir(caminho: &Path) -> Result<Connection, ErroDb> {
    let novo = !caminho.exists();
    let cn = Connection::open(caminho)?;
    cn.pragma_update(None, "journal_mode", "WAL")?;
    cn.pragma_update(None, "foreign_keys", "OFF")?; // o schema antigo não declara FKs
    if novo {
        cn.execute_batch(&format!("BEGIN;\n{SCHEMA}\nCOMMIT;"))?;
    }
    Ok(cn)
}

fn q(nome: &str) -> String {
    format!("\"{}\"", nome.replace('"', "\"\""))
}

/// Colunas da tabela (nome, é chave primária), ou erro se a tabela não existe.
pub fn colunas(cn: &Connection, tabela: &str) -> Result<Vec<(String, bool)>, ErroDb> {
    let existe: Option<String> = cn
        .query_row("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?1", [tabela], |r| r.get(0))
        .optional()?;
    if existe.is_none() {
        return Err(ErroDb::Tabela(tabela.into()));
    }
    let mut st = cn.prepare(&format!("PRAGMA table_info({})", q(tabela)))?;
    let cols = st
        .query_map([], |r| Ok((r.get::<_, String>(1)?, r.get::<_, i64>(5)? > 0)))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(cols)
}

fn para_json(v: Value) -> Json {
    match v {
        Value::Null => Json::Null,
        Value::Integer(i) => Json::from(i),
        Value::Real(f) => Json::from(f),
        Value::Text(s) => Json::from(s),
        Value::Blob(b) => Json::from(b),
    }
}

fn para_sql(v: &Json) -> Value {
    match v {
        Json::Null => Value::Null,
        Json::Bool(b) => Value::Integer(*b as i64),
        Json::Number(n) => n.as_i64().map(Value::Integer).unwrap_or_else(|| Value::Real(n.as_f64().unwrap_or_default())),
        Json::String(s) => Value::Text(s.clone()),
        outro => Value::Text(outro.to_string()),
    }
}

/// Filtro simples: igualdade por coluna.
pub type Filtro = Map<String, Json>;

/// Lista linhas como objetos JSON, com filtro por igualdade e ordenação opcional.
pub fn listar(cn: &Connection, tabela: &str, filtro: &Filtro, ordem: Option<&str>) -> Result<Vec<Map<String, Json>>, ErroDb> {
    let cols = colunas(cn, tabela)?;
    let tem = |c: &str| cols.iter().any(|(n, _)| n == c);
    let mut sql = format!("SELECT * FROM {}", q(tabela));
    let mut params = Vec::new();
    if !filtro.is_empty() {
        let mut conds = Vec::new();
        for (c, v) in filtro {
            if !tem(c) {
                return Err(ErroDb::Coluna(tabela.into(), c.clone()));
            }
            if v.is_null() {
                conds.push(format!("{} IS NULL", q(c)));
            } else {
                conds.push(format!("{} = ?", q(c)));
                params.push(para_sql(v));
            }
        }
        sql.push_str(" WHERE ");
        sql.push_str(&conds.join(" AND "));
    }
    if let Some(o) = ordem {
        if !tem(o) {
            return Err(ErroDb::Coluna(tabela.into(), o.into()));
        }
        sql.push_str(&format!(" ORDER BY {}", q(o)));
    }
    let mut st = cn.prepare(&sql)?;
    let nomes: Vec<String> = st.column_names().iter().map(|s| s.to_string()).collect();
    let linhas = st
        .query_map(params_from_iter(params), |r| {
            let mut m = Map::new();
            for (i, n) in nomes.iter().enumerate() {
                m.insert(n.clone(), para_json(r.get::<_, Value>(i)?));
            }
            Ok(m)
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(linhas)
}

/// Conta linhas que batem com o filtro (igualdade por coluna).
pub fn contar(cn: &Connection, tabela: &str, filtro: &Filtro) -> Result<i64, ErroDb> {
    let cols = colunas(cn, tabela)?;
    let mut conds = Vec::new();
    let mut params = Vec::new();
    for (c, v) in filtro {
        if !cols.iter().any(|(n, _)| n == c) {
            return Err(ErroDb::Coluna(tabela.into(), c.clone()));
        }
        if v.is_null() {
            conds.push(format!("{} IS NULL", q(c)));
        } else {
            conds.push(format!("{} = ?", q(c)));
            params.push(para_sql(v));
        }
    }
    let onde = if conds.is_empty() { String::new() } else { format!(" WHERE {}", conds.join(" AND ")) };
    Ok(cn.query_row(&format!("SELECT count(*) FROM {}{onde}", q(tabela)), params_from_iter(params), |r| r.get(0))?)
}

/// Insere (sem chave primária preenchida) ou atualiza (com chave) uma linha.
/// Devolve a linha como ficou gravada.
pub fn salvar(cn: &Connection, tabela: &str, registro: &Map<String, Json>) -> Result<Map<String, Json>, ErroDb> {
    let cols = colunas(cn, tabela)?;
    for c in registro.keys() {
        if !cols.iter().any(|(n, _)| n == c) {
            return Err(ErroDb::Coluna(tabela.into(), c.clone()));
        }
    }
    let pks: Vec<&String> = cols.iter().filter(|(_, pk)| *pk).map(|(n, _)| n).collect();
    if pks.is_empty() {
        // Tabelas de ligação sem chave no banco original (ex.: feriados_departamentos): sempre insere.
        let campos: Vec<&String> = registro.keys().collect();
        if campos.is_empty() {
            return Err(ErroDb::Registro("registro vazio".into()));
        }
        cn.execute(
            &format!(
                "INSERT INTO {} ({}) VALUES ({})",
                q(tabela),
                campos.iter().map(|c| q(c)).collect::<Vec<_>>().join(", "),
                vec!["?"; campos.len()].join(", ")
            ),
            params_from_iter(campos.iter().map(|c| para_sql(&registro[*c]))),
        )?;
        let rowid = cn.last_insert_rowid();
        return cn
            .query_row(&format!("SELECT * FROM {} WHERE rowid = ?1", q(tabela)), [rowid], |r| {
                let mut m = Map::new();
                for (i, (n, _)) in cols.iter().enumerate() {
                    m.insert(n.clone(), para_json(r.get::<_, Value>(i)?));
                }
                Ok(m)
            })
            .map_err(Into::into);
    }
    let chave_preenchida = pks.iter().all(|p| registro.get(*p).is_some_and(|v| !v.is_null()));
    let existe = chave_preenchida && {
        let cond = pks.iter().map(|p| format!("{} = ?", q(p))).collect::<Vec<_>>().join(" AND ");
        let vals = pks.iter().map(|p| para_sql(&registro[*p]));
        cn.query_row(&format!("SELECT 1 FROM {} WHERE {cond}", q(tabela)), params_from_iter(vals), |_| Ok(()))
            .optional()?
            .is_some()
    };
    if existe {
        let sets: Vec<&String> = registro.keys().filter(|c| !pks.contains(c)).collect();
        if !sets.is_empty() {
            let set_sql = sets.iter().map(|c| format!("{} = ?", q(c))).collect::<Vec<_>>().join(", ");
            let cond = pks.iter().map(|p| format!("{} = ?", q(p))).collect::<Vec<_>>().join(" AND ");
            let vals = sets.iter().map(|c| para_sql(&registro[*c])).chain(pks.iter().map(|p| para_sql(&registro[*p])));
            cn.execute(&format!("UPDATE {} SET {set_sql} WHERE {cond}", q(tabela)), params_from_iter(vals))?;
        }
    } else {
        let campos: Vec<&String> = registro.keys().filter(|c| !registro[*c].is_null()).collect();
        let sql = if campos.is_empty() {
            format!("INSERT INTO {} DEFAULT VALUES", q(tabela))
        } else {
            format!(
                "INSERT INTO {} ({}) VALUES ({})",
                q(tabela),
                campos.iter().map(|c| q(c)).collect::<Vec<_>>().join(", "),
                vec!["?"; campos.len()].join(", ")
            )
        };
        cn.execute(&sql, params_from_iter(campos.iter().map(|c| para_sql(&registro[*c]))))?;
    }
    // Relê pela chave (ou pelo rowid recém-inserido quando a chave é autoincremento).
    let filtro: Filtro = if chave_preenchida {
        pks.iter().map(|p| ((*p).clone(), registro[*p].clone())).collect()
    } else {
        let rowid = cn.last_insert_rowid();
        let mut f = Filtro::new();
        f.insert(pks[0].clone(), Json::from(rowid));
        f
    };
    listar(cn, tabela, &filtro, None)?
        .into_iter()
        .next()
        .ok_or_else(|| ErroDb::Registro("registro não encontrado após gravar".into()))
}

/// Exclui pela chave primária inteira. Em tabelas sem chave (ligações), o filtro precisa
/// trazer TODAS as colunas da tabela, para apagar só linhas idênticas àquela.
pub fn excluir(cn: &Connection, tabela: &str, chave: &Filtro) -> Result<usize, ErroDb> {
    let cols = colunas(cn, tabela)?;
    let mut pks: Vec<&String> = cols.iter().filter(|(_, pk)| *pk).map(|(n, _)| n).collect();
    // Sem chave: a linha inteira identifica o registro, e colunas nulas (dados migrados) casam com IS.
    let sem_chave = pks.is_empty();
    if sem_chave {
        pks = cols.iter().map(|(n, _)| n).collect();
    }
    if !pks.iter().all(|p| chave.get(*p).is_some_and(|v| sem_chave || !v.is_null())) || chave.len() != pks.len() {
        return Err(ErroDb::Registro("exclusão exige exatamente a chave primária".into()));
    }
    let cond = pks.iter().map(|p| format!("{} IS ?", q(p))).collect::<Vec<_>>().join(" AND ");
    Ok(cn.execute(&format!("DELETE FROM {} WHERE {cond}", q(tabela)), params_from_iter(pks.iter().map(|p| para_sql(&chave[*p]))))?)
}

/// Uma operação de um lote: `{"op":"salvar","tabela":..,"registro":{..}}` ou `{"op":"excluir","tabela":..,"chave":{..}}`.
#[derive(Debug, serde::Deserialize)]
#[serde(tag = "op", rename_all = "lowercase")]
pub enum Operacao {
    Salvar { tabela: String, registro: Map<String, Json> },
    Excluir { tabela: String, chave: Filtro },
}

/// Executa várias gravações numa única transação: ou todas, ou nenhuma.
/// Devolve, para cada operação, a linha gravada (salvar) ou o número de linhas excluídas.
pub fn lote(cn: &Connection, ops: &[Operacao]) -> Result<Vec<Json>, ErroDb> {
    let tx = cn.unchecked_transaction()?;
    let mut out = Vec::with_capacity(ops.len());
    for op in ops {
        out.push(match op {
            Operacao::Salvar { tabela, registro } => Json::Object(salvar(&tx, tabela, registro)?),
            Operacao::Excluir { tabela, chave } => Json::from(excluir(&tx, tabela, chave)?),
        });
    }
    tx.commit()?;
    Ok(out)
}

/// Próximo valor livre de uma coluna numérica (max + 1), para tabelas cujo id não é autoincremento.
pub fn proximo(cn: &Connection, tabela: &str, coluna: &str) -> Result<i64, ErroDb> {
    if !colunas(cn, tabela)?.iter().any(|(n, _)| n == coluna) {
        return Err(ErroDb::Coluna(tabela.into(), coluna.into()));
    }
    Ok(cn.query_row(&format!("SELECT COALESCE(MAX({}), 0) + 1 FROM {}", q(coluna), q(tabela)), [], |r| r.get(0))?)
}

#[cfg(test)]
mod testes {
    use super::*;

    fn banco() -> Connection {
        let cn = Connection::open_in_memory().unwrap();
        cn.execute_batch(SCHEMA).unwrap();
        cn
    }

    fn obj(v: Json) -> Map<String, Json> {
        v.as_object().unwrap().clone()
    }

    #[test]
    fn schema_completo_cria_tabelas_principais() {
        let cn = banco();
        for t in ["funcionarios", "horarios", "batidas", "fonte_dados", "empresas", "justificativas", "feriados", "equipamentos", "configs"] {
            assert!(colunas(&cn, t).is_ok(), "falta tabela {t}");
        }
    }

    #[test]
    fn crud_departamento() {
        let cn = banco();
        let novo = salvar(&cn, "departamentos", &obj(serde_json::json!({"descricao": "Vendas"}))).unwrap();
        let id = novo["id"].clone();
        assert!(id.as_i64().unwrap() > 0);
        let alt = salvar(&cn, "departamentos", &obj(serde_json::json!({"id": id, "descricao": "Loja"}))).unwrap();
        assert_eq!(alt["descricao"], "Loja");
        let lista = listar(&cn, "departamentos", &Filtro::new(), Some("descricao")).unwrap();
        assert_eq!(lista.len(), 1);
        assert_eq!(excluir(&cn, "departamentos", &obj(serde_json::json!({"id": id}))).unwrap(), 1);
    }

    #[test]
    fn lote_e_atomico() {
        let cn = banco();
        let ops: Vec<Operacao> = serde_json::from_value(serde_json::json!([
            {"op": "salvar", "tabela": "departamentos", "registro": {"descricao": "A"}},
            {"op": "salvar", "tabela": "departamentos", "registro": {"coluna_que_nao_existe": 1}}
        ]))
        .unwrap();
        assert!(lote(&cn, &ops).is_err());
        assert_eq!(contar(&cn, "departamentos", &Filtro::new()).unwrap(), 0, "a primeira gravação foi desfeita");
        let ok: Vec<Operacao> = serde_json::from_value(serde_json::json!([
            {"op": "salvar", "tabela": "departamentos", "registro": {"descricao": "A"}},
            {"op": "salvar", "tabela": "departamentos", "registro": {"descricao": "B"}}
        ]))
        .unwrap();
        assert_eq!(lote(&cn, &ok).unwrap().len(), 2);
        assert_eq!(proximo(&cn, "departamentos", "id").unwrap(), 3);
    }

    #[test]
    fn tabela_de_ligacao_sem_chave() {
        let cn = banco();
        let lig = obj(serde_json::json!({"feriado_id": 3, "departamento_id": 5}));
        salvar(&cn, "feriados_departamentos", &lig).unwrap();
        salvar(&cn, "feriados_departamentos", &obj(serde_json::json!({"feriado_id": 3, "departamento_id": 6}))).unwrap();
        // filtro parcial é recusado (apagaria mais do que uma ligação)
        assert!(excluir(&cn, "feriados_departamentos", &obj(serde_json::json!({"feriado_id": 3}))).is_err());
        assert_eq!(excluir(&cn, "feriados_departamentos", &lig).unwrap(), 1);
        // linha migrada com coluna nula também pode ser excluída
        let nula = obj(serde_json::json!({"feriado_id": 9, "departamento_id": null}));
        salvar(&cn, "feriados_departamentos", &nula).unwrap();
        assert_eq!(excluir(&cn, "feriados_departamentos", &nula).unwrap(), 1);
        assert_eq!(contar(&cn, "feriados_departamentos", &Filtro::new()).unwrap(), 1);
    }

    #[test]
    fn rejeita_tabela_e_coluna_desconhecidas() {
        let cn = banco();
        assert!(matches!(listar(&cn, "x; DROP TABLE funcionarios", &Filtro::new(), None), Err(ErroDb::Tabela(_))));
        assert!(matches!(
            salvar(&cn, "departamentos", &obj(serde_json::json!({"descricao\" = 1; --": "x"}))),
            Err(ErroDb::Coluna(..))
        ));
        assert!(excluir(&cn, "departamentos", &Filtro::new()).is_err());
    }
}
