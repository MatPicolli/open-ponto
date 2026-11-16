//! Exportar Batidas (spec 07 §7): uma linha por marcação, no layout de `layout_exp_batidas`.

use crate::dados::{funcionarios, texto, Filtro, Func};
use crate::texto::{data, iso, mascara, mascara_data, mascara_hora, minutos};
use chrono::NaiveDate;
use ponto_core::modulo::{arg, arg_opc};
use rusqlite::Connection;
use serde::Deserialize;
use serde_json::Value;
use std::cmp::Ordering;
use std::collections::HashMap;

#[derive(Deserialize)]
pub struct CampoBatida {
    pub campo: i64,
    pub formato: String,
}

pub struct Opcoes {
    pub ini: NaiveDate,
    pub fim: NaiveDate,
    /// Faixa de horário das marcações, em minutos.
    pub hora: Option<(i64, i64)>,
    pub somente_manuais: bool,
    /// "identificador" | "folha" | "pis" | "nome" | "data"
    pub ordenacao: String,
    pub decrescente: bool,
    pub com_justificativas: bool,
    pub separador: Option<String>,
}

struct Marcacao<'a> {
    f: &'a Func,
    data: NaiveDate,
    /// posição E1,S1,E2…S5 no dia
    pos: usize,
    entrada: bool,
    /// minutos, ou None quando é texto de justificativa
    min: Option<i64>,
    texto: String,
    equip: String,
    manual: bool,
}

pub fn ler_layout(cn: &Connection) -> Result<Vec<CampoBatida>, String> {
    let mut st = cn.prepare("SELECT campo, formato FROM layout_exp_batidas ORDER BY id").map_err(|e| e.to_string())?;
    let v = st
        .query_map([], |r| Ok(CampoBatida { campo: r.get::<_, Option<i64>>(0)?.unwrap_or(-1), formato: r.get::<_, Option<String>>(1)?.unwrap_or_default() }))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string());
    v
}

/// Chave de ordenação: números comparados como números, o resto como texto.
fn comparar(a: &str, b: &str) -> Ordering {
    match (a.trim().parse::<i64>(), b.trim().parse::<i64>()) {
        (Ok(x), Ok(y)) => x.cmp(&y),
        _ => a.cmp(b),
    }
}

fn marcacoes<'a>(cn: &Connection, funcs: &'a [Func], o: &Opcoes) -> Result<Vec<Marcacao<'a>>, String> {
    let equips: HashMap<String, String> = {
        let mut st = cn.prepare("SELECT id, codigo FROM equipamentos").map_err(|e| e.to_string())?;
        let v = st.query_map([], |r| Ok((texto(r.get_ref(0)?), texto(r.get_ref(1)?)))).map_err(|e| e.to_string())?;
        v.collect::<Result<_, _>>().map_err(|e| e.to_string())?
    };
    let mut cols = vec!["data".to_string()];
    for k in 1..=5 {
        for l in ["entrada", "saida"] {
            cols.extend([format!("{l}{k}"), format!("equip_{l}{k}"), format!("fdados_{l}{k}")]);
        }
    }
    let mut st = cn
        .prepare(&format!("SELECT {} FROM batidas WHERE funcionario_id = ? AND substr(data, 1, 10) BETWEEN ? AND ? ORDER BY data", cols.join(", ")))
        .map_err(|e| e.to_string())?;
    let mut tipo = cn.prepare("SELECT tipo_registro FROM fonte_dados WHERE id = ?").map_err(|e| e.to_string())?;
    let mut out = vec![];
    for f in funcs {
        let linhas: Vec<Vec<String>> = st
            .query_map(rusqlite::params![f.id, iso(o.ini), iso(o.fim)], |r| (0..cols.len()).map(|i| Ok(texto(r.get_ref(i)?))).collect())
            .map_err(|e| e.to_string())?
            .collect::<Result<_, _>>()
            .map_err(|e| e.to_string())?;
        for l in linhas {
            let dia = data(&l[0])?;
            for pos in 0..10 {
                let (cel, equip, fd) = (l[1 + pos * 3].trim(), &l[2 + pos * 3], &l[3 + pos * 3]);
                if cel.is_empty() {
                    continue;
                }
                let min = minutos(cel);
                let mut manual = false;
                match min {
                    Some(m) => {
                        if o.hora.is_some_and(|(a, b)| m < a || m > b) {
                            continue;
                        }
                        let t: Option<i64> = match fd.parse::<i64>() {
                            Ok(id) => tipo.query_row([id], |r| r.get(0)).ok().flatten(),
                            Err(_) => None,
                        };
                        manual = t == Some(1);
                        if o.somente_manuais && !manual {
                            continue;
                        }
                    }
                    None if !o.com_justificativas || o.somente_manuais => continue,
                    None => {}
                }
                out.push(Marcacao {
                    f,
                    data: dia,
                    pos,
                    entrada: pos % 2 == 0,
                    min,
                    texto: cel.to_string(),
                    equip: equips.get(equip.as_str()).cloned().unwrap_or_default(),
                    manual,
                });
            }
        }
    }
    fn chave<'a>(m: &Marcacao<'a>, ordenacao: &str) -> &'a str {
        m.f.get(match ordenacao {
            "folha" => "n_folha",
            "pis" => "n_pis",
            "nome" => "nome",
            _ => "n_identificador",
        })
    }
    let chave = |m: &Marcacao<'a>| chave(m, &o.ordenacao);
    out.sort_by(|a, b| {
        let principal = if o.ordenacao == "data" { a.data.cmp(&b.data) } else { comparar(chave(a), chave(b)) };
        let principal = if o.decrescente { principal.reverse() } else { principal };
        let desempate = if o.ordenacao == "data" { comparar(chave(a), chave(b)) } else { a.data.cmp(&b.data) };
        principal.then(desempate).then(a.f.id.cmp(&b.f.id)).then(a.data.cmp(&b.data)).then(a.pos.cmp(&b.pos))
    });
    Ok(out)
}

