//! Arquivos fiscais da Portaria 1510: AFDT e ACJEF (spec 07 §10).

use crate::calculos::indice;
use crate::dados::{funcionarios, texto, Filtro, Func};
use crate::texto::{data, iso, minutos, pis12, somente_digitos};
use chrono::{Datelike, NaiveDate};
use ponto_core::modulo::{arg, arg_opc, Calcular};
use rusqlite::{Connection, OptionalExtension};
use serde_json::Value;

pub struct Periodo {
    pub empresa: i64,
    pub ini: NaiveDate,
    pub fim: NaiveDate,
    /// "AAAA-MM-DDTHH:MM..." da geração
    pub gerado_em: String,
}

impl Periodo {
    pub fn de_args(args: &Value) -> Result<Periodo, String> {
        let p = Periodo {
            empresa: arg(args, "empresa_id")?,
            ini: data(&arg::<String>(args, "inicio")?).map_err(|_| "Insira corretamente a data")?,
            fim: data(&arg::<String>(args, "fim")?).map_err(|_| "Insira corretamente a data")?,
            gerado_em: arg_opc(args, "gerado_em")?.unwrap_or_else(crate::texto::agora_utc),
        };
        if p.fim < p.ini {
            return Err("A data final deve ser maior que a data inicial!".into());
        }
        Ok(p)
    }
}

fn ddmmaaaa(d: NaiveDate) -> String {
    d.format("%d%m%Y").to_string()
}

/// minutos → "hhmm" (limitado a 99:59).
fn hhmm(min: i64) -> String {
    if min >= 100 * 60 {
        return "9959".into();
    }
    let m = min.max(0);
    format!("{:02}{:02}", m / 60, m % 60)
}

fn erro(e: rusqlite::Error) -> String {
    e.to_string()
}

/// Registro tipo 1 (215 caracteres), comum aos dois arquivos.
pub fn cabecalho(cn: &Connection, p: &Periodo) -> Result<String, String> {
    let (nome, cnpj, cnae, usa_cpf): (String, String, String, i64) = cn
        .query_row("SELECT nome, cnpj, cnae, usa_cpf FROM empresas WHERE id = ?", [p.empresa], |r| {
            Ok((texto(r.get_ref(0)?), texto(r.get_ref(1)?), texto(r.get_ref(2)?), r.get::<_, Option<i64>>(3)?.unwrap_or(0)))
        })
        .optional()
        .map_err(erro)?
        .ok_or("Selecione a empresa")?;
    let doc = somente_digitos(&cnpj);
    let cei = somente_digitos(&cnae);
    let cei = if cei.is_empty() { " ".repeat(12) } else { format!("{:0>12}", &cei[cei.len().saturating_sub(12)..]) };
    let nome: String = nome.chars().take(150).collect();
    let g = data(&p.gerado_em)?;
    let hora = p.gerado_em.get(11..16).and_then(minutos).unwrap_or(0);
    Ok(format!(
        "0000000001{}{:0>14}{cei}{nome:<150}{}{}{}{}",
        if usa_cpf != 0 { 2 } else { 1 },
        &doc[doc.len().saturating_sub(14)..],
        ddmmaaaa(p.ini),
        ddmmaaaa(p.fim),
        ddmmaaaa(g),
        hhmm(hora)
    ))
}

const TRAILER: &str = "9999999999";

/// Funcionários da empresa (ordem por nome), separando os sem PIS para o aviso final.
fn universo(cn: &Connection, args: &Value, p: &Periodo) -> Result<(Vec<(Func, String)>, Vec<String>), String> {
    let mut f = Filtro::de_args(args)?;
    f.empresa = Some(p.empresa);
    f.horario = None;
    let mut ok = vec![];
    let mut avisos = vec![];
    for func in funcionarios(cn, &f)? {
        match pis12(func.get("n_pis")) {
            Some(pis) => ok.push((func, pis)),
            None => avisos.push(format!("Funcionário sem Nº PIS: {}", func.get("nome"))),
        }
    }
    if f.ids.is_some() {
        // a seleção explícita vem na ordem da tela; o arquivo é sempre por nome
        ok.sort_by(|a, b| a.0.get("nome").cmp(b.0.get("nome")));
    }
    Ok((ok, avisos))
}

