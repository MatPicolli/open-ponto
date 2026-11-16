//! Cliente TCP do relógio (spec 04 §A3, A5, A6, A9): conexão, handshake Hexa, envio de comandos
//! com leitura por enquadramento e tentativas.

use crate::cripto::{self, Aes};
use crate::doc::mensagem_codigo;
use crate::quadro::{self, IDX};
use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpStream, ToSocketAddrs};
use std::time::{Duration, Instant};

/// Modelos suportados (A2).
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Modelo {
    Prisma,
    Primme,
    SuperFacil,
    PrimmeSF,
    Hexa,
}

impl Modelo {
    pub fn nome(self) -> &'static str {
        match self {
            Modelo::Prisma => "Prisma",
            Modelo::Primme => "Primme",
            Modelo::SuperFacil => "SuperFacil",
            Modelo::PrimmeSF => "PrimmeSF",
            Modelo::Hexa => "Hexa",
        }
    }
    pub fn de_nome(s: &str) -> Option<Modelo> {
        [Modelo::Prisma, Modelo::Primme, Modelo::SuperFacil, Modelo::PrimmeSF, Modelo::Hexa]
            .into_iter()
            .find(|m| m.nome().eq_ignore_ascii_case(s.trim()))
    }
    /// `equipamentos.tipo` → modelo (A11.4).
    pub fn de_tipo(tipo: i64) -> Option<Modelo> {
        match tipo {
            19 => Some(Modelo::Prisma),
            20 => Some(Modelo::Primme),
            21 | 24 => Some(Modelo::PrimmeSF),
            22 => Some(Modelo::SuperFacil),
            26 | 31 | 32 => Some(Modelo::Hexa),
            _ => None,
        }
    }
    /// Família "SF/Hexa" (erro de 3 dígitos, data de verão 00/00/00, bobina em tickets).
    pub fn familia_sf(self) -> bool {
        !matches!(self, Modelo::Prisma | Modelo::Primme)
    }
    pub fn autentica(self) -> bool {
        self == Modelo::Hexa
    }
    pub fn pacote_coleta(self) -> u32 {
        match self {
            Modelo::Prisma | Modelo::Primme => 100,
            Modelo::SuperFacil | Modelo::PrimmeSF => 5,
            Modelo::Hexa => 1,
        }
    }
    pub fn pacote_envio(self) -> usize {
        match self {
            Modelo::Prisma | Modelo::Primme => 50,
            _ => 5,
        }
    }
    pub fn tem_impressora(self) -> bool {
        !matches!(self, Modelo::Primme | Modelo::PrimmeSF)
    }
}

/// Tempos de A9.1 (os testes usam valores curtos).
#[derive(Debug, Clone)]
pub struct Tempos {
    pub conexao: Duration,
    pub quadro: Duration,
    pub escrita: Duration,
    pub espera_tentativa: Duration,
    pub pausa_escrita: Duration,
}

impl Default for Tempos {
    fn default() -> Self {
        Tempos {
            conexao: Duration::from_secs(20),
            quadro: Duration::from_secs(10),
            escrita: Duration::from_secs(20),
            espera_tentativa: Duration::from_secs(3),
            pausa_escrita: Duration::from_millis(300),
        }
    }
}

#[derive(Debug, Clone)]
pub struct Config {
    pub ip: String,
    pub porta: u16,
    pub modelo: Modelo,
    pub portaria671: bool,
    pub usuario: String,
    pub senha: String,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Erro {
    IpVazio,
    PortaVazia,
    Conectar,
    Autenticacao,
    Configuracao(String),
    Envio,
    Recepcao,
    Insuficiente,
    Rep(u32),
    Crc,
}

impl std::fmt::Display for Erro {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        let s = match self {
            Erro::IpVazio => "O IP do equipamento não foi informado".into(),
            Erro::PortaVazia => "A porta TCP-IP de comunicação com o equipamento não foi informada".into(),
            Erro::Conectar => "Falha ao conectar com o equipamento".into(),
            Erro::Autenticacao => "Falha na autenticação com o equipamento".into(),
            Erro::Configuracao(m) => m.clone(),
            Erro::Envio => "Falha ao enviar dados".into(),
            Erro::Recepcao => "Falha ao receber dados".into(),
            Erro::Insuficiente => "Os dados recebidos são insuficientes".into(),
            Erro::Rep(4) => mensagem_codigo(4, ""),
            Erro::Rep(c) => format!("Houve um erro na comunicação (código {c}: {})", mensagem_codigo(*c, "PIS")),
            Erro::Crc => "Dados do AFD estão corrompidos ou violados".into(),
        };
        f.write_str(&s)
    }
}

