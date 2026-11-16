//! Utilitários comuns do módulo: datas, leitura genérica de linhas, log de ações.

use chrono::{NaiveDate, NaiveDateTime};
use rusqlite::{params_from_iter, types::Value, Connection, ToSql};
use serde_json::{Map, Value as Json};

pub type Linha = Map<String, Json>;

/// Aceita "AAAA-MM-DD", "AAAA-MM-DDTHH:MM:SS" (formato do banco) ou "dd/mm/aaaa".
pub fn data(s: &str) -> Result<NaiveDate, String> {
    let s = s.trim();
    let r = if s.contains('/') {
        NaiveDate::parse_from_str(s, "%d/%m/%Y")
    } else {
        NaiveDate::parse_from_str(s.get(..10).unwrap_or(s), "%Y-%m-%d")
    };
    r.map_err(|_| format!("Data inválida: {s}"))
}

/// Data no formato gravado no banco ("AAAA-MM-DDT00:00:00").
pub fn iso(d: NaiveDate) -> String {
    format!("{}T00:00:00", d.format("%Y-%m-%d"))
}

/// "dd/mm/aaaa" para mensagens.
pub fn br(d: NaiveDate) -> String {
    d.format("%d/%m/%Y").to_string()
}

/// Data/hora local enviada pela interface (o chrono do projeto não tem relógio local);
/// sem ela usa UTC.
pub fn agora(args: &Json) -> Result<NaiveDateTime, String> {
    match args.get("agora").and_then(|v| v.as_str()) {
        Some(s) => NaiveDateTime::parse_from_str(s, "%Y-%m-%dT%H:%M:%S").map_err(|_| format!("argumento agora inválido: {s}")),
        None => Ok(chrono::DateTime::<chrono::Utc>::from(std::time::SystemTime::now()).naive_utc()),
    }
}

pub fn iso_hora(t: NaiveDateTime) -> String {
    t.format("%Y-%m-%dT%H:%M:%S").to_string()
}

pub fn para_json(v: Value) -> Json {
    match v {
        Value::Null => Json::Null,
        Value::Integer(i) => Json::from(i),
        Value::Real(f) => Json::from(f),
        Value::Text(s) => Json::from(s),
        Value::Blob(b) => Json::from(b),
    }
}

pub fn para_sql(v: &Json) -> Value {
    match v {
        Json::Null => Value::Null,
        Json::Bool(b) => Value::Integer(*b as i64),
        Json::Number(n) => n.as_i64().map(Value::Integer).unwrap_or_else(|| Value::Real(n.as_f64().unwrap_or_default())),
        Json::String(s) => Value::Text(s.clone()),
        outro => Value::Text(outro.to_string()),
    }
}

