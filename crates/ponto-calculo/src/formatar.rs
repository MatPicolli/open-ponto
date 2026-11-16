//! Saída no formato da tela Cálculos: colunas, textos das células e linha de totais.

use crate::dia::ResultadoDia;
use chrono::{Datelike, NaiveDate};

/// As 58 colunas da grade, na ordem do sistema antigo: (nome, invisível).
pub const COLUNAS: [(&str, bool); 58] = [
    ("Data", false),
    ("Ent. 1", false),
    ("Saí. 1", false),
    ("Ent. 2", false),
    ("Saí. 2", false),
    ("Ent. 3", false),
    ("Saí. 3", false),
    ("Ent. 4", true),
    ("Saí. 4", true),
    ("Ent. 5", true),
    ("Saí. 5", true),
    ("Normais", false),
    ("Faltas", false),
    ("Extras", false),
    ("Ex0%", true),
    ("Ex0%", true),
    ("Ex0%", true),
    ("Ex0%", true),
    ("ExLim", true),
    ("DSR", false),
    ("DSR.Ex", true),
    ("DSR.Deb", false),
    ("Not.", false),
    ("NotRed", true),
    ("ExNot", false),
    ("ExNRed", true),
    ("Ajuste", false),
    ("Abono2", false),
    ("Abono3", false),
    ("Abono4", false),
    ("Aj.Ext.", true),
    ("Interm.", true),
    ("Sai.Ant", true),
    ("Adian.", false),
    ("Atras.", false),
    ("Carga", false),
    ("JustPa.", false),
    ("T+/-", false),
    ("Refeição", false),
    ("BSaldo", true),
    ("BTotal", true),
    ("BCred.", true),
    ("BDeb.", true),
    ("BAjus.", true),
    ("JustFaltaEsp", true),
    ("Not.Tot.", false),
    ("JustDescDSR", true),
    ("HorasJust", true),
    ("CargaMem", true),
    ("DescProv", true),
    ("AjReal", true),
    ("Comp", true),
    ("ExGeral", true),
    ("BatRest", true),
    ("ColExtraInt", true),
    ("BCredSemMu", true),
    ("NotIntervalo", true),
    ("IntervaloDuracao", true),
];

// Índices das colunas usadas.
const NORMAIS: usize = 11;
const FALTAS: usize = 12;
const EXTRAS: usize = 13;
const DSR: usize = 19;
const DSR_DEB: usize = 21;
const NOT: usize = 22;
const EX_NOT: usize = 24;
const AJUSTE: usize = 26;
const SAI_ANT: usize = 32;
const ADIAN: usize = 33;
const ATRAS: usize = 34;
const CARGA: usize = 35;
const T_MAIS_MENOS: usize = 37;
const REFEICAO: usize = 38;
const BSALDO: usize = 39;
const JUST_FALTA_ESP: usize = 44;
const NOT_TOT: usize = 45;
const CARGA_MEM: usize = 48;
const COMP: usize = 51;
const EX_GERAL: usize = 52;
const BAT_REST: usize = 53;
const COL_EXTRA_INT: usize = 54;
const INTERVALO: usize = 57;

/// Duração em "hh:mm" (horas com 2 dígitos no mínimo, sem limite; negativo com "-").
pub fn hhmm(m: i32) -> String {
    let s = if m < 0 { "-" } else { "" };
    format!("{s}{:02}:{:02}", m.abs() / 60, m.abs() % 60)
}

/// Célula de dia: zero fica vazia.
fn cel(m: i32) -> Option<String> {
    (m != 0).then(|| hhmm(m))
}

/// "dd/mm/aa - ddd" ("feri" em feriado).
pub fn rotulo_data(d: NaiveDate, feriado: bool) -> String {
    const DIAS: [&str; 7] = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];
    let dia = if feriado { "feri" } else { DIAS[d.weekday().num_days_from_monday() as usize] };
    format!("{} - {dia}", d.format("%d/%m/%y"))
}

