//! Backup automático agendado (Banco de Dados › Cópia de Segurança › Agendar).
//!
//! Configs (tabela `configs`): BackupAutoAtivo ("True"/"False"), BackupAutoPasta,
//! BackupAutoIntervaloHoras, BackupAutoManter, BackupAutoUltimo ("AAAA-MM-DDTHH:MM:SS", hora local)
//! e BackupAutoErro (texto da última falha; apagado quando um backup automático dá certo).
//! Não grava em `logs`: nenhuma ação de `logs_acoes` corresponde a backup.

use crate::banco::{copiar, gravar_config};
use crate::util::iso_hora;
use chrono::{Duration, NaiveDateTime};
use ponto_core::modulo::{arg, Contexto};
use rusqlite::{Connection, OptionalExtension};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

/// Intervalos oferecidos na tela, em horas (1 hora ... 7 dias).
pub const INTERVALOS: [i64; 7] = [1, 2, 4, 6, 12, 24, 168];
const PREFIXO: &str = "Ponto_auto_";
const FORMATO: &str = "%Y-%m-%dT%H:%M:%S";

#[derive(Debug, Clone, PartialEq)]
pub struct Config {
    pub ativo: bool,
    pub pasta: String,
    pub intervalo_horas: i64,
    pub manter: usize,
    pub ultimo: Option<NaiveDateTime>,
}

fn erro(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn ler(cn: &Connection, nome: &str) -> Result<Option<String>, String> {
    let v: Option<Option<String>> = cn.query_row("SELECT valor FROM configs WHERE nome = ?1", [nome], |r| r.get(0)).optional().map_err(erro)?;
    Ok(v.flatten())
}

fn ler_config(cn: &Connection) -> Result<Config, String> {
    let num = |nome: &str, padrao: i64| -> Result<i64, String> { Ok(ler(cn, nome)?.and_then(|v| v.trim().parse().ok()).filter(|n| *n > 0).unwrap_or(padrao)) };
    Ok(Config {
        ativo: ler(cn, "BackupAutoAtivo")?.as_deref() == Some("True"),
        pasta: ler(cn, "BackupAutoPasta")?.unwrap_or_default().trim().to_string(),
        // Só os intervalos da tela: um valor gigante estouraria a soma de datas (pânico com o banco travado).
        intervalo_horas: Some(num("BackupAutoIntervaloHoras", 24)?).filter(|h| INTERVALOS.contains(h)).unwrap_or(24),
        manter: num("BackupAutoManter", 30)? as usize,
        ultimo: ler(cn, "BackupAutoUltimo")?.and_then(|v| NaiveDateTime::parse_from_str(v.trim(), FORMATO).ok()),
    })
}

/// Hora em que o próximo backup fica devido; `None` se nunca rodou (já está devido).
pub fn proximo(c: &Config) -> Option<NaiveDateTime> {
    c.ultimo.map(|u| u + Duration::hours(c.intervalo_horas))
}

/// Está na hora? Ativo, com pasta, e nunca rodou, o intervalo já passou ou o último está no
/// futuro (relógio do computador voltou; sem isso os backups parariam até alcançá-lo).
pub fn devido(c: &Config, agora: NaiveDateTime) -> bool {
    c.ativo && !c.pasta.is_empty() && (proximo(c).is_none_or(|p| p <= agora) || c.ultimo.is_some_and(|u| u > agora))
}

/// Só `Ponto_auto_AAAA-MM-DD_HHMM.bak` (o nome que [`nome_arquivo`] gera) é cópia automática.
fn eh_copia_automatica(nome: &str) -> bool {
    nome.strip_prefix(PREFIXO)
        .and_then(|r| r.strip_suffix(".bak"))
        .is_some_and(|m| m.len() == 15 && NaiveDateTime::parse_from_str(m, "%Y-%m-%d_%H%M").is_ok())
}

/// `Ponto_auto_AAAA-MM-DD_HHMM.bak`: a ordem alfabética dos nomes é a cronológica.
pub fn nome_arquivo(agora: NaiveDateTime) -> String {
    format!("{PREFIXO}{}.bak", agora.format("%Y-%m-%d_%H%M"))
}

/// Mantém só os `manter` arquivos `Ponto_auto_*.bak` mais novos da pasta; nada mais é tocado.
/// Devolve quantos apagou.
pub fn podar(pasta: &Path, manter: usize) -> Result<usize, String> {
    let mut nomes: Vec<String> = std::fs::read_dir(pasta)
        .map_err(|e| format!("não foi possível ler a pasta {}: {e}", pasta.display()))?
        .flatten()
        .filter(|e| e.path().is_file())
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| eh_copia_automatica(n))
        .collect();
    nomes.sort();
    let excesso = nomes.len().saturating_sub(manter);
    for n in &nomes[..excesso] {
        std::fs::remove_file(pasta.join(n)).map_err(|e| format!("não foi possível apagar a cópia antiga {n}: {e}"))?;
    }
    Ok(excesso)
}

