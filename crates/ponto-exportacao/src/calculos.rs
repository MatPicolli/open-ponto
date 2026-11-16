//! Exportação de cálculos para a folha pelos "Layouts de Exportação de Cálculos" (spec 07 §4–§6).

use crate::dados::{funcionarios, Filtro, Func};
use crate::texto::{data, iso, largura, mascara, mascara_data, minutos};
use chrono::NaiveDate;
use ponto_core::modulo::{arg, arg_opc, Contexto, ResultadoCalculo};
use rusqlite::{Connection, OptionalExtension};
use serde::Deserialize;
use serde_json::Value;
use std::collections::BTreeMap;

pub struct Campo {
    pub comando: i64,
    pub valor: String,
}

pub struct Layout {
    pub nome: String,
    pub tipo: i64,
    pub campos: Vec<Campo>,
}

/// Coluna de cálculo selecionada e o código do evento associado (`selecao_arquivo`).
#[derive(Deserialize, Clone)]
pub struct Selecao {
    pub coluna: String,
    pub evento: String,
}

/// Um valor a exportar: coluna de cálculo (minutos) ou evento monetário (centavos).
#[derive(Clone, Debug, PartialEq)]
pub struct Item {
    pub codigo: String,
    pub monetario: bool,
    pub valor: i64,
}

const CLASSE_EVENTO: [i64; 9] = [1, 6, 7, 8, 12, 13, 14, 15, 19];

/// Layout pelo nome (texto) ou pelo id de qualquer linha dele (número).
pub fn ler_layout(cn: &Connection, chave: &Value) -> Result<Layout, String> {
    let nome: Option<String> = match chave {
        Value::String(s) => Some(s.clone()),
        Value::Number(n) => cn
            .query_row("SELECT nome FROM layouts WHERE id = ?", [n.as_i64().unwrap_or(-1)], |r| r.get(0))
            .optional()
            .map_err(|e| e.to_string())?,
        _ => None,
    };
    let nome = nome.ok_or("Selecione um layout")?;
    let mut st = cn
        .prepare("SELECT comando, valor, orientacao_layout FROM layouts WHERE nome = ? ORDER BY ordem, id")
        .map_err(|e| e.to_string())?;
    let linhas: Vec<(i64, Option<String>, Option<i64>)> = st
        .query_map([&nome], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
        .map_err(|e| e.to_string())?
        .collect::<Result<_, _>>()
        .map_err(|e| e.to_string())?;
    if linhas.is_empty() {
        return Err("Selecione um layout".into());
    }
    Ok(Layout {
        tipo: linhas[0].2.unwrap_or(0),
        campos: linhas.into_iter().map(|(c, v, _)| Campo { comando: c, valor: v.unwrap_or_default() }).collect(),
        nome,
    })
}

fn eh_batida(coluna: &str) -> bool {
    ["Ent.", "Saí.", "Sai."].iter().any(|p| coluna.starts_with(p))
}

/// Índice da coluna no resultado do cálculo (nome exato; senão sem o ponto final).
pub fn indice(r: &ResultadoCalculo, coluna: &str) -> Option<usize> {
    r.colunas.iter().position(|c| c.nome == coluna).or_else(|| {
        let k = coluna.trim_end_matches('.');
        r.colunas.iter().position(|c| c.nome.trim_end_matches('.') == k)
    })
}

fn celula(v: Option<&Option<String>>) -> i64 {
    v.and_then(|x| x.as_deref()).and_then(minutos).unwrap_or(0)
}

/// Parâmetros de uma geração.
pub struct Params {
    pub ini: NaiveDate,
    pub fim: NaiveDate,
    pub decimais: bool,
}

struct Linha<'a> {
    f: &'a Func,
    it: Option<&'a Item>,
    dia: Option<NaiveDate>,
    seq: usize,
    cont: usize,
}

fn pot10(l: usize) -> i64 {
    10i64.pow(l.min(9) as u32)
}

/// Parte decimal das horas (§6.4): minutos do resto, ou fração em `L` dígitos.
fn horas_dec(min: i64, cfg: &str, decimais: bool) -> String {
    let r = min.abs() % 60;
    if !decimais {
        return format!("{r:02}");
    }
    let l = if cfg.starts_with('s') || cfg.is_empty() { 2 } else { largura(cfg) };
    let v = ((r * pot10(l) * 2 + 60) / 120).min(pot10(l) - 1);
    format!("{v:0l$}")
}

fn valor_dec(cent: i64, cfg: &str) -> String {
    let r = cent.abs() % 100;
    let l = if cfg.starts_with('s') || cfg.is_empty() { 2 } else { largura(cfg) };
    let v = if l == 2 { r } else { ((r * pot10(l) * 2 + 100) / 200).min(pot10(l) - 1) };
    format!("{v:0l$}")
}

