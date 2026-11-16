//! Enquadramento do protocolo (spec 04 §A4): STX | L0 L1 | conteúdo | CHK | ETX.

pub const STX: u8 = 0x02;
pub const ETX: u8 = 0x03;
/// Índice ecoado pelo relógio (A4.2).
pub const IDX: &str = "66";

/// XOR de L0, L1 e de todos os bytes do conteúdo.
pub fn checksum(conteudo: &[u8]) -> u8 {
    let n = conteudo.len();
    conteudo.iter().fold((n % 256) as u8 ^ (n / 256) as u8, |a, b| a ^ b)
}

/// Quadro completo para um conteúdo (claro ou cifrado).
pub fn montar(conteudo: &[u8]) -> Vec<u8> {
    let n = conteudo.len();
    let mut q = Vec::with_capacity(n + 5);
    q.extend([STX, (n % 256) as u8, (n / 256) as u8]);
    q.extend_from_slice(conteudo);
    q.extend([checksum(conteudo), ETX]);
    q
}

/// CORPO de requisição: `IDX+CMD+00[+DADOS]`.
pub fn corpo_pedido(cmd: &str, dados: &str) -> String {
    if dados.is_empty() {
        format!("{IDX}+{cmd}+00")
    } else {
        format!("{IDX}+{cmd}+00+{dados}")
    }
}

pub struct Quadro {
    pub conteudo: Vec<u8>,
    pub chk_ok: bool,
}

/// Tira um quadro do início do buffer, descartando lixo antes do STX.
/// `None` = ainda faltam bytes; `Some(Err)` = quadro sem ETX (já descartado do buffer).
pub fn extrair(buf: &mut Vec<u8>) -> Option<Result<Quadro, ()>> {
    let ini = buf.iter().position(|&b| b == STX).unwrap_or(buf.len());
    buf.drain(..ini);
    if buf.len() < 3 {
        return None;
    }
    let n = buf[1] as usize + 256 * buf[2] as usize;
    if buf.len() < n + 5 {
        return None;
    }
    let q: Vec<u8> = buf.drain(..n + 5).collect();
    if q[n + 4] != ETX {
        return Some(Err(()));
    }
    let conteudo = q[3..3 + n].to_vec();
    Some(Ok(Quadro { chk_ok: checksum(&conteudo) == q[3 + n], conteudo }))
}

/// Resposta em claro: `IDX+CMD+ERR[+DADOS]`.
#[derive(Debug, PartialEq)]
pub struct Resposta {
    pub idx: String,
    pub cmd: String,
    /// 0 = OK.
    pub err: u32,
    pub dados: String,
}

/// shortcut: bytes > 0x7F viram o caractere Latin-1 (difere do cp1252 só em 0x80..0x9F); suficiente
/// para linhas AFD (ASCII). Trocar por uma tabela cp1252 se nomes vindos do relógio forem exibidos.
pub fn texto(b: &[u8]) -> String {
    b.iter().map(|&c| c as char).collect()
}

/// Interpreta o CORPO de uma resposta (A4.3). DADOS = tudo após o 3º `+`.
pub fn ler_resposta(corpo: &[u8]) -> Option<Resposta> {
    if corpo.len() < 5 || corpo[2] != b'+' || !corpo[..2].is_ascii() {
        return None;
    }
    let s = texto(corpo);
    let idx = s[..2].to_string();
    let resto = &s[3..];
    let (cmd, resto) = resto.split_once('+').unwrap_or((resto, ""));
    let (err, dados) = resto.split_once('+').unwrap_or((resto, ""));
    let err = err.chars().filter(|c| c.is_ascii_digit()).collect::<String>();
    let err = err.trim_start_matches('0');
    Some(Resposta {
        idx,
        cmd: cmd.to_string(),
        err: if err.is_empty() { 0 } else { err.parse().unwrap_or(u32::MAX) },
        dados: dados.to_string(),
    })
}

