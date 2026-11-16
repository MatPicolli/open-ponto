//! Regras de texto e documentos usadas na comunicação: CRC-16 das linhas AFD (B2.1),
//! validação de PIS/CPF/CNPJ/CEI (A8.12), normalização de texto enviado (A8.11)
//! e mensagens dos códigos de erro do relógio (A7).

/// CRC-16/MODBUS (poli 0xA001 refletido, início 0xFFFF).
pub fn crc16(dados: &[u8]) -> u16 {
    let mut c: u16 = 0xFFFF;
    for &b in dados {
        c ^= b as u16;
        for _ in 0..8 {
            c = if c & 1 != 0 { (c >> 1) ^ 0xA001 } else { c >> 1 };
        }
    }
    c
}

/// Linha AFD com CRC no fim (4 hex): confere o CRC dos caracteres anteriores (comparação numérica).
pub fn crc_linha_ok(linha: &str) -> bool {
    if linha.len() < 5 || !linha.is_ascii() {
        return false;
    }
    let (corpo, crc) = linha.split_at(linha.len() - 4);
    u16::from_str_radix(crc, 16).is_ok_and(|v| v == crc16(corpo.as_bytes()))
}

pub fn digitos(s: &str) -> String {
    s.chars().filter(|c| c.is_ascii_digit()).collect()
}

fn d(s: &str) -> Vec<u32> {
    s.bytes().map(|b| (b - b'0') as u32).collect()
}

fn dv_mod11(v: &[u32], pesos: &[u32]) -> u32 {
    let r = v.iter().zip(pesos).map(|(a, b)| a * b).sum::<u32>() % 11;
    if r < 2 { 0 } else { 11 - r }
}

/// PIS: 11 dígitos (ou 12 com zero à esquerda); todos zeros é inválido.
pub fn pis_valido(pis: &str) -> bool {
    let p = digitos(pis);
    let p = if p.len() == 12 && p.starts_with('0') { &p[1..] } else { &p[..] };
    if p.len() != 11 || p.bytes().all(|b| b == b'0') {
        return false;
    }
    let v = d(p);
    let s: u32 = v.iter().zip([3, 2, 9, 8, 7, 6, 5, 4, 3, 2]).map(|(a, b)| a * b).sum();
    let dv = 11 - s % 11;
    v[10] == if dv >= 10 { 0 } else { dv }
}

pub fn cpf_valido(cpf: &str) -> bool {
    let c = digitos(cpf);
    if c.len() != 11 || c.bytes().all(|b| b == c.as_bytes()[0]) {
        return false;
    }
    let v = d(&c);
    v[9] == dv_mod11(&v[..9], &[10, 9, 8, 7, 6, 5, 4, 3, 2]) && v[10] == dv_mod11(&v[..10], &[11, 10, 9, 8, 7, 6, 5, 4, 3, 2])
}