/// Códigos que encerram a coleta normalmente (A8.4).
pub fn fim_coleta(c: u32, modelo: Modelo) -> bool {
    matches!(c, 12 | 28 | 103 | 111 | 113) || (c == 50 && modelo == Modelo::Hexa)
}

/// Vale a pena repetir o comando? (A7/A9.1)
pub fn tentavel(e: &Erro, cmd: &str, modelo: Modelo) -> bool {
    match e {
        Erro::Envio | Erro::Recepcao | Erro::Insuficiente | Erro::Conectar | Erro::Autenticacao => true,
        Erro::Rep(c) if cmd == "RR" && fim_coleta(*c, modelo) => false,
        Erro::Rep(c) => matches!(c, 3 | 5 | 9 | 11 | 13 | 16 | 18 | 50 | 101 | 102 | 116..=124),
        _ => false,
    }
}

pub struct Cliente {
    pub cfg: Config,
    pub tempos: Tempos,
    sock: Option<TcpStream>,
    buf: Vec<u8>,
    aes: Option<Aes>,
    /// Log de comunicação (bytes enviados/recebidos em hexadecimal), para diagnóstico em campo.
    log: Option<std::fs::File>,
}

/// Chave pública da resposta do RA: "módulo]expoente" em Base64. Como o sistema original, usa as
/// duas primeiras partes e ignora o que vier depois (separadores extras, espaços, NUL).
fn ler_chave_publica(dados: &str) -> Option<(Vec<u8>, Vec<u8>)> {
    let mut partes = dados.split(']').map(|p| p.trim_matches(|c: char| c.is_whitespace() || c == '\0'));
    let modulo = cripto::de_base64(partes.next()?)?;
    let expoente = cripto::de_base64(partes.next()?)?;
    (!modulo.is_empty() && !expoente.is_empty()).then_some((modulo, expoente))
}

fn endereco(ip: &str, porta: u16) -> Option<SocketAddr> {
    // o legado guardava IPs como "192.168.000.001": zeros à esquerda não podem virar octal
    let partes: Vec<&str> = ip.trim().split('.').collect();
    if partes.len() == 4 {
        if let (Ok(a), Ok(b), Ok(c), Ok(d)) =
            (partes[0].parse::<u8>(), partes[1].parse::<u8>(), partes[2].parse::<u8>(), partes[3].parse::<u8>())
        {
            return Some(SocketAddr::from((Ipv4Addr::new(a, b, c, d), porta)));
        }
    }
    (ip.trim(), porta).to_socket_addrs().ok()?.next()
}

impl Cliente {
    pub fn new(cfg: Config, tempos: Tempos) -> Cliente {
        Cliente { cfg, tempos, sock: None, buf: Vec::new(), aes: None, log: None }
    }

    /// Passa a registrar a comunicação no arquivo (acrescenta; cria a pasta se preciso).
    pub fn com_log(mut self, arquivo: &std::path::Path) -> Cliente {
        if let Some(p) = arquivo.parent() {
            let _ = std::fs::create_dir_all(p);
        }
        self.log = std::fs::OpenOptions::new().create(true).append(true).open(arquivo).ok();
        self.registrar("---", format!("conexão com {}:{} modelo {}", self.cfg.ip, self.cfg.porta, self.cfg.modelo.nome()).as_bytes());
        self
    }

    fn registrar(&mut self, direcao: &str, bytes: &[u8]) {
        if let Some(f) = self.log.as_mut() {
            let agora = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
            let hex: String = bytes.iter().map(|b| format!("{b:02X} ")).collect();
            let txt: String = bytes.iter().map(|&b| if (0x20..0x7f).contains(&b) { b as char } else { '.' }).collect();
            let _ = writeln!(f, "{agora} {direcao} {hex}| {txt}");
        }
    }

    /// A3.1 + A10.1. shortcut: o ping ICMP prévio não é feito (é só um atalho para falhar mais
    /// rápido, A3.1-2); o connect com timeout cobre o caso.
    pub fn conectar(&mut self) -> Result<(), Erro> {
        self.desconectar();
        if self.cfg.ip.trim().is_empty() {
            return Err(Erro::IpVazio);
        }
        if self.cfg.porta == 0 {
            return Err(Erro::PortaVazia);
        }
        let end = endereco(&self.cfg.ip, self.cfg.porta).ok_or(Erro::Conectar)?;
        let s = TcpStream::connect_timeout(&end, self.tempos.conexao).map_err(|_| Erro::Conectar)?;
        let _ = s.set_nodelay(true);
        s.set_write_timeout(Some(self.tempos.escrita)).map_err(|_| Erro::Conectar)?;
        self.sock = Some(s);
        if self.cfg.modelo.autentica() {
            if let Err(e) = self.autenticar() {
                self.desconectar();
                return Err(e);
            }
        }
        Ok(())
    }

