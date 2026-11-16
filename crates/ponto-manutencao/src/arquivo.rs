//! Manutenção > Arquivar Cálculos (spec 02 §12, spec 06 §10): grava os cálculos de um período
//! nas tabelas `arq_calculos_*` e trava a edição desses dias.

use crate::util::{self, br, data, iso};
use chrono::Duration;
use ponto_core::modulo::{arg, arg_opc, Contexto};
use rusqlite::OptionalExtension;
use serde_json::{json, Value};

fn erro(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn texto20(s: &str) -> String {
    s.chars().take(20).collect()
}

/// `arquivar_calculos {antes_de, confirmado?, usuario_id?, agora?}`
/// → `{periodo_id, inicio, fim, funcionarios, erros}`; ou `{confirmar: texto, inicio, fim}` quando o
/// período passa de um ano e `confirmado` não veio (a tela pergunta e chama de novo).
/// O período vai do dia seguinte ao último arquivamento (ou da primeira batida) até `antes_de - 1`.
pub fn arquivar(ctx: &Contexto, args: &Value) -> Result<Value, String> {
    let cn = ctx.db;
    let antes_de = data(&arg::<String>(args, "antes_de")?)?;
    let usuario: Option<i64> = arg_opc(args, "usuario_id")?;
    let agora = util::agora(args)?;
    let fim = antes_de - Duration::days(1);
    let primeira: Option<String> = cn.query_row("SELECT min(substr(data, 1, 10)) FROM batidas", [], |r| r.get(0)).map_err(erro)?;
    let Some(primeira) = primeira else { return Err("Não há batidas no banco de dados.".into()) };
    let ultimo: Option<String> = cn.query_row("SELECT max(substr(data_fim, 1, 10)) FROM arq_calculos_periodos", [], |r| r.get(0)).map_err(erro)?;
    let ultimo = ultimo.map(|u| data(&u)).transpose()?;
    let ini = match ultimo {
        Some(u) => u + Duration::days(1),
        None => data(&primeira)?,
    };
    if fim < ini {
        return Err(match ultimo {
            Some(u) => format!("A data deve ser posterior ao último período arquivado ({}).", br(u)),
            None => "Não há dados para arquivar.".into(),
        });
    }
    let (a, b) = (ini.format("%Y-%m-%d").to_string(), fim.format("%Y-%m-%d").to_string());
    let n: i64 = cn.query_row("SELECT count(*) FROM batidas WHERE substr(data, 1, 10) BETWEEN ?1 AND ?2", [&a, &b], |r| r.get(0)).map_err(erro)?;
    if n == 0 {
        return Err("Não há dados para arquivar.".into());
    }
    if (fim - ini).num_days() > 365 && !arg_opc::<bool>(args, "confirmado")?.unwrap_or(false) {
        return Ok(json!({
            "confirmar": format!("O período de {} a {} tem mais de um ano; o processo pode demorar. Continuar?", br(ini), br(fim)),
            "inicio": a, "fim": b,
        }));
    }

    let tx = cn.unchecked_transaction().map_err(erro)?;
    cn.execute(
        "INSERT INTO arq_calculos_periodos (data_inicio, data_fim, alt_data, alt_usuario_id) VALUES (?1, ?2, ?3, ?4)",
        rusqlite::params![iso(ini), iso(fim), util::iso_hora(agora), usuario],
    )
    .map_err(erro)?;
    let periodo = cn.last_insert_rowid();
    // Funcionários com vínculo no período, inclusive invisíveis.
    let mut st = cn
        .prepare(
            "SELECT f.id, d.descricao, x.descricao FROM funcionarios f
             LEFT JOIN departamentos d ON d.id = f.departamento_id LEFT JOIN funcoes x ON x.id = f.funcao_id
             WHERE (f.admissao IS NULL OR substr(f.admissao, 1, 10) <= ?2) AND (f.demissao IS NULL OR substr(f.demissao, 1, 10) >= ?1)
             ORDER BY f.id",
        )
        .map_err(erro)?;
    let funcs = st
        .query_map([&a, &b], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, Option<String>>(1)?, r.get::<_, Option<String>>(2)?)))
        .map_err(erro)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(erro)?;
    let mut erros = Vec::new();
    for (id, dep, funcao) in &funcs {
        let calc = (ctx.calcular)(cn, *id, &a, &b);
        // res_calculo: 0 = ok, 1 = erro (spec 02 §12.1).
        cn.execute(
            "INSERT INTO arq_calculos_func (periodo_id, funcionario_id, departamento, funcao, res_calculo) VALUES (?1, ?2, ?3, ?4, ?5)",
            rusqlite::params![periodo, id, dep, funcao, calc.is_err() as i64],
        )
        .map_err(erro)?;
        let ac = cn.last_insert_rowid();
        let r = match calc {
            Ok(r) => r,
            Err(e) => {
                erros.push(format!("Funcionário {id}: {e}"));
                continue;
            }
        };
        for (i, c) in r.colunas.iter().enumerate() {
            cn.execute(
                "INSERT INTO arq_calculos_colunas (ac_func_id, coluna_seq, texto, invisivel) VALUES (?1, ?2, ?3, ?4)",
                rusqlite::params![ac, i as i64, texto20(&c.nome), c.invisivel as i64],
            )
            .map_err(erro)?;
        }
        let mut ins = cn.prepare_cached("INSERT INTO arq_calculos_linhas (ac_func_id, data, coluna_seq, texto) VALUES (?1, ?2, ?3, ?4)").map_err(erro)?;
        for dia in r.dias.iter().filter(|d| d.no_periodo) {
            let dd = iso(data(&dia.data)?);
            for (i, v) in dia.valores.iter().enumerate() {
                if let Some(t) = v.as_deref().filter(|t| !t.is_empty()) {
                    ins.execute(rusqlite::params![ac, dd, i as i64, texto20(t)]).map_err(erro)?;
                }
            }
        }
    }
    util::log(cn, usuario, 96, &format!("Período {} a {}", br(ini), br(fim)), agora)?;
    tx.commit().map_err(erro)?;
    Ok(json!({ "periodo_id": periodo, "inicio": a, "fim": b, "funcionarios": funcs.len(), "erros": erros }))
}