fn agora_local(cn: &Connection) -> Result<NaiveDateTime, String> {
    // O chrono do projeto não tem relógio local; o SQLite tem.
    let s: String = cn.query_row("SELECT strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime')", [], |r| r.get(0)).map_err(erro)?;
    NaiveDateTime::parse_from_str(&s, FORMATO).map_err(erro)
}

fn executar(cn: &Connection, c: &Config, agora: NaiveDateTime) -> Result<PathBuf, String> {
    let pasta = Path::new(&c.pasta);
    std::fs::create_dir_all(pasta).map_err(|e| format!("não foi possível criar a pasta {}: {e}", pasta.display()))?;
    let arquivo = pasta.join(nome_arquivo(agora));
    copiar(cn, &arquivo)?;
    gravar_config(cn, "BackupAutoUltimo", &iso_hora(agora))?;
    podar(pasta, c.manter).map_err(|e| format!("a cópia foi feita, mas {e}"))?;
    cn.execute("DELETE FROM configs WHERE nome = 'BackupAutoErro'", []).map_err(erro)?;
    Ok(arquivo)
}

/// Para o agendador do app: faz o backup automático se estiver na hora (`Ok(None)` = nada a fazer).
/// Uma falha é gravada em BackupAutoErro e devolvida; nunca entra em pânico.
pub fn backup_automatico_se_devido(cn: &Connection) -> Result<Option<PathBuf>, String> {
    let agora = agora_local(cn)?;
    let c = ler_config(cn)?;
    if !devido(&c, agora) {
        return Ok(None);
    }
    executar(cn, &c, agora).map(Some).map_err(|e| {
        let _ = gravar_config(cn, "BackupAutoErro", &format!("{} - {e}", agora.format("%d/%m/%Y %H:%M")));
        e
    })
}

/// `backup_auto_ler {}` → `{ativo, pasta, intervalo_horas, manter, ultimo, erro}`
/// (`ultimo` em "AAAA-MM-DDTHH:MM:SS" ou null).
pub fn ler_acao(ctx: &Contexto) -> Result<Value, String> {
    let c = ler_config(ctx.db)?;
    Ok(json!({
        "ativo": c.ativo,
        "pasta": c.pasta,
        "intervalo_horas": c.intervalo_horas,
        "manter": c.manter,
        "ultimo": c.ultimo.map(iso_hora),
        "erro": ler(ctx.db, "BackupAutoErro")?.filter(|e| !e.is_empty()),
    }))
}

