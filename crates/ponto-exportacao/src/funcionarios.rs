//! Exportar Funcionários (§8) e Importação de Funcionários (§9) em texto posicional.

use crate::dados::{funcionarios, texto, Filtro, Func};
use crate::texto::{data, decodificar, iso, largura, mascara, mascara_data, pis_valido, somente_digitos};
use chrono::NaiveDate;
use ponto_core::modulo::{arg, arg_opc};
use rusqlite::{types::Value as Sql, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;

// ---------------------------------------------------------------- exportação

#[derive(Deserialize)]
pub struct CampoExp {
    pub campo: i64,
    pub formato: String,
}

/// Coluna de origem de cada código de campo da exportação (8.2); `None` = tratamento especial.
fn origem_exp(campo: i64) -> Option<&'static str> {
    Some(match campo {
        0 => "n_folha",
        1 => "nome",
        2 => "n_identificador",
        3 => "carteira",
        4 => "emp_cnpj",
        5 => "empresa_id",
        6 => "horario_num",
        7 => "estado",
        8 => "fun_descricao",
        9 => "dep_descricao",
        10 => "departamento_id",
        11 => "n_pis",
        12 => "admissao",
        13 => "demissao",
        14 => "cpf",
        15 => "rg",
        16 => "endereco",
        17 => "bairro",
        18 => "cidade",
        19 => "uf",
        20 => "cep",
        21 => "telefone",
        22 => "celular",
        23 => "email",
        24 => "nascimento",
        25 => "n_provisorio",
        _ => return None,
    })
}

fn avaliar_exp(c: &CampoExp, f: &Func) -> String {
    match (c.campo, origem_exp(c.campo)) {
        (26, _) => c.formato.clone(),
        (12 | 13 | 24, Some(col)) => match data(f.get(col)) {
            Ok(d) => mascara_data(d, &c.formato),
            Err(_) => " ".repeat(largura(&c.formato)),
        },
        (7, _) => mascara(if f.get("estado").is_empty() { "0" } else { f.get("estado") }, &c.formato),
        (_, Some(col)) => mascara(f.get(col), &c.formato),
        _ => String::new(),
    }
}

pub fn exportar(cn: &Connection, args: &Value) -> Result<Vec<String>, String> {
    let layout: Vec<CampoExp> = match arg_opc(args, "layout")? {
        Some(l) => l,
        None => {
            let mut st = cn.prepare("SELECT campo, formato FROM layout_exportacao_func ORDER BY posicao, id").map_err(|e| e.to_string())?;
            let v = st
                .query_map([], |r| Ok(CampoExp { campo: r.get::<_, Option<i64>>(0)?.unwrap_or(-1), formato: r.get::<_, Option<String>>(1)?.unwrap_or_default() }))
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;
            v
        }
    };
    if layout.is_empty() {
        return Err("Configure o layout de exportação".into());
    }
    let funcs = funcionarios(cn, &Filtro { ids: arg_opc(args, "funcionario_ids")?, ..Default::default() })?;
    Ok(funcs.iter().map(|f| layout.iter().map(|c| avaliar_exp(c, f)).collect()).collect())
}

// ---------------------------------------------------------------- importação

#[derive(Deserialize, Clone)]
pub struct CampoImp {
    pub campo: i64,
    /// base 1
    pub posicao: i64,
    pub tamanho: i64,
}

#[derive(Serialize, Default, Debug)]
pub struct Resumo {
    pub incluidos: usize,
    pub alterados: usize,
    pub ignorados: usize,
    pub erros: Vec<String>,
}

/// Coluna de destino de cada código de campo da importação (9.2).
fn destino_imp(campo: i64) -> Option<&'static str> {
    Some(match campo {
        0 => "n_folha",
        1 => "nome",
        2 => "n_identificador",
        3 => "n_pis",
        4 => "carteira",
        5 => "empresa_id",
        6 => "horario_num",
        7 => "funcao_id",
        8 => "departamento_id",
        9 => "admissao",
        10 => "demissao",
        11 => "estado",
        12 => "filtro1_id",
        13 => "filtro2_id",
        14 => "centro_custos",
        15 => "cpf",
        16 => "rg",
        17 => "endereco",
        18 => "bairro",
        19 => "cidade",
        20 => "uf",
        21 => "cep",
        22 => "telefone",
        23 => "celular",
        24 => "email",
        25 => "nascimento",
        26 => "n_provisorio",
        27 => "obs",
        _ => return None,
    })
}

