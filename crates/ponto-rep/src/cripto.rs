//! Criptografia do handshake da família Hexa (spec 04 §A6): AES-128-CBC sem padding,
//! RSA PKCS#1 v1.5 (só cifrar com chave pública; decifrar existe para o simulador de testes),
//! Base64 e bytes aleatórios. Implementação própria porque o projeto não tem crates de cripto.

// ---------------------------------------------------------------- AES-128

pub struct Aes {
    chaves: [[u8; 16]; 11],
    s: [u8; 256],
    si: [u8; 256],
}

/// S-box gerada pela inversão em GF(2^8) + transformação afim (evita digitar a tabela).
fn sbox() -> [u8; 256] {
    let mut s = [0u8; 256];
    let (mut p, mut q) = (1u8, 1u8);
    loop {
        p = p ^ (p << 1) ^ if p & 0x80 != 0 { 0x1b } else { 0 }; // p *= 3
        q ^= q << 1; // q /= 3
        q ^= q << 2;
        q ^= q << 4;
        if q & 0x80 != 0 {
            q ^= 0x09;
        }
        let x = q ^ q.rotate_left(1) ^ q.rotate_left(2) ^ q.rotate_left(3) ^ q.rotate_left(4);
        s[p as usize] = x ^ 0x63;
        if p == 1 {
            break;
        }
    }
    s[0] = 0x63;
    s
}

fn xtime(a: u8) -> u8 {
    (a << 1) ^ if a & 0x80 != 0 { 0x1b } else { 0 }
}

fn gmul(mut a: u8, mut b: u8) -> u8 {
    let mut r = 0;
    while b != 0 {
        if b & 1 != 0 {
            r ^= a;
        }
        a = xtime(a);
        b >>= 1;
    }
    r
}

impl Aes {
    pub fn new(chave: &[u8; 16]) -> Aes {
        let s = sbox();
        let mut si = [0u8; 256];
        for (i, &v) in s.iter().enumerate() {
            si[v as usize] = i as u8;
        }
        let mut w = [[0u8; 4]; 44];
        for i in 0..4 {
            w[i].copy_from_slice(&chave[4 * i..4 * i + 4]);
        }
        let mut rcon = 1u8;
        for i in 4..44 {
            let mut t = w[i - 1];
            if i % 4 == 0 {
                t = [s[t[1] as usize] ^ rcon, s[t[2] as usize], s[t[3] as usize], s[t[0] as usize]];
                rcon = xtime(rcon);
            }
            for j in 0..4 {
                w[i][j] = w[i - 4][j] ^ t[j];
            }
        }
        let mut chaves = [[0u8; 16]; 11];
        for (r, k) in chaves.iter_mut().enumerate() {
            for c in 0..4 {
                k[4 * c..4 * c + 4].copy_from_slice(&w[4 * r + c]);
            }
        }
        Aes { chaves, s, si }
    }

    fn somar_chave(b: &mut [u8; 16], k: &[u8; 16]) {
        for i in 0..16 {
            b[i] ^= k[i];
        }
    }

    pub fn cifrar_bloco(&self, b: &mut [u8; 16]) {
        Self::somar_chave(b, &self.chaves[0]);
        for r in 1..=10 {
            let mut t = [0u8; 16];
            for c in 0..4 {
                for l in 0..4 {
                    t[l + 4 * c] = self.s[b[l + 4 * ((c + l) % 4)] as usize]; // SubBytes + ShiftRows
                }
            }
            if r != 10 {
                for c in 0..4 {
                    let a = [t[4 * c], t[4 * c + 1], t[4 * c + 2], t[4 * c + 3]];
                    let x = a[0] ^ a[1] ^ a[2] ^ a[3];
                    for l in 0..4 {
                        t[4 * c + l] = a[l] ^ x ^ xtime(a[l] ^ a[(l + 1) % 4]);
                    }
                }
            }
            *b = t;
            Self::somar_chave(b, &self.chaves[r]);
        }
    }