fn avaliar(c: &CampoBatida, m: &Marcacao, seq: usize) -> String {
    let cfg = c.formato.as_str();
    let parte = |padrao: &str, primeira: bool| {
        let cfg = if cfg.is_empty() { padrao } else { cfg };
        let (a, b) = cfg.split_once('|').unwrap_or((cfg, ""));
        (if primeira { a } else { b }).to_string()
    };
    let n = || cfg.trim().parse::<usize>().unwrap_or(cfg.chars().count());
    match c.campo {
        0 => mascara_data(m.data, cfg),
        1 => m.min.map_or_else(|| m.texto.clone(), |v| mascara_hora(v, cfg)),
        2 => parte("E|S", m.entrada),
        3 => mascara(&m.equip, cfg),
        4 => " ".repeat(n()),
        5 => mascara(m.f.get("n_folha"), cfg),
        6 => mascara(m.f.get("n_identificador"), cfg),
        7 => mascara(&seq.to_string(), cfg),
        8 => mascara(m.f.get("n_pis"), cfg),
        9 => mascara(m.f.get("cpf"), cfg),
        10 => "\t".repeat(n()),
        11 => cfg.to_string(),
        12 if m.manual => parte("M|A", true),
        13 => mascara(m.f.get("emp_n_folha"), cfg),
        _ => String::new(),
    }
}

/// Linhas do arquivo de batidas.
pub fn gerar(cn: &Connection, layout: &[CampoBatida], funcs: &[Func], o: &Opcoes) -> Result<Vec<String>, String> {
    if layout.is_empty() {
        return Err("Configure o layout de exportação".into());
    }
    let ms = marcacoes(cn, funcs, o)?;
    let mut linhas = vec![];
    for (i, m) in ms.iter().enumerate() {
        linhas.push(layout.iter().map(|c| avaliar(c, m, i + 1)).collect());
        if let Some(sep) = &o.separador {
            let fim_grupo = ms.get(i + 1).is_none_or(|n| n.f.id != m.f.id || n.data != m.data);
            if fim_grupo {
                linhas.push(sep.clone());
            }
        }
    }
    Ok(linhas)
}

pub fn opcoes(args: &Value) -> Result<Opcoes, String> {
    let hora = |n: &str| -> Result<Option<i64>, String> {
        arg_opc::<String>(args, n)?.filter(|s| !s.trim().is_empty()).map(|s| minutos(&s).ok_or(format!("Hora inválida: {s}"))).transpose()
    };
    let hora = match (hora("hora_ini")?, hora("hora_fim")?) {
        (None, None) => None,
        (a, b) => Some((a.unwrap_or(0), b.unwrap_or(24 * 60 - 1))),
    };
    let usa_sep = arg_opc::<bool>(args, "usar_separador")?.unwrap_or(false);
    Ok(Opcoes {
        ini: data(&arg::<String>(args, "inicio")?)?,
        fim: data(&arg::<String>(args, "fim")?)?,
        hora,
        somente_manuais: arg_opc(args, "somente_manuais")?.unwrap_or(false),
        ordenacao: arg_opc(args, "ordenacao")?.unwrap_or_else(|| "identificador".into()),
        decrescente: arg_opc(args, "decrescente")?.unwrap_or(false),
        com_justificativas: arg_opc(args, "com_justificativas")?.unwrap_or(false),
        separador: if usa_sep { Some(arg_opc(args, "separador")?.unwrap_or_default()) } else { None },
    })
}

pub fn exportar(cn: &Connection, args: &Value) -> Result<Vec<String>, String> {
    let layout = match arg_opc(args, "layout")? {
        Some(l) => l,
        None => ler_layout(cn)?,
    };
    let funcs = funcionarios(cn, &Filtro::de_args(args)?)?;
    gerar(cn, &layout, &funcs, &opcoes(args)?)
}