/// Datas aceitas: dd/mm/aaaa, dd/mm/aa, ddmmaaaa, aaaa-mm-dd → "AAAA-MM-DDT00:00:00".
pub fn ler_data(s: &str) -> Result<String, String> {
    let fmt = match s.len() {
        10 if s.contains('-') => "%Y-%m-%d",
        10 => "%d/%m/%Y",
        8 if s.contains('/') => "%d/%m/%y",
        8 => "%d%m%Y",
        _ => "?",
    };
    let d = NaiveDate::parse_from_str(s, fmt).map_err(|_| format!("data inválida: {s}"))?;
    Ok(format!("{}T00:00:00", iso(d)))
}

fn sql_err(e: rusqlite::Error) -> String {
    e.to_string()
}

/// Procura por descrição (sem caixa) e cria se não existir.
fn buscar_ou_criar(cn: &Connection, tabela: &str, valor: &str) -> Result<i64, String> {
    let achado: Option<i64> = cn
        .query_row(&format!("SELECT id FROM {tabela} WHERE upper(trim(descricao)) = upper(?) ORDER BY id LIMIT 1"), [valor], |r| r.get(0))
        .optional()
        .map_err(sql_err)?;
    match achado {
        Some(id) => Ok(id),
        None => {
            cn.execute(&format!("INSERT INTO {tabela} (descricao) VALUES (?)"), [valor]).map_err(sql_err)?;
            Ok(cn.last_insert_rowid())
        }
    }
}

fn existe(cn: &Connection, sql: &str, p: impl rusqlite::Params) -> Result<Option<i64>, String> {
    cn.query_row(sql, p, |r| r.get(0)).optional().map_err(sql_err)
}

/// Converte o texto do arquivo no valor da coluna (9.2). Pode criar função/departamento/filtro.
fn converter(cn: &Connection, campo: i64, v: &str) -> Result<Sql, String> {
    Ok(match campo {
        2 => {
            if !v.chars().all(|c| c.is_ascii_digit()) {
                return Err(format!("Nº Identificador inválido: {v}"));
            }
            Sql::Text(v.into())
        }
        3 => {
            let d = somente_digitos(v);
            if !pis_valido(&d) {
                return Err(format!("Nº PIS/PASEP inválido: {v}"));
            }
            Sql::Text(d)
        }
        5 => {
            let dig = somente_digitos(v);
            let mut st = cn.prepare("SELECT id, cnpj, nome FROM empresas ORDER BY id").map_err(sql_err)?;
            let todas: Vec<(i64, String, String)> = st
                .query_map([], |r| Ok((r.get(0)?, texto(r.get_ref(1)?), texto(r.get_ref(2)?))))
                .map_err(sql_err)?
                .collect::<Result<_, _>>()
                .map_err(sql_err)?;
            let id = todas
                .iter()
                .find(|e| !dig.is_empty() && somente_digitos(&e.1) == dig)
                .or_else(|| todas.iter().find(|e| v.parse::<i64>().ok() == Some(e.0)))
                .or_else(|| todas.iter().find(|e| e.2.trim().eq_ignore_ascii_case(v)))
                .ok_or(format!("Empresa não encontrada: {v}"))?;
            Sql::Integer(id.0)
        }
        6 => {
            let n: i64 = v.parse().map_err(|_| format!("Horário inválido: {v}"))?;
            existe(cn, "SELECT numero FROM horarios WHERE numero = ? LIMIT 1", [n])?.ok_or(format!("Horário não encontrado: {v}"))?;
            Sql::Integer(n)
        }
        7 => Sql::Integer(buscar_ou_criar(cn, "funcoes", v)?),
        8 => {
            let por_id = match v.parse::<i64>() {
                Ok(n) => existe(cn, "SELECT id FROM departamentos WHERE id = ?", [n])?,
                Err(_) => None,
            };
            Sql::Integer(match por_id {
                Some(i) => i,
                None => buscar_ou_criar(cn, "departamentos", v)?,
            })
        }
        9 | 10 | 25 => Sql::Text(ler_data(v)?),
        11 => {
            let n = match v.to_lowercase().as_str() {
                "ativo" | "0" => 0,
                "bloqueado" | "1" => 1,
                "desligado" | "2" => 2,
                "livre" | "3" => 3,
                _ => return Err(format!("Estado inválido: {v}")),
            };
            Sql::Integer(n)
        }
        12 => Sql::Integer(buscar_ou_criar(cn, "filtro1", v)?),
        13 => Sql::Integer(buscar_ou_criar(cn, "filtro2", v)?),
        14 => {
            let mut ids = vec![];
            for cod in v.split(',').map(str::trim).filter(|c| !c.is_empty()) {
                let id = existe(cn, "SELECT id FROM centro_custos WHERE codigo = ?", [cod])?.ok_or(format!("Centro de custos não encontrado: {cod}"))?;
                ids.push(id.to_string());
            }
            // formato da spec de cadastros (05 §5.3.6): ids entre vírgulas
            Sql::Text(format!(",{},", ids.join(",")))
        }
        _ => Sql::Text(v.into()),
    })
}

