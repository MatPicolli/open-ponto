//! Edição de marcações do Cartão Ponto / Ponto Diário (spec 06 §1.7–1.11, §9.6) seguindo a Portaria 1510:
//! nada é apagado de `fonte_dados`; inclusões viram registros manuais (tipo 1) e o que sai do cartão
//! vira desconsiderado (tipo 3), sempre com motivo.

use crate::comum::*;
use crate::pipeline::escolher_posicao;
use chrono::NaiveDate;
use ponto_core::db;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};

const MSG_ARQUIVADO: &str = "Este dia pertence a um período de cálculos arquivado e não pode ser alterado.";

/// Colunas de `batidas` que a tela pode gravar diretamente (além das posições de batida).
const EDITAVEIS: [&str; 18] = [
    "compensado", "almoco_livre", "neutro", "folga", "nbanco", "reserva_refeicao", "dsr_especial", "somar_t",
    "obs", "ajuste", "abono2", "abono3", "abono4", "acrescimo", "t_extra", "t_falta", "horario_num", "extra_especial_id",
];

/// Atributos de uma posição que andam juntos.
#[derive(Clone, Debug, Default, PartialEq)]
struct Celula {
    valor: String,
    fdados: Option<i64>,
    equip: Option<i64>,
    bac: Option<String>,
    auto: bool,
}

fn celulas(l: &Linha) -> Vec<Celula> {
    POSICOES
        .iter()
        .map(|p| Celula {
            valor: txt(l, p).trim().to_string(),
            fdados: int(l, &format!("fdados_{p}")),
            equip: int(l, &format!("equip_{p}")),
            bac: Some(txt(l, &format!("bac_{p}"))).filter(|v| !v.is_empty()),
            auto: flag(l, &format!("auto_{p}")),
        })
        .collect()
}

fn gravar_celula(cols: &mut Linha, i: usize, c: &Celula) {
    let p = POSICOES[i];
    cols.insert(p.into(), if c.valor.is_empty() { Value::Null } else { c.valor.clone().into() });
    cols.insert(format!("fdados_{p}"), c.fdados.into());
    cols.insert(format!("equip_{p}"), c.equip.into());
    cols.insert(format!("bac_{p}"), c.bac.clone().into());
    cols.insert(format!("auto_{p}"), (c.auto as i64).into());
}

/// Normaliza o que foi digitado numa célula de batida: hora (`0800`, `8:00`, `8`) → `HH:MM`;
/// outro texto = justificativa (até 10 caracteres); vazio/null = limpar.
pub fn normalizar_celula(v: &Value) -> R<String> {
    let t = match v {
        Value::Null => return Ok(String::new()),
        Value::String(t) => t.trim().to_string(),
        outro => outro.to_string(),
    };
    if t.is_empty() {
        return Ok(t);
    }
    let parece_hora = t.chars().all(|c| c.is_ascii_digit() || c == ':') && t.chars().any(|c| c.is_ascii_digit());
    if !parece_hora {
        if t.chars().count() > 10 {
            return Err(format!("Justificativa muito longa: {t}"));
        }
        return Ok(t);
    }
    let (h, m) = match t.split_once(':') {
        Some((h, m)) => (h.to_string(), m.to_string()),
        None if t.len() <= 2 => (t.clone(), "00".into()),
        None => (t[..t.len() - 2].to_string(), t[t.len() - 2..].to_string()),
    };
    let hora = format!("{:0>2}:{:0>2}", h, m);
    if eh_hora(&hora) && h.len() <= 2 && m.len() == 2 {
        Ok(hora)
    } else {
        Err("Hora inválida".into())
    }
}

fn desconsiderar(cn: &Connection, id: i64, motivo: &str, quando: &str) -> R<()> {
    cn.execute(
        "UPDATE fonte_dados SET tipo_registro = 3, motivo = ?1, data_inclusao = ?2 WHERE id = ?3",
        params![motivo, quando, id],
    )
    .map_err(s)?;
    Ok(())
}