/// `desarquivar {todos?, usuario_id?, agora?}` → `{periodos}`: exclui o último período arquivado
/// (o de maior data final) ou todos, liberando a edição desses dias.
pub fn desarquivar(ctx: &Contexto, args: &Value) -> Result<Value, String> {
    let cn = ctx.db;
    let todos = arg_opc::<bool>(args, "todos")?.unwrap_or(false);
    let agora = util::agora(args)?;
    let ids: Vec<i64> = if todos {
        let mut st = cn.prepare("SELECT id FROM arq_calculos_periodos").map_err(erro)?;
        let v = st.query_map([], |r| r.get(0)).map_err(erro)?.collect::<Result<Vec<_>, _>>().map_err(erro)?;
        v
    } else {
        cn.query_row("SELECT id FROM arq_calculos_periodos ORDER BY data_fim DESC, id DESC LIMIT 1", [], |r| r.get(0))
            .optional()
            .map_err(erro)?
            .into_iter()
            .collect()
    };
    if ids.is_empty() {
        return Err("Não há períodos arquivados.".into());
    }
    let tx = cn.unchecked_transaction().map_err(erro)?;
    for id in &ids {
        cn.execute_batch(&format!(
            "DELETE FROM arq_calculos_linhas WHERE ac_func_id IN (SELECT id FROM arq_calculos_func WHERE periodo_id = {id});
             DELETE FROM arq_calculos_colunas WHERE ac_func_id IN (SELECT id FROM arq_calculos_func WHERE periodo_id = {id});
             DELETE FROM arq_calculos_func WHERE periodo_id = {id};
             DELETE FROM arq_calculos_periodos WHERE id = {id};"
        ))
        .map_err(erro)?;
    }
    let obs = if todos { "Todos os períodos".to_string() } else { "Último período".to_string() };
    util::log(cn, arg_opc(args, "usuario_id")?, 102, &obs, agora)?;
    tx.commit().map_err(erro)?;
    Ok(json!({ "periodos": ids.len() }))
}

