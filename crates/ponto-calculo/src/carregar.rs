//! Leitura do banco: tudo o que o cálculo de um funcionário num período precisa, numa passada.

use chrono::NaiveDate;
use rusqlite::{types::Value, Connection, Row};
use std::collections::{HashMap, HashSet};

pub struct Funcionario {
    pub horario_num: Option<i64>,
    pub admissao: Option<NaiveDate>,
    pub demissao: Option<NaiveDate>,
}

/// Uma linha de `horarios` (um horário num dia da semana). Horas em minutos do relógio.
#[derive(Clone, Default)]
pub struct HorarioDia {
    pub previsto: [Option<i32>; 10],
    pub t_extra: i32,
    pub t_falta: i32,
    pub extra: bool,
    pub folga: bool,
    pub compensado: bool,
    pub neutro: bool,
    pub considerar_feriados: bool,
    pub minimo_extras: i32,
    pub minimo_faltas: i32,
    pub somar_adiantado: bool,
    pub descontar_atrasado: bool,
    pub ex_superior_limite: bool,
    pub ft_superior_limite: bool,
    pub fixar_tol: bool,
    pub descontar_t_extra: bool,
    pub descontar_t_falta: bool,
    /// Tempo +/- do dia (`horarios.Acrescimo`, texto `±HH:MM`).
    pub acrescimo: Option<String>,
}

/// Uma linha de `batidas` (funcionário × dia).
#[derive(Clone, Default)]
pub struct LinhaBatidas {
    pub celulas: [Option<String>; 10],
    /// Batida incluída à mão (sem equipamento) ou alterada (difere do valor original `bac_*`): exibida com `*`.
    pub manual: [bool; 10],
    pub mem: [Option<i32>; 10],
    pub horario_num: Option<i64>,
    pub compensado: bool,
    pub neutro: bool,
    pub folga: bool,
    pub reserva_refeicao: bool,
    pub t_extra: Option<i32>,
    pub t_falta: Option<i32>,
    pub acrescimo: Option<String>,
}

pub struct Descanso {
    pub tipo: i64,
    pub limite_faltas: i32,
    pub valor_dsr: i32,
    /// "Incluir horas no cálculo do DSR" (spec 02 §4.6; comportamento do oráculo em `periodo::DsrHoras`).
    pub incluir_extras: bool,
}

pub struct Dados {
    pub func: Funcionario,
    pub horarios: HashMap<(i64, u32), HorarioDia>,
    pub descansos: HashMap<i64, Descanso>,
    /// nome da justificativa → lança falta?
    pub justificativas: HashMap<String, bool>,
    pub feriados: HashSet<NaiveDate>,
    pub batidas: HashMap<NaiveDate, LinhaBatidas>,
}

pub const COLS_BATIDA: [&str; 10] = [
    "entrada1", "saida1", "entrada2", "saida2", "entrada3", "saida3", "entrada4", "saida4", "entrada5", "saida5",
];

fn valor(r: &Row, c: &str) -> Value {
    r.get::<_, Value>(c).unwrap_or(Value::Null)
}

fn int(r: &Row, c: &str) -> Option<i64> {
    match valor(r, c) {
        Value::Integer(i) => Some(i),
        Value::Real(f) => Some(f as i64),
        Value::Text(t) => t.trim().parse().ok(),
        _ => None,
    }
}

fn flag(r: &Row, c: &str) -> bool {
    match valor(r, c) {
        Value::Text(t) => t.eq_ignore_ascii_case("true") || t.trim() == "1",
        _ => int(r, c).unwrap_or(0) != 0,
    }
}

fn texto(r: &Row, c: &str) -> Option<String> {
    match valor(r, c) {
        Value::Text(t) if !t.trim().is_empty() => Some(t.trim().to_string()),
        Value::Integer(i) => Some(i.to_string()),
        _ => None,
    }
}

/// "AAAA-MM-DD" ou "AAAA-MM-DDTHH:MM:SS" → data.
pub fn data(s: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(s.get(..10)?, "%Y-%m-%d").ok()
}