fn inteiro(v: i64, divisor: i64) -> String {
    format!("{}{}", if v < 0 { "-" } else { "" }, v.abs() / divisor)
}

fn avaliar(c: &Campo, l: &Linha, p: &Params) -> String {
    let cfg = c.valor.as_str();
    let f = l.f;
    let horas = l.it.filter(|i| !i.monetario).map(|i| i.valor);
    let cent = l.it.filter(|i| i.monetario).map(|i| i.valor);
    let m = |v: &str| mascara(v, cfg);
    match c.comando {
        1 => m(l.it.map_or("", |i| i.codigo.as_str())),
        2 => m(&l.seq.to_string()),
        3 => mascara_data(p.fim, cfg),
        4 => mascara_data(p.ini, cfg),
        5 => " ".repeat(cfg.trim().parse().unwrap_or(largura(cfg))),
        6 => m(&horas_dec(horas.unwrap_or(0), cfg, p.decimais)),
        7 => m(&inteiro(horas.unwrap_or(0), 60)),
        8 => m(&horas.unwrap_or(0).to_string()),
        9 => m(f.get("n_folha")),
        11 => cfg.to_string(),
        12 => m(&valor_dec(cent.unwrap_or(0), cfg)),
        13 => m(&inteiro(cent.unwrap_or(0), 100)),
        14 => match cent {
            Some(v) => m(&valor_dec(v, cfg)),
            None => m(&horas_dec(horas.unwrap_or(0), cfg, p.decimais)),
        },
        15 => match cent {
            Some(v) => m(&inteiro(v, 100)),
            None => m(&inteiro(horas.unwrap_or(0), 60)),
        },
        16 => m(f.get("f1_codigo")),
        17 => m(f.get("f2_codigo")),
        18 => m(f.get("n_identificador")),
        19 => {
            let cfg = if cfg.is_empty() { "1|0" } else { cfg };
            let (h, v) = cfg.split_once('|').unwrap_or((cfg, ""));
            match l.it {
                Some(i) if i.monetario => v.to_string(),
                Some(_) => h.to_string(),
                None => String::new(),
            }
        }
        20 => m(&l.cont.to_string()),
        21 => m(f.get("emp_n_folha")),
        22 => m(f.get("n_pis")),
        23 => m(f.get("cpf")),
        24 => m(f.get("dep_n_folha")),
        25 => mascara_data(l.dia.unwrap_or(p.fim), if cfg.is_empty() { "dd/mm/yyyy" } else { cfg }),
        26 => m(f.get("nome")),
        27 => m(f.get("dep_descricao")),
        28 => m(f.get("fun_descricao")),
        _ => String::new(),
    }
}

/// Substitui as tags DataInicio(fmt), DataFim(fmt) e Contador(fmt) de cabeçalho/rodapé (§6.6).
pub fn tags(texto: &str, p: &Params, total: usize) -> String {
    let mut s = String::new();
    let mut resto = texto;
    'fora: while !resto.is_empty() {
        for tag in ["datainicio(", "datafim(", "contador("] {
            let ok = resto.get(..tag.len()).is_some_and(|x| x.eq_ignore_ascii_case(tag));
            if let (true, Some(fim)) = (ok, resto.find(')')) {
                let fmt = &resto[tag.len()..fim];
                s += &match tag {
                    "datainicio(" => mascara_data(p.ini, fmt),
                    "datafim(" => mascara_data(p.fim, fmt),
                    _ => mascara(&total.to_string(), fmt),
                };
                resto = &resto[fim + 1..];
                continue 'fora;
            }
        }
        let c = resto.chars().next().unwrap();
        s.push(c);
        resto = &resto[c.len_utf8()..];
    }
    s
}

/// Eventos monetários (`eventos_registros`) do funcionário, por (dia?, código), em centavos.
fn monetarios(cn: &Connection, func: i64, p: &Params, por_dia: bool) -> Result<BTreeMap<(String, String), i64>, String> {
    let mut st = cn
        .prepare_cached(
            "SELECT e.codigo, substr(er.data, 1, 10), er.total FROM eventos_registros er JOIN eventos e ON e.id = er.evento_id \
             WHERE er.funcionario_id = ? AND substr(er.data, 1, 10) BETWEEN ? AND ? AND e.codigo IS NOT NULL",
        )
        .map_err(|e| e.to_string())?;
    let mut m = BTreeMap::new();
    let linhas = st
        .query_map(rusqlite::params![func, iso(p.ini), iso(p.fim)], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, Option<f64>>(2)?))
        })
        .map_err(|e| e.to_string())?;
    for l in linhas {
        let (cod, dia, total) = l.map_err(|e| e.to_string())?;
        let chave = (if por_dia { dia } else { String::new() }, cod);
        *m.entry(chave).or_insert(0) += (total.unwrap_or(0.0) * 100.0).round() as i64;
    }
    Ok(m)
}

