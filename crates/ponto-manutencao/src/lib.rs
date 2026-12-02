//! Módulo manutencao do Ponto Livre: cópia de segurança, restauração, compactação, importação do
//! sistema antigo, alterações em massa e arquivamento de cálculos.
//!
//! Ações (`despachar`), todas com argumentos em JSON; `agora` ("AAAA-MM-DDTHH:MM:SS", hora local
//! da interface) é opcional onde há data/hora de gravação:
//! - `info {}` → `{caminho_db, pasta_dados, pasta_backups, tamanho_bytes}`
//! - `backup`, `restaurar`, `compactar`, `importar_legado` — ver [`banco`]
//! - `backup_auto_ler {}`, `backup_auto_salvar {...}` — ver [`backup_auto`]; o agendador do app
//!   chama [`backup_automatico_se_devido`]
//! - `acoes_em_massa {}` → `[{id, nome}]`; `alteracoes_em_massa` — ver [`massa`]
//! - `arquivar_calculos`, `desarquivar`, `periodos_arquivados` — ver [`arquivo`]
//! - `calculadora_sistema {}` abre a calculadora do Windows
//! - `excluir_funcionario {id}` → `{excluidos, fonte_dados}`; `limpar_logs {antes_de}` → número apagado — ver [`cadastros`]
//! - `imagem_ler {nome}` → data URL | null; `imagem_salvar {nome, dados}`; `imagem_excluir {nome}` — ver [`imagem`]

mod arquivo;
mod backup_auto;
mod banco;
mod cadastros;
mod imagem;
mod massa;
mod util;

pub use backup_auto::backup_automatico_se_devido;
pub use banco::aplicar_restauracao_pendente;

use ponto_core::modulo::Contexto;
use serde_json::Value;

/// Porta de entrada do módulo (ver `ponto_core::modulo`).
pub fn despachar(ctx: &Contexto, acao: &str, args: Value) -> Result<Value, String> {
    match acao {
        "info" => banco::info(ctx),
        "backup" => banco::backup(ctx, &args),
        "restaurar" => banco::restaurar(ctx, &args),
        "compactar" => banco::compactar(ctx),
        "backup_auto_ler" => backup_auto::ler_acao(ctx),
        "backup_auto_salvar" => backup_auto::salvar_acao(ctx, &args),
        "importar_legado" => banco::importar_legado(ctx, &args),
        "acoes_em_massa" => Ok(massa::acoes()),
        "alteracoes_em_massa" => massa::executar(ctx, &args),
        "arquivar_calculos" => arquivo::arquivar(ctx, &args),
        "desarquivar" => arquivo::desarquivar(ctx, &args),
        "periodos_arquivados" => arquivo::listar(ctx),
        "excluir_funcionario" => cadastros::excluir_funcionario(ctx, &args),
        "limpar_logs" => cadastros::limpar_logs(ctx, &args),
        "listar_logs" => cadastros::listar_logs(ctx, &args),
        "imagem_ler" => imagem::ler(ctx, &args),
        "imagem_salvar" => imagem::salvar(ctx, &args),
        "imagem_excluir" => imagem::excluir(ctx, &args),
        // Tela Principal > Calculadora > "Calculadora do sistema".
        "calculadora_sistema" => std::process::Command::new("calc.exe").spawn().map(|_| Value::Null).map_err(|e| format!("Não foi possível abrir a calculadora do sistema: {e}")),
        _ => Err(format!("manutencao: ação desconhecida: {acao}")),
    }
}

#[cfg(test)]
mod testes_comum {
    use ponto_core::modulo::{Calcular, Contexto};
    use rusqlite::Connection;
    use std::path::PathBuf;

    /// Pasta temporária com um banco novo (`ponto.db`), apagada no fim do teste.
    pub struct Temp(pub PathBuf, PathBuf);

    impl Temp {
        pub fn novo() -> Self {
            use std::sync::atomic::{AtomicU32, Ordering};
            static N: AtomicU32 = AtomicU32::new(0);
            let p = std::env::temp_dir().join(format!("ponto-manutencao-teste-{}-{}", std::process::id(), N.fetch_add(1, Ordering::SeqCst)));
            let _ = std::fs::remove_dir_all(&p);
            std::fs::create_dir_all(&p).unwrap();
            let db = p.join("ponto.db");
            Temp(p, db)
        }

        pub fn caminho_db(&self) -> PathBuf {
            self.1.clone()
        }

        pub fn banco(&self) -> Connection {
            ponto_core::db::abrir(&self.1).unwrap()
        }
    }

    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    pub fn ctx_teste<'a>(cn: &'a Connection, t: &'a Temp, calc: &'a Calcular<'a>) -> Contexto<'a> {
        Contexto { db: cn, caminho_db: &t.1, pasta_dados: &t.0, calcular: calc, progresso: &ponto_core::modulo::sem_progresso, cancelado: &ponto_core::modulo::NUNCA_CANCELADO }
    }

    #[test]
    fn acao_desconhecida() {
        let t = Temp::novo();
        let cn = t.banco();
        let calc = |_: &Connection, _: i64, _: &str, _: &str| Err("x".to_string());
        assert!(super::despachar(&ctx_teste(&cn, &t, &calc), "xyz", serde_json::Value::Null).is_err());
        assert_eq!(super::despachar(&ctx_teste(&cn, &t, &calc), "acoes_em_massa", serde_json::Value::Null).unwrap().as_array().unwrap().len(), 9);
    }
}