fn data_col(r: &Row, c: &str) -> Option<NaiveDate> {
    texto(r, c).and_then(|s| data(&s))
}

/// Hora de relógio "HH:MM" (0–23, 0–59) → minutos; qualquer outro texto → None.
pub fn hora(s: &str) -> Option<i32> {
    let (h, m) = s.trim().split_once(':')?;
    let (h, m): (i32, i32) = (h.parse().ok()?, m.parse().ok()?);
    ((0..24).contains(&h) && (0..60).contains(&m)).then_some(h * 60 + m)
}

/// Duração: "HH:MM" (horas com 1–3 dígitos, sinal opcional) ou número puro = minutos.
pub fn duracao(s: &str) -> Option<i32> {
    let s = s.trim();
    let (neg, s) = match s.strip_prefix('-') {
        Some(r) => (true, r),
        None => (false, s.strip_prefix('+').unwrap_or(s)),
    };
    let m = match s.split_once(':') {
        Some((h, m)) => h.parse::<i32>().ok()? * 60 + m.parse::<i32>().ok()?,
        None => s.parse().ok()?,
    };
    Some(if neg { -m } else { m })
}

fn horas10(r: &Row, prefixo: &str) -> [Option<i32>; 10] {
    std::array::from_fn(|i| texto(r, &format!("{prefixo}{}", COLS_BATIDA[i])).and_then(|t| hora(&t)))
}

fn erro(e: rusqlite::Error) -> String {
    format!("cálculo: erro lendo o banco: {e}")
}

fn ler_horario(r: &Row) -> HorarioDia {
    HorarioDia {
        previsto: horas10(r, ""),
        t_extra: texto(r, "t_extra").and_then(|t| duracao(&t)).unwrap_or(0),
        t_falta: texto(r, "t_falta").and_then(|t| duracao(&t)).unwrap_or(0),
        extra: flag(r, "extra"),
        folga: flag(r, "folga"),
        compensado: flag(r, "compensado"),
        neutro: flag(r, "neutro"),
        considerar_feriados: flag(r, "considerar_feriados"),
        minimo_extras: int(r, "minimo_extras").unwrap_or(0) as i32,
        minimo_faltas: int(r, "minimo_faltas").unwrap_or(0) as i32,
        somar_adiantado: flag(r, "somar_adiantado"),
        descontar_atrasado: flag(r, "descontar_atrasado"),
        ex_superior_limite: flag(r, "ex_superior_limite"),
        ft_superior_limite: flag(r, "ft_superior_limite"),
        fixar_tol: flag(r, "fixar_tol_extras_faltas"),
        descontar_t_extra: flag(r, "descontar_t_extra"),
        descontar_t_falta: flag(r, "descontar_t_falta"),
        acrescimo: texto(r, "Acrescimo"),
    }
}

fn ler_batidas(r: &Row) -> LinhaBatidas {
    let celulas: [Option<String>; 10] = std::array::from_fn(|i| texto(r, COLS_BATIDA[i]));
    LinhaBatidas {
        manual: std::array::from_fn(|i| {
            let original = texto(r, &format!("bac_{}", COLS_BATIDA[i]));
            int(r, &format!("equip_{}", COLS_BATIDA[i])).is_none() || original.is_some_and(|o| Some(o) != celulas[i])
        }),
        celulas,
        mem: horas10(r, "mem_"),
        horario_num: int(r, "horario_num").filter(|&h| h != 0),
        compensado: flag(r, "compensado"),
        neutro: flag(r, "neutro"),
        folga: flag(r, "folga"),
        reserva_refeicao: flag(r, "reserva_refeicao"),
        t_extra: int(r, "t_extra").map(|v| v as i32),
        t_falta: int(r, "t_falta").map(|v| v as i32),
        acrescimo: texto(r, "acrescimo"),
    }
}