#[cfg(test)]
mod testes {
    use super::*;

    fn hex(s: &str) -> Vec<u8> {
        s.split_whitespace().map(|h| u8::from_str_radix(h, 16).unwrap()).collect()
    }

    #[test]
    fn quadros_da_spec_byte_a_byte() {
        assert_eq!(montar(corpo_pedido("RQ", "R").as_bytes()), hex("02 0A 00 36 36 2B 52 51 2B 30 30 2B 52 70 03"));
        assert_eq!(montar(corpo_pedido("RA", "").as_bytes()), hex("02 08 00 36 36 2B 52 41 2B 30 30 1B 03"));
        assert_eq!(
            montar(corpo_pedido("RR", "N]1]46860").as_bytes()),
            hex("02 12 00 36 36 2B 52 52 2B 30 30 2B 4E 5D 31 5D 34 36 38 36 30 7A 03")
        );
        assert_eq!(
            montar(corpo_pedido("EH", "16/11/26 14:30:05]00/00/00]00/00/00").as_bytes()),
            hex("02 2C 00 36 36 2B 45 48 2B 30 30 2B 31 36 2F 31 31 2F 32 36 20 31 34 3A 33 30 3A 30 35 5D
                 30 30 2F 30 30 2F 30 30 5D 30 30 2F 30 30 2F 30 30 2A 03")
        );
        assert_eq!(
            montar(corpo_pedido("EU", "1+I[012345678900[MARIA EXEMPLO[1[1[123").as_bytes()),
            hex("02 2F 00 36 36 2B 45 55 2B 30 30 2B 31 2B 49 5B 30 31 32 33 34 35 36 37 38 39 30 30 5B 4D 41 52 49
                 41 20 45 58 45 4D 50 4C 4F 5B 31 5B 31 5B 31 32 33 1D 03")
        );
        assert_eq!(montar(b"66+RQ+000+R]46859"), hex("02 11 00 36 36 2B 52 51 2B 30 30 30 2B 52 5D 34 36 38 35 39 30 03"));
    }

    #[test]
    fn extrair_com_lixo_parcial_e_dois_quadros() {
        let mut buf = vec![0xFF, 0x41];
        let q = montar(b"66+RQ+000+R]10");
        buf.extend(&q[..5]);
        assert!(extrair(&mut buf).is_none(), "quadro incompleto");
        buf.extend(&q[5..]);
        buf.extend(montar(b"66+RH+000+x"));
        let a = extrair(&mut buf).unwrap().unwrap();
        assert!(a.chk_ok);
        assert_eq!(a.conteudo, b"66+RQ+000+R]10");
        assert_eq!(extrair(&mut buf).unwrap().unwrap().conteudo, b"66+RH+000+x");
        assert!(buf.is_empty());
    }

    #[test]
    fn checksum_errado_e_sem_etx() {
        let mut q = montar(b"66+RQ+000+R]10");
        q[6] ^= 1; // altera 1 byte do corpo
        let mut buf = q.clone();
        assert!(!extrair(&mut buf).unwrap().unwrap().chk_ok);
        let n = q.len();
        q[n - 1] = 0x00;
        let mut buf = q;
        assert!(extrair(&mut buf).unwrap().is_err());
    }

    #[test]
    fn resposta_campos() {
        let r = ler_resposta(b"66+RR+028+").unwrap();
        assert_eq!((r.cmd.as_str(), r.err, r.dados.as_str()), ("RR", 28, ""));
        let r = ler_resposta(b"66+EU+000+1+0]41").unwrap();
        assert_eq!((r.err, r.dados.as_str()), (0, "1+0]41"));
        let r = ler_resposta(b"66+EH+000").unwrap();
        assert_eq!((r.err, r.dados.as_str()), (0, ""));
        assert_eq!(ler_resposta(b"66+RQ+-1+").unwrap().err, 1);
        assert!(ler_resposta(b"66").is_none());
    }
}