/// Linha de um dia do período.
pub fn linha(d: NaiveDate, r: &ResultadoDia, dsr: i32, dsr_deb: i32) -> Vec<Option<String>> {
    let mut v: Vec<Option<String>> = vec![None; COLUNAS.len()];
    v[0] = Some(rotulo_data(d, r.feriado));
    v[DSR] = cel(dsr);
    v[DSR_DEB] = cel(dsr_deb);
    v[1..11].clone_from_slice(&r.celulas);
    // Tempo +/- aparece como texto do horário/linha, até sem batidas e fora do vínculo (oráculo: "+00:00").
    v[T_MAIS_MENOS] = r.acrescimo.clone();
    if r.fora_vinculo {
        return v;
    }
    let c = &r.calc;
    v[NORMAIS] = cel(c.normais);
    v[FALTAS] = cel(c.faltas);
    v[EXTRAS] = cel(c.extras);
    v[NOT] = cel(c.noturno);
    v[EX_NOT] = cel(c.ex_noturno);
    v[NOT_TOT] = cel(c.noturno + c.ex_noturno);
    v[ADIAN] = cel(c.extras_batida);
    v[ATRAS] = cel(c.atrasos);
    v[CARGA] = cel(c.carga);
    // "Faltou" (justificativa que lança falta) aparece negativo em Ajuste e JustFaltaEsp (oráculo).
    v[AJUSTE] = cel(-c.just_falta);
    v[JUST_FALTA_ESP] = cel(-c.just_falta);
    v[SAI_ANT] = cel(c.saida_antecipada);
    v[REFEICAO] = r.refeicao.then(|| "X".into());
    v[CARGA_MEM] = cel(c.carga_prevista);
    v[COMP] = r.compensado_linha.then(|| "X".into());
    v[EX_GERAL] = cel(c.extras);
    v[BAT_REST] = r.bat_rest.map(|n| n.to_string());
    v[COL_EXTRA_INT] = (!c.col_extra_int.is_empty()).then(|| c.col_extra_int.clone());
    v[INTERVALO] = r.intervalo.and_then(cel);
    v
}

/// Linha de um dia fora do período (antes do início; só para o DSR): tudo vazio.
pub fn linha_fora(d: NaiveDate) -> Vec<Option<String>> {
    let mut v = vec![Some(String::new()); COLUNAS.len()];
    v[0] = Some(rotulo_data(d, false));
    v
}

fn minutos(t: &str) -> Option<i32> {
    let (neg, t) = t.strip_prefix('-').map_or((false, t), |r| (true, r));
    let (h, m) = t.split_once(':')?;
    let v = h.parse::<i32>().ok()? * 60 + m.parse::<i32>().ok()?;
    Some(if neg { -v } else { v })
}

/// Linha de totais: soma das colunas de tempo; contagens (BatRest, ColExtraInt) somam como número "n,00".
pub fn totais(linhas: &[Vec<Option<String>>], refeicoes: usize) -> Vec<Option<String>> {
    (0..COLUNAS.len())
        .map(|i| match i {
            0..=10 | BSALDO => None,
            REFEICAO => Some(refeicoes.to_string()),
            BAT_REST | COL_EXTRA_INT => {
                let vals: Vec<i64> = linhas.iter().filter_map(|l| l[i].as_deref()?.parse().ok()).collect();
                Some(if vals.is_empty() { hhmm(0) } else { format!("{},00", vals.iter().sum::<i64>()) })
            }
            _ => Some(hhmm(linhas.iter().filter_map(|l| minutos(l[i].as_deref()?)).sum())),
        })
        .collect()
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn formato_horas() {
        assert_eq!(hhmm(0), "00:00");
        assert_eq!(hhmm(440), "07:20");
        assert_eq!(hhmm(11280), "188:00");
        assert_eq!(hhmm(-90), "-01:30");
        assert_eq!(hhmm(-30), "-00:30");
        assert_eq!(cel(0), None);
    }

    #[test]
    fn rotulo() {
        let d = NaiveDate::from_ymd_opt(2026, 10, 3).unwrap();
        assert_eq!(rotulo_data(d, false), "03/10/26 - sáb");
        assert_eq!(rotulo_data(d, true), "03/10/26 - feri");
    }

    #[test]
    fn totais_contagem_e_horas() {
        let mut a = vec![None; 58];
        a[NORMAIS] = Some("08:00".into());
        a[BAT_REST] = Some("2".into());
        a[COL_EXTRA_INT] = Some("23".into());
        let mut b = vec![None; 58];
        b[NORMAIS] = Some("100:30".into());
        b[BAT_REST] = Some("0".into());
        b[COL_EXTRA_INT] = Some("3".into());
        let t = totais(&[a, b], 0);
        assert_eq!(t[NORMAIS].as_deref(), Some("108:30"));
        assert_eq!(t[FALTAS].as_deref(), Some("00:00"));
        assert_eq!(t[BAT_REST].as_deref(), Some("2,00"));
        assert_eq!(t[COL_EXTRA_INT].as_deref(), Some("26,00"));
        assert_eq!(t[COMP].as_deref(), Some("00:00"));
        assert_eq!(t[REFEICAO].as_deref(), Some("0"));
        assert_eq!(t[0], None);
        let t = totais(&[vec![None; 58]], 0);
        assert_eq!(t[BAT_REST].as_deref(), Some("00:00"));
    }
}