/// Monta as alterações da linha e grava (dentro da transação da linha).
fn importar_linha(cn: &Connection, valores: &[(i64, String)], chave: (&str, &str), sobrescrever: bool, agora: &str, r: &mut Resumo) -> Result<(), String> {
    let (col_chave, val_chave) = chave;
    let atual: Option<(i64, Option<i64>)> = cn
        .query_row(&format!("SELECT id, horario_num FROM funcionarios WHERE {col_chave} = ? ORDER BY id LIMIT 1"), [val_chave], |x| Ok((x.get(0)?, x.get(1)?)))
        .optional()
        .map_err(sql_err)?;
    if atual.is_some() && !sobrescrever {
        r.ignorados += 1;
        return Ok(());
    }
    let mut sets: Vec<(&str, Sql)> = vec![];
    for (campo, v) in valores {
        let Some(col) = destino_imp(*campo) else { continue };
        if v.is_empty() {
            continue;
        }
        if v == "LIMPAR" {
            sets.push((col, Sql::Null));
            if *campo == 10 {
                sets.push(("estado", Sql::Integer(0)));
            }
            continue;
        }
        sets.push((col, converter(cn, *campo, v)?));
        if *campo == 10 {
            sets.push(("estado", Sql::Integer(2)));
        }
    }
    let pega = |c: &str| sets.iter().rev().find(|(k, _)| *k == c).map(|x| &x.1);
    let id = atual.map(|a| a.0).unwrap_or(-1);
    let faltando: Vec<&str> = [("n_folha", "Nº Folha"), ("nome", "Nome")]
        .iter()
        .filter(|(c, _)| matches!(pega(c), Some(Sql::Null)) || (atual.is_none() && pega(c).is_none()))
        .map(|x| x.1)
        .collect();
    if !faltando.is_empty() {
        return Err(format!("É necessário preencher os seguintes campos obrigatórios: {}", faltando.join(", ")));
    }
    if let Some(Sql::Text(v)) = pega("n_folha") {
        if existe(cn, "SELECT id FROM funcionarios WHERE n_folha = ? AND id <> ?", rusqlite::params![v, id])?.is_some() {
            return Err(format!("Nº Folha {v} já cadastrado para outro funcionário"));
        }
    }
    if let Some(Sql::Text(v)) = pega("n_identificador") {
        if existe(cn, "SELECT id FROM funcionarios WHERE (n_identificador = ? OR n_provisorio = ?) AND id <> ?", rusqlite::params![v, v, id])?.is_some() {
            return Err(format!("Nº Identificador {v} já usado por outro funcionário"));
        }
    }
    if let Some(Sql::Text(v)) = pega("n_pis") {
        if existe(cn, "SELECT id FROM funcionarios WHERE n_pis = ? AND id <> ?", rusqlite::params![v, id])?.is_some() {
            return Err(format!("Nº PIS/PASEP {v} já cadastrado para outro funcionário"));
        }
    }
    let novo_horario = match pega("horario_num") {
        Some(Sql::Integer(h)) => Some(*h),
        _ => None,
    };
    // dado enviado ao relógio mudou → sinaliza reenvio (spec 05)
    if ["nome", "n_pis", "n_identificador", "empresa_id", "demissao"].iter().any(|c| pega(c).is_some()) {
        sets.push(("data_alteracao_portaria", Sql::Text(agora.into())));
    }
    let hoje = format!("{}T00:00:00", &agora[..10.min(agora.len())]);
    match atual {
        Some((id, horario_antigo)) => {
            if !sets.is_empty() {
                let cols: Vec<String> = sets.iter().map(|(c, _)| format!("{c} = ?")).collect();
                let mut ps: Vec<Sql> = sets.into_iter().map(|x| x.1).collect();
                ps.push(Sql::Integer(id));
                cn.execute(&format!("UPDATE funcionarios SET {} WHERE id = ?", cols.join(", ")), rusqlite::params_from_iter(ps)).map_err(sql_err)?;
            }
            if let Some(h) = novo_horario.filter(|h| Some(*h) != horario_antigo) {
                cn.execute("UPDATE horarios_historicos SET data_fim = ? WHERE funcionario_id = ? AND data_fim IS NULL", rusqlite::params![hoje, id]).map_err(sql_err)?;
                cn.execute("INSERT INTO horarios_historicos (funcionario_id, horario_numero, data_inicio) VALUES (?, ?, ?)", rusqlite::params![id, h, hoje]).map_err(sql_err)?;
            }
            r.alterados += 1;
        }
        None => {
            let padrao = |c: &'static str, sql: &str, sets: &mut Vec<(&str, Sql)>| -> Result<(), String> {
                if !sets.iter().any(|(k, _)| *k == c) {
                    if let Some(v) = existe(cn, sql, [])? {
                        sets.push((c, Sql::Integer(v)));
                    }
                }
                Ok(())
            };
            padrao("empresa_id", "SELECT COALESCE((SELECT MIN(id) FROM empresas WHERE id <> 1), (SELECT MIN(id) FROM empresas))", &mut sets)?;
            padrao("horario_num", "SELECT MIN(numero) FROM horarios", &mut sets)?;
            padrao("funcao_id", "SELECT MIN(id) FROM funcoes", &mut sets)?;
            padrao("departamento_id", "SELECT MIN(id) FROM departamentos", &mut sets)?;
            if !sets.iter().any(|(k, _)| *k == "estado") {
                sets.push(("estado", Sql::Integer(0)));
            }
            sets.push(("alt_data", Sql::Text(agora.into())));
            let horario = sets.iter().find(|(k, _)| *k == "horario_num").map(|x| x.1.clone());
            let cols: Vec<&str> = sets.iter().map(|x| x.0).collect();
            let marcas = vec!["?"; cols.len()].join(", ");
            cn.execute(
                &format!("INSERT INTO funcionarios ({}) VALUES ({marcas})", cols.join(", ")),
                rusqlite::params_from_iter(sets.into_iter().map(|x| x.1)),
            )
            .map_err(sql_err)?;
            let id = cn.last_insert_rowid();
            if let Some(h) = horario {
                cn.execute("INSERT INTO horarios_historicos (funcionario_id, horario_numero, data_inicio) VALUES (?, ?, ?)", rusqlite::params![id, h, hoje])
                    .map_err(sql_err)?;
            }
            r.incluidos += 1;
        }
    }
    Ok(())
}

