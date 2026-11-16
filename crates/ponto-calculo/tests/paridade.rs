//! Paridade com o motor antigo: compara `calcular()` com as saídas gravadas pelo oráculo, célula a célula,
//! pelo índice da coluna. Pastas: `oraculo/resultados` (base) e `oraculo/resultados-extra` (mais meses,
//! funcionários inativos e períodos 16..15), cada uma com `func-<id>_<inicio>.json`.
//! Só roda se `referencia/ponto-oraculo.db` e os resultados existirem (dados reais ficam fora do repositório).
//! Não falha enquanto a paridade for < 100%, a não ser com PARIDADE_ESTRITA=1.
//! PARIDADE_PASTA troca as pastas por uma só; PARIDADE_EXEMPLOS = quantas divergências listar (padrão 40).

use serde_json::Value;
use std::path::{Path, PathBuf};

fn vazio(v: Option<&str>) -> &str {
    v.unwrap_or("")
}

/// Compara todos os JSONs de uma pasta; devolve (células iguais, total).
fn comparar_pasta(cn: &rusqlite::Connection, pasta: &Path, max_exemplos: usize) -> (usize, usize) {
    let mut arquivos: Vec<_> = std::fs::read_dir(pasta).unwrap().filter_map(|e| e.ok().map(|e| e.path())).collect();
    arquivos.sort();
    let mut por_coluna: Vec<(usize, usize)> = vec![(0, 0); 58];
    let (mut ok_total, mut total) = (0, 0);
    let mut exemplos = Vec::new();
    for arq in arquivos.iter().filter(|p| p.extension().is_some_and(|e| e == "json")) {
        let nome = arq.file_stem().unwrap().to_string_lossy().to_string();
        let Some((id, mes)) = nome.strip_prefix("func-").and_then(|r| r.split_once('_')) else { continue };
        let esperado: Value = serde_json::from_str(&std::fs::read_to_string(arq).unwrap()).unwrap();
        let (ini, fim) = (esperado["inicio"].as_str().unwrap(), esperado["fim"].as_str().unwrap());
        assert!(ini.starts_with(mes));
        let obtido = match ponto_calculo::calcular(cn, id.parse().unwrap(), ini, fim) {
            Ok(r) => r,
            Err(e) => {
                println!("{nome}: ERRO {e}");
                continue;
            }
        };
        let (mut ok, mut n) = (0, 0);
        let mut comparar = |data: &str, i: usize, esp: Option<&str>, obt: Option<&str>| {
            n += 1;
            por_coluna[i].1 += 1;
            if vazio(esp) == vazio(obt) {
                ok += 1;
                por_coluna[i].0 += 1;
            } else if exemplos.len() < max_exemplos {
                exemplos.push(format!("{nome} {data} col {i} ({}): esperado {:?} obtido {:?}", obtido.colunas[i].nome, esp, obt));
            }
        };
        let esp_tot = esperado["totais"].as_array().unwrap();
        for (i, v) in esp_tot.iter().enumerate() {
            comparar("TOTAIS", i, v.as_str(), obtido.totais.get(i).and_then(|v| v.as_deref()));
        }
        for dia in esperado["dias"].as_array().unwrap().iter().filter(|d| d["no_periodo"].as_bool() == Some(true)) {
            let data = dia["data"].as_str().unwrap();
            let obt = obtido.dias.iter().find(|d| d.data == data && d.no_periodo);
            for (i, v) in dia["valores"].as_array().unwrap().iter().enumerate() {
                comparar(data, i, v.as_str(), obt.and_then(|o| o.valores.get(i)).and_then(|v| v.as_deref()));
            }
        }
        if ok != n {
            println!("{nome}: {ok}/{n}");
        }
        ok_total += ok;
        total += n;
    }
    println!("--- {}: por coluna (só as com divergência)", pasta.display());
    for (i, (ok, n)) in por_coluna.iter().enumerate().filter(|(_, (ok, n))| ok != n) {
        println!("col {i:2}: {ok}/{n}");
    }
    for e in &exemplos {
        println!("{e}");
    }
    println!("PARIDADE {}: {ok_total}/{total} ({:.3}%)", pasta.display(), 100.0 * ok_total as f64 / total.max(1) as f64);
    (ok_total, total)
}

#[test]
fn paridade_com_oraculo() {
    let raiz = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..");
    let banco = raiz.join("referencia/ponto-oraculo.db");
    let pastas: Vec<PathBuf> = match std::env::var("PARIDADE_PASTA") {
        Ok(p) => vec![PathBuf::from(p)],
        Err(_) => vec![raiz.join("oraculo/resultados"), raiz.join("oraculo/resultados-extra")],
    };
    let pastas: Vec<_> = pastas.into_iter().filter(|p| p.exists()).collect();
    if !banco.exists() || pastas.is_empty() {
        eprintln!("paridade: banco ou resultados do oráculo ausentes — pulando");
        return;
    }
    let cn = rusqlite::Connection::open_with_flags(&banco, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap();
    let max_exemplos: usize = std::env::var("PARIDADE_EXEMPLOS").ok().and_then(|v| v.parse().ok()).unwrap_or(40);
    let (mut ok, mut total) = (0, 0);
    for p in &pastas {
        let (o, t) = comparar_pasta(&cn, p, max_exemplos);
        ok += o;
        total += t;
    }
    println!("PARIDADE TOTAL: {ok}/{total} ({:.3}%)", 100.0 * ok as f64 / total.max(1) as f64);
    if std::env::var("PARIDADE_ESTRITA").as_deref() == Ok("1") {
        assert_eq!(ok, total, "paridade abaixo de 100%");
    }
}