    pub fn desconectar(&mut self) {
        if let Some(s) = self.sock.take() {
            let _ = s.shutdown(std::net::Shutdown::Both);
        }
        self.buf.clear();
        self.aes = None;
    }

    /// Handshake A6.2: RA (chave pública) e EA (credenciais + chave AES cifradas com RSA).
    fn autenticar(&mut self) -> Result<(), Erro> {
        let dados = (0..3).find_map(|_| self.enviar_comando("RA", "").ok()).ok_or(Erro::Autenticacao)?;
        let Some((modulo, expoente)) = ler_chave_publica(&dados) else {
            self.registrar("!!!", format!("resposta RA inesperada: {dados}").as_bytes());
            return Err(Erro::Autenticacao);
        };
        // Chave AES de 16 caracteres ASCII imprimíveis, como a do sistema original: o relógio pode
        // tratar a chave como texto, então bytes fora do ASCII são evitados.
        let mut chave = [0u8; 16];
        let mut k = 0;
        while k < 16 {
            for b in cripto::aleatorios(32) {
                if k < 16 && (0x21..=0x7e).contains(&b) {
                    chave[k] = b;
                    k += 1;
                }
            }
        }
        let texto = format!("1]{}]{}]{}", self.cfg.usuario, self.cfg.senha, cripto::base64(&chave));
        let bytes: Vec<u8> = texto.chars().map(|c| if (c as u32) < 256 { c as u8 } else { b'?' }).collect();
        if bytes.len() > 117 {
            return Err(Erro::Configuracao("Usuário/senha muito longos".into()));
        }
        let cifra = cripto::rsa_cifrar(&modulo, &expoente, &bytes).ok_or(Erro::Autenticacao)?;
        let ea = cripto::base64(&cifra);
        if (0..3).any(|_| self.enviar_comando("EA", &ea).is_ok()) {
            self.aes = Some(Aes::new(&chave));
            Ok(())
        } else {
            Err(Erro::Autenticacao)
        }
    }

    fn escrever(&mut self, q: &[u8]) -> Result<(), Erro> {
        self.registrar(">>>", q);
        let s = self.sock.as_mut().ok_or(Erro::Envio)?;
        for t in 0..5 {
            if s.write_all(q).and_then(|_| s.flush()).is_ok() {
                return Ok(());
            }
            if t < 4 {
                std::thread::sleep(self.tempos.pausa_escrita);
            }
        }
        Err(Erro::Envio)
    }

    /// Lê um quadro completo (A3.3), guardando o excedente para a próxima leitura.
    fn ler_quadro(&mut self) -> Result<quadro::Quadro, Erro> {
        let limite = Instant::now() + self.tempos.quadro;
        let mut tmp = [0u8; 1024];
        loop {
            match quadro::extrair(&mut self.buf) {
                Some(Ok(q)) => return Ok(q),
                Some(Err(())) => return Err(Erro::Recepcao),
                None => {}
            }
            let resta = limite.saturating_duration_since(Instant::now());
            if resta.is_zero() {
                return Err(Erro::Recepcao);
            }
            let s = self.sock.as_mut().ok_or(Erro::Recepcao)?;
            s.set_read_timeout(Some(resta)).map_err(|_| Erro::Recepcao)?;
            match s.read(&mut tmp) {
                Ok(0) => return Err(Erro::Recepcao),
                Ok(n) => {
                    self.registrar("<<<", &tmp[..n]);
                    self.buf.extend_from_slice(&tmp[..n]);
                }
                Err(e) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
                Err(_) => return Err(Erro::Recepcao),
            }
        }
    }

    /// Um envio e a resposta correspondente (A5), sem tentativas. Devolve os DADOS.
    pub fn enviar_comando(&mut self, cmd: &str, dados: &str) -> Result<String, Erro> {
        let corpo = quadro::corpo_pedido(cmd, dados);
        let corpo: Vec<u8> = corpo.chars().map(|c| if (c as u32) < 256 { c as u8 } else { b'?' }).collect();
        let conteudo = match &self.aes {
            Some(aes) => cripto::cifrar_corpo(aes, &corpo),
            None => corpo,
        };
        self.escrever(&quadro::montar(&conteudo))?;
        loop {
            let q = self.ler_quadro()?;
            if !q.chk_ok {
                // O sistema original não confere o checksum das respostas; conferir aqui fazia o
                // relógio real ser recusado. Só registra.
                self.registrar("chk", b"checksum da resposta diferente do calculado (aceito)");
            }
            let claro = match &self.aes {
                Some(aes) => cripto::decifrar_corpo(aes, &q.conteudo).unwrap_or(q.conteudo),
                None => q.conteudo,
            };
            if claro.len() < 9 {
                return Err(Erro::Insuficiente);
            }
            let Some(r) = quadro::ler_resposta(&claro) else { return Err(Erro::Insuficiente) };
            if r.idx != IDX || r.cmd != cmd || r.err == 1 {
                continue; // outro comando, evento online ou eco errado: descartar
            }
            if r.err != 0 {
                return Err(Erro::Rep(r.err));
            }
            if cmd == "RQ" && r.dados.split(']').next() != Some(dados) {
                continue;
            }
            return Ok(r.dados);
        }
    }