    pub fn decifrar_bloco(&self, b: &mut [u8; 16]) {
        Self::somar_chave(b, &self.chaves[10]);
        for r in (0..10).rev() {
            let mut t = [0u8; 16];
            for c in 0..4 {
                for l in 0..4 {
                    t[l + 4 * ((c + l) % 4)] = self.si[b[l + 4 * c] as usize];
                }
            }
            *b = t;
            Self::somar_chave(b, &self.chaves[r]);
            if r != 0 {
                for c in 0..4 {
                    let a = [b[4 * c], b[4 * c + 1], b[4 * c + 2], b[4 * c + 3]];
                    for l in 0..4 {
                        b[4 * c + l] = gmul(a[l], 14)
                            ^ gmul(a[(l + 1) % 4], 11)
                            ^ gmul(a[(l + 2) % 4], 13)
                            ^ gmul(a[(l + 3) % 4], 9);
                    }
                }
            }
        }
    }

    /// CBC sem padding: completa com 0x00 até múltiplo de 16 (A6.3).
    pub fn cifrar_cbc(&self, iv: &[u8; 16], dados: &[u8]) -> Vec<u8> {
        let mut v = dados.to_vec();
        v.resize(dados.len().div_ceil(16) * 16, 0);
        let mut ant = *iv;
        for bloco in v.chunks_mut(16) {
            let mut b = [0u8; 16];
            for i in 0..16 {
                b[i] = bloco[i] ^ ant[i];
            }
            self.cifrar_bloco(&mut b);
            bloco.copy_from_slice(&b);
            ant = b;
        }
        v
    }

    /// Decifra CBC e remove os 0x00 do fim (A6.4). `None` se o tamanho não for múltiplo de 16.
    pub fn decifrar_cbc(&self, iv: &[u8; 16], dados: &[u8]) -> Option<Vec<u8>> {
        if !dados.len().is_multiple_of(16) {
            return None;
        }
        let mut saida = Vec::with_capacity(dados.len());
        let mut ant = *iv;
        for bloco in dados.chunks(16) {
            let mut b: [u8; 16] = bloco.try_into().unwrap();
            self.decifrar_bloco(&mut b);
            for i in 0..16 {
                saida.push(b[i] ^ ant[i]);
            }
            ant.copy_from_slice(bloco);
        }
        while saida.last() == Some(&0) {
            saida.pop();
        }
        Some(saida)
    }
}

/// Conteúdo de um quadro cifrado: IV novo || AES-CBC(corpo) (A6.3).
pub fn cifrar_corpo(aes: &Aes, corpo: &[u8]) -> Vec<u8> {
    let iv: [u8; 16] = aleatorios(16).try_into().unwrap();
    let mut v = iv.to_vec();
    v.extend(aes.cifrar_cbc(&iv, corpo));
    v
}

/// Inverso de `cifrar_corpo`.
pub fn decifrar_corpo(aes: &Aes, conteudo: &[u8]) -> Option<Vec<u8>> {
    if conteudo.len() < 16 {
        return None;
    }
    let iv: [u8; 16] = conteudo[..16].try_into().unwrap();
    aes.decifrar_cbc(&iv, &conteudo[16..])
}

// ---------------------------------------------------------------- aleatórios

/// shortcut: SipHash com chaves que a std sorteia do SO (RandomState) como gerador; trocar por um
/// CSPRNG dedicado (getrandom) se o projeto ganhar essa dependência.
pub fn aleatorios(n: usize) -> Vec<u8> {
    use std::hash::{BuildHasher, Hasher};
    use std::sync::atomic::{AtomicU64, Ordering};
    static CONTADOR: AtomicU64 = AtomicU64::new(0);
    let mut v = Vec::with_capacity(n + 8);
    while v.len() < n {
        let mut h = std::collections::hash_map::RandomState::new().build_hasher();
        h.write_u64(CONTADOR.fetch_add(1, Ordering::Relaxed));
        if let Ok(d) = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH) {
            h.write_u128(d.as_nanos());
        }
        v.extend(h.finish().to_le_bytes());
    }
    v.truncate(n);
    v
}