/// Linhas de `batidas` do funcionário no período: (data, horario_num, 10 células, 10 fdados).
type LinhaBatida = (NaiveDate, String, Vec<String>, Vec<String>);

fn batidas(cn: &Connection, func: i64, p: &Periodo) -> Result<Vec<LinhaBatida>, String> {
    let mut cols = vec![];
    for k in 1..=5 {
        for l in ["entrada", "saida"] {
            cols.push(format!("{l}{k}"));
        }
    }
    let fds: Vec<String> = cols.iter().map(|c| format!("fdados_{c}")).collect();
    let sql = format!(
        "SELECT data, horario_num, {}, {} FROM batidas WHERE funcionario_id = ? AND substr(data, 1, 10) BETWEEN ? AND ? ORDER BY data",
        cols.join(", "),
        fds.join(", ")
    );
    let mut st = cn.prepare_cached(&sql).map_err(erro)?;
    let linhas = st
        .query_map(rusqlite::params![func, iso(p.ini), iso(p.fim)], |r| {
            let v: Vec<String> = (0..22).map(|i| r.get_ref(i).map(texto)).collect::<Result<_, _>>()?;
            Ok(v)
        })
        .map_err(erro)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(erro)?;
    linhas.into_iter().map(|v| Ok((data(&v[0])?, v[1].clone(), v[2..12].to_vec(), v[12..22].to_vec()))).collect()
}

fn serial(cn: &Connection, equip: &str) -> Result<String, String> {
    let s: String = match equip.parse::<i64>() {
        Ok(id) => cn
            .query_row("SELECT serial_rep FROM equipamentos WHERE id = ?", [id], |r| r.get_ref(0).map(texto))
            .optional()
            .map_err(erro)?
            .unwrap_or_default(),
        Err(_) => String::new(),
    };
    let d = somente_digitos(&s);
    Ok(format!("{:0>17}", &d[d.len().saturating_sub(17)..]))
}

fn motivo(s: &str) -> String {
    let s: String = s.chars().map(|c| if matches!(c, '\r' | '\n' | '\t') { ' ' } else { c }).take(100).collect();
    format!("{s:<100}")
}