/// `periodos_arquivados {}` → `[{id, data_inicio, data_fim, alt_data, usuario}]`.
pub fn listar(ctx: &Contexto) -> Result<Value, String> {
    let l = util::linhas(
        ctx.db,
        "SELECT p.id, p.data_inicio, p.data_fim, p.alt_data, u.nome AS usuario FROM arq_calculos_periodos p
         LEFT JOIN usuarios u ON u.id = p.alt_usuario_id ORDER BY p.data_inicio",
        &[],
    )?;
    Ok(Value::Array(l.into_iter().map(Value::Object).collect()))
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::testes_comum::{ctx_teste, Temp};
    use ponto_core::modulo::{ColunaCalculo, DiaCalculo, ResultadoCalculo};
    use rusqlite::Connection;

    /// Cálculo falso: colunas Data/Normais, um dia antes do período (fora) e todos os dias do período.
    fn calc(_: &Connection, f: i64, i: &str, fim: &str) -> Result<ResultadoCalculo, String> {
        if f == 3 {
            return Err("horário não encontrado".into());
        }
        let (a, b) = (data(i).unwrap(), data(fim).unwrap());
        let mut dias = vec![DiaCalculo { data: (a - Duration::days(1)).to_string(), no_periodo: false, valores: vec![Some("x".into()), Some("01:00".into())] }];
        let mut d = a;
        while d <= b {
            dias.push(DiaCalculo { data: d.to_string(), no_periodo: true, valores: vec![Some(br(d)), if d == a { Some("08:00".into()) } else { None }] });
            d += Duration::days(1);
        }
        Ok(ResultadoCalculo {
            funcionario_id: f,
            inicio: i.into(),
            fim: fim.into(),
            colunas: vec![ColunaCalculo { nome: "Data".into(), invisivel: false }, ColunaCalculo { nome: "Uma coluna com nome bem comprido".into(), invisivel: true }],
            totais: vec![None, None],
            dias,
        })
    }

    #[test]
    fn arquivar_valida_grava_e_desarquiva() {
        let t = Temp::novo();
        let cn = t.banco();
        let c = calc;
        let ctx = ctx_teste(&cn, &t, &c);
        let arq = |d: &str| arquivar(&ctx, &json!({"antes_de": d, "agora": "2026-03-01T10:00:00", "usuario_id": 1}));
        assert_eq!(arq("2026-02-01").unwrap_err(), "Não há batidas no banco de dados.");
        cn.execute_batch(
            "INSERT INTO usuarios (id, nome) VALUES (1, 'Administrador');
             INSERT INTO departamentos (id, descricao) VALUES (1, 'Loja');
             INSERT INTO funcionarios (id, nome, departamento_id, admissao, demissao) VALUES
               (1, 'A', 1, '2025-01-01T00:00:00', NULL), (2, 'B', NULL, '2025-01-01T00:00:00', '2025-12-31T00:00:00'), (3, 'C', NULL, NULL, NULL);
             INSERT INTO batidas (id, funcionario_id, data) VALUES (1, 1, '2026-01-10T00:00:00'), (2, 1, '2026-01-20T00:00:00');",
        )
        .unwrap();
        assert_eq!(arq("2026-01-10").unwrap_err(), "Não há dados para arquivar.");
        let r = arq("2026-01-16").unwrap();
        assert_eq!((r["inicio"].as_str(), r["fim"].as_str(), r["funcionarios"].as_i64()), (Some("2026-01-10"), Some("2026-01-15"), Some(2)));
        assert_eq!(r["erros"].as_array().unwrap().len(), 1);
        let dep: String = cn.query_row("SELECT departamento FROM arq_calculos_func WHERE funcionario_id = 1", [], |r| r.get(0)).unwrap();
        assert_eq!(dep, "Loja");
        let (texto, inv): (String, i64) = cn.query_row("SELECT texto, invisivel FROM arq_calculos_colunas WHERE coluna_seq = 1", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert_eq!((texto.as_str(), inv), ("Uma coluna com nome ", 1));
        // 6 dias × coluna Data + 1 célula "08:00"; dia fora do período e células vazias não entram
        assert_eq!(cn.query_row("SELECT count(*) FROM arq_calculos_linhas", [], |r| r.get::<_, i64>(0)).unwrap(), 7);
        assert_eq!(arq("2026-01-16").unwrap_err(), "A data deve ser posterior ao último período arquivado (15/01/2026).");
        arq("2026-01-21").unwrap();
        let l = listar(&ctx).unwrap();
        assert_eq!(l.as_array().unwrap().len(), 2);
        assert_eq!(l[1]["data_inicio"], "2026-01-16T00:00:00");
        assert_eq!(l[0]["usuario"], "Administrador");
        assert_eq!(desarquivar(&ctx, &json!({})).unwrap()["periodos"], 1);
        assert_eq!(listar(&ctx).unwrap()[0]["data_fim"], "2026-01-15T00:00:00");
        assert_eq!(desarquivar(&ctx, &json!({"todos": true})).unwrap()["periodos"], 1);
        assert_eq!(cn.query_row("SELECT count(*) FROM arq_calculos_linhas", [], |r| r.get::<_, i64>(0)).unwrap(), 0);
        assert!(desarquivar(&ctx, &json!({})).is_err());
        assert_eq!(cn.query_row("SELECT count(*) FROM logs WHERE acao_id IN (96, 102)", [], |r| r.get::<_, i64>(0)).unwrap(), 4);
    }

    #[test]
    fn periodo_maior_que_um_ano_pede_confirmacao() {
        let t = Temp::novo();
        let cn = t.banco();
        cn.execute("INSERT INTO batidas (id, funcionario_id, data) VALUES (1, 1, '2024-01-01T00:00:00')", []).unwrap();
        let c = calc;
        let ctx = ctx_teste(&cn, &t, &c);
        let r = arquivar(&ctx, &json!({"antes_de": "2025-06-01"})).unwrap();
        assert!(r["confirmar"].as_str().unwrap().contains("mais de um ano"));
        assert_eq!(cn.query_row("SELECT count(*) FROM arq_calculos_periodos", [], |r| r.get::<_, i64>(0)).unwrap(), 0);
        assert!(arquivar(&ctx, &json!({"antes_de": "2025-06-01", "confirmado": true})).unwrap()["periodo_id"].as_i64().is_some());
    }
}