/// Bytes aleatórios sem zero (chave AES e preenchimento PKCS#1).
pub fn aleatorios_sem_zero(n: usize) -> Vec<u8> {
    let mut v: Vec<u8> = Vec::with_capacity(n);
    while v.len() < n {
        v.extend(aleatorios(n).into_iter().filter(|&b| b != 0));
    }
    v.truncate(n);
    v
}

// ---------------------------------------------------------------- Base64

const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

pub fn base64(dados: &[u8]) -> String {
    let mut s = String::new();
    for c in dados.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            if i <= c.len() {
                s.push(B64[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                s.push('=');
            }
        }
    }
    s
}

pub fn de_base64(texto: &str) -> Option<Vec<u8>> {
    let mut v = Vec::new();
    let (mut acc, mut bits) = (0u32, 0);
    for ch in texto.bytes().filter(|b| !b.is_ascii_whitespace() && *b != b'=') {
        let x = B64.iter().position(|&b| b == ch)? as u32;
        acc = acc << 6 | x;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            v.push((acc >> bits) as u8);
        }
    }
    Some(v)
}

// ---------------------------------------------------------------- RSA

/// Inteiro grande: limbs de 64 bits, little-endian.
type Num = Vec<u64>;

fn de_bytes(b: &[u8], limbs: usize) -> Num {
    let mut n = vec![0u64; limbs];
    for (i, &x) in b.iter().rev().enumerate() {
        n[i / 8] |= (x as u64) << (8 * (i % 8));
    }
    n
}

fn para_bytes(n: &Num, tam: usize) -> Vec<u8> {
    (0..tam).rev().map(|i| (n.get(i / 8).copied().unwrap_or(0) >> (8 * (i % 8))) as u8).collect()
}

fn maior_igual(a: &[u64], b: &[u64]) -> bool {
    for i in (0..a.len()).rev() {
        if a[i] != b[i] {
            return a[i] > b[i];
        }
    }
    true
}

fn subtrair(a: &mut [u64], b: &[u64]) {
    let mut emp = 0u64;
    for i in 0..a.len() {
        let (x, o1) = a[i].overflowing_sub(b[i]);
        let (y, o2) = x.overflowing_sub(emp);
        a[i] = y;
        emp = (o1 || o2) as u64;
    }
}

/// Multiplicação de Montgomery (CIOS): a*b*R^-1 mod n.
fn mont(a: &[u64], b: &[u64], n: &[u64], ninv: u64) -> Num {
    let s = n.len();
    let mut t = vec![0u64; s + 2];
    for &bi in b {
        let mut c: u128 = 0;
        for j in 0..s {
            let x = t[j] as u128 + a[j] as u128 * bi as u128 + c;
            t[j] = x as u64;
            c = x >> 64;
        }
        let x = t[s] as u128 + c;
        t[s] = x as u64;
        t[s + 1] = (x >> 64) as u64;
        let m = t[0].wrapping_mul(ninv);
        let mut c = (t[0] as u128 + m as u128 * n[0] as u128) >> 64;
        for j in 1..s {
            let x = t[j] as u128 + m as u128 * n[j] as u128 + c;
            t[j - 1] = x as u64;
            c = x >> 64;
        }
        let x = t[s] as u128 + c;
        t[s - 1] = x as u64;
        t[s] = t[s + 1] + (x >> 64) as u64;
        t[s + 1] = 0;
    }
    let mut r = t[..s].to_vec();
    if t[s] != 0 || maior_igual(&r, n) {
        subtrair(&mut r, n);
    }
    r
}

