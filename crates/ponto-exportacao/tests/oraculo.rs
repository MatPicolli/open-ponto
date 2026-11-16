//! Teste opcional com os dados reais: layouts de `referencia/ponto-oraculo.db` e resultados de cálculo
//! do oráculo (`oraculo/resultados/*.json`). Pula sem falhar quando os arquivos não existem.
//! Nada de dado pessoal é impresso ou comparado; só formatos, tamanhos e somas.

use ponto_core::modulo::{Contexto, ResultadoCalculo};
use rusqlite::{Connection, OpenFlags};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

fn raiz() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn ler_oraculo(f: i64, ini: &str) -> Result<ResultadoCalculo, String> {
    let p = raiz().join(format!("oraculo/resultados/func-{f}_{}.json", &ini[..7]));
    let s = std::fs::read_to_string(&p).map_err(|e| format!("{}: {e}", p.display()))?;
    serde_json::from_str(&s).map_err(|e| e.to_string())
}

fn calcular(_: &Connection, f: i64, ini: &str, _: &str) -> Result<ResultadoCalculo, String> {
    ler_oraculo(f, ini)
}

#[test]
fn layouts_reais_com_resultados_do_oraculo() {
    let banco = raiz().join("referencia/ponto-oraculo.db");
    let pasta = raiz().join("oraculo/resultados");
    if !banco.exists() || !pasta.exists() {
        eprintln!("dados reais ausentes; teste pulado");
        return;
    }
    let cn = Connection::open_with_flags(&banco, OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap();
    let ids: Vec<i64> = std::fs::read_dir(&pasta)
        .unwrap()
        .filter_map(|e| {
            let n = e.ok()?.file_name().into_string().ok()?;
            n.strip_suffix("_2026-10.json")?.strip_prefix("func-")?.parse().ok()
        })
        .collect();
    assert!(!ids.is_empty());
    let calc = calcular;
    let ctx = Contexto { db: &cn, caminho_db: &banco, pasta_dados: &pasta, calcular: &calc, progresso: &ponto_core::modulo::sem_progresso, cancelado: &ponto_core::modulo::NUNCA_CANCELADO };
    let colunas = json!([{"coluna": "Normais", "evento": "001"}, {"coluna": "Faltas", "evento": "002"}, {"coluna": "Extras", "evento": "003"}, {"coluna": "DSR", "evento": "004"}]);
    let previa = |layout: &str| -> Vec<String> {
        let r = ponto_exportacao::despachar(
            &ctx,
            "previa_calculos",
            json!({"layout_id": layout, "inicio": "2026-10-01", "fim": "2026-10-31", "funcionario_ids": ids, "colunas": colunas, "decimais": false, "incluir_eventos": true}),
        )
        .unwrap();
        serde_json::from_value(r["linhas"].clone()).unwrap()
    };

    // soma esperada de Normais (minutos) pelos totais do oráculo
    let normais: i64 = ids
        .iter()
        .map(|&f| {
            let r = ler_oraculo(f, "2026-10-01").unwrap();
            let i = r.colunas.iter().position(|c| c.nome == "Normais").unwrap();
            r.totais[i].as_deref().and_then(ponto_exportacao::texto::minutos).unwrap_or(0)
        })
        .sum();

    let alter = previa("Alterdata");
    assert!(!alter.is_empty() && alter.len() <= ids.len() * 4);
    assert!(alter.iter().all(|l| l.len() == 60 && l.ends_with('F') && &l[11..23] == "011026311026"));
    let soma: i64 = alter.iter().filter(|l| &l[37..40] == "001").map(|l| l[40..54].parse::<i64>().unwrap()).sum();
    assert_eq!(soma, normais);

    let meta = previa("Metadados");
    assert_eq!(meta[0], "*** 01102026 31102026");
    assert!(meta[1..].iter().all(|l| l.len() == 25 && l.chars().all(|c| c.is_ascii_digit())));

    let micro = previa("Microsiga");
    assert!(micro.iter().all(|l| l.len() == 16 && &l[9..10] == "H" && &l[13..14] == "."));

    let rm = previa("RM Folha");
    assert_eq!(rm[0], "RM FOLHA");
    assert!(rm[1..].iter().all(|l| l.chars().count() == 62 && l.ends_with('N') && &l[23..25] == "10"));
    assert_eq!(alter.len(), micro.len());

    // arquivo de verdade, em pasta temporária
    let arq = std::env::temp_dir().join(format!("ponto-exportacao-oraculo-{}.txt", std::process::id()));
    let r = ponto_exportacao::despachar(
        &ctx,
        "exportar_calculos",
        json!({"layout_id": "Microsiga", "inicio": "2026-10-01", "fim": "2026-10-31", "funcionario_ids": ids, "colunas": colunas, "decimais": true, "caminho": arq.to_str().unwrap()}),
    )
    .unwrap();
    assert_eq!(std::fs::read(&arq).unwrap().len(), micro.len() * 18);
    assert!(r["funcionarios"].as_u64().unwrap() as usize <= ids.len());
    std::fs::remove_file(&arq).ok();

    // AFDT e ACJEF da empresa do primeiro funcionário do oráculo
    let empresa: i64 = cn.query_row("SELECT empresa_id FROM funcionarios WHERE id = ?", [ids[0]], |r| r.get(0)).unwrap();
    for acao in ["gerar_afdt", "gerar_acjef"] {
        let arq = std::env::temp_dir().join(format!("ponto-exportacao-{acao}-{}.txt", std::process::id()));
        let r: Value = ponto_exportacao::despachar(
            &ctx,
            acao,
            json!({"empresa_id": empresa, "inicio": "2026-10-01", "fim": "2026-10-31", "funcionario_ids": ids, "caminho": arq.to_str().unwrap(), "gerado_em": "2026-11-16T10:00:00"}),
        )
        .unwrap();
        let b = std::fs::read(&arq).unwrap();
        std::fs::remove_file(&arq).ok();
        let linhas: Vec<&[u8]> = b.split(|&c| c == b'\n').filter(|l| !l.is_empty()).collect();
        assert_eq!(linhas.len() as u64, r["linhas"].as_u64().unwrap());
        assert!(linhas.iter().all(|l| l.ends_with(b"\r")));
        assert_eq!(linhas[0].len(), 216, "cabeçalho");
        assert_eq!(*linhas.last().unwrap(), b"9999999999\r");
        let corpo = &linhas[1..linhas.len() - 1];
        assert!(!corpo.is_empty(), "{acao} sem registros");
        for (i, l) in corpo.iter().enumerate() {
            assert_eq!(&l[..9], format!("{:09}", i + 1).as_bytes());
            let esperado = match (acao, l[9]) {
                ("gerar_afdt", b'2') => 156,
                ("gerar_acjef", b'2') => 31,
                ("gerar_acjef", b'3') => 92,
                _ => panic!("registro inesperado em {acao}"),
            };
            assert_eq!(l.len(), esperado, "{acao} registro {}", i + 1);
        }
    }
}