fn pis_funcionario(cn: &Connection, func: i64) -> R<Option<String>> {
    let pis: Option<String> = cn
        .query_row("SELECT n_pis FROM funcionarios WHERE id = ?1", [func], |r| r.get(0))
        .optional()
        .map_err(s)?
        .ok_or("Funcionário não encontrado")?;
    Ok(pis.map(|p| doc_normalizado(&p)).filter(|p| !p.is_empty()))
}

/// `dia`: linha `batidas` (ou null) e os registros de `fonte_dados` daquele dia/funcionário.
pub fn dia(cn: &Connection, func: i64, data: NaiveDate) -> R<Value> {
    let linha = linha_batidas(cn, func, data)?;
    let mut fonte = db::listar(cn, "fonte_dados", &filtro(&[("funcionario_id", func.into()), ("data", data_db(data).into())]), None)
        .map_err(s)?;
    // registros alocados neste dia vindos de outra data (fechamento)
    if let Some(l) = &linha {
        for c in celulas(l) {
            if let Some(id) = c.fdados.filter(|id| !fonte.iter().any(|f| int(f, "id") == Some(*id))) {
                fonte.extend(db::listar(cn, "fonte_dados", &filtro(&[("id", id.into())]), None).map_err(s)?);
            }
        }
    }
    fonte.sort_by_key(|f| (txt(f, "data"), txt(f, "hora"), int(f, "id")));
    Ok(json!({ "batidas": linha, "fonte": fonte }))
}

/// Atributos que acompanham a hora de uma posição quando ela muda de coluna (spec 06 §1.9).
const ATRIBUTOS: [&str; 4] = ["fdados_", "equip_", "bac_", "auto_"];

/// `fdados_entrada2` → ("fdados_", 2).
fn atributo(k: &str) -> Option<(&'static str, usize)> {
    ATRIBUTOS.iter().find_map(|a| k.strip_prefix(a).and_then(|p| POSICOES.iter().position(|x| *x == p)).map(|i| (*a, i)))
}

/// Valor de atributo vindo da tela, validado e na forma do banco.
fn valor_atributo(a: &str, k: &str, v: &Value) -> R<Value> {
    let invalido = || format!("Valor inválido em {k}");
    Ok(match (a, v) {
        ("auto_", Value::Null) => 0.into(),
        ("auto_", Value::Bool(b)) => (*b as i64).into(),
        ("auto_", Value::Number(n)) if matches!(n.as_i64(), Some(0 | 1)) => v.clone(),
        ("auto_", _) => return Err(invalido()),
        (_, Value::Null) => Value::Null,
        (_, Value::String(t)) if t.trim().is_empty() => Value::Null,
        ("bac_", Value::String(t)) if eh_hora(t.trim()) => t.trim().into(),
        ("fdados_" | "equip_", Value::Number(n)) if n.is_i64() => v.clone(),
        _ => return Err(invalido()),
    })
}