/// Ponta a ponta com o motor de cálculo real numa CÓPIA de `referencia/ponto-oraculo.db`
/// (pulado se o arquivo não existe).
#[cfg(test)]
mod testes_oraculo {
    use super::despachar;
    use crate::testes_comum::{ctx_teste, Temp};
    use rusqlite::Connection;
    use serde_json::json;

    fn conta(cn: &Connection, sql: &str) -> i64 {
        cn.query_row(sql, [], |r| r.get(0)).unwrap()
    }

    #[test]
    fn arquivar_zerar_e_excluir_com_calculo_real() {
        let origem = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../referencia/ponto-oraculo.db");
        if !origem.is_file() {
            return;
        }
        let t = Temp::novo();
        std::fs::copy(&origem, t.caminho_db()).unwrap();
        let cn = t.banco();
        let calc = |c: &Connection, f: i64, i: &str, fim: &str| ponto_calculo::calcular(c, f, i, fim);
        let ctx = ctx_teste(&cn, &t, &calc);
        let chamar = |acao: &str, a: serde_json::Value| despachar(&ctx, acao, a);

        // 1º arquivamento: da primeira batida até o dia anterior à data
        let r = chamar("arquivar_calculos", json!({"antes_de": "2012-06-01", "agora": "2026-11-16T10:00:00"})).unwrap();
        assert_eq!((r["inicio"].as_str(), r["fim"].as_str()), (Some("2012-04-18"), Some("2012-05-31")));
        assert!(r["funcionarios"].as_i64().unwrap() > 0);
        assert_eq!(r["erros"], json!([]), "{r}");
        assert_eq!(conta(&cn, "SELECT count(*) FROM arq_calculos_func WHERE res_calculo <> 0"), 0);
        // 58 colunas por funcionário e uma célula "Data" por dia do período (44 dias)
        assert_eq!(conta(&cn, "SELECT count(DISTINCT coluna_seq) FROM arq_calculos_colunas"), 58);
        let f = r["funcionarios"].as_i64().unwrap();
        assert_eq!(conta(&cn, "SELECT count(*) FROM arq_calculos_linhas WHERE coluna_seq = 0"), 44 * f);
        assert_eq!(conta(&cn, "SELECT count(*) FROM arq_calculos_linhas WHERE coluna_seq = 0 AND data = '2012-05-31T00:00:00' AND texto = '31/05/12 - qui'"), f);
        assert!(conta(&cn, "SELECT count(*) FROM arq_calculos_linhas WHERE coluna_seq = 11") > 0, "sem horas normais arquivadas");
        // 2º arquivamento continua do dia seguinte; data anterior é recusada
        let r = chamar("arquivar_calculos", json!({"antes_de": "2012-07-01"})).unwrap();
        assert_eq!(r["inicio"], "2012-06-01");
        assert!(chamar("arquivar_calculos", json!({"antes_de": "2012-06-15"})).unwrap_err().contains("30/06/2012"));

        // excluir funcionário com dias arquivados é recusado
        let arq: i64 = conta(&cn, "SELECT funcionario_id FROM arq_calculos_func LIMIT 1");
        assert!(chamar("excluir_funcionario", json!({"id": arq})).unwrap_err().contains("arquivado"));

        // zerar banco: banco de horas desligado em todos os horários → nada a ajustar, sem erros;
        // dia arquivado é pulado
        let ids: Vec<i64> = cn.prepare("SELECT id FROM funcionarios").unwrap().query_map([], |r| r.get(0)).unwrap().map(Result::unwrap).collect();
        let r = chamar("alteracoes_em_massa", json!({"acao": "zerar_banco", "funcionario_ids": ids, "inicio": "2026-10-31", "params": {}})).unwrap();
        assert_eq!((r["alterados"].as_i64(), r["erros"].as_array().map(Vec::len)), (Some(0), Some(0)), "{r}");
        let r = chamar("alteracoes_em_massa", json!({"acao": "zerar_banco", "funcionario_ids": [ids[0]], "inicio": "2012-05-10", "params": {}})).unwrap();
        assert_eq!(r["pulados_arquivados"], 1);

        // desarquiva tudo e exclui um funcionário com batidas: AFD fica, sem vínculo
        assert_eq!(chamar("desarquivar", json!({"todos": true})).unwrap()["periodos"], 2);
        let alvo: i64 = conta(&cn, "SELECT funcionario_id FROM fonte_dados WHERE funcionario_id IS NOT NULL GROUP BY funcionario_id ORDER BY count(*) LIMIT 1");
        let afd = conta(&cn, &format!("SELECT count(*) FROM fonte_dados WHERE funcionario_id = {alvo}"));
        let total = conta(&cn, "SELECT count(*) FROM fonte_dados");
        let r = chamar("excluir_funcionario", json!({"id": alvo})).unwrap();
        assert_eq!(r["fonte_dados"].as_i64(), Some(afd));
        assert_eq!(conta(&cn, "SELECT count(*) FROM fonte_dados"), total);
        assert_eq!(conta(&cn, &format!("SELECT count(*) FROM batidas WHERE funcionario_id = {alvo}")), 0);
        assert_eq!(conta(&cn, &format!("SELECT count(*) FROM funcionarios WHERE id = {alvo}")), 0);
    }
}
