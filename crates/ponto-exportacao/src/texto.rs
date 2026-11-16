//! Convenções comuns aos arquivos texto (spec 07 §1): máscaras, datas, horas,
//! documentos e gravação em Windows-1252 com CRLF.

use chrono::{Datelike, NaiveDate};
use std::path::Path;

/// Largura de uma configuração de máscara (nº de caracteres).
pub fn largura(cfg: &str) -> usize {
    cfg.chars().count()
}

/// Máscara de texto/número (§1.2): 1º caractere `e` esquerda, `d` direita com espaços,
/// `0` direita com zeros (sem truncar), `s` sem formatação; outros = `e`.
pub fn mascara(valor: &str, cfg: &str) -> String {
    let l = largura(cfg);
    let trunc = |v: &str| v.chars().take(l).collect::<String>();
    match cfg.chars().next() {
        None | Some('s') | Some('S') => valor.to_string(),
        Some('0') => match valor.strip_prefix('-') {
            Some(abs) => format!("-{abs:0>l$}"),
            None => format!("{valor:0>l$}"),
        },
        Some('d') | Some('D') => format!("{:>l$}", trunc(valor)),
        _ => format!("{:<l$}", trunc(valor)),
    }
}

/// Máscara de data (§1.3): `yyyy`, `yy`, `dd`, `mm` (= mês), sem diferenciar maiúsculas.
pub fn mascara_data(d: NaiveDate, fmt: &str) -> String {
    let cs: Vec<char> = fmt.chars().collect();
    let low: Vec<char> = fmt.to_lowercase().chars().collect();
    let tem = |i: usize, t: &str| low.len() == cs.len() && low[i..].iter().take(t.len()).copied().eq(t.chars());
    let mut s = String::new();
    let mut i = 0;
    while i < cs.len() {
        if tem(i, "yyyy") {
            s += &format!("{:04}", d.year());
            i += 4;
        } else if tem(i, "yy") {
            s += &format!("{:02}", d.year() % 100);
            i += 2;
        } else if tem(i, "dd") {
            s += &format!("{:02}", d.day());
            i += 2;
        } else if tem(i, "mm") {
            s += &format!("{:02}", d.month());
            i += 2;
        } else {
            s.push(cs[i]);
            i += 1;
        }
    }
    s
}

/// Máscara de hora (§1.4): `hh` hora, `mm` minuto; `min` = minutos desde 00:00.
pub fn mascara_hora(min: i64, fmt: &str) -> String {
    let (h, m) = (min / 60, min % 60);
    let cs: Vec<char> = fmt.chars().collect();
    let mut s = String::new();
    let mut i = 0;
    while i < cs.len() {
        let par: String = cs[i..].iter().take(2).collect::<String>().to_lowercase();
        if par == "hh" {
            s += &format!("{h:02}");
            i += 2;
        } else if par == "mm" {
            s += &format!("{m:02}");
            i += 2;
        } else {
            s.push(cs[i]);
            i += 1;
        }
    }
    s
}

pub fn somente_digitos(s: &str) -> String {
    s.chars().filter(|c| c.is_ascii_digit()).collect()
}

/// PIS para arquivos fiscais (§1.6): 12 dígitos (os 12 últimos), ou None se vazio.
pub fn pis12(s: &str) -> Option<String> {
    let d = somente_digitos(s);
    if d.is_empty() {
        return None;
    }
    let d = &d[d.len().saturating_sub(12)..];
    Some(format!("{d:0>12}"))
}

/// Dígito verificador do PIS/PASEP (11 dígitos).
pub fn pis_valido(s: &str) -> bool {
    let d: Vec<u32> = s.chars().filter_map(|c| c.to_digit(10)).collect();
    if d.len() != 11 || s.chars().count() != 11 || d.iter().all(|&x| x == 0) {
        return false;
    }
    let soma: u32 = d[..10].iter().zip([3, 2, 9, 8, 7, 6, 5, 4, 3, 2]).map(|(a, b)| a * b).sum();
    let dv = 11 - soma % 11;
    d[10] == if dv >= 10 { 0 } else { dv }
}

/// "HH:MM" (com sinal opcional e `*` de marcação manual no fim) → minutos.
pub fn minutos(s: &str) -> Option<i64> {
    let s = s.trim().trim_end_matches('*');
    let (neg, s) = match s.chars().next()? {
        '-' => (true, &s[1..]),
        '+' => (false, &s[1..]),
        _ => (false, s),
    };
    let (h, m) = s.split_once(':')?;
    if h.is_empty() || m.len() != 2 || !h.chars().chain(m.chars()).all(|c| c.is_ascii_digit()) {
        return None;
    }
    let v = h.parse::<i64>().ok()? * 60 + m.parse::<i64>().ok()?;
    Some(if neg { -v } else { v })
}

/// Data ISO do banco ("AAAA-MM-DD" ou "AAAA-MM-DDTHH:MM:SS").
pub fn data(s: &str) -> Result<NaiveDate, String> {
    let t = s.get(..10).unwrap_or(s);
    NaiveDate::parse_from_str(t, "%Y-%m-%d").map_err(|_| format!("data inválida: {s}"))
}