/// Grava valores digitados num dia (cria a linha com a memória do horário se faltar).
/// - Posição de batida que muda: hora nova vira inclusão manual (tipo 1) e a hora que sai vira desconsiderada
///   (tipo 3); ambas exigem `motivo`. `bac_`/`equip_` da posição ficam.
/// - Posição com `fdados_`/`equip_`/`bac_`/`auto_` informados (batida movida de coluna, spec 06 §1.9): grava como
///   veio, sem motivo e sem mexer em `fonte_dados`; as horas dessas posições só podem trocar de lugar.
/// - Demais colunas (flags, OBS, ajustes) não pedem motivo.
///
/// Não grava log: as telas registram 85/86 uma vez por dia salvo, com o usuário (spec 06 §1.7).
pub fn salvar_dia(cn: &Connection, func: i64, data: NaiveDate, valores: &Linha, motivo: Option<&str>) -> R<Linha> {
    if periodo_arquivado(cn, data)? {
        return Err(MSG_ARQUIVADO.into());
    }
    // valida tudo antes de gravar
    let mut finais: Vec<Option<String>> = vec![None; 10];
    let mut movidas = [false; 10];
    let mut outras = Linha::new();
    for (k, v) in valores {
        if let Some(i) = POSICOES.iter().position(|p| p == k) {
            finais[i] = Some(normalizar_celula(v)?);
        } else if let Some((a, i)) = atributo(k) {
            movidas[i] = true;
            outras.insert(k.clone(), valor_atributo(a, k, v)?);
        } else if let Some(p) = k.strip_prefix("mem_").filter(|p| POSICOES.contains(p)) {
            let h = normalizar_celula(v)?;
            if !h.is_empty() && !eh_hora(&h) {
                return Err(format!("Hora inválida em mem_{p}"));
            }
            outras.insert(k.clone(), if h.is_empty() { Value::Null } else { h.into() });
        } else if EDITAVEIS.contains(&k.as_str()) {
            let v = match v {
                Value::Bool(b) => (*b as i64).into(),
                Value::String(t) if t.trim().is_empty() => Value::Null,
                outro => outro.clone(),
            };
            outras.insert(k.clone(), v);
        } else {
            return Err(format!("coluna não editável: {k}"));
        }
    }

    let tx = cn.unchecked_transaction().map_err(s)?;
    let antes = garantir_linha(cn, func, data, false)?;
    let velhas = celulas(&antes);
    let finais: Vec<String> = finais.into_iter().zip(&velhas).map(|(f, v)| f.unwrap_or_else(|| v.valor.clone())).collect();
    let mut cols = outras;

    // posições movidas: as horas (com seu fdados) só trocam de lugar, nada entra nem sai do cartão
    let registros = |depois: bool| {
        let mut v: Vec<(String, Option<i64>)> = (0..10)
            .filter(|&i| movidas[i])
            .map(|i| {
                let fd_col = format!("fdados_{}", POSICOES[i]);
                match depois {
                    true => (finais[i].clone(), if cols.contains_key(&fd_col) { int(&cols, &fd_col) } else { velhas[i].fdados }),
                    false => (velhas[i].valor.clone(), velhas[i].fdados),
                }
            })
            .map(|(valor, fd)| (if eh_hora(&valor) { valor } else { String::new() }, fd))
            .filter(|(valor, fd)| !valor.is_empty() || fd.is_some())
            .collect();
        v.sort();
        v
    };
    if registros(false) != registros(true) {
        return Err("Mover batidas de coluna não pode incluir nem excluir horas; altere a hora informando o motivo.".into());
    }
    for i in (0..10).filter(|&i| movidas[i]) {
        cols.insert(POSICOES[i].into(), if finais[i].is_empty() { Value::Null } else { finais[i].clone().into() });
    }

    let mudou: Vec<usize> = (0..10).filter(|&i| !movidas[i] && finais[i] != velhas[i].valor).collect();
    let exige_motivo = mudou.iter().any(|&i| eh_hora(&finais[i]) || eh_hora(&velhas[i].valor));
    let motivo = motivo.map(str::trim).filter(|m| !m.is_empty());
    if exige_motivo && motivo.is_none() {
        return Err("Informe o motivo.".into());
    }

    let quando = agora(cn)?;
    let pis = if exige_motivo { pis_funcionario(cn, func)? } else { None };
    for &i in &mudou {
        let velha = &velhas[i];
        if eh_hora(&velha.valor) {
            if let Some(id) = velha.fdados {
                desconsiderar(cn, id, motivo.unwrap_or_default(), &quando)?;
            }
        }
        // bac_/equip_ ficam com o original do relógio (spec 06 §1.7/§1.8)
        let fdados = if eh_hora(&finais[i]) {
            cn.execute(
                "INSERT INTO fonte_dados (nsr, data, hora, equipamento_id, funcionario_id, funcionario_pis, tipo_registro, motivo, data_inclusao)
                 VALUES (NULL, ?1, ?2, NULL, ?3, ?4, 1, ?5, ?6)",
                params![data_db(data), finais[i], func, pis, motivo, quando],
            )
            .map_err(s)?;
            Some(cn.last_insert_rowid())
        } else {
            None
        };
        gravar_celula(&mut cols, i, &Celula { valor: finais[i].clone(), fdados, auto: false, ..velha.clone() });
    }
    let linha = if cols.is_empty() { antes } else { gravar_batidas(cn, func, data, cols)? };
    tx.commit().map_err(s)?;
    Ok(linha)
}

