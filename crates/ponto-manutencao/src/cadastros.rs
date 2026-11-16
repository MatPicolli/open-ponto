//! Ações pedidas pelas telas de cadastro: excluir funcionário (spec 05 §5.3) e limpar o log.

use crate::util::data;
use ponto_core::modulo::{arg, Contexto};
use serde_json::{json, Value};

fn erro(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// `excluir_funcionario {id}` → `{excluidos, fonte_dados}`. Numa transação apaga o funcionário e as
/// linhas de toda tabela com `funcionario_id`; `fonte_dados` (registros do REP, exigidos pela
/// Portaria) fica, com `funcionario_id = NULL`. `ultimo_envio_rep` é por PIS e também fica.
/// Também desfaz a ligação dele como responsável de estrutura. Recusa se o funcionário tem dias em
/// período de cálculos arquivado. O log 11 é gravado pela tela.
pub fn excluir_funcionario(ctx: &Contexto, args: &Value) -> Result<Value, String> {
    let cn = ctx.db;
    let id: i64 = arg(args, "id")?;
    let existe: i64 = cn.query_row("SELECT count(*) FROM funcionarios WHERE id = ?1", [id], |r| r.get(0)).map_err(erro)?;
    if existe == 0 {
        return Err(format!("Funcionário {id} não encontrado."));
    }
    let arquivado: i64 = cn
        .query_row(
            "SELECT (SELECT count(*) FROM arq_calculos_func WHERE funcionario_id = ?1)
                  + (SELECT count(*) FROM batidas b JOIN arq_calculos_periodos p
                       ON substr(b.data, 1, 10) BETWEEN substr(p.data_inicio, 1, 10) AND substr(p.data_fim, 1, 10)
                     WHERE b.funcionario_id = ?1)",
            [id],
            |r| r.get(0),
        )
        .map_err(erro)?;
    if arquivado > 0 {
        return Err("Não é possível excluir: o funcionário tem dias em período de cálculos arquivado. Torne-o invisível em Manutenção › Visualizar Funcionários.".into());
    }
    let mut st = cn
        .prepare("SELECT m.name FROM sqlite_master m, pragma_table_info(m.name) c WHERE m.type = 'table' AND c.name = 'funcionario_id' ORDER BY m.name")
        .map_err(erro)?;
    let tabelas = st.query_map([], |r| r.get::<_, String>(0)).map_err(erro)?.collect::<Result<Vec<_>, _>>().map_err(erro)?;
    let tx = cn.unchecked_transaction().map_err(erro)?;
    let mut excluidos = 0;
    let mut fonte = 0;
    for t in &tabelas {
        let q = t.replace('"', "\"\"");
        match t.as_str() {
            "fonte_dados" => fonte = cn.execute("UPDATE fonte_dados SET funcionario_id = NULL WHERE funcionario_id = ?1", [id]).map_err(erro)?,
            "arq_calculos_func" => {} // vazio para ele (conferido acima); o arquivo nunca é apagado aqui
            _ => excluidos += cn.execute(&format!("DELETE FROM \"{q}\" WHERE funcionario_id = ?1"), [id]).map_err(erro)?,
        }
    }
    // Responsáveis de estrutura apontam para funcionarios (tela Estruturas): sem isso ficam órfãos.
    cn.execute("UPDATE estruturas SET pessoa_responsavel_id = NULL WHERE pessoa_responsavel_id = ?1", [id]).map_err(erro)?;
    excluidos += cn.execute("DELETE FROM estruturas_responsaveis WHERE responsavel_id = ?1", [id]).map_err(erro)?;
    excluidos += cn.execute("DELETE FROM funcionarios WHERE id = ?1", [id]).map_err(erro)?;
    tx.commit().map_err(erro)?;
    Ok(json!({ "excluidos": excluidos, "fonte_dados": fonte }))
}

/// `limpar_logs {antes_de: "AAAA-MM-DD"}` → número de linhas apagadas (a tela Log espera o número).
pub fn limpar_logs(ctx: &Contexto, args: &Value) -> Result<Value, String> {
    let d = data(&arg::<String>(args, "antes_de")?)?.format("%Y-%m-%d").to_string();
    let n = ctx.db.execute("DELETE FROM logs WHERE substr(data_hora, 1, 10) < ?1", [d]).map_err(erro)?;
    Ok(json!(n))
}

/// `listar_logs {de?, ate?, usuario_id?, max}` → linhas de `logs` no período, mais recentes primeiro.
/// `de`/`ate` no formato do banco ("AAAA-MM-DDTHH:MM:SS"); o LIMIT evita trazer o log inteiro.
pub fn listar_logs(ctx: &Contexto, args: &Value) -> Result<Value, String> {
    use ponto_core::modulo::arg_opc;
    let de: Option<String> = arg_opc(args, "de")?;
    let ate: Option<String> = arg_opc(args, "ate")?;
    let usuario: Option<i64> = arg_opc(args, "usuario_id")?;
    let max: i64 = arg_opc(args, "max")?.unwrap_or(100).clamp(1, 100_000);
    let mut st = ctx
        .db
        .prepare(
            "SELECT id, usuario_id, acao_id, obs, data_hora FROM logs
             WHERE (?1 IS NULL OR data_hora >= ?1) AND (?2 IS NULL OR data_hora <= ?2) AND (?3 IS NULL OR usuario_id = ?3)
             ORDER BY data_hora DESC, id DESC LIMIT ?4",
        )
        .map_err(erro)?;
    let linhas = st
        .query_map(rusqlite::params![de, ate, usuario, max], |r| {
            Ok(json!({
                "id": r.get::<_, i64>(0)?, "usuario_id": r.get::<_, Option<i64>>(1)?, "acao_id": r.get::<_, Option<i64>>(2)?,
                "obs": r.get::<_, Option<String>>(3)?, "data_hora": r.get::<_, Option<String>>(4)?,
            }))
        })
        .map_err(erro)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(erro)?;
    Ok(Value::Array(linhas))
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::testes_comum::{ctx_teste, Temp};

    #[test]
    fn listar_logs_filtra_periodo_e_limita() {
        let t = Temp::novo();
        let cn = t.banco();
        let calc = |_: &Connection, _: i64, _: &str, _: &str| Err("x".to_string());
        let ctx = ctx_teste(&cn, &t, &calc);
        for (i, d) in ["2026-01-01T08:00:00", "2026-02-01T08:00:00", "2026-03-01T08:00:00"].iter().enumerate() {
            ctx.db.execute("INSERT INTO logs (usuario_id, acao_id, obs, data_hora) VALUES (1, 2, ?1, ?2)", rusqlite::params![format!("L{i}"), d]).unwrap();
        }
        let r = listar_logs(&ctx, &json!({"de": "2026-01-15T00:00:00", "max": 10})).unwrap();
        let obs: Vec<&str> = r.as_array().unwrap().iter().map(|l| l["obs"].as_str().unwrap()).collect();
        assert_eq!(obs, ["L2", "L1"]);
        assert_eq!(listar_logs(&ctx, &json!({"max": 1})).unwrap().as_array().unwrap().len(), 1);
    }
    use rusqlite::Connection;

    fn conta(cn: &Connection, sql: &str) -> i64 {
        cn.query_row(sql, [], |r| r.get(0)).unwrap()
    }

    #[test]
    fn excluir_funcionario_apaga_dependentes_e_preserva_afd() {
        let t = Temp::novo();
        let cn = t.banco();
        cn.execute_batch(
            "INSERT INTO funcionarios (id, nome, n_pis) VALUES (1, 'Pessoa A', '1'), (2, 'Pessoa B', '2');
             INSERT INTO batidas (id, funcionario_id, data) VALUES (1, 1, '2026-01-10T00:00:00'), (2, 2, '2026-01-10T00:00:00');
             INSERT INTO calculos (id, funcionario_id, data) VALUES (1, 1, '2026-01-10T00:00:00');
             INSERT INTO justificativas_lancadas (id, funcionario_id, data_inicio, data_fim, justificativa_id) VALUES (1, 1, '2026-01-01T00:00:00', '2026-01-02T00:00:00', 1);
             INSERT INTO horarios_historicos (funcionario_id, horario_numero, data_inicio) VALUES (1, 1, '2026-01-01T00:00:00');
             INSERT INTO funcionarios_respostas (funcionario_id, pergunta_id) VALUES (1, 1);
             INSERT INTO fonte_dados (id, nsr, funcionario_id, funcionario_pis) VALUES (1, 10, 1, '1'), (2, 11, 2, '2');
             INSERT INTO ultimo_envio_rep (funcionario_pis, equipamento_id) VALUES ('1', 1);
             INSERT INTO estruturas (id, descricao, pessoa_responsavel_id) VALUES (1, 'Loja', 1), (2, 'Fábrica', 2);
             INSERT INTO estruturas_responsaveis (estrutura_id, responsavel_id) VALUES (1, 1), (2, 2);",
        )
        .unwrap();
        let calc = |_: &Connection, _: i64, _: &str, _: &str| Err("x".to_string());
        let ctx = ctx_teste(&cn, &t, &calc);
        let r = excluir_funcionario(&ctx, &json!({"id": 1})).unwrap();
        assert_eq!((r["excluidos"].as_i64(), r["fonte_dados"].as_i64()), (Some(7), Some(1)));
        assert_eq!(conta(&cn, "SELECT count(*) FROM estruturas WHERE pessoa_responsavel_id IS NULL"), 1);
        assert_eq!(conta(&cn, "SELECT count(*) FROM estruturas_responsaveis"), 1);
        assert_eq!(conta(&cn, "SELECT count(*) FROM funcionarios"), 1);
        assert_eq!(conta(&cn, "SELECT count(*) FROM batidas"), 1);
        assert_eq!(conta(&cn, "SELECT count(*) FROM fonte_dados WHERE funcionario_id IS NULL AND funcionario_pis = '1'"), 1);
        assert_eq!(conta(&cn, "SELECT count(*) FROM ultimo_envio_rep"), 1);
        assert!(excluir_funcionario(&ctx, &json!({"id": 1})).unwrap_err().contains("não encontrado"));

        // dia arquivado: recusa e não apaga nada
        cn.execute("INSERT INTO arq_calculos_periodos (id, data_inicio, data_fim) VALUES (1, '2026-01-01T00:00:00', '2026-01-31T00:00:00')", []).unwrap();
        assert!(excluir_funcionario(&ctx, &json!({"id": 2})).unwrap_err().contains("arquivado"));
        assert_eq!(conta(&cn, "SELECT count(*) FROM batidas WHERE funcionario_id = 2"), 1);
    }

    #[test]
    fn limpar_logs_antes_da_data() {
        let t = Temp::novo();
        let cn = t.banco();
        cn.execute_batch(
            "INSERT INTO logs (usuario_id, acao_id, data_hora) VALUES (1, 1, '2026-01-09T23:59:59'), (1, 1, '2026-01-10T00:00:00'), (1, 1, '2026-02-01T08:00:00');",
        )
        .unwrap();
        let calc = |_: &Connection, _: i64, _: &str, _: &str| Err("x".to_string());
        let ctx = ctx_teste(&cn, &t, &calc);
        assert_eq!(limpar_logs(&ctx, &json!({"antes_de": "2026-01-10"})).unwrap(), 1);
        assert_eq!(conta(&cn, "SELECT count(*) FROM logs"), 2);
        assert!(limpar_logs(&ctx, &json!({"antes_de": "ontem"})).is_err());
    }
}