/// base^exp mod n (n ímpar, base < n), tudo em bytes big-endian.
pub fn modpow(base: &[u8], exp: &[u8], modulo: &[u8]) -> Vec<u8> {
    let s = modulo.len().div_ceil(8);
    let n = de_bytes(modulo, s);
    let mut inv = 1u64; // n0^-1 mod 2^64 por Newton
    for _ in 0..6 {
        inv = inv.wrapping_mul(2u64.wrapping_sub(n[0].wrapping_mul(inv)));
    }
    let ninv = inv.wrapping_neg();
    // R^2 mod n por dobras sucessivas de 1
    let mut r2 = vec![0u64; s];
    r2[0] = 1;
    for _ in 0..128 * s {
        let topo = r2[s - 1] >> 63;
        for i in (1..s).rev() {
            r2[i] = r2[i] << 1 | r2[i - 1] >> 63;
        }
        r2[0] <<= 1;
        if topo == 1 || maior_igual(&r2, &n) {
            subtrair(&mut r2, &n);
        }
    }
    let mut um = vec![0u64; s];
    um[0] = 1;
    let b = mont(&de_bytes(base, s), &r2, &n, ninv);
    let mut acc = mont(&um, &r2, &n, ninv);
    for byte in exp {
        for bit in (0..8).rev() {
            acc = mont(&acc, &acc, &n, ninv);
            if byte >> bit & 1 == 1 {
                acc = mont(&acc, &b, &n, ninv);
            }
        }
    }
    para_bytes(&mont(&acc, &um, &n, ninv), modulo.len())
}

fn sem_zeros_esq(b: &[u8]) -> &[u8] {
    let i = b.iter().position(|&x| x != 0).unwrap_or(b.len());
    &b[i..]
}

/// RSA PKCS#1 v1.5 (tipo 2). `None` se a mensagem não couber (máx. k - 11 bytes).
pub fn rsa_cifrar(modulo: &[u8], expoente: &[u8], msg: &[u8]) -> Option<Vec<u8>> {
    let modulo = sem_zeros_esq(modulo);
    let k = modulo.len();
    if k < 12 || msg.len() > k - 11 || modulo[k - 1] & 1 == 0 {
        return None;
    }
    let mut bloco = vec![0u8, 2];
    bloco.extend(aleatorios_sem_zero(k - 3 - msg.len()));
    bloco.push(0);
    bloco.extend_from_slice(msg);
    Some(modpow(&bloco, expoente, modulo))
}

/// Inverso de `rsa_cifrar` com a chave privada (usado pelo simulador de testes).
#[cfg(any(test, feature = "simulador"))]
pub fn rsa_decifrar(modulo: &[u8], privado: &[u8], cifra: &[u8]) -> Option<Vec<u8>> {
    let modulo = sem_zeros_esq(modulo);
    let b = modpow(cifra, privado, modulo);
    if b.len() < 11 || b[0] != 0 || b[1] != 2 {
        return None;
    }
    let fim = b[2..].iter().position(|&x| x == 0)? + 2;
    Some(b[fim + 1..].to_vec())
}

#[cfg(any(test, feature = "simulador"))]
pub(crate) mod testes {
    #[allow(unused_imports)] // com a feature "simulador" só a chave de teste é compilada
    use super::*;