pub fn cnpj_valido(cnpj: &str) -> bool {
    let c = digitos(cnpj);
    if c.len() != 14 || c.bytes().all(|b| b == c.as_bytes()[0]) {
        return false;
    }
    let v = d(&c);
    v[12] == dv_mod11(&v[..12], &[5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
        && v[13] == dv_mod11(&v[..13], &[6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
}

/// CEI (12 dígitos), A8.12 — com `mod 10` no dígito.
pub fn cei_valido(cei: &str) -> bool {
    let c = digitos(cei);
    if c.len() != 12 || c.bytes().all(|b| b == b'0') {
        return false;
    }
    let v = d(&c);
    let s: u32 = v.iter().zip([7, 4, 1, 8, 5, 2, 1, 6, 3, 7, 4]).map(|(a, b)| a * b).sum();
    let t = (s / 10 % 10 + s % 10) % 10;
    v[11] == (10 - t) % 10
}

/// Tira acentos, troca `+ [ ] /` por espaço e limita o tamanho (A8.11). Mantém a caixa.
pub fn normalizar(texto: &str, max: usize) -> String {
    texto
        .chars()
        .map(|c| match c {
            'á' | 'à' | 'â' | 'ã' | 'ä' | 'ª' => 'a',
            'Á' | 'À' | 'Â' | 'Ã' | 'Ä' => 'A',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'É' | 'È' | 'Ê' | 'Ë' => 'E',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'Í' | 'Ì' | 'Î' | 'Ï' => 'I',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' | 'º' | '°' => 'o',
            'Ó' | 'Ò' | 'Ô' | 'Õ' | 'Ö' => 'O',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'Ú' | 'Ù' | 'Û' | 'Ü' => 'U',
            'ç' => 'c',
            'Ç' => 'C',
            'ñ' => 'n',
            'Ñ' => 'N',
            '+' | '[' | ']' | '/' | '´' => ' ',
            c if c.is_ascii() && !c.is_ascii_control() => c,
            _ => ' ',
        })
        .take(max)
        .collect::<String>()
        .trim_end()
        .to_string()
}

/// Significado de um código de erro do relógio (A7). `doc` = "PIS" ou "CPF".
pub fn mensagem_codigo(c: u32, doc: &str) -> String {
    let m = match c {
        1 => "Evento não solicitado",
        3 => "Vetor de inicialização inválido",
        4 => "O usuário configurado não possui permissão para executar esta operação.",
        5 => "Tempo de autenticação esgotado",
        9 => "Não autenticado",
        10 | 100 => "Comando desconhecido",
        11 => "Tamanho do pacote inválido",
        12 | 103 => "Parâmetros inválidos",
        13 | 101 => "Erro de checksum",
        14 | 104 => "Tamanho de parâmetro inválido",
        16 | 102 => "Byte inicial inválido",
        18 => "Byte final inválido",
        20 => "Não há empregador cadastrado no equipamento",
        21 => "Não há usuários cadastrados",
        22 => "Usuário não cadastrado",
        23 => "Usuário já cadastrado",
        24 => "Limite de usuários atingido",
        25 => "Equipamento não possui biometria",
        26 => "Índice biométrico não encontrado",
        27 => "Limite de digitais atingido",
        28 => "Equipamento não possui eventos",
        29 => "Erro na manipulação de biometrias",
        30 => "Documento do empregador inválido",
        31 => "Tipo de documento inválido",
        32 => "IP inválido",
        33 => "Tipo de operação do usuário inválida",
        34 => return format!("{doc} do empregado inválido"),
        35 => "O CEI informado é inválido",
        36 => "Referência (nº identificador) inválida",
        37 => "Nome do empregado inválido",
        40 => "Memória de registro (MRP) cheia",
        41 => "Erro ao gravar na MRP",
        42 => "Erro ao ler a MRP",
        43 => "Erro ao gravar na MT",
        44 => "Erro ao ler a MT",
        46 => "Digital já existe",
        47 => "Equipamento bloqueado",
        50 => "Erro desconhecido",
        61 => "Matrícula já existe",
        62 => return format!("{doc} já existe"),
        63 => "Opção inválida",
        64 => "Matrícula não existe",
        65 => return format!("{doc} não existe"),
        111 => "NSR inválido",
        113 => "Nenhum registro com o NSR informado",
        114 => "Não há registros após a data",
        116..=124 => "Falha interna de comunicação com a MRP",
        _ => return format!("Erro não previsto. Código: {c}"),
    };
    m.to_string()
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn crc16_vetores_da_spec() {
        assert_eq!(crc16(b"123456789"), 0x4B37);
        assert_eq!(crc16(b"0000468603051120261430012345678900"), 0x64AC);
        assert_eq!(crc16(b"0000468613051120261802012345678900"), 0xDF5C);
        assert!(crc_linha_ok("000046860305112026143001234567890064AC"));
        assert!(crc_linha_ok("000046860305112026143001234567890064ac"));
        assert!(!crc_linha_ok("000046860305112026143001234567890064AD"));
        assert!(!crc_linha_ok("0000468603051120261430012345678900"));
    }

    #[test]
    fn documentos() {
        assert!(pis_valido("12345678900"));
        assert!(pis_valido("012345678900"));
        assert!(!pis_valido("12345678901"));
        assert!(!pis_valido("00000000000"));
        assert!(cpf_valido("123.456.789-09"));
        assert!(!cpf_valido("12345678900"));
        assert!(!cpf_valido("11111111111"));
        assert!(cnpj_valido("11.222.333/0001-81"));
        assert!(!cnpj_valido("11222333000180"));
        // CEI inventado: soma = 180 -> t = (8 + 0) mod 10 = 8 -> dv = 2
        assert!(cei_valido("123456789112"));
        assert!(!cei_valido("123456789111"));
    }

    #[test]
    fn normalizacao() {
        assert_eq!(normalizar("João da Conceição+[Sá]/Nº", 52), "Joao da Conceicao  Sa  No");
        assert_eq!(normalizar("ABCDEF", 3), "ABC");
    }

    #[test]
    fn mensagens() {
        assert_eq!(mensagem_codigo(34, "CPF"), "CPF do empregado inválido");
        assert_eq!(mensagem_codigo(999, "PIS"), "Erro não previsto. Código: 999");
    }
}