/// `backup_auto_salvar {ativo, pasta, intervalo_horas, manter}`: valida (pasta absoluta,
/// existente ou que dê para criar, quando ativo) e grava as configs.
pub fn salvar_acao(ctx: &Contexto, args: &Value) -> Result<Value, String> {
    let ativo: bool = arg(args, "ativo")?;
    let pasta = arg::<String>(args, "pasta")?.trim().to_string();
    let intervalo: i64 = arg(args, "intervalo_horas")?;
    let manter: i64 = arg(args, "manter")?;
    if !INTERVALOS.contains(&intervalo) {
        return Err(format!("Intervalo inválido: {intervalo} horas."));
    }
    if !(1..=999).contains(&manter) {
        return Err("A quantidade de cópias a manter deve ser de 1 a 999.".into());
    }
    if ativo {
        if pasta.is_empty() {
            return Err("Informe a pasta do backup automático.".into());
        }
        if !Path::new(&pasta).is_absolute() {
            return Err(format!("Informe o caminho completo da pasta (ex.: C:\\Backups): {pasta}"));
        }
        std::fs::create_dir_all(&pasta).map_err(|e| format!("Não foi possível criar a pasta {pasta}: {e}"))?;
    }
    gravar_config(ctx.db, "BackupAutoAtivo", if ativo { "True" } else { "False" })?;
    gravar_config(ctx.db, "BackupAutoPasta", &pasta)?;
    gravar_config(ctx.db, "BackupAutoIntervaloHoras", &intervalo.to_string())?;
    gravar_config(ctx.db, "BackupAutoManter", &manter.to_string())?;
    Ok(Value::Null)
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::testes_comum::{ctx_teste, Temp};

    fn t(s: &str) -> NaiveDateTime {
        NaiveDateTime::parse_from_str(s, FORMATO).unwrap()
    }

    fn cfg(ultimo: Option<&str>) -> Config {
        Config { ativo: true, pasta: "C:\\Backups".into(), intervalo_horas: 6, manter: 3, ultimo: ultimo.map(t) }
    }

    #[test]
    fn decide_se_esta_na_hora() {
        let agora = t("2026-03-02T12:00:00");
        assert!(devido(&cfg(None), agora), "nunca rodou");
        assert!(devido(&cfg(Some("2026-03-02T06:00:00")), agora), "exatamente no intervalo");
        assert!(!devido(&cfg(Some("2026-03-02T06:00:01")), agora));
        assert!(devido(&cfg(Some("2026-03-02T12:00:01")), agora), "último no futuro: relógio voltou");
        assert!(devido(&cfg(Some("2026-02-20T06:00:00")), agora), "atrasado (app fechado)");
        assert!(!devido(&Config { ativo: false, ..cfg(None) }, agora));
        assert!(!devido(&Config { pasta: String::new(), ..cfg(None) }, agora));
        assert_eq!(proximo(&cfg(Some("2026-03-02T20:00:00"))), Some(t("2026-03-03T02:00:00")));
        assert_eq!(nome_arquivo(t("2026-03-02T09:05:59")), "Ponto_auto_2026-03-02_0905.bak");
    }

    #[test]
    fn poda_so_as_copias_automaticas_mais_antigas() {
        let tmp = Temp::novo();
        let p = tmp.0.join("bk");
        std::fs::create_dir_all(p.join("Ponto_auto_pasta.bak")).unwrap();
        let nomes = ["Ponto_auto_2026-01-01_0000.bak", "Ponto_auto_2026-01-02_0000.bak", "Ponto_auto_2025-12-31_2359.bak", "Ponto_auto_2026-01-03_0000.bak"];
        for n in nomes.iter().chain(&["Ponto_2026-01-01.bak", "Ponto_auto_2026-01-01_0000.bak.tmp", "Ponto_auto_meu.bak", "Ponto_auto_2026-01-01_000.bak", "outro.txt"]) {
            std::fs::write(p.join(n), "x").unwrap();
        }
        assert_eq!(podar(&p, 2).unwrap(), 2);
        let mut ficou: Vec<String> = std::fs::read_dir(&p).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        ficou.sort();
        assert_eq!(
            ficou,
            [
                "Ponto_2026-01-01.bak",
                "Ponto_auto_2026-01-01_000.bak",
                "Ponto_auto_2026-01-01_0000.bak.tmp",
                "Ponto_auto_2026-01-02_0000.bak",
                "Ponto_auto_2026-01-03_0000.bak",
                "Ponto_auto_meu.bak",
                "Ponto_auto_pasta.bak",
                "outro.txt"
            ]
        );
        assert_eq!(podar(&p, 5).unwrap(), 0);
    }

    #[test]
    fn salva_config_e_faz_o_backup_quando_devido() {
        let tmp = Temp::novo();
        let cn = tmp.banco();
        let calc = |_: &Connection, _: i64, _: &str, _: &str| Err("sem cálculo".to_string());
        let ctx = ctx_teste(&cn, &tmp, &calc);
        let pasta = tmp.0.join("auto").display().to_string();
        assert!(salvar_acao(&ctx, &json!({"ativo": true, "pasta": "", "intervalo_horas": 6, "manter": 2})).is_err());
        assert!(salvar_acao(&ctx, &json!({"ativo": true, "pasta": "relativa", "intervalo_horas": 6, "manter": 2})).is_err());
        assert!(salvar_acao(&ctx, &json!({"ativo": true, "pasta": pasta, "intervalo_horas": 5, "manter": 2})).is_err());
        assert!(salvar_acao(&ctx, &json!({"ativo": true, "pasta": pasta, "intervalo_horas": 6, "manter": 0})).is_err());
        assert_eq!(backup_automatico_se_devido(&cn).unwrap(), None, "desativado");

        salvar_acao(&ctx, &json!({"ativo": true, "pasta": pasta, "intervalo_horas": 6, "manter": 2})).unwrap();
        gravar_config(&cn, "BackupAutoErro", "falha antiga").unwrap();
        let arq = backup_automatico_se_devido(&cn).unwrap().expect("nunca rodou: devido");
        assert!(arq.is_file() && arq.file_name().unwrap().to_string_lossy().starts_with("Ponto_auto_"));
        let r = ler_acao(&ctx).unwrap();
        assert_eq!(r["erro"], Value::Null);
        assert!(r["ultimo"].is_string());
        assert_eq!(backup_automatico_se_devido(&cn).unwrap(), None, "acabou de rodar");

        // intervalo fora da lista (config editada à mão) não pode estourar a soma de datas
        gravar_config(&cn, "BackupAutoIntervaloHoras", &i64::MAX.to_string()).unwrap();
        assert_eq!(ler_config(&cn).unwrap().intervalo_horas, 24);
        assert_eq!(backup_automatico_se_devido(&cn).unwrap(), None);

        // pasta que não dá para criar (um arquivo no caminho): erro gravado, nada quebra
        let bloqueio = tmp.0.join("arquivo");
        std::fs::write(&bloqueio, "x").unwrap();
        gravar_config(&cn, "BackupAutoPasta", &bloqueio.join("sub").display().to_string()).unwrap();
        gravar_config(&cn, "BackupAutoUltimo", "2000-01-01T00:00:00").unwrap();
        assert!(backup_automatico_se_devido(&cn).is_err());
        assert!(ler_acao(&ctx).unwrap()["erro"].as_str().unwrap().contains("não foi possível criar a pasta"));
    }
}