/// Executa um SELECT e devolve as linhas como objetos JSON (coluna → valor).
pub fn linhas(cn: &Connection, sql: &str, params: &[&dyn ToSql]) -> Result<Vec<Linha>, String> {
    let mut st = cn.prepare(sql).map_err(|e| e.to_string())?;
    let nomes: Vec<String> = st.column_names().iter().map(|s| s.to_string()).collect();
    let r = st
        .query_map(params, |r| {
            let mut m = Map::new();
            for (i, n) in nomes.iter().enumerate() {
                m.insert(n.clone(), para_json(r.get::<_, Value>(i)?));
            }
            Ok(m)
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string());
    r
}

fn q(nome: &str) -> String {
    format!("\"{}\"", nome.replace('"', "\"\""))
}

/// INSERT com as colunas não nulas do objeto.
pub fn inserir(cn: &Connection, tabela: &str, reg: &Linha) -> Result<(), String> {
    let cols: Vec<&String> = reg.keys().filter(|c| !reg[*c].is_null()).collect();
    let sql = format!(
        "INSERT INTO {} ({}) VALUES ({})",
        q(tabela),
        cols.iter().map(|c| q(c)).collect::<Vec<_>>().join(", "),
        vec!["?"; cols.len()].join(", ")
    );
    cn.execute(&sql, params_from_iter(cols.iter().map(|c| para_sql(&reg[*c])))).map_err(|e| e.to_string())?;
    Ok(())
}

/// UPDATE só das colunas de `novo` que diferem de `antigo`; `chave` identifica a linha.
/// Devolve true se algo mudou.
pub fn atualizar(cn: &Connection, tabela: &str, chave: &[&str], antigo: &Linha, novo: &Linha) -> Result<bool, String> {
    let mudou: Vec<&String> = novo.keys().filter(|c| !chave.contains(&c.as_str()) && antigo.get(*c) != novo.get(*c)).collect();
    if mudou.is_empty() {
        return Ok(false);
    }
    let sets = mudou.iter().map(|c| format!("{} = ?", q(c))).collect::<Vec<_>>().join(", ");
    let cond = chave.iter().map(|c| format!("{} = ?", q(c))).collect::<Vec<_>>().join(" AND ");
    let vals = mudou.iter().map(|c| para_sql(&novo[*c])).chain(chave.iter().map(|c| para_sql(&antigo[*c])));
    cn.execute(&format!("UPDATE {} SET {sets} WHERE {cond}", q(tabela)), params_from_iter(vals)).map_err(|e| e.to_string())?;
    Ok(true)
}

/// Grava uma linha em `logs` (ids de `logs_acoes`).
pub fn log(cn: &Connection, usuario_id: Option<i64>, acao_id: i64, obs: &str, quando: NaiveDateTime) -> Result<(), String> {
    cn.execute(
        "INSERT INTO logs (usuario_id, acao_id, obs, data_hora) VALUES (?1, ?2, ?3, ?4)",
        rusqlite::params![usuario_id, acao_id, obs, iso_hora(quando)],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Períodos arquivados (início, fim), para pular dias travados.
pub fn periodos_arquivados(cn: &Connection) -> Result<Vec<(NaiveDate, NaiveDate)>, String> {
    let mut st = cn.prepare("SELECT data_inicio, data_fim FROM arq_calculos_periodos").map_err(|e| e.to_string())?;
    let v = st
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    v.iter().map(|(a, b)| Ok((data(a)?, data(b)?))).collect()
}

pub fn arquivado(periodos: &[(NaiveDate, NaiveDate)], d: NaiveDate) -> bool {
    periodos.iter().any(|(a, b)| *a <= d && d <= *b)
}

/// Texto "HH:MM" de horário (00–23 / 00–59)?
pub fn eh_hora(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 5 && b[2] == b':' && b.iter().enumerate().all(|(i, c)| i == 2 || c.is_ascii_digit())
        && s[..2].parse::<u32>().is_ok_and(|h| h < 24) && s[3..].parse::<u32>().is_ok_and(|m| m < 60)
}

/// "[+-]H:MM" (horas ilimitadas) → minutos; aceita também decimal com vírgula ("1,50" = 90).
pub fn minutos(s: &str) -> Option<i64> {
    let s = s.trim();
    if s.is_empty() {
        return None;
    }
    let (neg, r) = match s.strip_prefix('-') {
        Some(r) => (true, r),
        None => (false, s.strip_prefix('+').unwrap_or(s)),
    };
    let v = if let Some((h, m)) = r.split_once(':') {
        let m: i64 = m.parse().ok()?;
        if m >= 60 {
            return None;
        }
        h.parse::<i64>().ok()? * 60 + m
    } else {
        (r.replace(',', ".").parse::<f64>().ok()? * 60.0).round() as i64
    };
    Some(if neg { -v } else { v })
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn datas_nos_tres_formatos() {
        let d = NaiveDate::from_ymd_opt(2026, 3, 5).unwrap();
        assert_eq!(data("2026-03-05").unwrap(), d);
        assert_eq!(data("2026-03-05T00:00:00").unwrap(), d);
        assert_eq!(data("05/03/2026").unwrap(), d);
        assert!(data("31/02/2026").is_err());
        assert_eq!(iso(d), "2026-03-05T00:00:00");
    }

    #[test]
    fn horas_e_minutos() {
        assert!(eh_hora("08:00") && eh_hora("23:59"));
        assert!(!eh_hora("24:00") && !eh_hora("Férias") && !eh_hora("8:00"));
        assert_eq!(minutos("-12:30"), Some(-750));
        assert_eq!(minutos("150:05"), Some(9005));
        assert_eq!(minutos("1,50"), Some(90));
        assert_eq!(minutos(""), None);
        assert_eq!(minutos("01:75"), None);
    }

    #[test]
    fn periodo_arquivado_contem_data() {
        let p = vec![(data("2026-01-01").unwrap(), data("2026-01-31").unwrap())];
        assert!(arquivado(&p, data("2026-01-31").unwrap()));
        assert!(!arquivado(&p, data("2026-02-01").unwrap()));
    }
}
