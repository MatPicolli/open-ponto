//! Equipamento do banco e sua configuração de comunicação (spec 04 §A11):
//! `equipamentos.config` guarda linhas `Chave=Valor` como o antigo `NNNNN.cfg`.

use crate::cliente::{Config, Modelo};
use rusqlite::{params, Connection, OptionalExtension};

/// Valor de uma chave (sem diferenciar maiúsculas).
pub fn cfg_ler<'a>(cfg: &'a str, chave: &str) -> Option<&'a str> {
    cfg.lines().find_map(|l| l.split_once('=').filter(|(k, _)| k.trim().eq_ignore_ascii_case(chave)).map(|(_, v)| v))
}

pub fn cfg_sim(cfg: &str, chave: &str) -> bool {
    cfg_ler(cfg, chave).is_some_and(|v| v.trim().eq_ignore_ascii_case("true") || v.trim() == "1")
}

/// Troca só a linha da chave (preservando a ordem) ou acrescenta no fim. CRLF.
pub fn cfg_gravar(cfg: &str, chave: &str, valor: &str) -> String {
    let mut achou = false;
    let mut linhas: Vec<String> = cfg
        .lines()
        .map(|l| match l.split_once('=') {
            Some((k, _)) if !achou && k.trim().eq_ignore_ascii_case(chave) => {
                achou = true;
                format!("{}={valor}", k.trim())
            }
            _ => l.to_string(),
        })
        .collect();
    if !achou {
        linhas.push(format!("{chave}={valor}"));
    }
    linhas.join("\r\n")
}

/// Grava uma chave relendo o config do banco (não sobrescreve mudanças feitas por outra tela).
pub fn salvar_config(db: &Connection, id: i64, chave: &str, valor: &str) -> Result<(), String> {
    let atual: Option<String> =
        db.query_row("SELECT config FROM equipamentos WHERE id = ?1", [id], |r| r.get(0)).map_err(|e| e.to_string())?;
    let novo = cfg_gravar(atual.as_deref().unwrap_or(""), chave, valor);
    db.execute("UPDATE equipamentos SET config = ?1 WHERE id = ?2", params![novo, id]).map_err(|e| e.to_string())?;
    Ok(())
}

/// Data/hora local do PC, "AAAA-MM-DDTHH:MM:SS" (via SQLite: o chrono do projeto não tem relógio).
pub fn agora(db: &Connection) -> Result<String, String> {
    db.query_row("SELECT strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime')", [], |r| r.get(0)).map_err(|e| e.to_string())
}

pub struct Equip {
    pub id: i64,
    pub codigo: String,
    pub tipo: Option<i64>,
    pub ip: String,
    pub empresa_id: Option<i64>,
    pub serial_rep: String,
    pub config: String,
}

impl Equip {
    pub fn carregar(db: &Connection, id: i64) -> Result<Equip, String> {
        db.query_row(
            "SELECT id, COALESCE(codigo,''), tipo, COALESCE(ip,''), empresa_id, COALESCE(serial_rep,''), COALESCE(config,'')
             FROM equipamentos WHERE id = ?1",
            [id],
            |r| {
                Ok(Equip {
                    id: r.get(0)?,
                    codigo: r.get(1)?,
                    tipo: r.get(2)?,
                    ip: r.get(3)?,
                    empresa_id: r.get(4)?,
                    serial_rep: r.get(5)?,
                    config: r.get(6)?,
                })
            },
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| format!("Equipamento {id} não encontrado"))
    }

    pub fn conexao(&self) -> Result<Config, String> {
        let c = &self.config;
        let modelo = cfg_ler(c, "Modelo")
            .and_then(Modelo::de_nome)
            .or_else(|| self.tipo.and_then(Modelo::de_tipo))
            .ok_or("Modelo de equipamento não suportado nesta versão")?;
        let ip = if self.ip.trim().is_empty() { cfg_ler(c, "IPEquipamento").unwrap_or("") } else { &self.ip };
        let porta = match cfg_ler(c, "PortaTCP") {
            Some(p) => p.trim().parse().unwrap_or(0),
            None => 3000,
        };
        Ok(Config {
            ip: ip.trim().to_string(),
            porta,
            modelo,
            portaria671: cfg_sim(c, "Portaria671"),
            usuario: cfg_ler(c, "Usuario").unwrap_or("").to_string(),
            senha: cfg_ler(c, "SenhaUsuario").unwrap_or("").to_string(),
            ignorar_checksum: cfg_sim(c, "IgnorarChecksum"),
        })
    }

    /// Último NSR coletado: `UltimoNSR` do config ou, se maior, o maior NSR de marcação já
    /// importado do equipamento (A11.3-3; cobre bancos migrados sem config).
    pub fn ultimo_nsr(&self, db: &Connection) -> Result<u64, String> {
        let cfg = cfg_ler(&self.config, "UltimoNSR").and_then(|v| v.trim().parse::<u64>().ok()).unwrap_or(0);
        let banco: Option<i64> = db
            .query_row(
                "SELECT MAX(CAST(nsr AS INTEGER)) FROM fonte_dados WHERE equipamento_id = ?1 AND tipo_registro IN (0, 3)",
                [self.id],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        Ok(cfg.max(banco.unwrap_or(0).max(0) as u64))
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn config_chave_valor() {
        let c = "Modelo=Hexa\r\nultimonsr=10\r\nPortaTCP=3000";
        assert_eq!(cfg_ler(c, "UltimoNSR"), Some("10"));
        assert_eq!(cfg_gravar(c, "UltimoNSR", "12"), "Modelo=Hexa\r\nultimonsr=12\r\nPortaTCP=3000");
        assert_eq!(cfg_gravar("", "StatusBobina", "Normal"), "StatusBobina=Normal");
        assert!(cfg_sim("Portaria671=True", "portaria671"));
        assert!(!cfg_sim("Portaria671=False", "Portaria671"));
    }

    /// Banco real (somente leitura, se existir): o equipamento ativo deve mapear para Hexa e
    /// ter um último NSR vindo de `fonte_dados`, já que o config migrado está vazio.
    #[test]
    fn banco_real_equipamento_ativo() {
        let caminho = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../referencia/ponto.db");
        let Ok(db) = Connection::open_with_flags(&caminho, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY) else { return };
        let Ok(eq) = Equip::carregar(&db, 2) else { return };
        let cfg = eq.conexao().unwrap();
        assert_eq!(cfg.modelo, Modelo::Hexa);
        assert!(!cfg.ip.is_empty());
        assert!(eq.ultimo_nsr(&db).unwrap() > 0);
        assert!(Equip::carregar(&db, 1).unwrap().conexao().is_err(), "tipo 15 não é suportado");
    }
}
