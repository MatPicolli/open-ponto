//! Simulador de relógio REP para os testes (servidor TCP em 127.0.0.1, porta aleatória).
//! Fala o protocolo da spec 04 (quadros, checksum, RA/EA com RSA de teste, AES depois do EA)
//! e permite injetar falhas: checksum errado, silêncio (timeout), entrega byte a byte,
//! lixo e eventos não solicitados antes da resposta, CRC ruim em linhas, códigos no EU.

use crate::cripto::{self, Aes};
use crate::doc::crc16;
use crate::quadro::{self, montar};
use std::collections::{HashMap, VecDeque};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};

#[derive(Default)]
pub struct Estado {
    /// Credenciais exigidas no EA (`None` = aceita qualquer uma).
    pub credenciais: Option<(String, String)>,
    /// Linha AFD (com CRC) do NSR i+1.
    pub registros: Vec<String>,
    /// Código devolvido no RR quando o NSR passa do fim.
    pub codigo_fim: u32,
    /// Itens EU aceitos.
    pub usuarios: Vec<String>,
    /// Códigos a devolver no EU por documento (consumidos em ordem; vazio = 0).
    pub codigos_eu: HashMap<String, VecDeque<u32>>,
    /// Corpos (em claro) recebidos, na ordem.
    pub pedidos: Vec<String>,
    pub conexoes: usize,
    pub falhar_checksum: usize,
    pub silenciar: usize,
    pub byte_a_byte: bool,
    pub ruido: bool,
    /// NSR → quantas vezes devolver a linha com CRC corrompido.
    pub crc_ruim: HashMap<usize, usize>,
    /// Comando → erro a devolver sempre.
    pub erro_fixo: HashMap<String, u32>,
    pub papel: (String, String, String),
    /// Espera antes de cada resposta (para ver o andamento na interface ao testar à mão).
    pub atraso_ms: u64,
}

pub type Compartilhado = Arc<Mutex<Estado>>;

pub fn linha_afd(nsr: u32, tipo: char, resto: &str) -> String {
    let base = format!("{nsr:09}{tipo}{resto}");
    format!("{base}{:04X}", crc16(base.as_bytes()))
}

/// Sobe o servidor e devolve a porta.
pub fn iniciar(estado: Compartilhado) -> u16 {
    iniciar_na_porta(estado, 0)
}

/// Sobe o servidor numa porta fixa (0 = qualquer livre) em 127.0.0.1 e devolve a porta.
pub fn iniciar_na_porta(estado: Compartilhado, porta: u16) -> u16 {
    let l = TcpListener::bind(("127.0.0.1", porta)).unwrap();
    let porta = l.local_addr().unwrap().port();
    std::thread::spawn(move || {
        for s in l.incoming().flatten() {
            let e = estado.clone();
            std::thread::spawn(move || atender(s, e));
        }
    });
    porta
}

fn chave() -> (Vec<u8>, Vec<u8>) {
    cripto::testes::chave_teste()
}

fn atender(mut s: TcpStream, estado: Compartilhado) {
    estado.lock().unwrap().conexoes += 1;
    let mut buf = Vec::new();
    let mut aes: Option<Aes> = None;
    let mut tmp = [0u8; 512];
    loop {
        let q = loop {
            match quadro::extrair(&mut buf) {
                Some(Ok(q)) => break q,
                Some(Err(())) => continue,
                None => match s.read(&mut tmp) {
                    Ok(0) | Err(_) => return,
                    Ok(n) => buf.extend_from_slice(&tmp[..n]),
                },
            }
        };
        let claro = match &aes {
            Some(a) => cripto::decifrar_corpo(a, &q.conteudo).unwrap_or_default(),
            None => q.conteudo.clone(),
        };
        let corpo = quadro::texto(&claro);
        let atraso = estado.lock().unwrap().atraso_ms;
        if atraso > 0 {
            std::thread::sleep(std::time::Duration::from_millis(atraso));
        }
        let mut e = estado.lock().unwrap();
        e.pedidos.push(corpo.clone());
        if e.silenciar > 0 {
            e.silenciar -= 1;
            continue;
        }
        if !q.chk_ok {
            drop(e);
            responder(&mut s, &estado, &aes, "RQ", 13, "");
            continue;
        }
        let partes: Vec<&str> = corpo.splitn(4, '+').collect();
        let (cmd, dados) = (partes.get(1).copied().unwrap_or(""), partes.get(3).copied().unwrap_or(""));
        let (err, resp, nova_chave) = processar(&mut e, cmd, dados);
        drop(e);
        responder(&mut s, &estado, &aes, cmd, err, &resp);
        if let Some(k) = nova_chave {
            aes = Some(Aes::new(&k));
        }
    }
}

