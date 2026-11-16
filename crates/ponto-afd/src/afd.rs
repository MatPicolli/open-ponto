//! Leitura de AFD: Portaria 1510 (com ou sem CRC no fim da linha) e Portaria 671 (spec 04 §B1, §B2).

use crate::comum::{doc_normalizado, trecho, R};
use chrono::NaiveDate;
use serde::Serialize;

/// CRC-16/MODBUS (polinômio 0x8005 refletido, início 0xFFFF): o do REP da empresa.
pub fn crc16_modbus(dados: &[u8]) -> u16 {
    crc16_refletido(dados, 0xA001, 0xFFFF)
}

/// CRC-16/KERMIT (polinômio 0x1021 refletido, início 0): variante possível na Portaria 671.
pub fn crc16_kermit(dados: &[u8]) -> u16 {
    crc16_refletido(dados, 0x8408, 0x0000)
}

fn crc16_refletido(dados: &[u8], poli: u16, inicio: u16) -> u16 {
    let mut c = inicio;
    for &b in dados {
        c ^= b as u16;
        for _ in 0..8 {
            c = if c & 1 != 0 { (c >> 1) ^ poli } else { c >> 1 };
        }
    }
    c
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum VarianteCrc {
    Modbus,
    Kermit,
}

/// Uma marcação lida do arquivo.
#[derive(Debug, Clone, PartialEq)]
pub struct Marcacao {
    pub linha: usize,
    pub nsr: u64,
    pub data: NaiveDate,
    pub hora: String,
    /// PIS (1510) ou CPF (671), só dígitos e sem zeros à esquerda.
    pub doc: String,
    pub cpf: bool,
    /// (texto coberto pelo CRC, CRC informado) quando a linha traz CRC.
    pub crc: Option<(String, u16)>,
    pub portaria_671: bool,
}

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
pub struct Cabecalho {
    pub portaria: String,
    /// "CNPJ" ou "CPF"
    pub tipo_documento: String,
    pub documento: String,
    pub cei: String,
    pub razao_social: String,
    pub serial_rep: String,
    /// `AAAA-MM-DD`
    pub data_inicial: String,
    pub data_final: String,
}

#[derive(Debug, Default)]
pub struct Afd {
    pub cabecalho: Option<Cabecalho>,
    pub marcacoes: Vec<Marcacao>,
    /// (nº da linha, motivo)
    pub invalidas: Vec<(usize, String)>,
    pub outros: usize,
    pub maior_nsr: Option<u64>,
}

fn data_ddmmaaaa(v: &str) -> Option<NaiveDate> {
    if v.len() != 8 || !v.bytes().all(|c| c.is_ascii_digit()) {
        return None;
    }
    NaiveDate::from_ymd_opt(v[4..].parse().ok()?, v[2..4].parse().ok()?, v[..2].parse().ok()?)
}

fn data_iso(v: &str) -> Option<NaiveDate> {
    crate::comum::ler_data(v).ok().filter(|_| v.len() == 10 && &v[4..5] == "-" && &v[7..8] == "-")
}

fn hora_hhmm(v: &str) -> Option<String> {
    let h = format!("{}:{}", v.get(..2)?, v.get(2..4)?);
    crate::comum::eh_hora(&h).then_some(h)
}

fn eh_hex(v: &str) -> bool {
    v.len() == 4 && v.bytes().all(|c| c.is_ascii_hexdigit())
}

/// Classificação de uma linha (B1.4).
enum Classe {
    Marcacao(Marcacao),
    Cabecalho(Cabecalho),
    Outro(Option<u64>),
    Invalida(String),
    Vazia,
}

fn classificar(n: usize, bruta: &str) -> Classe {
    let l = bruta.trim_end_matches(['\0', ' ', '\t']);
    if l.is_empty() {
        return Classe::Vazia;
    }
    let tipo = l.chars().nth(9);
    if tipo == Some('1') && bruta.starts_with("000000000") {
        return cabecalho(bruta).map(Classe::Cabecalho).unwrap_or(Classe::Outro(None));
    }
    if !matches!(tipo, Some('3') | Some('7')) {
        let nsr = l.get(..9).and_then(|v| v.parse::<u64>().ok()).filter(|_| !l.starts_with("999999999"));
        return Classe::Outro(nsr);
    }
    if !l.is_ascii() {
        return Classe::Invalida("Caracteres inválidos".into());
    }
    let len = l.len();
    let (data, hora, doc, cpf, crc, p671) = match (tipo, len) {
        (Some('3'), 34) => (data_ddmmaaaa(&l[10..18]), hora_hhmm(&l[18..22]), &l[22..34], false, None, false),
        (Some('3'), 38) if eh_hex(&l[34..]) => {
            let crc = u16::from_str_radix(&l[34..], 16).ok().map(|c| (l[..34].to_string(), c));
            (data_ddmmaaaa(&l[10..18]), hora_hhmm(&l[18..22]), &l[22..34], false, crc, false)
        }
        (Some('3'), 50) if &l[14..15] == "-" && &l[20..21] == "T" && eh_hex(&l[46..]) => {
            let crc = u16::from_str_radix(&l[46..], 16).ok().map(|c| (l[..46].to_string(), c));
            (data_iso(&l[10..20]), hora_hhmm(&l[21..26].replace(':', "")), &l[34..46], true, crc, true)
        }
        (Some('7'), 137) if &l[14..15] == "-" && &l[20..21] == "T" => {
            (data_iso(&l[10..20]), hora_hhmm(&l[21..26].replace(':', "")), &l[34..46], true, None, true)
        }
        (Some('7'), _) => return Classe::Outro(l.get(..9).and_then(|v| v.parse().ok())),
        _ => return Classe::Invalida(format!("Tamanho de registro inválido ({len})")),
    };
    let Ok(nsr) = l[..9].parse::<u64>() else { return Classe::Invalida("NSR inválido".into()) };
    let Some(data) = data else { return Classe::Invalida("Data inválida".into()) };
    let Some(hora) = hora else { return Classe::Invalida("Hora inválida".into()) };
    if !doc.bytes().all(|c| c.is_ascii_digit()) {
        return Classe::Invalida("Documento inválido".into());
    }
    Classe::Marcacao(Marcacao { linha: n, nsr, data, hora, doc: doc_normalizado(doc), cpf, crc, portaria_671: p671 })
}

/// Cabeçalho tipo 1 (1510: 232 caracteres; 671: 302).
fn cabecalho(l: &str) -> Option<Cabecalho> {
    let c = |ini, tam| trecho(l, ini, tam);
    let tipo_doc = |v: String| if v == "2" { "CPF" } else { "CNPJ" }.to_string();
    let iso = |d: Option<NaiveDate>| d.map(|d| d.format("%Y-%m-%d").to_string()).unwrap_or_default();
    let n = l.chars().count();
    if n >= 302 && c(211, 1) == "-" {
        Some(Cabecalho {
            portaria: "671".into(),
            tipo_documento: tipo_doc(c(11, 1)),
            documento: c(12, 14),
            cei: c(26, 14).trim().into(),
            razao_social: c(40, 150).trim().into(),
            serial_rep: c(190, 17).trim().into(),
            data_inicial: iso(data_iso(&c(207, 10))),
            data_final: iso(data_iso(&c(217, 10))),
        })
    } else if n >= 232 {
        Some(Cabecalho {
            portaria: "1510".into(),
            tipo_documento: tipo_doc(c(11, 1)),
            documento: c(12, 14),
            cei: c(26, 12).trim().into(),
            razao_social: c(38, 150).trim().into(),
            serial_rep: c(188, 17).trim().into(),
            data_inicial: iso(data_ddmmaaaa(&c(205, 8))),
            data_final: iso(data_ddmmaaaa(&c(213, 8))),
        })
    } else {
        None
    }
}

/// Lê o conteúdo de um AFD. Com `verificar_crc`, a primeira marcação com CRC errado
/// aborta a leitura do arquivo inteiro (nada dele deve ser gravado).
pub fn ler(texto: &str, nome_arquivo: &str, verificar_crc: bool) -> R<Afd> {
    let mut afd = Afd::default();
    let mut variante: Option<VarianteCrc> = None;
    for (i, bruta) in crate::comum::linhas(texto).into_iter().enumerate() {
        let n = i + 1;
        match classificar(n, bruta) {
            Classe::Vazia => {}
            Classe::Cabecalho(c) => afd.cabecalho = afd.cabecalho.or(Some(c)),
            Classe::Outro(nsr) => {
                afd.outros += 1;
                afd.maior_nsr = afd.maior_nsr.max(nsr);
            }
            Classe::Invalida(m) => afd.invalidas.push((n, m)),
            Classe::Marcacao(m) => {
                if verificar_crc {
                    if let Some((corpo, crc)) = &m.crc {
                        let ok = if m.portaria_671 {
                            // aceita MODBUS ou KERMIT, mas a mesma em todo o arquivo (B2.2)
                            let v = if crc16_modbus(corpo.as_bytes()) == *crc {
                                Some(VarianteCrc::Modbus)
                            } else if crc16_kermit(corpo.as_bytes()) == *crc {
                                Some(VarianteCrc::Kermit)
                            } else {
                                None
                            };
                            v.is_some() && (variante.is_none() || variante == v) && {
                                variante = v;
                                true
                            }
                        } else {
                            crc16_modbus(corpo.as_bytes()) == *crc
                        };
                        if !ok {
                            return Err(format!("CRC-16 inválido. Linha {n} do arquivo {nome_arquivo}."));
                        }
                    }
                }
                afd.maior_nsr = afd.maior_nsr.max(Some(m.nsr));
                afd.marcacoes.push(m);
            }
        }
    }
    Ok(afd)
}

#[cfg(test)]
pub mod testes {
    use super::*;

    /// Monta uma linha de marcação 1510 com CRC (38 caracteres).
    pub fn linha_crc(nsr: u64, ddmmaaaa: &str, hhmm: &str, pis12: &str) -> String {
        let corpo = format!("{nsr:09}3{ddmmaaaa}{hhmm}{pis12}");
        format!("{corpo}{:04X}", crc16_modbus(corpo.as_bytes()))
    }

    #[test]
    fn vetores_crc() {
        assert_eq!(crc16_modbus(b"123456789"), 0x4B37);
        assert_eq!(crc16_modbus(b"0000468603051120261430012345678900"), 0x64AC);
        assert_eq!(crc16_modbus(b"0000468613051120261802012345678900"), 0xDF5C);
        assert_eq!(crc16_modbus(b"00000012332026-11-05T14:30:00-0300012345678909"), 0x24BD);
        assert_eq!(crc16_kermit(b"123456789"), 0x2189);
    }

    #[test]
    fn classifica_os_tamanhos() {
        let afd = ler(
            "0000000023051120260800012345678900\n000046860305112026143001234567890064AC\r\n\
             00000012332026-11-05T14:30:00-030001234567890924BD\r\n0000000043310220260800012345678900\n",
            "x",
            true,
        )
        .unwrap();
        assert_eq!(afd.marcacoes.len(), 3);
        let m = &afd.marcacoes[0];
        assert_eq!((m.nsr, m.hora.as_str(), m.doc.as_str(), m.cpf), (2, "08:00", "12345678900", false));
        assert!(m.crc.is_none());
        assert_eq!(afd.marcacoes[1].crc, Some(("0000468603051120261430012345678900".into(), 0x64AC)));
        let c = &afd.marcacoes[2];
        assert_eq!((c.nsr, c.hora.as_str(), c.doc.as_str(), c.cpf), (123, "14:30", "12345678909", true));
        assert_eq!(c.data, NaiveDate::from_ymd_opt(2026, 11, 5).unwrap());
        assert_eq!(afd.invalidas, vec![(4, "Data inválida".to_string())]);
        assert_eq!(afd.maior_nsr, Some(46860));
    }

    #[test]
    fn crc_errado_aborta_o_arquivo() {
        let e = ler("000046860305112026143001234567890064AD\n", "a.txt", true).unwrap_err();
        assert_eq!(e, "CRC-16 inválido. Linha 1 do arquivo a.txt.");
        assert_eq!(ler("000046860305112026143001234567890064AD\n", "a.txt", false).unwrap().marcacoes.len(), 1);
    }

    #[test]
    fn cabecalho_1510_e_trailer() {
        let cab = format!(
            "{}{}{}{}{}{:<150}{}{}{}{}{}",
            "000000000", "1", "1", "11222333000181", "000000000000", "EMPRESA EXEMPLO LTDA",
            "00000000000012345", "01112026", "30112026", "30112026", "1015"
        );
        assert_eq!(cab.len(), 232);
        let texto = format!("{cab}\r\n{}\r\n0000000023051120260800012345678900\r\n9999999990000000010000000010000000000000000009\r\n", "0".repeat(9) + "2" + &" ".repeat(289));
        let afd = ler(&texto, "x", true).unwrap();
        let c = afd.cabecalho.unwrap();
        assert_eq!(c.portaria, "1510");
        assert_eq!(c.documento, "11222333000181");
        assert_eq!(c.razao_social, "EMPRESA EXEMPLO LTDA");
        assert_eq!(c.serial_rep, "00000000000012345");
        assert_eq!((c.data_inicial.as_str(), c.data_final.as_str()), ("2026-11-01", "2026-11-30"));
        assert_eq!(afd.marcacoes.len(), 1);
        assert_eq!(afd.outros, 2);
    }

    /// As linhas reais de amostra (se presentes) devem conferir o CRC. Lidas em tempo de execução.
    #[test]
    fn amostra_real_confere_crc() {
        let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../referencia/formatos/recebidos_afd.txt");
        let Ok(texto) = std::fs::read_to_string(&p) else { return };
        let afd = ler(&texto, "recebidos_afd.txt", true).unwrap();
        assert!(!afd.marcacoes.is_empty());
        assert!(afd.marcacoes.iter().all(|m| m.crc.is_some()));
        assert!(afd.invalidas.is_empty());
    }
}