/// Gera as linhas do arquivo (cabeçalho, detalhes, rodapé) e a quantidade de funcionários com linhas.
pub fn gerar(
    cn: &Connection,
    calcular: &ponto_core::modulo::Calcular,
    layout: &Layout,
    sel: &[Selecao],
    funcs: &[Func],
    p: &Params,
    incluir_eventos: bool,
) -> Result<(Vec<String>, usize), String> {
    let det: Vec<&Campo> = layout.campos.iter().filter(|c| c.comando != 0 && c.comando != 10).collect();
    let corte = det.iter().position(|c| CLASSE_EVENTO.contains(&c.comando)).unwrap_or(det.len());
    let (prefixo, bloco) = det.split_at(corte);
    let (ini, fim) = (iso(p.ini), iso(p.fim));
    let mut linhas = vec![];
    let (mut seq, mut cont) = (0, 0);
    for f in funcs {
        let gerou_antes = seq;
        let r = if sel.is_empty() { None } else { Some(calcular(cn, f.id, &ini, &fim)?) };
        let idx: Vec<Option<usize>> = sel.iter().map(|s| r.as_ref().and_then(|r| indice(r, &s.coluna))).collect();
        let mon = if incluir_eventos { monetarios(cn, f.id, p, layout.tipo >= 2)? } else { BTreeMap::new() };
        let mut emitir = |its: &[Item], dia: Option<NaiveDate>, linhas: &mut Vec<String>| {
            seq += 1;
            let l = |it| Linha { f, it, dia, seq, cont: cont + 1 };
            let mut s: String = prefixo.iter().map(|c| avaliar(c, &l(its.first()), p)).collect();
            if layout.tipo == 0 || layout.tipo == 2 {
                s += &bloco.iter().map(|c| avaliar(c, &l(its.first()), p)).collect::<String>();
            } else {
                for it in its {
                    s += &bloco.iter().map(|c| avaliar(c, &l(Some(it)), p)).collect::<String>();
                }
            }
            linhas.push(s);
        };
        if layout.tipo <= 1 {
            let mut its: Vec<Item> = sel
                .iter()
                .zip(&idx)
                .map(|(s, i)| Item { codigo: s.evento.clone(), monetario: false, valor: celula(i.and_then(|i| r.as_ref()?.totais.get(i))) })
                .collect();
            its.extend(mon.iter().map(|((_, c), v)| Item { codigo: c.clone(), monetario: true, valor: *v }));
            if layout.tipo == 0 {
                for it in its.iter().filter(|i| i.valor != 0) {
                    emitir(std::slice::from_ref(it), None, &mut linhas);
                }
            } else if !its.is_empty() {
                emitir(&its, None, &mut linhas);
            }
        } else {
            // dias do período: os do cálculo; sem colunas, os dias dos lançamentos monetários
            let mut dias: Vec<(NaiveDate, Option<&Vec<Option<String>>>)> = match &r {
                Some(r) => r.dias.iter().filter(|d| d.no_periodo).filter_map(|d| Some((data(&d.data).ok()?, Some(&d.valores)))).collect(),
                None => mon.keys().filter_map(|(d, _)| data(d).ok()).map(|d| (d, None)).collect(),
            };
            dias.retain(|(d, _)| *d >= p.ini && *d <= p.fim);
            dias.dedup_by_key(|(d, _)| *d);
            for (dia, vals) in dias {
                let mut its: Vec<Item> = sel
                    .iter()
                    .zip(&idx)
                    .map(|(s, i)| Item { codigo: s.evento.clone(), monetario: false, valor: celula(i.and_then(|i| vals?.get(i))) })
                    .collect();
                let d = iso(dia);
                its.extend(mon.iter().filter(|((x, _), _)| *x == d).map(|((_, c), v)| Item { codigo: c.clone(), monetario: true, valor: *v }));
                if layout.tipo == 2 {
                    for it in its.iter().filter(|i| i.valor != 0) {
                        emitir(std::slice::from_ref(it), Some(dia), &mut linhas);
                    }
                } else {
                    let marcacao = r.as_ref().zip(vals).is_some_and(|(r, v)| {
                        r.colunas.iter().zip(v).any(|(c, x)| eh_batida(&c.nome) && x.as_deref().and_then(minutos).is_some())
                    });
                    if marcacao || its.iter().any(|i| i.valor != 0) {
                        emitir(&its, Some(dia), &mut linhas);
                    }
                }
            }
        }
        if seq > gerou_antes {
            cont += 1;
        }
    }
    let extra = |cod: i64| -> Vec<String> {
        layout
            .campos
            .iter()
            .filter(|c| c.comando == cod)
            .flat_map(|c| c.valor.lines().map(|l| tags(l, p, seq)).collect::<Vec<_>>())
            .collect()
    };
    let mut todas = extra(0);
    todas.extend(linhas);
    todas.extend(extra(10));
    Ok((todas, cont))
}