/// AFDT: cabeçalho, uma marcação tratada por linha (155 caracteres) e trailer.
pub fn afdt(cn: &Connection, args: &Value) -> Result<(Vec<String>, Vec<String>), String> {
    let p = Periodo::de_args(args)?;
    let (funcs, avisos) = universo(cn, args, &p)?;
    let mut linhas = vec![cabecalho(cn, &p)?];
    let mut fonte = cn.prepare("SELECT data, hora, equipamento_id, tipo_registro, motivo FROM fonte_dados WHERE id = ?").map_err(erro)?;
    let mut desc = cn
        .prepare(
            "SELECT data, hora, equipamento_id, motivo FROM fonte_dados WHERE funcionario_id = ? AND tipo_registro = 3 \
             AND substr(data, 1, 10) BETWEEN ? AND ? ORDER BY data, hora, id",
        )
        .map_err(erro)?;
    let mut seq = 0;
    for (f, pis) in &funcs {
        // (data, minutos, E/S/D, par, O/I/P, rep, motivo)
        let mut regs: Vec<(NaiveDate, i64, char, usize, char, String, String)> = vec![];
        for (dia, _, cels, fds) in batidas(cn, f.id, &p)? {
            for (pos, cel) in cels.iter().enumerate() {
                let Some(min) = minutos(cel) else { continue };
                let lado = if pos % 2 == 0 { 'E' } else { 'S' };
                let par = pos / 2 + 1;
                let fd: Option<(String, String, String, Option<i64>, String)> = match fds[pos].parse::<i64>() {
                    Ok(id) => fonte
                        .query_row([id], |r| Ok((texto(r.get_ref(0)?), texto(r.get_ref(1)?), texto(r.get_ref(2)?), r.get(3)?, texto(r.get_ref(4)?))))
                        .optional()
                        .map_err(erro)?,
                    Err(_) => None,
                };
                regs.push(match fd {
                    Some((d, h, eq, tipo, mot)) => {
                        let tr = match tipo {
                            Some(1) => 'I',
                            Some(2) => 'P',
                            _ => 'O',
                        };
                        let rep = if tr == 'O' { serial(cn, &eq)? } else { "0".repeat(17) };
                        (data(&d).unwrap_or(dia), minutos(&h).unwrap_or(min), lado, par, tr, rep, if tr == 'I' { mot } else { String::new() })
                    }
                    None => (dia, min, lado, par, 'P', "0".repeat(17), String::new()),
                });
            }
        }
        let ds = desc
            .query_map(rusqlite::params![f.id, iso(p.ini), iso(p.fim)], |r| {
                Ok((texto(r.get_ref(0)?), texto(r.get_ref(1)?), texto(r.get_ref(2)?), texto(r.get_ref(3)?)))
            })
            .map_err(erro)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(erro)?;
        for (d, h, eq, mot) in ds {
            regs.push((data(&d)?, minutos(&h).unwrap_or(0), 'D', 0, 'O', serial(cn, &eq)?, mot));
        }
        regs.sort_by_key(|r| (r.0, r.1));
        for (d, min, tipo, par, tr, rep, mot) in regs {
            seq += 1;
            linhas.push(format!("{seq:09}2{}{}{pis}{rep}{tipo}{par:02}{tr}{}", ddmmaaaa(d), hhmm(min), motivo(&mot)));
        }
    }
    linhas.push(TRAILER.into());
    Ok((linhas, avisos))
}

/// Faixa de extras de uma coluna do cálculo: `Extras` (0 %), `Ex<p>%` diurna, `ExN<p>%` noturna.
/// Devolve (percentual × 100, modalidade).
fn faixa_extra(nome: &str) -> Option<(i64, char)> {
    if nome == "Extras" {
        return Some((0, 'D'));
    }
    let p = nome.strip_prefix("Ex")?.strip_suffix('%')?;
    let (p, m) = match p.strip_prefix('N') {
        Some(r) => (r, 'N'),
        None => (p, 'D'),
    };
    let v: f64 = p.replace(',', ".").parse().ok()?;
    Some(((v * 100.0).round() as i64, m))
}

/// Jornada prevista do dia: (entrada, início intervalo, fim intervalo, saída) em "hhmm".
fn previsto(cn: &Connection, horario: &str, dia: NaiveDate) -> Result<Option<[String; 4]>, String> {
    let Ok(h) = horario.parse::<i64>() else { return Ok(None) };
    let linha: Option<Vec<String>> = cn
        .query_row(
            "SELECT folga, extra, entrada1, saida1, entrada2, saida2, entrada3, saida3, entrada4, saida4, entrada5, saida5 \
             FROM horarios WHERE numero = ? AND dia_semana = ?",
            rusqlite::params![h, dia.weekday().number_from_monday()],
            |r| (0..12).map(|i| r.get_ref(i).map(texto)).collect(),
        )
        .optional()
        .map_err(erro)?;
    let Some(v) = linha else { return Ok(None) };
    let e1 = minutos(&v[2]);
    if v[0] == "1" || v[1] == "1" || e1.is_none() {
        return Ok(None);
    }
    let horas: Vec<i64> = v[2..].iter().map_while(|x| minutos(x)).collect();
    let ultima_saida = if horas.len() >= 2 { horas[horas.len() / 2 * 2 - 1] } else { 0 };
    let (ii, fi) = if horas.len() >= 3 { (horas[1], horas[2]) } else { (0, 0) };
    Ok(Some([hhmm(horas[0]), hhmm(ii), hhmm(fi), hhmm(ultima_saida)]))
}