    fn hex(s: &str) -> Vec<u8> {
        (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
    }

    /// Par de chaves RSA-1024 inventado, gerado só para os testes (e = 65537).
    pub const RSA_N: &str = "d047d13689071e6a32b8c6b25d2a862b496cb0a60c02d48c1ba4db023f434667f835366536bfd98e84bf72e8eb609e75c21659611e4b4e6be22e7de305fb3977c1c403f69a7bc97b4b814379bd941361918eeb6599587e15d3d1e3d9d86ea4f5ebeff5a92c3dae058bfdb15d53c742b3e29e0f6e58c5c024f4f7bcdf29cc675f";
    pub const RSA_D: &str = "5b58d41a0df9104ed55612d71163601ac60624677ee712df2c149e751ad7df9e23cefabf6346bb1cf57d9de127b2656d12258927be089b2957b6ba4182530f7d7a00897234ae6460edb36403b677103cb87e6bd711f0dd320376bc5875ed057924857f8ce36e7b51681ee4bffd7798461994d566ded0c8262c85ec6417aeff39";

    pub fn chave_teste() -> (Vec<u8>, Vec<u8>) {
        (hex(RSA_N), hex(RSA_D))
    }

    #[test]
    fn aes_vetor_fips197() {
        let aes = Aes::new(&hex("000102030405060708090a0b0c0d0e0f").try_into().unwrap());
        let mut b: [u8; 16] = hex("00112233445566778899aabbccddeeff").try_into().unwrap();
        aes.cifrar_bloco(&mut b);
        assert_eq!(b.to_vec(), hex("69c4e0d86a7b0430d8cdb78070b4c55a"));
        aes.decifrar_bloco(&mut b);
        assert_eq!(b.to_vec(), hex("00112233445566778899aabbccddeeff"));
    }

    #[test]
    fn aes_cbc_vetor_sp800_38a() {
        let aes = Aes::new(&hex("2b7e151628aed2a6abf7158809cf4f3c").try_into().unwrap());
        let iv: [u8; 16] = hex("000102030405060708090a0b0c0d0e0f").try_into().unwrap();
        let c = aes.cifrar_cbc(&iv, &hex("6bc1bee22e409f96e93d7e117393172aae2d8a571e03ac9c9eb76fac45af8e51"));
        assert_eq!(c, hex("7649abac8119b246cee98e9b12e9197d5086cb9b507219ee95db113a917678b2"));
    }

    #[test]
    fn aes_cbc_ida_e_volta_com_preenchimento() {
        let aes = Aes::new(b"chave-de-teste16");
        let iv = [7u8; 16];
        for tam in [10usize, 16, 32] {
            let corpo: Vec<u8> = (0..tam).map(|i| b'A' + (i % 26) as u8).collect();
            let c = aes.cifrar_cbc(&iv, &corpo);
            assert_eq!(c.len(), tam.div_ceil(16) * 16);
            assert_eq!(aes.decifrar_cbc(&iv, &c).unwrap(), corpo);
        }
        assert!(aes.decifrar_cbc(&iv, &[1, 2, 3]).is_none());
        let q = cifrar_corpo(&aes, b"66+RQ+00+R");
        assert_eq!(q.len(), 32);
        assert_eq!(decifrar_corpo(&aes, &q).unwrap(), b"66+RQ+00+R");
        assert_ne!(cifrar_corpo(&aes, b"x")[..16], cifrar_corpo(&aes, b"x")[..16], "IV novo a cada quadro");
    }

    #[test]
    fn base64_ida_e_volta() {
        assert_eq!(base64(b"Man"), "TWFu");
        assert_eq!(base64(b"Ma"), "TWE=");
        assert_eq!(base64(b"M"), "TQ==");
        assert_eq!(base64(&[1, 0, 1]), "AQAB");
        assert_eq!(de_base64("TWE=").unwrap(), b"Ma");
        assert_eq!(de_base64("AQAB").unwrap(), vec![1, 0, 1]);
        assert!(de_base64("@@").is_none());
    }

    #[test]
    fn modpow_pequeno() {
        assert_eq!(modpow(&[4], &[13], &[0x01, 0xF1]), vec![0x01, 0xBD]); // 4^13 mod 497 = 445
    }

    #[test]
    fn rsa_ida_e_volta_e_limite() {
        let (n, d) = chave_teste();
        let msg = b"1]admin]123456]q2V0b2RvU2VndXJvMTIz";
        let c = rsa_cifrar(&n, &[1, 0, 1], msg).unwrap();
        assert_eq!(c.len(), 128);
        assert_eq!(rsa_decifrar(&n, &d, &c).unwrap(), msg);
        assert!(rsa_cifrar(&n, &[1, 0, 1], &[b'x'; 118]).is_none());
    }

    #[test]
    fn aleatorios_sem_zero_e_variados() {
        let a = aleatorios_sem_zero(64);
        assert!(a.iter().all(|&b| b != 0));
        assert_ne!(a, aleatorios_sem_zero(64));
    }
}