pub fn iso(d: NaiveDate) -> String {
    d.format("%Y-%m-%d").to_string()
}

/// Caracteres 0x80–0x9F do Windows-1252 (None = byte não definido).
const CP1252_80: [Option<char>; 32] = [
    Some('€'), None, Some('‚'), Some('ƒ'), Some('„'), Some('…'), Some('†'), Some('‡'),
    Some('ˆ'), Some('‰'), Some('Š'), Some('‹'), Some('Œ'), None, Some('Ž'), None,
    None, Some('‘'), Some('’'), Some('“'), Some('”'), Some('•'), Some('–'), Some('—'),
    Some('˜'), Some('™'), Some('š'), Some('›'), Some('œ'), None, Some('ž'), Some('Ÿ'),
];

/// Texto → bytes Windows-1252; caractere não representável vira `?`.
pub fn cp1252(s: &str) -> Vec<u8> {
    s.chars()
        .map(|c| match c as u32 {
            0..=0x7F | 0xA0..=0xFF => c as u8,
            _ => CP1252_80.iter().position(|&x| x == Some(c)).map_or(b'?', |i| 0x80 + i as u8),
        })
        .collect()
}

/// Bytes de um arquivo de entrada → texto (UTF-8 com BOM, senão Windows-1252).
pub fn decodificar(b: &[u8]) -> String {
    if let Some(r) = b.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        return String::from_utf8_lossy(r).into_owned();
    }
    b.iter()
        .map(|&x| match x {
            0x80..=0x9F => CP1252_80[(x - 0x80) as usize].unwrap_or('\u{FFFD}'),
            _ => x as char,
        })
        .collect()
}

/// Grava as linhas (cada uma terminada em CRLF) em Windows-1252, sobrescrevendo.
pub fn gravar(caminho: &str, linhas: &[String]) -> Result<String, String> {
    let p = Path::new(caminho);
    if let Some(pasta) = p.parent().filter(|x| !x.as_os_str().is_empty()) {
        if !pasta.is_dir() {
            return Err(format!("Caminho {} não encontrado", pasta.display()));
        }
    }
    let mut buf = Vec::new();
    for l in linhas {
        buf.extend(cp1252(l));
        buf.extend(b"\r\n");
    }
    std::fs::write(p, buf).map_err(|e| format!("Não foi possível gravar {caminho}: {e}"))?;
    Ok(caminho.to_string())
}

/// Data/hora atual "AAAA-MM-DDTHH:MM:SS".
/// shortcut: usa UTC (chrono sem o recurso "clock"); a interface deve mandar `agora`/`gerado_em` com a hora local.
pub fn agora_utc() -> String {
    let s = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64);
    chrono::DateTime::from_timestamp(s, 0).map_or_else(String::new, |d| d.naive_utc().format("%Y-%m-%dT%H:%M:%S").to_string())
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn mascaras_de_texto() {
        assert_eq!(mascara("123", "e00"), "123");
        assert_eq!(mascara("12", "eee"), "12 ");
        assert_eq!(mascara("12", "d00"), " 12");
        assert_eq!(mascara("1234", "000"), "1234");
        assert_eq!(mascara("1234", "eee"), "123");
        assert_eq!(mascara("-5", "000"), "-005");
        assert_eq!(mascara("x", "s"), "x");
        assert_eq!(mascara("123", "aaaaa"), "123  ");
        assert_eq!(mascara("", "000"), "000");
    }

    #[test]
    fn mascaras_de_data_e_hora() {
        let d = NaiveDate::from_ymd_opt(2026, 3, 5).unwrap();
        assert_eq!(mascara_data(d, "ddmmyy"), "050326");
        assert_eq!(mascara_data(d, "dd/MM/yyyy"), "05/03/2026");
        assert_eq!(mascara_data(d, "mm"), "03");
        assert_eq!(mascara_data(d, "yyyyMMdd"), "20260305");
        assert_eq!(mascara_hora(485, "hh:mm"), "08:05");
        assert_eq!(mascara_hora(485, "hhmm"), "0805");
    }

    #[test]
    fn documentos_e_horas() {
        assert_eq!(pis12("123.45678.90-0").as_deref(), Some("012345678900"));
        assert_eq!(pis12("00123456789012").as_deref(), Some("123456789012"));
        assert_eq!(pis12(""), None);
        assert!(pis_valido("12056412545"));
        assert!(!pis_valido("12056412548"));
        assert_eq!(minutos("176:30"), Some(10590));
        assert_eq!(minutos("-01:30"), Some(-90));
        assert_eq!(minutos("08:00*"), Some(480));
        assert_eq!(minutos("Férias"), None);
        assert_eq!(minutos("0,00"), None);
    }

    #[test]
    fn codificacao() {
        assert_eq!(cp1252("Fé€☺"), vec![b'F', 0xE9, 0x80, b'?']);
        assert_eq!(decodificar(&[b'F', 0xE9, 0x80]), "Fé€");
        assert_eq!(decodificar(&[0xEF, 0xBB, 0xBF, b'F', 0xC3, 0xA9]), "Fé");
    }
}