/// ACJEF: cabeçalho, horários contratuais (tipo 2), jornadas (tipo 3, 91 caracteres) e trailer.
pub fn acjef(cn: &Connection, calcular: &Calcular, args: &Value) -> Result<(Vec<String>, Vec<String>), String> {
    let p = Periodo::de_args(args)?;
    let (funcs, mut avisos) = universo(cn, args, &p)?;
    let mut chs: Vec<[String; 4]> = vec![];
    let mut jornadas: Vec<String> = vec![];
    let mut pct_alto = false;
    for (f, pis) in &funcs {
        let r = calcular(cn, f.id, &iso(p.ini), &iso(p.fim))?;
        let col = |n: &str| indice(&r, n);
        let (normais, not, faltas, bcred, bdeb) = (col("Normais"), col("Not."), col("Faltas"), col("BCred."), col("BDeb."));
        let extras: Vec<(usize, i64, char)> =
            r.colunas.iter().enumerate().filter(|(_, c)| !c.invisivel).filter_map(|(i, c)| faixa_extra(&c.nome).map(|(p, m)| (i, p, m))).collect();
        let bats = batidas(cn, f.id, &p)?;
        let mut dia = p.ini;
        while dia <= p.fim {
            let b = bats.iter().find(|b| b.0 == dia);
            let horario = b.map(|b| b.1.as_str()).filter(|h| !h.is_empty()).unwrap_or(f.get("horario_num"));
            let prev = previsto(cn, horario, dia)?;
            let marcou = b.is_some_and(|b| b.2.iter().any(|c| minutos(c).is_some()));
            if marcou || prev.is_some() {
                let ch = match prev {
                    Some(pv) => {
                        let i = chs.iter().position(|c| *c == pv).unwrap_or_else(|| {
                            chs.push(pv);
                            chs.len() - 1
                        });
                        i + 1
                    }
                    None => 0,
                };
                let entrada = b.and_then(|b| b.2.iter().step_by(2).find_map(|c| minutos(c))).unwrap_or(0);
                let vals = r.dias.iter().find(|d| data(&d.data).ok() == Some(dia)).map(|d| &d.valores);
                let v = |i: Option<usize>| i.and_then(|i| vals?.get(i)?.as_deref().and_then(minutos)).unwrap_or(0);
                let noturnas = v(not).clamp(0, v(normais).max(0));
                let diurnas = v(normais) - noturnas;
                let mut ex: Vec<(i64, i64, char)> = extras.iter().map(|&(i, pc, m)| (v(Some(i)), pc, m)).filter(|x| x.0 > 0).collect();
                if ex.len() > 4 {
                    let resto: i64 = ex[4..].iter().map(|x| x.0).sum();
                    ex.truncate(4);
                    ex[3].0 += resto;
                }
                let mut slots = String::new();
                for i in 0..4 {
                    match ex.get(i) {
                        Some(&(m, pc, md)) => {
                            pct_alto |= pc > 9999;
                            slots += &format!("{}{:04}{md}", hhmm(m), pc.min(9999));
                        }
                        None => slots += "00000000N",
                    }
                }
                let saldo = v(bcred) - v(bdeb);
                jornadas.push(format!(
                    "3{pis}{}{}{ch:04}{}{}{slots}{}{}{}",
                    ddmmaaaa(dia),
                    hhmm(entrada),
                    hhmm(diurnas),
                    hhmm(noturnas),
                    hhmm(v(faltas)),
                    if saldo >= 0 { 1 } else { 2 },
                    hhmm(saldo.abs())
                ));
            }
            dia = dia.succ_opt().ok_or("data inválida")?;
        }
    }
    if pct_alto {
        avisos.push("Percentual de extra 100% ou mais não representável no ACJEF".into());
    }
    let mut linhas = vec![cabecalho(cn, &p)?];
    let tipo2 = chs.iter().enumerate().map(|(i, c)| format!("2{:04}{}", i + 1, c.concat()));
    for (seq, l) in tipo2.chain(jornadas).enumerate() {
        linhas.push(format!("{:09}{l}", seq + 1));
    }
    linhas.push(TRAILER.into());
    Ok((linhas, avisos))
}