fn processar(e: &mut Estado, cmd: &str, dados: &str) -> (u32, String, Option<[u8; 16]>) {
    if let Some(&c) = e.erro_fixo.get(cmd) {
        return (c, String::new(), None);
    }
    match cmd {
        "RA" => {
            let (n, _) = chave();
            (0, format!("{}]{}", cripto::base64(&n), cripto::base64(&[1, 0, 1])), None)
        }
        "EA" => {
            let (n, d) = chave();
            let Some(texto) = cripto::de_base64(dados).and_then(|c| cripto::rsa_decifrar(&n, &d, &c)) else {
                return (9, String::new(), None);
            };
            let texto = quadro::texto(&texto);
            let p: Vec<&str> = texto.split(']').collect();
            if p.len() != 4 || p[0] != "1" {
                return (12, String::new(), None);
            }
            if let Some((u, s)) = &e.credenciais {
                if p[1] != u || p[2] != s {
                    return (4, String::new(), None);
                }
            }
            match cripto::de_base64(p[3]).and_then(|k| <[u8; 16]>::try_from(k).ok()) {
                Some(k) => (0, String::new(), Some(k)),
                None => (12, String::new(), None),
            }
        }
        "RQ" => {
            let v = match dados {
                "R" => e.registros.len().to_string(),
                "U" => e.usuarios.len().to_string(),
                "SP" => e.papel.0.clone(),
                "PP" => e.papel.1.clone(),
                "QP" => e.papel.2.clone(),
                _ => return (12, String::new(), None),
            };
            (0, format!("{dados}]{v}"), None)
        }
        "RH" => (0, "16/11/26 14:30:07]00/00/00]00/00/00".into(), None),
        "RC" => (0, "NR_REP[00000000000012345]IP[127.000.000.001]".into(), None),
        "EH" | "EE" => (0, String::new(), None),
        "RR" => {
            let p: Vec<usize> = dados.split(']').skip(1).filter_map(|x| x.parse().ok()).collect();
            let (qtd, nsr) = (p[0], p[1]);
            if nsr == 0 || nsr > e.registros.len() {
                return (e.codigo_fim, String::new(), None);
            }
            let mut linhas = Vec::new();
            for i in nsr..(nsr + qtd).min(e.registros.len() + 1) {
                let mut l = e.registros[i - 1].clone();
                if let Some(n) = e.crc_ruim.get_mut(&i).filter(|n| **n > 0) {
                    *n -= 1;
                    l.replace_range(l.len() - 1.., "Z");
                }
                linhas.push(l + "\r\n");
            }
            (0, format!("{}]{}", linhas.len(), linhas.concat()), None)
        }
        "EU" => {
            let (_, itens) = dados.split_once('+').unwrap_or(("", dados));
            let mut codigos = Vec::new();
            for item in itens.split(']') {
                let doc = item.split('[').nth(1).unwrap_or("").to_string();
                let c = e.codigos_eu.get_mut(&doc).and_then(|f| f.pop_front()).unwrap_or(0);
                if c == 0 {
                    e.usuarios.push(item.to_string());
                }
                codigos.push(c.to_string());
            }
            (0, codigos.join("]"), None)
        }
        _ => (10, String::new(), None),
    }
}

fn responder(s: &mut TcpStream, estado: &Compartilhado, aes: &Option<Aes>, cmd: &str, err: u32, dados: &str) {
    let mut e = estado.lock().unwrap();
    let cifrar = |corpo: &[u8]| match aes {
        Some(a) if cmd != "EA" => cripto::cifrar_corpo(a, corpo),
        _ => corpo.to_vec(),
    };
    let mut saida = Vec::new();
    if e.ruido {
        saida.extend([0xFF, 0x41, 0x00]);
        saida.extend(montar(&cifrar(format!("66+EV+000+EV]{}", "0".repeat(34)).as_bytes())));
        saida.extend(montar(&cifrar(format!("33+{cmd}+000+outro").as_bytes())));
    }
    let mut q = montar(&cifrar(format!("66+{cmd}+{err:03}+{dados}").as_bytes()));
    if e.falhar_checksum > 0 {
        e.falhar_checksum -= 1;
        let n = q.len();
        q[n - 2] ^= 0x55;
    }
    saida.extend(q);
    let aos_poucos = e.byte_a_byte;
    drop(e);
    if aos_poucos {
        for b in saida {
            if s.write_all(&[b]).is_err() {
                return;
            }
            let _ = s.flush();
            std::thread::sleep(std::time::Duration::from_micros(200));
        }
    } else {
        let _ = s.write_all(&saida);
    }
}