/// Lê os argumentos, valida (§5.3) e gera as linhas. Devolve (linhas, nº de funcionários, avisos).
pub fn preparar(ctx: &Contexto, args: &Value, com_caminho: bool) -> Result<(Vec<String>, usize, Vec<String>), String> {
    let cn = ctx.db;
    let layout = ler_layout(cn, args.get("layout_id").unwrap_or(&Value::Null))?;
    let sel: Vec<Selecao> = match arg_opc(args, "colunas")? {
        Some(s) => s,
        None => {
            let lista: Option<String> = arg_opc(args, "lista")?;
            let mut st = cn
                .prepare("SELECT coluna, evento FROM selecao_arquivo WHERE lista IS ? ORDER BY id")
                .map_err(|e| e.to_string())?;
            let v = st
                .query_map([lista], |r| {
                    Ok(Selecao { coluna: r.get::<_, Option<String>>(0)?.unwrap_or_default(), evento: r.get::<_, Option<String>>(1)?.unwrap_or_default() })
                })
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;
            v
        }
    };
    let ua = |col: &str| -> Result<bool, String> {
        Ok(cn
            .query_row(&format!("SELECT {col} FROM ultimo_acesso ORDER BY id LIMIT 1"), [], |r| r.get::<_, Option<i64>>(0))
            .optional()
            .map_err(|e| e.to_string())?
            .flatten()
            .unwrap_or(0)
            != 0)
    };
    let incluir_eventos = match arg_opc(args, "incluir_eventos")? {
        Some(b) => b,
        None => ua("incluir_eventos")?,
    };
    let decimais = match arg_opc(args, "decimais")? {
        Some(b) => b,
        None => ua("calculos_decimais")?,
    };
    if let Some(s) = sel.iter().find(|s| s.evento.trim().is_empty()) {
        return Err(format!("Preencha o código do evento da coluna {}", s.coluna));
    }
    if layout.tipo != 3 && sel.iter().any(|s| eh_batida(&s.coluna)) {
        return Err("Não é possível exportar colunas de Entradas e Saídas utilizando este tipo de layout".into());
    }
    if com_caminho {
        let caminho: String = arg(args, "caminho")?;
        if let Some(pasta) = std::path::Path::new(&caminho).parent().filter(|x| !x.as_os_str().is_empty() && !x.is_dir()) {
            return Err(format!("Caminho {} não encontrado", pasta.display()));
        }
    }
    let p = Params { ini: data(&arg::<String>(args, "inicio")?)?, fim: data(&arg::<String>(args, "fim")?)?, decimais };
    let tem_eventos = incluir_eventos
        && cn
            .query_row(
                "SELECT COUNT(*) FROM eventos_registros er JOIN eventos e ON e.id = er.evento_id \
                 WHERE e.codigo IS NOT NULL AND substr(er.data, 1, 10) BETWEEN ? AND ?",
                [iso(p.ini), iso(p.fim)],
                |r| r.get::<_, i64>(0),
            )
            .map_err(|e| e.to_string())?
            > 0;
    if sel.is_empty() && !tem_eventos {
        return Err("Selecione algo para exportar".into());
    }
    if layout.campos.iter().all(|c| c.comando == 0 || c.comando == 10) {
        return Err("O layout selecionado está vazio".into());
    }
    let funcs = funcionarios(cn, &Filtro { ids: arg_opc(args, "funcionario_ids")?, ..Default::default() })?;
    let (linhas, n) = gerar(cn, ctx.calcular, &layout, &sel, &funcs, &p, incluir_eventos)?;
    let mut avisos = vec![];
    let sem_folha: Vec<&str> = funcs.iter().filter(|f| f.get("n_folha").trim().is_empty()).map(|f| f.get("nome")).collect();
    if !sem_folha.is_empty() {
        avisos.push(format!("Funcionários sem Nº Folha: {}", sem_folha.join(", ")));
    }
    let det = linhas.len() - layout.campos.iter().filter(|c| c.comando == 0 || c.comando == 10).map(|c| c.valor.lines().count()).sum::<usize>();
    if det == 0 {
        avisos.push("Não há dados a exportar no período".into());
    }
    Ok((linhas, n, avisos))
}