/// Carrega o funcionário e as tabelas de apoio; batidas só de `ini..=fim`.
pub fn carregar(cn: &Connection, func_id: i64, ini: NaiveDate, fim: NaiveDate) -> Result<Dados, String> {
    let func = cn
        .query_row("SELECT * FROM funcionarios WHERE id = ?1", [func_id], |r| {
            Ok(Funcionario {
                horario_num: int(r, "horario_num"),
                admissao: data_col(r, "admissao"),
                demissao: data_col(r, "demissao"),
            })
        })
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => format!("funcionário {func_id} não encontrado"),
            e => erro(e),
        })?;

    let mut horarios = HashMap::new();
    let mut st = cn.prepare("SELECT * FROM horarios").map_err(erro)?;
    let mut rows = st.query([]).map_err(erro)?;
    while let Some(r) = rows.next().map_err(erro)? {
        if let (Some(n), Some(d)) = (int(r, "numero"), int(r, "dia_semana")) {
            horarios.insert((n, d as u32), ler_horario(r));
        }
    }

    let mut descansos = HashMap::new();
    let mut st = cn.prepare("SELECT * FROM descansos").map_err(erro)?;
    let mut rows = st.query([]).map_err(erro)?;
    while let Some(r) = rows.next().map_err(erro)? {
        if let Some(h) = int(r, "horario_num") {
            let limite = texto(r, "limite_faltas").and_then(|t| duracao(&t)).unwrap_or(0);
            let valor = int(r, "valor_dsr").unwrap_or(0) as i32;
            let incluir_extras = int(r, "incluir_extras").unwrap_or(0) != 0;
            descansos.insert(h, Descanso { tipo: int(r, "tipo").unwrap_or(0), limite_faltas: limite, valor_dsr: valor, incluir_extras });
        }
    }

    let mut justificativas = HashMap::new();
    let mut st = cn.prepare("SELECT * FROM justificativas").map_err(erro)?;
    let mut rows = st.query([]).map_err(erro)?;
    while let Some(r) = rows.next().map_err(erro)? {
        if let Some(n) = texto(r, "nome") {
            justificativas.insert(n, flag(r, "lancar_falta"));
        }
    }

    // shortcut: feriados valem para todos (vínculos por empresa/departamento/cidade ignorados; a empresa não usa).
    let mut feriados = HashSet::new();
    let mut st = cn.prepare("SELECT data FROM feriados").map_err(erro)?;
    let mut rows = st.query([]).map_err(erro)?;
    while let Some(r) = rows.next().map_err(erro)? {
        if let Some(d) = data_col(r, "data") {
            feriados.insert(d);
        }
    }

    let mut batidas = HashMap::new();
    let ate = (fim + chrono::Days::new(1)).format("%Y-%m-%d").to_string();
    let mut st = cn
        .prepare("SELECT * FROM batidas WHERE funcionario_id = ?1 AND data >= ?2 AND data < ?3")
        .map_err(erro)?;
    let mut rows = st.query(rusqlite::params![func_id, ini.format("%Y-%m-%d").to_string(), ate]).map_err(erro)?;
    while let Some(r) = rows.next().map_err(erro)? {
        if let Some(d) = data_col(r, "data") {
            batidas.insert(d, ler_batidas(r));
        }
    }

    Ok(Dados { func, horarios, descansos, justificativas, feriados, batidas })
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn hora_valida_e_invalida() {
        assert_eq!(hora("08:05"), Some(485));
        assert_eq!(hora("23:59"), Some(1439));
        assert_eq!(hora("24:00"), None);
        assert_eq!(hora("Faltou"), None);
    }

    #[test]
    fn duracao_texto_e_minutos() {
        assert_eq!(duracao("10"), Some(10));
        assert_eq!(duracao("06:00"), Some(360));
        assert_eq!(duracao("-01:30"), Some(-90));
        assert_eq!(duracao("+00:30"), Some(30));
        assert_eq!(duracao("188:00"), Some(11280));
    }

    #[test]
    fn data_com_e_sem_hora() {
        let d = NaiveDate::from_ymd_opt(2026, 10, 1);
        assert_eq!(data("2026-10-01T00:00:00"), d);
        assert_eq!(data("2026-10-01"), d);
    }
}