pub fn importar(cn: &Connection, args: &Value) -> Result<Resumo, String> {
    let layout: Vec<CampoImp> = match arg_opc(args, "layout")? {
        Some(l) => l,
        None => {
            let mut st = cn.prepare("SELECT campo, posicao, tamanho FROM layout_importacao_func ORDER BY posicao, id").map_err(sql_err)?;
            let v = st
                .query_map([], |r| {
                    Ok(CampoImp {
                        campo: r.get::<_, Option<i64>>(0)?.unwrap_or(-1),
                        posicao: r.get::<_, Option<i64>>(1)?.unwrap_or(1),
                        tamanho: r.get::<_, Option<i64>>(2)?.unwrap_or(0),
                    })
                })
                .map_err(sql_err)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(sql_err)?;
            v
        }
    };
    if layout.is_empty() {
        return Err("Configure o layout de importação".into());
    }
    let campo_chave = [0, 3, 1].into_iter().find(|c| layout.iter().any(|l| l.campo == *c)).ok_or("O layout precisa ter Nº Folha, Nº PIS/PASEP ou Nome")?;
    let caminho: String = arg(args, "caminho")?;
    let sobrescrever: bool = arg_opc(args, "sobrescrever")?.unwrap_or(false);
    let agora: String = arg_opc(args, "agora")?.unwrap_or_else(crate::texto::agora_utc);
    let bytes = std::fs::read(&caminho).map_err(|e| format!("Não foi possível ler {caminho}: {e}"))?;
    let conteudo = decodificar(&bytes);
    let mut r = Resumo::default();
    for (n, linha) in conteudo.lines().enumerate() {
        let linha = linha.trim_end_matches('\r');
        if linha.trim().is_empty() {
            continue;
        }
        let cs: Vec<char> = linha.chars().collect();
        let valores: Vec<(i64, String)> = layout
            .iter()
            .map(|l| {
                let ini = (l.posicao.max(1) - 1) as usize;
                let fim = (ini + l.tamanho.max(0) as usize).min(cs.len());
                (l.campo, cs.get(ini..fim).map_or(String::new(), |s| s.iter().collect::<String>().trim().to_string()))
            })
            .collect();
        let mut val_chave = valores.iter().find(|v| v.0 == campo_chave).map(|v| v.1.clone()).unwrap_or_default();
        if campo_chave == 3 {
            val_chave = somente_digitos(&val_chave);
        }
        let col_chave = destino_imp(campo_chave).unwrap();
        let tx = cn.unchecked_transaction().map_err(sql_err)?;
        let res = if val_chave.is_empty() {
            Err("chave vazia".to_string())
        } else {
            importar_linha(cn, &valores, (col_chave, &val_chave), sobrescrever, &agora, &mut r)
        };
        match res {
            Ok(()) => tx.commit().map_err(sql_err)?,
            Err(e) => {
                drop(tx);
                r.erros.push(format!("Linha {}: Não foi possível importar o funcionário {val_chave}: {e}", n + 1));
            }
        }
    }
    Ok(r)
}
