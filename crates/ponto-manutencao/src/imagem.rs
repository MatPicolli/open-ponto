//! Imagens dos cadastros (foto do funcionário, logotipo da empresa) em `<pasta_dados>/imagens/<nome>`,
//! trocadas com a interface como data URL.

use ponto_core::modulo::{arg, Contexto};
use serde_json::{json, Value};
use std::path::PathBuf;

const LIMITE: usize = 5 * 1024 * 1024;

/// Caminho do arquivo; `nome` são partes [A-Za-z0-9_.-] separadas por "/" (ex.: "fotos/12.jpg"),
/// nenhuma começando com "." — impede sair da pasta de imagens.
fn caminho(ctx: &Contexto, nome: &str) -> Result<PathBuf, String> {
    let ok = !nome.is_empty()
        && nome.split('/').all(|p| !p.is_empty() && !p.starts_with('.') && p.bytes().all(|b| b.is_ascii_alphanumeric() || b"_.-".contains(&b)));
    if !ok {
        return Err(format!("Nome de imagem inválido: {nome}"));
    }
    Ok(nome.split('/').fold(ctx.pasta_dados.join("imagens"), |c, p| c.join(p)))
}

/// Tipo MIME pelo conteúdo (o nome do arquivo não garante: a tela grava JPEG com nome ".png").
fn mime(b: &[u8]) -> Option<&'static str> {
    match b {
        [0x89, b'P', b'N', b'G', ..] => Some("image/png"),
        [0xFF, 0xD8, 0xFF, ..] => Some("image/jpeg"),
        [b'G', b'I', b'F', b'8', ..] => Some("image/gif"),
        [b'B', b'M', ..] => Some("image/bmp"),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("image/webp"),
        _ => None,
    }
}

/// `imagem_ler {nome}` → data URL, ou null se não existe.
pub fn ler(ctx: &Contexto, args: &Value) -> Result<Value, String> {
    let p = caminho(ctx, &arg::<String>(args, "nome")?)?;
    let b = match std::fs::read(&p) {
        Ok(b) => b,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Value::Null),
        Err(e) => return Err(format!("não foi possível ler {}: {e}", p.display())),
    };
    let m = mime(&b).ok_or_else(|| format!("{} não é uma imagem.", p.display()))?;
    Ok(json!(format!("data:{m};base64,{}", base64(&b))))
}

/// `imagem_salvar {nome, dados: "data:image/...;base64,..."}`: grava (substitui) o arquivo.
pub fn salvar(ctx: &Contexto, args: &Value) -> Result<Value, String> {
    let p = caminho(ctx, &arg::<String>(args, "nome")?)?;
    let dados: String = arg(args, "dados")?;
    let (cab, corpo) = dados.split_once(',').ok_or("Imagem inválida.")?;
    let tipo = cab.strip_prefix("data:").and_then(|c| c.strip_suffix(";base64")).ok_or("Imagem inválida.")?;
    let b = de_base64(corpo).ok_or("Imagem inválida.")?;
    if b.len() > LIMITE {
        return Err("A imagem passa de 5 MB.".into());
    }
    if mime(&b) != Some(tipo) {
        return Err("Formato de imagem não suportado (use PNG, JPEG, GIF, BMP ou WebP).".into());
    }
    if let Some(pai) = p.parent() {
        std::fs::create_dir_all(pai).map_err(|e| format!("não foi possível criar {}: {e}", pai.display()))?;
    }
    std::fs::write(&p, b).map_err(|e| format!("não foi possível gravar {}: {e}", p.display()))?;
    Ok(Value::Null)
}

/// `imagem_excluir {nome}`: apaga o arquivo (sem erro se não existe).
pub fn excluir(ctx: &Contexto, args: &Value) -> Result<Value, String> {
    let p = caminho(ctx, &arg::<String>(args, "nome")?)?;
    match std::fs::remove_file(&p) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(format!("não foi possível apagar {}: {e}", p.display())),
        _ => Ok(Value::Null),
    }
}

const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

fn base64(dados: &[u8]) -> String {
    let mut s = String::with_capacity(dados.len().div_ceil(3) * 4);
    for c in dados.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            s.push(if i <= c.len() { B64[(n >> (18 - 6 * i) & 63) as usize] as char } else { '=' });
        }
    }
    s
}

fn de_base64(texto: &str) -> Option<Vec<u8>> {
    let mut v = Vec::with_capacity(texto.len() / 4 * 3);
    let (mut acc, mut bits) = (0u32, 0);
    for ch in texto.bytes().filter(|b| !b.is_ascii_whitespace() && *b != b'=') {
        acc = (acc << 6 | B64.iter().position(|&b| b == ch)? as u32) & 0xFFFF;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            v.push((acc >> bits) as u8);
        }
    }
    Some(v)
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::testes_comum::{ctx_teste, Temp};
    use rusqlite::Connection;

    #[test]
    fn base64_ida_e_volta() {
        assert_eq!(base64(b"Man"), "TWFu");
        assert_eq!(base64(b"Ma"), "TWE=");
        let b: Vec<u8> = (0..=255).collect();
        assert_eq!(de_base64(&base64(&b)).unwrap(), b);
        assert!(de_base64("a*b").is_none());
    }

    #[test]
    fn salvar_ler_excluir_e_validar() {
        let t = Temp::novo();
        let cn = t.banco();
        let calc = |_: &Connection, _: i64, _: &str, _: &str| Err("x".to_string());
        let ctx = ctx_teste(&cn, &t, &calc);
        let jpeg = format!("data:image/jpeg;base64,{}", base64(&[0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3]));
        assert_eq!(ler(&ctx, &json!({"nome": "logos/empresa_1.png"})).unwrap(), Value::Null);
        salvar(&ctx, &json!({"nome": "logos/empresa_1.png", "dados": jpeg})).unwrap();
        assert!(t.0.join("imagens").join("logos").join("empresa_1.png").is_file());
        assert_eq!(ler(&ctx, &json!({"nome": "logos/empresa_1.png"})).unwrap(), json!(jpeg));
        excluir(&ctx, &json!({"nome": "logos/empresa_1.png"})).unwrap();
        excluir(&ctx, &json!({"nome": "logos/empresa_1.png"})).unwrap();
        assert_eq!(ler(&ctx, &json!({"nome": "logos/empresa_1.png"})).unwrap(), Value::Null);

        for nome in ["../x.jpg", "fotos/../../x.jpg", "/x.jpg", "fotos//x.jpg", "c:x.jpg", "a\\b.jpg", ".x", ""] {
            assert!(salvar(&ctx, &json!({"nome": nome, "dados": jpeg})).unwrap_err().contains("inválido"), "{nome}");
        }
        // tipo declarado diferente do conteúdo, ou conteúdo que não é imagem
        let html = format!("data:text/html;base64,{}", base64(b"<script>"));
        assert!(salvar(&ctx, &json!({"nome": "x.jpg", "dados": html})).is_err());
        let falso = format!("data:image/png;base64,{}", base64(&[0xFF, 0xD8, 0xFF, 0]));
        assert!(salvar(&ctx, &json!({"nome": "x.png", "dados": falso})).is_err());
        assert!(salvar(&ctx, &json!({"nome": "x.png", "dados": "sem virgula"})).is_err());
    }
}
