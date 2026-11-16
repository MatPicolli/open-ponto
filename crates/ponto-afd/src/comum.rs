//! Utilidades compartilhadas: datas/horas, configs, linha `batidas` do dia e memória do horário.

use chrono::{Datelike, NaiveDate};
use ponto_core::db;
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Map, Value};

pub type R<T> = Result<T, String>;
pub type Linha = Map<String, Value>;

/// Posições de batida na ordem do cartão ponto.
pub const POSICOES: [&str; 10] =
    ["entrada1", "saida1", "entrada2", "saida2", "entrada3", "saida3", "entrada4", "saida4", "entrada5", "saida5"];

pub fn s<E: ToString>(e: E) -> String {
    e.to_string()
}

/// Data e hora local no formato do banco (`AAAA-MM-DDTHH:MM:SS`). O SQLite já sabe o fuso local.
pub fn agora(cn: &Connection) -> R<String> {
    cn.query_row("SELECT strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime')", [], |r| r.get(0)).map_err(s)
}

pub fn config(cn: &Connection, nome: &str) -> Option<String> {
    cn.query_row("SELECT valor FROM configs WHERE nome = ?1", [nome], |r| r.get::<_, Option<String>>(0))
        .optional()
        .ok()
        .flatten()
        .flatten()
}

pub fn config_bool(cn: &Connection, nome: &str) -> bool {
    config(cn, nome).is_some_and(|v| matches!(v.trim().to_lowercase().as_str(), "true" | "1" | "verdadeiro" | "sim"))
}

/// Quantas posições a importação pode ocupar: 6, ou 10 com "ponto 10 batidas".
pub fn n_posicoes(cn: &Connection) -> usize {
    if config_bool(cn, "Ponto10Batidas") {
        10
    } else {
        6
    }
}

/// Só dígitos, sem zeros à esquerda (forma de comparação de PIS/CPF).
pub fn doc_normalizado(v: &str) -> String {
    let d: String = v.chars().filter(|c| c.is_ascii_digit()).collect();
    d.trim_start_matches('0').to_string()
}

/// `AAAA-MM-DD` (ou o ISO completo do banco) → data.
pub fn ler_data(v: &str) -> R<NaiveDate> {
    let p = v.get(..10).unwrap_or(v);
    let n = |a: usize, b: usize| p.get(a..b).and_then(|x| x.parse::<u32>().ok());
    match (n(0, 4), n(5, 7), n(8, 10)) {
        (Some(a), Some(m), Some(d)) => NaiveDate::from_ymd_opt(a as i32, m, d),
        _ => None,
    }
    .ok_or_else(|| format!("data inválida: {v}"))
}

/// Data no formato gravado no banco.
pub fn data_db(d: NaiveDate) -> String {
    format!("{}T00:00:00", d.format("%Y-%m-%d"))
}

pub fn data_br(d: NaiveDate) -> String {
    d.format("%d/%m/%Y").to_string()
}

pub fn dia_semana(d: NaiveDate) -> u32 {
    d.weekday().number_from_monday()
}

/// `HH:MM` válido → minutos.
pub fn minutos(v: &str) -> Option<i32> {
    let b = v.as_bytes();
    if b.len() != 5 || b[2] != b':' {
        return None;
    }
    let h: i32 = v[..2].parse().ok()?;
    let m: i32 = v[3..].parse().ok()?;
    (v[..2].bytes().all(|c| c.is_ascii_digit()) && v[3..].bytes().all(|c| c.is_ascii_digit()) && h < 24 && m < 60)
        .then_some(h * 60 + m)
}

pub fn eh_hora(v: &str) -> bool {
    minutos(v).is_some()
}