    /// Comando com as tentativas de A9.1 (5, reconectando a partir da 3ª ou se a sessão expirou).
    pub fn executar(&mut self, cmd: &str, dados: &str) -> Result<String, Erro> {
        let mut ultimo = Erro::Envio;
        for t in 1..=5 {
            let r = if self.sock.is_some() { self.enviar_comando(cmd, dados) } else { Err(ultimo.clone()) };
            match r {
                Ok(d) => return Ok(d),
                Err(e) if !tentavel(&e, cmd, self.cfg.modelo) => return Err(e),
                Err(e) => ultimo = e,
            }
            if t == 5 {
                break;
            }
            let reconectar = t >= 3 || matches!(ultimo, Erro::Rep(5 | 9)) || self.sock.is_none();
            if reconectar {
                self.desconectar();
            }
            std::thread::sleep(self.tempos.espera_tentativa);
            if reconectar {
                if let Err(e) = self.conectar() {
                    ultimo = e;
                }
            } else {
                self.buf.clear(); // restos da resposta que falhou
            }
        }
        Err(ultimo)
    }

    /// RQ de um item (A8.1): devolve o valor.
    pub fn rq(&mut self, item: &str) -> Result<String, Erro> {
        let d = self.executar("RQ", item)?;
        Ok(d.split_once(']').map(|x| x.1).unwrap_or("").to_string())
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn chave_publica_tolera_conteudo_extra_como_o_original() {
        let (m, e) = (cripto::base64(&[0xAB; 128]), cripto::base64(&[1, 0, 1]));
        for resposta in [format!("{m}]{e}"), format!("{m}]{e}]"), format!(" {m} ]{e}\0]x"), format!("{m}]{e}]algo]mais")] {
            let (mm, ee) = ler_chave_publica(&resposta).expect(&resposta);
            assert_eq!((mm.len(), ee), (128, vec![1, 0, 1]));
        }
        assert!(ler_chave_publica(&m).is_none(), "sem expoente");
        assert!(ler_chave_publica("]").is_none(), "partes vazias");
    }

    #[test]
    fn modelos_e_tipos() {
        assert_eq!(Modelo::de_tipo(32), Some(Modelo::Hexa));
        assert_eq!(Modelo::de_tipo(15), None);
        assert_eq!(Modelo::de_nome("hexa"), Some(Modelo::Hexa));
        assert_eq!(Modelo::Hexa.pacote_coleta(), 1);
        assert_eq!(Modelo::Prisma.pacote_envio(), 50);
        assert!(!Modelo::Prisma.familia_sf());
    }

    #[test]
    fn classificacao_de_erros() {
        assert!(fim_coleta(28, Modelo::Prisma));
        assert!(!fim_coleta(50, Modelo::Prisma));
        assert!(fim_coleta(50, Modelo::Hexa));
        assert!(!tentavel(&Erro::Rep(28), "RR", Modelo::Hexa));
        assert!(tentavel(&Erro::Rep(13), "RQ", Modelo::Hexa));
        assert!(!tentavel(&Erro::Rep(4), "RQ", Modelo::Hexa));
        assert!(tentavel(&Erro::Rep(50), "EU", Modelo::Hexa));
        assert_eq!(Erro::Rep(20).to_string(), "Houve um erro na comunicação (código 20: Não há empregador cadastrado no equipamento)");
    }

    #[test]
    fn endereco_com_zeros_a_esquerda() {
        assert_eq!(endereco("192.168.000.010", 3000).unwrap().to_string(), "192.168.0.10:3000");
    }

    #[test]
    fn ip_e_porta_vazios() {
        let cfg = Config {
            ip: " ".into(),
            porta: 3000,
            modelo: Modelo::Prisma,
            portaria671: false,
            usuario: String::new(),
            senha: String::new(),
        };
        let mut c = Cliente::new(cfg.clone(), Tempos::default());
        assert_eq!(c.conectar(), Err(Erro::IpVazio));
        let mut c = Cliente::new(Config { ip: "127.0.0.1".into(), porta: 0, ..cfg }, Tempos::default());
        assert_eq!(c.conectar(), Err(Erro::PortaVazia));
    }
}