/// Inclui uma batida manual na primeira posição livre do dia.
pub fn incluir_batida(cn: &Connection, func: i64, data: NaiveDate, hora: &str, motivo: &str) -> R<Linha> {
    let hora = normalizar_celula(&Value::from(hora))?;
    if !eh_hora(&hora) {
        return Err("Hora inválida".into());
    }
    let linha = linha_batidas(cn, func, data)?.unwrap_or_default();
    if POSICOES.iter().any(|p| txt(&linha, p).trim() == hora) {
        return Err("Batida duplicada".into());
    }
    let livre = (0..n_posicoes(cn))
        .find(|&i| txt(&linha, POSICOES[i]).trim().is_empty())
        .ok_or("Não há posição livre no dia (jornada já concluída).")?;
    let mut v = Linha::new();
    v.insert(POSICOES[livre].into(), hora.into());
    let l = salvar_dia(cn, func, data, &v, Some(motivo))?;
    log_dia(cn, 85, func, data)?;
    Ok(l)
}

fn log_dia(cn: &Connection, acao: i64, func: i64, data: NaiveDate) -> R<()> {
    registrar_log(cn, acao, &format!("FUNCIONÁRIO_ID {func}, DATA {}", data_br(data)))
}

/// Desconsidera um registro de `fonte_dados` (tipo 3 + motivo) e o tira da célula onde estiver.
/// Devolve a linha do dia atualizada (null se o registro não estava em nenhuma célula).
pub fn desconsiderar_batida(cn: &Connection, fonte_id: i64, motivo: &str) -> R<Value> {
    if motivo.trim().is_empty() {
        return Err("Informe o motivo.".into());
    }
    let (func, data_fonte): (Option<i64>, Option<String>) = cn
        .query_row("SELECT funcionario_id, data FROM fonte_dados WHERE id = ?1", [fonte_id], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()
        .map_err(s)?
        .ok_or("Registro não encontrado")?;
    if let Some(d) = data_fonte.as_deref().map(ler_data).transpose()? {
        if periodo_arquivado(cn, d)? {
            return Err(MSG_ARQUIVADO.into());
        }
    }
    let cond = POSICOES.iter().map(|p| format!("fdados_{p} = ?2")).collect::<Vec<_>>().join(" OR ");
    let alvo: Option<(String, String)> = match func {
        Some(f) => {
            let datas: Option<String> = cn
                .query_row(&format!("SELECT data FROM batidas WHERE funcionario_id = ?1 AND ({cond}) LIMIT 1"), params![f, fonte_id], |r| r.get(0))
                .optional()
                .map_err(s)?;
            let l = match &datas {
                Some(d) => linha_batidas(cn, f, ler_data(d)?)?,
                None => None,
            };
            l.and_then(|l| POSICOES.iter().find(|p| int(&l, &format!("fdados_{p}")) == Some(fonte_id)).map(|p| (txt(&l, "data"), p.to_string())))
        }
        None => None,
    };
    match (func, alvo) {
        (Some(f), Some((data, p))) => {
            let mut v = Linha::new();
            v.insert(p, Value::Null);
            let dia = ler_data(&data)?;
            let l = salvar_dia(cn, f, dia, &v, Some(motivo))?;
            log_dia(cn, 86, f, dia)?;
            Ok(Value::Object(l))
        }
        _ => {
            desconsiderar(cn, fonte_id, motivo.trim(), &agora(cn)?)?;
            Ok(Value::Null)
        }
    }
}

/// Redistribui as horas de cada dia do período pelas posições (spec 06 §9.6), usando a memória
/// do dia. Justificativas ficam onde estão; os atributos acompanham cada hora; nada é descartado.
pub fn realocar(cn: &Connection, func: i64, inicio: NaiveDate, fim: NaiveDate) -> R<usize> {
    let n = n_posicoes(cn);
    let alocar_comp = config_bool(cn, "Alocar_Batidas_Comp");
    let mut st = cn
        .prepare("SELECT data FROM batidas WHERE funcionario_id = ?1 AND substr(data, 1, 10) BETWEEN ?2 AND ?3 ORDER BY data")
        .map_err(s)?;
    let datas: Vec<String> = st
        .query_map(params![func, inicio.format("%Y-%m-%d").to_string(), fim.format("%Y-%m-%d").to_string()], |r| r.get(0))
        .map_err(s)?
        .collect::<Result<_, _>>()
        .map_err(s)?;
    let tx = cn.unchecked_transaction().map_err(s)?;
    let mut alterados = 0;
    for d in datas {
        let dia = ler_data(&d)?;
        if periodo_arquivado(cn, dia)? {
            continue;
        }
        let Some(l) = linha_batidas(cn, func, dia)? else { continue };
        let velhas = celulas(&l);
        let mut horas: Vec<(i32, usize)> = (0..10).filter_map(|i| minutos(&velhas[i].valor).map(|m| (m, i))).collect();
        horas.sort();
        let mut novas: Vec<Celula> = velhas
            .iter()
            .map(|c| if eh_hora(&c.valor) { Celula::default() } else { c.clone() })
            .collect();
        let previsto: [Option<i32>; 10] = POSICOES.map(|p| minutos(&txt(&l, &format!("mem_{p}"))));
        let aproximar = !flag(&l, "compensado") || alocar_comp;
        for (m, i) in horas {
            let vals: [String; 10] = std::array::from_fn(|k| novas[k].valor.clone());
            let p = escolher_posicao(&vals, &[false; 10], &previsto, m, n, aproximar, None, false)
                .or_else(|| escolher_posicao(&vals, &[false; 10], &previsto, m, 10, false, None, false))
                .map(|(p, _)| p)
                .ok_or("Sem posição livre para realocar")?;
            novas[p] = velhas[i].clone();
        }
        if novas != velhas {
            let mut cols = Linha::new();
            for (i, c) in novas.iter().enumerate() {
                gravar_celula(&mut cols, i, c);
            }
            gravar_batidas(cn, func, dia, cols)?;
            alterados += 1;
        }
    }
    tx.commit().map_err(s)?;
    Ok(alterados)
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::pipeline::testes::{banco, d, pasta};
    use crate::pipeline::{processar, Registro, TipoDoc};

    fn valores(v: Value) -> Linha {
        v.as_object().unwrap().clone()
    }

    fn fonte(cn: &Connection, id: i64) -> (i64, Option<String>) {
        cn.query_row("SELECT tipo_registro, motivo FROM fonte_dados WHERE id = ?1", [id], |r| Ok((r.get(0)?, r.get(1)?))).unwrap()
    }

    fn coleta(cn: &Connection, horas: &[&str]) {
        let regs = horas
            .iter()
            .enumerate()
            .map(|(i, h)| Registro {
                nsr: Some(i as u64 + 1),
                data: d(2026, 11, 5),
                hora: h.to_string(),
                doc: "12345678900".into(),
                tipo_doc: TipoDoc::Pis,
                equipamento_id: Some(2),
                sentido: None,
            })
            .collect();
        processar(cn, &pasta(), regs, false).unwrap();
    }

    #[test]
    fn normaliza_o_que_foi_digitado() {
        assert_eq!(normalizar_celula(&json!("0800")).unwrap(), "08:00");
        assert_eq!(normalizar_celula(&json!("8:5")).unwrap_err(), "Hora inválida");
        assert_eq!(normalizar_celula(&json!("800")).unwrap(), "08:00");
        assert_eq!(normalizar_celula(&json!("8")).unwrap(), "08:00");
        assert_eq!(normalizar_celula(&json!("2460")).unwrap_err(), "Hora inválida");
        assert_eq!(normalizar_celula(&json!("Faltou")).unwrap(), "Faltou");
        assert_eq!(normalizar_celula(&Value::Null).unwrap(), "");
    }

    #[test]
    fn inclusao_manual_exige_motivo_e_cria_registro() {
        let cn = banco();
        let dia = d(2026, 9, 14);
        assert_eq!(salvar_dia(&cn, 501, dia, &valores(json!({"entrada1": "0800"})), None).unwrap_err(), "Informe o motivo.");
        assert!(linha_batidas(&cn, 501, dia).unwrap().is_none(), "nada gravado sem motivo");
        let l = salvar_dia(&cn, 501, dia, &valores(json!({"entrada1": "0800"})), Some("Relógio sem energia")).unwrap();
        assert_eq!(txt(&l, "entrada1"), "08:00");
        assert_eq!(txt(&l, "mem_saida2"), "17:30");
        assert!(!flag(&l, "compensado"));
        let id = int(&l, "fdados_entrada1").unwrap();
        assert_eq!(fonte(&cn, id), (1, Some("Relógio sem energia".into())));
        let pis: String = cn.query_row("SELECT funcionario_pis FROM fonte_dados WHERE id = ?1", [id], |r| r.get(0)).unwrap();
        assert_eq!(pis, "12345678900");
        assert_eq!(contar(&cn, "SELECT count(*) FROM logs"), 0, "a tela grava o log (com o usuário)");
        // justificativa e flags não pedem motivo
        let l = salvar_dia(&cn, 501, dia, &valores(json!({"entrada2": "Atestad", "saida2": "Atestad", "neutro": true, "obs": "x"})), None).unwrap();
        assert_eq!((txt(&l, "entrada2"), flag(&l, "neutro"), txt(&l, "obs")), ("Atestad".into(), true, "x".into()));
        assert!(salvar_dia(&cn, 501, dia, &valores(json!({"fdados_entrada1": 999})), None).is_err());
    }

    #[test]
    fn alteracao_desconsidera_a_original_e_mantem_bac() {
        let cn = banco();
        coleta(&cn, &["08:02", "12:00"]);
        let dia = d(2026, 11, 5);
        let antes = linha_batidas(&cn, 501, dia).unwrap().unwrap();
        let original = int(&antes, "fdados_entrada1").unwrap();
        let l = salvar_dia(&cn, 501, dia, &valores(json!({"entrada1": "08:00"})), Some("Ajuste")).unwrap();
        assert_eq!(fonte(&cn, original), (3, Some("Ajuste".into())));
        assert_eq!((txt(&l, "entrada1"), txt(&l, "bac_entrada1"), int(&l, "equip_entrada1")), ("08:00".into(), "08:02".into(), Some(2)));
        assert_eq!(fonte(&cn, int(&l, "fdados_entrada1").unwrap()).0, 1);
    }

    /// O que a grade manda ao mover a célula `de` para `para` (troca valor e atributos, como GradeBatidas.mover).
    fn mover(l: &Linha, de: &str, para: &str) -> Linha {
        let mut v = Linha::new();
        for (a, b) in [(de, para), (para, de)] {
            v.insert(a.into(), l[b].clone());
            for at in ATRIBUTOS {
                let x = l[&format!("{at}{b}")].clone();
                v.insert(format!("{at}{a}"), if at == "auto_" && x.is_null() { 0.into() } else { x });
            }
        }
        v
    }

    fn contar(cn: &Connection, sql: &str) -> i64 {
        cn.query_row(sql, [], |r| r.get(0)).unwrap()
    }

    #[test]
    fn mover_entre_colunas_grava_como_veio() {
        let cn = banco();
        coleta(&cn, &["08:00", "17:30"]);
        let dia = d(2026, 11, 5);
        let antes = linha_batidas(&cn, 501, dia).unwrap().unwrap();
        let n_fonte = contar(&cn, "SELECT count(*) FROM fonte_dados");
        // S1 → S2 (destino vazio), sem motivo
        let l = salvar_dia(&cn, 501, dia, &mover(&antes, "saida1", "saida2"), None).unwrap();
        assert_eq!((txt(&l, "saida1"), txt(&l, "saida2")), ("".into(), "17:30".into()));
        assert_eq!((int(&l, "fdados_saida2"), txt(&l, "bac_saida2"), int(&l, "equip_saida2")), (int(&antes, "fdados_saida1"), "17:30".into(), Some(2)));
        assert_eq!((int(&l, "fdados_saida1"), int(&l, "equip_saida1"), int(&l, "auto_saida1")), (None, None, Some(0)));
        // troca E1 ↔ S2
        let l = salvar_dia(&cn, 501, dia, &mover(&l, "entrada1", "saida2"), None).unwrap();
        assert_eq!((txt(&l, "entrada1"), txt(&l, "saida2")), ("17:30".into(), "08:00".into()));
        assert_eq!(int(&l, "fdados_entrada1"), int(&antes, "fdados_saida1"));
        // nada criado nem desconsiderado
        assert_eq!(contar(&cn, "SELECT count(*) FROM fonte_dados"), n_fonte);
        assert_eq!(contar(&cn, "SELECT count(*) FROM fonte_dados WHERE tipo_registro <> 0"), 0);
        // mover e depois pôr justificativa na célula que ficou vazia (mesmo grupo sem motivo)
        let mut v = mover(&l, "saida2", "entrada2");
        v.insert("saida2".into(), "Atestad".into());
        let l = salvar_dia(&cn, 501, dia, &v, None).unwrap();
        assert_eq!((txt(&l, "saida2"), txt(&l, "entrada2")), ("Atestad".into(), "08:00".into()));
        // "mover" não pode inventar hora, apagar hora nem trocar o fdados de uma hora
        let mut v = mover(&l, "entrada2", "saida3");
        v.insert("saida3".into(), "09:00".into());
        assert!(salvar_dia(&cn, 501, dia, &v, None).unwrap_err().starts_with("Mover batidas"));
        let mut v = mover(&l, "entrada2", "saida3");
        v.insert("saida3".into(), Value::Null);
        assert!(salvar_dia(&cn, 501, dia, &v, None).is_err());
        assert!(salvar_dia(&cn, 501, dia, &valores(json!({"fdados_entrada1": int(&l, "fdados_entrada2")})), None).is_err());
        assert!(salvar_dia(&cn, 501, dia, &valores(json!({"bac_entrada1": "xx"})), None).unwrap_err().starts_with("Valor inválido"));
        assert_eq!(linha_batidas(&cn, 501, dia).unwrap().unwrap()["entrada2"], "08:00");
    }

    #[test]
    fn alteracoes_com_motivo_nao_sao_movimentos() {
        let cn = banco();
        coleta(&cn, &["08:00", "12:00"]);
        let dia = d(2026, 11, 5);
        let antes = linha_batidas(&cn, 501, dia).unwrap().unwrap();
        let (e1, s1) = (int(&antes, "fdados_entrada1").unwrap(), int(&antes, "fdados_saida1").unwrap());
        // trocar as horas digitando (com motivo) desconsidera as duas e inclui duas manuais
        let l = salvar_dia(&cn, 501, dia, &valores(json!({"entrada1": "12:00", "saida1": "08:00"})), Some("Invertidas")).unwrap();
        assert_eq!((fonte(&cn, e1), fonte(&cn, s1)), ((3, Some("Invertidas".into())), (3, Some("Invertidas".into()))));
        let novo = int(&l, "fdados_entrada1").unwrap();
        assert_eq!(fonte(&cn, novo), (1, Some("Invertidas".into())));
        assert_eq!((txt(&l, "bac_entrada1"), int(&l, "equip_entrada1"), int(&l, "auto_entrada1")), ("08:00".into(), Some(2), Some(0)));
        let quando: String = cn.query_row("SELECT data_inclusao FROM fonte_dados WHERE id = ?1", [e1], |r| r.get(0)).unwrap();
        assert_eq!(quando[..10], agora(&cn).unwrap()[..10]);
        // justificativa por cima de hora: desconsidera, sem nova inclusão
        let l = salvar_dia(&cn, 501, dia, &valores(json!({"saida1": "Atestad"})), Some("Atestado")).unwrap();
        assert_eq!(fonte(&cn, int(&l, "fdados_entrada1").unwrap()).0, 1);
        assert_eq!((txt(&l, "saida1"), int(&l, "fdados_saida1"), txt(&l, "bac_saida1")), ("Atestad".into(), None, "12:00".into()));
        assert_eq!(contar(&cn, "SELECT count(*) FROM fonte_dados WHERE tipo_registro = 1"), 1); // a manual da S1 também saiu
    }

    #[test]
    fn so_flags_criam_a_linha_com_memoria_sem_motivo() {
        let cn = banco();
        let l = salvar_dia(&cn, 501, d(2026, 9, 15), &valores(json!({"neutro": 1, "ajuste": "-01:00", "obs": ""})), None).unwrap();
        assert_eq!((txt(&l, "mem_entrada1"), int(&l, "horario_num"), flag(&l, "neutro"), txt(&l, "ajuste")), ("08:00".into(), Some(1), true, "-01:00".into()));
        assert_eq!(l["obs"], Value::Null);
        assert_eq!(contar(&cn, "SELECT count(*) FROM logs"), 0);
    }

    #[test]
    fn excluir_e_desconsiderar() {
        let cn = banco();
        coleta(&cn, &["08:00", "12:00", "13:30"]);
        let dia = d(2026, 11, 5);
        let antes = linha_batidas(&cn, 501, dia).unwrap().unwrap();
        assert_eq!(salvar_dia(&cn, 501, dia, &valores(json!({"saida1": ""})), None).unwrap_err(), "Informe o motivo.");
        let id = int(&antes, "fdados_entrada2").unwrap();
        let l = desconsiderar_batida(&cn, id, "Batida em duplicidade").unwrap();
        assert_eq!(l["entrada2"], Value::Null);
        assert_eq!(l["bac_entrada2"], "13:30");
        assert_eq!(fonte(&cn, id), (3, Some("Batida em duplicidade".into())));
        let l = incluir_batida(&cn, 501, dia, "1745", "Esqueceu").unwrap();
        assert_eq!(txt(&l, "entrada2"), "17:45");
        let logs: Vec<(i64, String)> =
            cn.prepare("SELECT acao_id, obs FROM logs ORDER BY id").unwrap().query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().map(Result::unwrap).collect();
        assert_eq!(logs, vec![(86, "FUNCIONÁRIO_ID 501, DATA 05/11/2026".into()), (85, "FUNCIONÁRIO_ID 501, DATA 05/11/2026".into())]);
        assert_eq!(incluir_batida(&cn, 501, dia, "17:45", "x").unwrap_err(), "Batida duplicada");
        let r = dia_json(&cn, dia);
        assert_eq!(r["fonte"].as_array().unwrap().len(), 4);
    }

    fn dia_json(cn: &Connection, data: NaiveDate) -> Value {
        dia(cn, 501, data).unwrap()
    }

    #[test]
    fn dia_arquivado_nao_pode_ser_alterado() {
        let cn = banco();
        cn.execute("INSERT INTO arq_calculos_periodos (id, data_inicio, data_fim) VALUES (1, '2026-11-01T00:00:00', '2026-11-30T00:00:00')", []).unwrap();
        // basta o período cobrir a data (spec 06 §0.7), como as telas mostram
        assert_eq!(salvar_dia(&cn, 501, d(2026, 11, 5), &valores(json!({"obs": "x"})), None).unwrap_err(), MSG_ARQUIVADO);
        assert_eq!(incluir_batida(&cn, 501, d(2026, 11, 30), "08:00", "x").unwrap_err(), MSG_ARQUIVADO);
        assert!(salvar_dia(&cn, 501, d(2026, 12, 1), &valores(json!({"obs": "x"})), None).is_ok());
        cn.execute("INSERT INTO fonte_dados (id, data, hora, funcionario_id, tipo_registro) VALUES (77, '2026-11-05T00:00:00', '08:00', 501, 0)", []).unwrap();
        assert_eq!(desconsiderar_batida(&cn, 77, "x").unwrap_err(), MSG_ARQUIVADO);
    }

    #[test]
    fn realocar_aproxima_do_horario() {
        let cn = banco();
        coleta(&cn, &["08:00", "17:30"]); // sem alocar: E1, S1
        let dia = d(2026, 11, 5);
        cn.execute("UPDATE batidas SET compensado = 0, entrada3 = 'Faltou'", []).unwrap();
        let antes = linha_batidas(&cn, 501, dia).unwrap().unwrap();
        assert_eq!(realocar(&cn, 501, d(2026, 11, 1), d(2026, 11, 30)).unwrap(), 1);
        let l = linha_batidas(&cn, 501, dia).unwrap().unwrap();
        assert_eq!((txt(&l, "entrada1"), txt(&l, "saida1"), txt(&l, "saida2"), txt(&l, "entrada3")), ("08:00".into(), "".into(), "17:30".into(), "Faltou".into()));
        assert_eq!(int(&l, "fdados_saida2"), int(&antes, "fdados_saida1"));
        assert_eq!(realocar(&cn, 501, d(2026, 11, 1), d(2026, 11, 30)).unwrap(), 0);
    }
}