/// Texto da coluna (NULL → "").
pub fn txt(l: &Linha, c: &str) -> String {
    match l.get(c) {
        Some(Value::String(v)) => v.clone(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

pub fn int(l: &Linha, c: &str) -> Option<i64> {
    match l.get(c) {
        Some(Value::Number(n)) => n.as_i64(),
        Some(Value::String(v)) => v.trim().parse().ok(),
        Some(Value::Bool(b)) => Some(*b as i64),
        _ => None,
    }
}

pub fn flag(l: &Linha, c: &str) -> bool {
    int(l, c).unwrap_or(0) != 0
}

pub fn filtro(pares: &[(&str, Value)]) -> db::Filtro {
    pares.iter().map(|(k, v)| (k.to_string(), v.clone())).collect()
}

pub fn linha_batidas(cn: &Connection, func: i64, dia: NaiveDate) -> R<Option<Linha>> {
    let f = filtro(&[("funcionario_id", func.into()), ("data", data_db(dia).into())]);
    Ok(db::listar(cn, "batidas", &f, None).map_err(s)?.into_iter().next())
}

/// Grava as colunas dadas na linha `batidas` (que precisa existir) e devolve a linha atualizada.
pub fn gravar_batidas(cn: &Connection, func: i64, dia: NaiveDate, mut colunas: Linha) -> R<Linha> {
    colunas.insert("funcionario_id".into(), func.into());
    colunas.insert("data".into(), data_db(dia).into());
    db::salvar(cn, "batidas", &colunas).map_err(s)
}

/// Linha de `horarios` (número, dia da semana).
pub fn horario_dia(cn: &Connection, numero: i64, dia: NaiveDate) -> R<Option<Linha>> {
    let f = filtro(&[("numero", numero.into()), ("dia_semana", (dia_semana(dia) as i64).into())]);
    Ok(db::listar(cn, "horarios", &f, None).map_err(s)?.into_iter().next())
}

/// Horário vigente do funcionário na data (spec 01 §3.3: histórico, depois o do cadastro).
/// shortcut: escalas (cíclica/mensal) não são consideradas (a empresa não usa); incluir quando houver.
pub fn horario_vigente(cn: &Connection, func: i64, dia: NaiveDate) -> R<Option<i64>> {
    let d = data_db(dia);
    let hist: Option<i64> = cn
        .query_row(
            "SELECT horario_numero FROM horarios_historicos WHERE funcionario_id = ?1 AND data_inicio <= ?2
               AND (data_fim IS NULL OR data_fim = '' OR substr(data_fim, 1, 10) >= substr(?2, 1, 10))
             ORDER BY data_inicio DESC, id DESC LIMIT 1",
            rusqlite::params![func, d],
            |r| r.get(0),
        )
        .optional()
        .map_err(s)?
        .flatten();
    if hist.is_some() {
        return Ok(hist);
    }
    let antes: Option<i64> = cn
        .query_row(
            "SELECT horario_numero FROM horarios_historicos WHERE funcionario_id = ?1 AND data_inicio > ?2
             ORDER BY data_inicio, id LIMIT 1",
            rusqlite::params![func, d],
            |r| r.get(0),
        )
        .optional()
        .map_err(s)?
        .flatten();
    if antes.is_some() {
        return Ok(antes);
    }
    cn.query_row("SELECT horario_num FROM funcionarios WHERE id = ?1", [func], |r| r.get(0))
        .optional()
        .map_err(s)
        .map(Option::flatten)
}

/// Memória do dia para uma linha nova (spec 01 §3.2 / spec 06 §1.11).
/// `folga` nunca é copiada; `compensado` só quando a linha nasce na importação.
pub fn memoria(cn: &Connection, func: i64, dia: NaiveDate, importacao: bool) -> R<Linha> {
    let mut m = Linha::new();
    let Some(hn) = horario_vigente(cn, func, dia)? else { return Ok(m) };
    m.insert("horario_num".into(), hn.into());
    let Some(h) = horario_dia(cn, hn, dia)? else { return Ok(m) };
    let sem_expediente = flag(&h, "extra") || flag(&h, "folga");
    for p in POSICOES {
        let v = txt(&h, p);
        if !sem_expediente && eh_hora(&v) {
            m.insert(format!("mem_{p}"), v.into());
        }
    }
    for (orig, dest) in [("t_extra", "t_extra"), ("t_falta", "t_falta")] {
        if let Some(v) = int(&h, orig) {
            m.insert(dest.into(), v.into());
        }
    }
    let acr = txt(&h, "Acrescimo");
    if !acr.is_empty() {
        m.insert("acrescimo".into(), acr.into());
    }
    for c in ["somar_t", "almoco_livre", "neutro"] {
        m.insert(c.into(), (flag(&h, c) as i64).into());
    }
    if importacao {
        m.insert("compensado".into(), (flag(&h, "compensado") as i64).into());
    }
    Ok(m)
}

/// Devolve a linha do dia, criando-a com a memória do horário se não existir.
pub fn garantir_linha(cn: &Connection, func: i64, dia: NaiveDate, importacao: bool) -> R<Linha> {
    match linha_batidas(cn, func, dia)? {
        Some(l) => Ok(l),
        None => {
            // `id` é NOT NULL mas não é a chave (herança do banco antigo): próximo número livre
            let id: i64 = cn.query_row("SELECT COALESCE(MAX(id), 0) + 1 FROM batidas", [], |r| r.get(0)).map_err(s)?;
            let mut m = memoria(cn, func, dia, importacao)?;
            m.insert("id".into(), id.into());
            gravar_batidas(cn, func, dia, m)
        }
    }
}

/// O dia pertence a um período de cálculos arquivado? (spec 06 §0.7: qualquer período que contenha a data,
/// como as telas mostram.)
pub fn periodo_arquivado(cn: &Connection, dia: NaiveDate) -> R<bool> {
    cn.query_row(
        "SELECT EXISTS(SELECT 1 FROM arq_calculos_periodos
           WHERE substr(data_inicio, 1, 10) <= ?1 AND substr(data_fim, 1, 10) >= ?1)",
        [dia.format("%Y-%m-%d").to_string()],
        |r| r.get(0),
    )
    .map_err(s)
}

/// Grava em `logs` (usuário NULL: login desligado).
pub fn registrar_log(cn: &Connection, acao: i64, obs: &str) -> R<()> {
    cn.execute(
        "INSERT INTO logs (usuario_id, acao_id, obs, data_hora) VALUES (NULL, ?1, ?2, ?3)",
        rusqlite::params![acao, obs, agora(cn)?],
    )
    .map_err(s)?;
    Ok(())
}

/// Lê arquivo texto: UTF-8 se válido; senão cp1252.
pub fn ler_texto(caminho: &std::path::Path) -> R<String> {
    let b = std::fs::read(caminho).map_err(|e| format!("Não foi possível ler {}: {e}", caminho.display()))?;
    Ok(String::from_utf8(b.clone()).unwrap_or_else(|_| b.iter().map(|&c| cp1252(c)).collect()))
}

/// Byte cp1252 → caractere (0x80-0x9F têm tabela própria; os 5 indefinidos ficam como controle).
fn cp1252(c: u8) -> char {
    const ALTOS: [u16; 32] = [
        0x20AC, 0x81, 0x201A, 0x0192, 0x201E, 0x2026, 0x2020, 0x2021, 0x02C6, 0x2030, 0x0160, 0x2039, 0x0152, 0x8D, 0x017D, 0x8F,
        0x90, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2013, 0x2014, 0x02DC, 0x2122, 0x0161, 0x203A, 0x0153, 0x9D, 0x017E, 0x0178,
    ];
    match c {
        0x80..=0x9F => char::from_u32(ALTOS[(c - 0x80) as usize] as u32).unwrap_or('?'),
        _ => c as char,
    }
}

/// Linhas aceitando CRLF, LF e CR (linhas vazias são mantidas para numerar corretamente).
pub fn linhas(texto: &str) -> Vec<&str> {
    let t = texto.strip_suffix("\r\n").or_else(|| texto.strip_suffix('\n')).unwrap_or(texto);
    if t.is_empty() {
        return vec![];
    }
    let mut v = Vec::new();
    let mut ini = 0;
    let b = t.as_bytes();
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'\r' || b[i] == b'\n' {
            v.push(&t[ini..i]);
            if b[i] == b'\r' && b.get(i + 1) == Some(&b'\n') {
                i += 1;
            }
            ini = i + 1;
        }
        i += 1;
    }
    v.push(&t[ini..]);
    v
}

/// Trecho 1-based de `tam` caracteres (linha curta → o que houver).
pub fn trecho(linha: &str, ini: usize, tam: usize) -> String {
    if ini == 0 {
        return String::new();
    }
    linha.chars().skip(ini - 1).take(tam).collect()
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn horas_e_documentos() {
        assert_eq!(minutos("08:05"), Some(485));
        assert_eq!(minutos("24:00"), None);
        assert_eq!(minutos("Faltou"), None);
        assert_eq!(doc_normalizado("012.34567.89-00"), "1234567890".to_string() + "0");
        assert_eq!(ler_data("2026-11-05T00:00:00").unwrap(), NaiveDate::from_ymd_opt(2026, 11, 5).unwrap());
        assert!(ler_data("2026-02-31").is_err());
    }

    #[test]
    fn quebra_de_linhas() {
        assert_eq!(linhas("a\r\nb\nc\rd\r\n"), vec!["a", "b", "c", "d"]);
        assert_eq!(linhas("a\n\nb"), vec!["a", "", "b"]);
        assert!(linhas("").is_empty());
        assert_eq!(trecho("abcdef", 2, 3), "bcd");
        assert_eq!(trecho("ab", 2, 3), "b");
    }
}
