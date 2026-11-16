//! Manutenção > Alterações em massa (spec 06 §9).
//!
//! `alteracoes_em_massa {acao, funcionario_ids, inicio, fim, params, usuario_id?, agora?}`
//! → `{funcionarios, alterados, pulados_arquivados, sem_horario, erros}`.
//! Uma transação por funcionário; dias em período arquivado são pulados e contados.

use crate::util::{self, data, iso, Linha};
use chrono::{Datelike, Duration, NaiveDate};
use ponto_core::modulo::{arg, arg_opc, Contexto};
use rusqlite::{Connection, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value as Json};
use std::collections::{BTreeMap, HashMap};

pub const POS: [&str; 10] = ["entrada1", "saida1", "entrada2", "saida2", "entrada3", "saida3", "entrada4", "saida4", "entrada5", "saida5"];

/// Colunas NOT NULL DEFAULT 0 de `batidas` (uma linha nova nasce com elas zeradas).
const FLAGS: [&str; 18] = [
    "reserva_refeicao", "compensado", "almoco_livre", "neutro", "nbanco", "somar_t", "folga", "dsr_especial",
    "auto_entrada1", "auto_saida1", "auto_entrada2", "auto_saida2", "auto_entrada3", "auto_saida3", "auto_entrada4", "auto_saida4",
    "auto_entrada5", "auto_saida5",
];

/// Nome da ação (combo do 1º passo e `obs` do log 101).
pub const ACOES: [(&str, &str); 9] = [
    ("recalcular_horarios", "Recalcular horários"),
    ("alterar_batidas", "Alterar dados de batidas"),
    ("alterar_horarios", "Alterar horários"),
    ("zerar_banco", "Zerar saldo do banco de horas"),
    ("ajustes_parciais", "Lançar ajustes parciais"),
    ("realocar_batidas", "Realocar batidas"),
    ("apagar_memoria", "Apagar memória de cálculo"),
    ("alterar_extras", "Alterar configurações de extras"),
    ("apagar_afastamentos", "Apagar afastamentos"),
];

fn erro(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn sim(v: Option<&Json>) -> bool {
    v.is_some_and(|v| v.as_i64().is_some_and(|i| i != 0) || v.as_bool() == Some(true))
}

fn texto(v: Option<&Json>) -> Option<&str> {
    v.and_then(Json::as_str).filter(|s| !s.trim().is_empty())
}

pub struct Func {
    pub id: i64,
    horario_num: Option<i64>,
    escala_id: Option<i64>,
    escala_mensal: bool,
    admissao: Option<NaiveDate>,
    demissao: Option<NaiveDate>,
}

impl Func {
    pub fn ler(cn: &Connection, id: i64) -> Result<Func, String> {
        let l = util::linhas(cn, "SELECT horario_num, escala_id, escala_mensal, admissao, demissao FROM funcionarios WHERE id = ?1", &[&id])?
            .pop()
            .ok_or_else(|| format!("Funcionário {id} não encontrado."))?;
        let dt = |c: &str| texto(l.get(c)).and_then(|s| data(s).ok());
        Ok(Func {
            id,
            horario_num: l["horario_num"].as_i64(),
            escala_id: l["escala_id"].as_i64(),
            escala_mensal: sim(l.get("escala_mensal")),
            admissao: dt("admissao"),
            demissao: dt("demissao"),
        })
    }

    fn no_vinculo(&self, d: NaiveDate) -> bool {
        self.admissao.is_none_or(|a| a <= d) && self.demissao.is_none_or(|x| d <= x)
    }
}

/// Horário vigente do funcionário na data (spec 01 §3.3): escala cíclica, histórico, cadastro.
/// shortcut: escala mensal e "4 horários" não são resolvidos aqui (a empresa não usa); na escala
/// mensal o horário já gravado no dia é mantido por quem chama.
pub fn horario_vigente(cn: &Connection, f: &Func, d: NaiveDate) -> Result<Option<i64>, String> {
    let ds = d.format("%Y-%m-%d").to_string();
    if let Some(e) = f.escala_id {
        if let Some(h) = escala_ciclica(cn, e, d)? {
            return Ok(Some(h));
        }
    }
    let um = |sql: &str| cn.query_row(sql, rusqlite::params![f.id, ds], |r| r.get::<_, Option<i64>>(0)).optional().map_err(erro);
    if let Some(h) = um(
        "SELECT horario_numero FROM horarios_historicos WHERE funcionario_id = ?1 AND substr(data_inicio, 1, 10) <= ?2
         AND (data_fim IS NULL OR substr(data_fim, 1, 10) >= ?2) ORDER BY substr(data_inicio, 1, 10) DESC, id DESC LIMIT 1",
    )? {
        return Ok(h);
    }
    // Data anterior a todo o histórico: vale a linha mais antiga.
    if let Some(h) = um(
        "SELECT horario_numero FROM horarios_historicos WHERE funcionario_id = ?1
         AND NOT EXISTS (SELECT 1 FROM horarios_historicos WHERE funcionario_id = ?1 AND substr(data_inicio, 1, 10) <= ?2)
         ORDER BY substr(data_inicio, 1, 10), id LIMIT 1",
    )? {
        return Ok(h);
    }
    Ok(f.horario_num)
}

fn escala_ciclica(cn: &Connection, escala: i64, d: NaiveDate) -> Result<Option<i64>, String> {
    let base: Option<String> = cn.query_row("SELECT data_base FROM escalas WHERE id = ?1", [escala], |r| r.get(0)).optional().map_err(erro)?.flatten();
    let Some(base) = base.and_then(|b| data(&b).ok()) else { return Ok(None) };
    let mut st = cn.prepare("SELECT horario_num, duracao FROM escalas_itens WHERE escala_id = ?1 ORDER BY ciclo").map_err(erro)?;
    let itens = st
        .query_map([escala], |r| Ok((r.get::<_, Option<i64>>(0)?, r.get::<_, Option<i64>>(1)?.unwrap_or(0))))
        .map_err(erro)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(erro)?;
    let total: i64 = itens.iter().map(|i| i.1.max(0)).sum();
    if total == 0 {
        return Ok(None);
    }
    let mut k = (d - base).num_days().rem_euclid(total);
    for (h, dur) in itens {
        if k < dur.max(0) {
            return Ok(h);
        }
        k -= dur.max(0);
    }
    Ok(None)
}

/// Grava no dia a memória do horário (`horario_num`, `mem_*`, tolerâncias, acréscimo, somar_t).
/// Dias "Extra" ou "Folga" no horário ficam com memória vazia (spec 01 §3.2).
/// `flags`: também Compensado/Almoço livre/Neutro/Folga conforme o horário.
pub fn aplicar_horario(dia: &mut Linha, hn: i64, h: &Linha, flags: bool) {
    dia.insert("horario_num".into(), hn.into());
    let vazio = sim(h.get("extra")) || sim(h.get("folga"));
    for p in POS {
        let v = if vazio { None } else { texto(h.get(p)) };
        dia.insert(format!("mem_{p}"), v.map_or(Json::Null, |s| s.into()));
    }
    let inteiro = |c: &str| match h.get(c) {
        Some(Json::Number(n)) => n.as_i64().map_or(Json::Null, Json::from),
        Some(Json::String(s)) => s.trim().parse::<i64>().map_or(Json::Null, Json::from),
        _ => Json::Null,
    };
    dia.insert("t_extra".into(), inteiro("t_extra"));
    dia.insert("t_falta".into(), inteiro("t_falta"));
    dia.insert("acrescimo".into(), texto(h.get("Acrescimo")).map_or(Json::Null, |s| s.into()));
    dia.insert("somar_t".into(), (sim(h.get("somar_t")) as i64).into());
    if flags {
        for c in ["compensado", "almoco_livre", "neutro", "folga"] {
            dia.insert(c.into(), (sim(h.get(c)) as i64).into());
        }
    }
}

/// Redistribui as marcações do dia (com bac/equip/fdados/auto) pelas posições livres, cada uma
/// na posição livre de horário previsto mais próximo; sem previsto, a primeira livre.
/// Justificativas ficam onde estão.
pub fn realocar(dia: &mut Linha) {
    let campos = |p: &str| [p.to_string(), format!("bac_{p}"), format!("equip_{p}"), format!("fdados_{p}"), format!("auto_{p}")];
    let mut marcas: Vec<(String, Vec<Json>)> = Vec::new();
    for p in POS {
        if let Some(h) = texto(dia.get(p)).filter(|s| util::eh_hora(s)).map(String::from) {
            let c = campos(p);
            marcas.push((h, c.iter().map(|k| dia.get(k).cloned().unwrap_or(Json::Null)).collect()));
            for k in &c[..4] {
                dia.insert(k.clone(), Json::Null);
            }
            dia.insert(c[4].clone(), 0.into());
        }
    }
    marcas.sort_by(|a, b| a.0.cmp(&b.0));
    let mut livres: Vec<usize> = (0..POS.len()).filter(|&i| texto(dia.get(POS[i])).is_none()).collect();
    let prev: Vec<Option<i64>> = POS.iter().map(|p| texto(dia.get(&format!("mem_{p}"))).and_then(util::minutos)).collect();
    for (h, vals) in marcas {
        let m = util::minutos(&h).unwrap_or(0);
        let escolha = livres
            .iter()
            .enumerate()
            .filter_map(|(k, &i)| prev[i].map(|t| ((m - t).abs(), k)))
            .min()
            .map(|(_, k)| k)
            .unwrap_or(0);
        let i = livres.remove(escolha);
        for (k, v) in campos(POS[i]).into_iter().zip(vals) {
            dia.insert(k, v);
        }
    }
}

#[derive(Deserialize, Default)]
pub struct ParamsBatidas {
    pub justificativa_id: Option<i64>,
    /// true: só posições vazias; false: todas as posições do horário do dia (sem tocar em horas).
    #[serde(default)]
    pub somente_vazias: bool,
    pub compensado: Option<bool>,
    pub almoco_livre: Option<bool>,
    pub neutro: Option<bool>,
    pub folga: Option<bool>,
    pub nbanco: Option<bool>,
    pub reserva_refeicao: Option<bool>,
    pub ajuste: Option<String>,
    pub abono2: Option<String>,
    pub abono3: Option<String>,
    pub abono4: Option<String>,
    pub obs: Option<String>,
}

/// Valor de horas com sinal → texto gravado (`01:30`, `-01:30`; zero/vazio = NULL).
fn horas_gravadas(s: &str) -> Result<Json, String> {
    if s.trim().is_empty() {
        return Ok(Json::Null);
    }
    let m = util::minutos(s).filter(|_| s.contains(':')).ok_or_else(|| format!("Valor de horas inválido: {s}"))?;
    Ok(if m == 0 { Json::Null } else { format!("{}{:02}:{:02}", if m < 0 { "-" } else { "" }, m.abs() / 60, m.abs() % 60).into() })
}

enum Acao {
    Recalcular { flags: bool },
    Batidas { somente_vazias: bool, justificativa: Option<String>, valores: Vec<(&'static str, Json)> },
    Horario { hn: i64 },
    Realocar,
    ApagarMemoria,
    Extras { id: i64 },
}

#[derive(Default, serde::Serialize)]
struct Resumo {
    funcionarios: usize,
    alterados: usize,
    pulados_arquivados: usize,
    sem_horario: usize,
    erros: Vec<String>,
}

struct Exec<'a> {
    cn: &'a Connection,
    arquivos: Vec<(NaiveDate, NaiveDate)>,
    proximo_id: i64,
    horarios: HashMap<(i64, u32), Option<Linha>>,
    r: Resumo,
}

impl Exec<'_> {
    fn horario(&mut self, hn: i64, d: NaiveDate) -> Result<Option<Linha>, String> {
        let k = (hn, d.weekday().number_from_monday());
        if !self.horarios.contains_key(&k) {
            let l = util::linhas(self.cn, "SELECT * FROM horarios WHERE numero = ?1 AND dia_semana = ?2", &[&k.0, &k.1])?.pop();
            self.horarios.insert(k, l);
        }
        Ok(self.horarios[&k].clone())
    }

    /// Linha nova de `batidas` como a criação normal (spec 01 §3.2): memória do horário vigente,
    /// almoço livre e neutro copiados; compensado e folga não.
    fn dia_novo(&mut self, f: &Func, d: NaiveDate) -> Result<Linha, String> {
        let mut dia = Linha::new();
        dia.insert("id".into(), self.proximo_id.into());
        dia.insert("funcionario_id".into(), f.id.into());
        dia.insert("data".into(), iso(d).into());
        for c in FLAGS {
            dia.insert(c.into(), 0.into());
        }
        if let Some(hn) = horario_vigente(self.cn, f, d)? {
            if let Some(h) = self.horario(hn, d)? {
                aplicar_horario(&mut dia, hn, &h, false);
                for c in ["almoco_livre", "neutro"] {
                    dia.insert(c.into(), (sim(h.get(c)) as i64).into());
                }
            }
        }
        Ok(dia)
    }

    fn aplicar(&mut self, acao: &Acao, f: &Func, d: NaiveDate, dia: &mut Linha) -> Result<(), String> {
        match acao {
            Acao::Recalcular { flags } => {
                let gravado = dia.get("horario_num").and_then(Json::as_i64).filter(|_| f.escala_mensal);
                let hn = match gravado {
                    Some(h) => Some(h),
                    None => horario_vigente(self.cn, f, d)?,
                };
                let linha = match hn {
                    Some(h) => self.horario(h, d)?.map(|l| (h, l)),
                    None => None,
                };
                match linha {
                    Some((h, l)) => aplicar_horario(dia, h, &l, *flags),
                    None => self.r.sem_horario += 1,
                }
            }
            Acao::Horario { hn } => match self.horario(*hn, d)? {
                Some(l) => aplicar_horario(dia, *hn, &l, false),
                None => self.r.sem_horario += 1,
            },
            Acao::Batidas { somente_vazias, justificativa, valores } => {
                if let Some(nome) = justificativa {
                    for pos in POS {
                        let previsto = texto(dia.get(&format!("mem_{pos}"))).is_some();
                        let atual = texto(dia.get(pos));
                        // Marcações (horas) nunca são cobertas por justificativa.
                        if !previsto || atual.is_some_and(util::eh_hora) || (*somente_vazias && atual.is_some()) {
                            continue;
                        }
                        dia.insert(pos.into(), nome.as_str().into());
                        dia.insert(format!("fdados_{pos}"), Json::Null);
                    }
                }
                for (c, v) in valores {
                    dia.insert((*c).into(), v.clone());
                }
            }
            Acao::Realocar => realocar(dia),
            Acao::ApagarMemoria => {
                for p in POS {
                    dia.insert(format!("mem_{p}"), Json::Null);
                }
            }
            Acao::Extras { id } => {
                dia.insert("extra_especial_id".into(), (*id).into());
            }
        }
        Ok(())
    }

    /// Aplica a ação a cada dia do período. `criar`: dias sem linha (dentro do vínculo) ganham
    /// linha nova quando a ação muda algo.
    fn por_dia(&mut self, acao: &Acao, f: &Func, ini: NaiveDate, fim: NaiveDate, criar: bool) -> Result<(), String> {
        let (a, b) = (ini.format("%Y-%m-%d").to_string(), fim.format("%Y-%m-%d").to_string());
        let existentes: BTreeMap<String, Linha> = util::linhas(
            self.cn,
            "SELECT * FROM batidas WHERE funcionario_id = ?1 AND substr(data, 1, 10) BETWEEN ?2 AND ?3",
            &[&f.id, &a, &b],
        )?
        .into_iter()
        .map(|l| (texto(l.get("data")).unwrap_or_default()[..10].to_string(), l))
        .collect();
        let mut d = ini;
        while d <= fim {
            let chave = d.format("%Y-%m-%d").to_string();
            let existente = existentes.get(&chave);
            if existente.is_some() || (criar && f.no_vinculo(d)) {
                if util::arquivado(&self.arquivos, d) {
                    self.r.pulados_arquivados += 1;
                } else {
                    let base = match existente {
                        Some(l) => l.clone(),
                        None => self.dia_novo(f, d)?,
                    };
                    let mut novo = base.clone();
                    self.aplicar(acao, f, d, &mut novo)?;
                    if existente.is_some() {
                        if util::atualizar(self.cn, "batidas", &["funcionario_id", "data"], &base, &novo)? {
                            self.r.alterados += 1;
                        }
                    } else if novo != base {
                        util::inserir(self.cn, "batidas", &novo)?;
                        self.proximo_id += 1;
                        self.r.alterados += 1;
                    }
                }
            }
            d += Duration::days(1);
        }
        Ok(())
    }
}

pub fn executar(ctx: &Contexto, args: &Json) -> Result<Json, String> {
    let cn = ctx.db;
    let nome_acao: String = arg(args, "acao")?;
    let rotulo = ACOES.iter().find(|a| a.0 == nome_acao).ok_or_else(|| format!("Ação de alteração em massa desconhecida: {nome_acao}"))?.1;
    let ids: Vec<i64> = arg(args, "funcionario_ids")?;
    if ids.is_empty() {
        return Err("Selecione ao menos um funcionário.".into());
    }
    let p = args.get("params").cloned().unwrap_or(Json::Null);
    let usuario: Option<i64> = arg_opc(args, "usuario_id")?;
    let agora = util::agora(args)?;
    let um_dia = matches!(nome_acao.as_str(), "zerar_banco" | "ajustes_parciais");
    let ini = data(&arg::<String>(args, "inicio")?)?;
    let fim = if um_dia { ini } else { data(&arg::<String>(args, "fim")?)? };
    if ini > fim {
        return Err("Período inválido: a data inicial é maior que a final.".into());
    }
    let proximo_id: i64 = cn.query_row("SELECT coalesce(max(id), 0) + 1 FROM batidas", [], |r| r.get(0)).map_err(erro)?;
    let mut ex = Exec { cn, arquivos: util::periodos_arquivados(cn)?, proximo_id, horarios: HashMap::new(), r: Resumo::default() };

    // Ações dia a dia sobre `batidas`.
    let por_dia = match nome_acao.as_str() {
        "recalcular_horarios" => Some((Acao::Recalcular { flags: arg_opc(&p, "redefinir_flags")?.unwrap_or(false) }, false)),
        "alterar_horarios" => {
            let hn: i64 = arg(&p, "horario_num")?;
            let n: i64 = cn.query_row("SELECT count(*) FROM horarios WHERE numero = ?1", [hn], |r| r.get(0)).map_err(erro)?;
            if n == 0 {
                return Err(format!("Horário {hn} não cadastrado."));
            }
            Some((Acao::Horario { hn }, true))
        }
        "realocar_batidas" => Some((Acao::Realocar, false)),
        "apagar_memoria" => Some((Acao::ApagarMemoria, false)),
        "alterar_batidas" => Some((params_batidas(cn, &p)?, true)),
        "alterar_extras" => Some((Acao::Extras { id: criar_extras(cn, &p)? }, false)),
        _ => None,
    };
    let ajuste = if nome_acao == "ajustes_parciais" { Some(ParamsAjuste::ler(cn, &p)?) } else { None };

    for &id in &ids {
        let f = Func::ler(cn, id)?;
        let tx = cn.unchecked_transaction().map_err(erro)?;
        match (&por_dia, nome_acao.as_str()) {
            (Some((acao, criar)), _) => ex.por_dia(acao, &f, ini, fim, *criar)?,
            (None, "zerar_banco") => zerar_banco(ctx, &mut ex, &f, ini)?,
            (None, "ajustes_parciais") => {
                if util::arquivado(&ex.arquivos, ini) {
                    ex.r.pulados_arquivados += 1;
                } else {
                    ajuste.as_ref().expect("lido acima").inserir(cn, f.id, ini, usuario, agora)?;
                    ex.r.alterados += 1;
                }
            }
            (None, _) => apagar_afastamentos(&mut ex, &f, ini, fim)?,
        }
        tx.commit().map_err(erro)?;
        ex.r.funcionarios += 1;
    }
    util::log(cn, usuario, 101, rotulo, agora)?;
    serde_json::to_value(ex.r).map_err(erro)
}

fn params_batidas(cn: &Connection, p: &Json) -> Result<Acao, String> {
    let pb: ParamsBatidas = serde_json::from_value(p.clone()).map_err(|e| format!("parâmetros inválidos: {e}"))?;
    let justificativa = match pb.justificativa_id {
        Some(j) => Some(
            cn.query_row("SELECT nome FROM justificativas WHERE id = ?1", [j], |r| r.get::<_, String>(0))
                .optional()
                .map_err(erro)?
                .ok_or_else(|| format!("Justificativa {j} não encontrada."))?,
        ),
        None => None,
    };
    let mut valores: Vec<(&'static str, Json)> = Vec::new();
    for (c, v) in [
        ("compensado", pb.compensado),
        ("almoco_livre", pb.almoco_livre),
        ("neutro", pb.neutro),
        ("folga", pb.folga),
        ("nbanco", pb.nbanco),
        ("reserva_refeicao", pb.reserva_refeicao),
    ] {
        if let Some(b) = v {
            valores.push((c, (b as i64).into()));
        }
    }
    for (c, v) in [("ajuste", &pb.ajuste), ("abono2", &pb.abono2), ("abono3", &pb.abono3), ("abono4", &pb.abono4)] {
        if let Some(s) = v {
            valores.push((c, horas_gravadas(s)?));
        }
    }
    if let Some(o) = &pb.obs {
        if o.chars().count() > 50 {
            return Err("A observação do dia aceita no máximo 50 caracteres.".into());
        }
        valores.push(("obs", if o.trim().is_empty() { Json::Null } else { o.as_str().into() }));
    }
    if justificativa.is_none() && valores.is_empty() {
        return Err("Marque ao menos um dado para alterar.".into());
    }
    Ok(Acao::Batidas { somente_vazias: pb.somente_vazias, justificativa, valores })
}

/// Cria o `extras_especiais` da 9.8: `{descricao, faixas: [{horas, percentual}]}` (horas = limite em horas).
fn criar_extras(cn: &Connection, p: &Json) -> Result<i64, String> {
    #[derive(Deserialize)]
    struct Faixa {
        horas: f64,
        percentual: f64,
    }
    let faixas: Vec<Faixa> = arg(p, "faixas")?;
    if faixas.is_empty() || faixas.len() > 10 {
        return Err("Informe de 1 a 10 faixas de extras.".into());
    }
    let descricao: Option<String> = arg_opc(p, "descricao")?;
    let mut reg = Linha::new();
    reg.insert("n_faixa".into(), faixas.len().into());
    reg.insert("descricao".into(), descricao.map_or(Json::Null, Json::from));
    for (i, f) in faixas.iter().enumerate() {
        reg.insert(format!("v{i}"), f.horas.into());
        reg.insert(format!("per{i}"), f.percentual.into());
    }
    util::inserir(cn, "extras_especiais", &reg)?;
    Ok(cn.last_insert_rowid())
}

struct ParamsAjuste {
    justificativa_id: i64,
    hora_inicio: String,
    hora_fim: String,
    positivo: bool,
    nao_alterar_ajuste: bool,
}

impl ParamsAjuste {
    fn ler(cn: &Connection, p: &Json) -> Result<Self, String> {
        let a = ParamsAjuste {
            justificativa_id: arg(p, "justificativa_id")?,
            hora_inicio: arg(p, "hora_inicio")?,
            hora_fim: arg(p, "hora_fim")?,
            positivo: arg_opc(p, "positivo")?.unwrap_or(true),
            nao_alterar_ajuste: arg_opc(p, "nao_alterar_ajuste")?.unwrap_or(false),
        };
        if !util::eh_hora(&a.hora_inicio) || !util::eh_hora(&a.hora_fim) {
            return Err("Hora inválida.".into());
        }
        if a.hora_inicio == a.hora_fim {
            return Err("A hora final deve ser diferente da inicial.".into());
        }
        let n: i64 = cn.query_row("SELECT count(*) FROM justificativas WHERE id = ?1", [a.justificativa_id], |r| r.get(0)).map_err(erro)?;
        if n == 0 {
            return Err(format!("Justificativa {} não encontrada.", a.justificativa_id));
        }
        Ok(a)
    }

    fn inserir(&self, cn: &Connection, func: i64, d: NaiveDate, usuario: Option<i64>, agora: chrono::NaiveDateTime) -> Result<(), String> {
        cn.execute(
            "INSERT INTO abonos_parciais (funcionario_id, data, hora_inicio, hora_fim, justificativa_id, alterar_batida, nao_alterar_ajuste, tipo)
             VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?7)",
            rusqlite::params![func, iso(d), self.hora_inicio, self.hora_fim, self.justificativa_id, self.nao_alterar_ajuste as i64, self.positivo as i64],
        )
        .map_err(erro)?;
        util::log(cn, usuario, 99, &format!("FUNCIONÁRIO_ID {func}, DATA {}", util::br(d)), agora)
    }
}

/// 9.4: lança em `calculos.bajuste` o necessário para o saldo do banco ficar zero no dia.
fn zerar_banco(ctx: &Contexto, ex: &mut Exec, f: &Func, d: NaiveDate) -> Result<(), String> {
    if util::arquivado(&ex.arquivos, d) {
        ex.r.pulados_arquivados += 1;
        return Ok(());
    }
    let ds = d.format("%Y-%m-%d").to_string();
    let r = match (ctx.calcular)(ex.cn, f.id, &ds, &ds) {
        Ok(r) => r,
        Err(e) => {
            ex.r.erros.push(format!("Funcionário {}: {e}", f.id));
            return Ok(());
        }
    };
    let col = r.colunas.iter().position(|c| c.nome == "BSaldo");
    let saldo = col
        .and_then(|i| r.dias.iter().find(|x| x.no_periodo && x.data.starts_with(&ds)).and_then(|x| x.valores.get(i).cloned().flatten()))
        .and_then(|s| util::minutos(&s))
        .unwrap_or(0);
    if saldo == 0 {
        return Ok(());
    }
    let obs = "Encerramento do Banco de Horas";
    let n = ex
        .cn
        .execute(
            "UPDATE calculos SET bajuste = coalesce(bajuste, 0) - ?3, bajuste_obs = ?4 WHERE funcionario_id = ?1 AND substr(data, 1, 10) = ?2",
            rusqlite::params![f.id, ds, saldo, obs],
        )
        .map_err(erro)?;
    if n == 0 {
        ex.cn
            .execute(
                "INSERT INTO calculos (id, data, funcionario_id, bajuste, bajuste_obs) VALUES ((SELECT coalesce(max(id), 0) + 1 FROM calculos), ?1, ?2, ?3, ?4)",
                rusqlite::params![iso(d), f.id, -saldo, obs],
            )
            .map_err(erro)?;
    }
    ex.r.alterados += 1;
    Ok(())
}

/// 9.9: afastamentos inteiros no período são apagados; os que passam das bordas são recortados
/// (um que cobre o período todo vira dois). Dias arquivados no começo do período ficam intactos.
fn apagar_afastamentos(ex: &mut Exec, f: &Func, ini: NaiveDate, fim: NaiveDate) -> Result<(), String> {
    let ini = ex.arquivos.iter().filter(|(a, b)| *a <= fim && *b >= ini).map(|(_, b)| *b + Duration::days(1)).max().map_or(ini, |x| x.max(ini));
    if ini > fim {
        return Ok(());
    }
    let (a, b) = (ini.format("%Y-%m-%d").to_string(), fim.format("%Y-%m-%d").to_string());
    let lista = util::linhas(
        ex.cn,
        "SELECT rowid AS rid, * FROM justificativas_lancadas WHERE funcionario_id = ?1 AND substr(data_inicio, 1, 10) <= ?3 AND substr(data_fim, 1, 10) >= ?2",
        &[&f.id, &a, &b],
    )?;
    for l in lista {
        let rid = l["rid"].as_i64().unwrap_or_default();
        let (di, df) = (data(texto(l.get("data_inicio")).unwrap_or_default())?, data(texto(l.get("data_fim")).unwrap_or_default())?);
        let antes = di < ini;
        let depois = df > fim;
        if !antes && !depois {
            ex.cn.execute("DELETE FROM justificativas_lancadas WHERE rowid = ?1", [rid]).map_err(erro)?;
        } else {
            if depois {
                let mut resto = l.clone();
                resto.remove("rid");
                resto.insert("data_inicio".into(), iso(fim + Duration::days(1)).into());
                if antes {
                    let id: i64 = ex.cn.query_row("SELECT coalesce(max(id), 0) + 1 FROM justificativas_lancadas", [], |r| r.get(0)).map_err(erro)?;
                    resto.insert("id".into(), id.into());
                    util::inserir(ex.cn, "justificativas_lancadas", &resto)?;
                } else {
                    ex.cn.execute("UPDATE justificativas_lancadas SET data_inicio = ?2 WHERE rowid = ?1", rusqlite::params![rid, iso(fim + Duration::days(1))]).map_err(erro)?;
                }
            }
            if antes {
                ex.cn.execute("UPDATE justificativas_lancadas SET data_fim = ?2 WHERE rowid = ?1", rusqlite::params![rid, iso(ini - Duration::days(1))]).map_err(erro)?;
            }
        }
        ex.r.alterados += 1;
    }
    Ok(())
}

/// Lista das ações para o combo da tela.
pub fn acoes() -> Json {
    Json::Array(ACOES.iter().map(|(id, nome)| json!({"id": id, "nome": nome})).collect())
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::testes_comum::{ctx_teste, Temp};
    use ponto_core::modulo::{ColunaCalculo, DiaCalculo, ResultadoCalculo};

    /// Banco com um funcionário (id 1, admitido em 01/01/2026, horário 1) e o horário 1:
    /// seg–sex 08:00-12:00 13:00-17:00, sábado "Extra" com horas, domingo folga.
    fn banco(t: &Temp) -> Connection {
        let cn = t.banco();
        cn.execute_batch(
            "INSERT INTO funcionarios (id, nome, horario_num, admissao) VALUES (1, 'Pessoa A', 1, '2026-01-01T00:00:00'), (2, 'Pessoa B', 1, '2026-01-01T00:00:00');
             INSERT INTO justificativas (id, nome) VALUES (7, 'Férias');
             INSERT INTO horarios (numero, dia_semana, entrada1, saida1, entrada2, saida2, t_extra, t_falta, almoco_livre, compensado)
               SELECT 1, d, '08:00', '12:00', '13:00', '17:00', '5', '10', 0, 1 FROM (SELECT 1 d UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5);
             INSERT INTO horarios (numero, dia_semana, entrada1, saida1, extra) VALUES (1, 6, '08:00', '12:00', 1);
             INSERT INTO horarios (numero, dia_semana, folga) VALUES (1, 7, 1);
             INSERT INTO horarios (numero, dia_semana, entrada1, saida1, almoco_livre) SELECT 2, d, '22:00', '05:00', 1 FROM (SELECT 1 d UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6 UNION SELECT 7);",
        )
        .unwrap();
        cn
    }

    fn sem_calc(_: &Connection, _: i64, _: &str, _: &str) -> Result<ResultadoCalculo, String> {
        Err("sem cálculo".into())
    }

    fn dia(cn: &Connection, f: i64, d: &str) -> Option<Linha> {
        util::linhas(cn, "SELECT * FROM batidas WHERE funcionario_id = ?1 AND substr(data, 1, 10) = ?2", &[&f, &d]).unwrap().pop()
    }

    #[test]
    fn horario_vigente_por_historico_e_escala() {
        let t = Temp::novo();
        let cn = banco(&t);
        cn.execute_batch(
            "INSERT INTO horarios_historicos (funcionario_id, horario_numero, data_inicio, data_fim) VALUES
               (1, 5, '2026-02-01T00:00:00', NULL), (1, 6, '2026-03-01T00:00:00', '2026-03-10T00:00:00');",
        )
        .unwrap();
        let f = Func::ler(&cn, 1).unwrap();
        let d = |s: &str| data(s).unwrap();
        assert_eq!(horario_vigente(&cn, &f, d("2026-01-15")).unwrap(), Some(5)); // antes de todo o histórico
        assert_eq!(horario_vigente(&cn, &f, d("2026-02-20")).unwrap(), Some(5));
        assert_eq!(horario_vigente(&cn, &f, d("2026-03-05")).unwrap(), Some(6));
        assert_eq!(horario_vigente(&cn, &f, d("2026-03-20")).unwrap(), Some(5));
        // escala cíclica 2 dias no horário 3, 1 dia no 4, base 01/01/2026
        cn.execute_batch(
            "INSERT INTO escalas (id, data_base) VALUES (1, '2026-01-01T00:00:00');
             INSERT INTO escalas_itens (escala_id, ciclo, horario_num, duracao) VALUES (1, 1, 3, 2), (1, 2, 4, 1);
             UPDATE funcionarios SET escala_id = 1 WHERE id = 2;",
        )
        .unwrap();
        let g = Func::ler(&cn, 2).unwrap();
        let h: Vec<_> = ["2025-12-31", "2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04"].iter().map(|s| horario_vigente(&cn, &g, d(s)).unwrap().unwrap()).collect();
        assert_eq!(h, [4, 3, 3, 4, 3]);
    }

    #[test]
    fn recalcular_horarios_regrava_memoria_e_pula_arquivado() {
        let t = Temp::novo();
        let cn = banco(&t);
        // seg 05/01 (arquivado), ter 06/01, sáb 10/01, dom 11/01
        cn.execute_batch(
            "INSERT INTO batidas (id, funcionario_id, data, entrada1, mem_entrada1) VALUES
               (1, 1, '2026-01-05T00:00:00', '08:00', '07:00'), (2, 1, '2026-01-06T00:00:00', '08:02', '07:00'),
               (3, 1, '2026-01-10T00:00:00', '08:00', '07:00'), (4, 1, '2026-01-11T00:00:00', NULL, '07:00');
             INSERT INTO arq_calculos_periodos (data_inicio, data_fim) VALUES ('2026-01-01T00:00:00', '2026-01-05T00:00:00');",
        )
        .unwrap();
        let calc = sem_calc;
        let ctx = ctx_teste(&cn, &t, &calc);
        let r = executar(&ctx, &json!({"acao": "recalcular_horarios", "funcionario_ids": [1], "inicio": "2026-01-01", "fim": "2026-01-31", "params": {}})).unwrap();
        assert_eq!(r["alterados"], 3);
        assert_eq!(r["pulados_arquivados"], 1);
        assert_eq!(dia(&cn, 1, "2026-01-05").unwrap()["mem_entrada1"], "07:00");
        let ter = dia(&cn, 1, "2026-01-06").unwrap();
        assert_eq!((ter["mem_entrada1"].as_str(), ter["mem_saida2"].as_str(), ter["t_falta"].as_i64()), (Some("08:00"), Some("17:00"), Some(10)));
        assert_eq!(ter["compensado"], 0, "sem redefinir flags, compensado não muda");
        assert!(dia(&cn, 1, "2026-01-10").unwrap()["mem_entrada1"].is_null(), "dia Extra: memória vazia");
        assert!(dia(&cn, 1, "2026-01-11").unwrap()["mem_entrada1"].is_null(), "dia Folga: memória vazia");
        assert_eq!(cn.query_row("SELECT count(*) FROM logs WHERE acao_id = 101", [], |r| r.get::<_, i64>(0)).unwrap(), 1);
        executar(&ctx, &json!({"acao": "recalcular_horarios", "funcionario_ids": [1], "inicio": "2026-01-06", "fim": "2026-01-06", "params": {"redefinir_flags": true}})).unwrap();
        assert_eq!(dia(&cn, 1, "2026-01-06").unwrap()["compensado"], 1);
    }

    #[test]
    fn lancar_ferias_cria_dias_e_nao_cobre_marcacoes() {
        let t = Temp::novo();
        let cn = banco(&t);
        cn.execute(
            "INSERT INTO batidas (id, funcionario_id, data, entrada1, fdados_entrada1, mem_entrada1, mem_saida1, mem_entrada2, mem_saida2)
             VALUES (10, 1, '2026-01-06T00:00:00', '08:01', 99, '08:00', '12:00', '13:00', '17:00')",
            [],
        )
        .unwrap();
        let calc = sem_calc;
        let ctx = ctx_teste(&cn, &t, &calc);
        // seg 05/01 a dom 11/01
        let r = executar(&ctx, &json!({"acao": "alterar_batidas", "funcionario_ids": [1], "inicio": "2026-01-05", "fim": "2026-01-11",
            "params": {"justificativa_id": 7}})).unwrap();
        assert_eq!(r["alterados"], 5, "seg a sex; sábado Extra e domingo Folga não têm posições previstas");
        let seg = dia(&cn, 1, "2026-01-05").unwrap();
        assert_eq!((seg["entrada1"].as_str(), seg["saida2"].as_str(), seg["mem_entrada1"].as_str()), (Some("Férias"), Some("Férias"), Some("08:00")));
        assert_eq!(seg["id"], 11);
        assert_eq!(seg["compensado"], 0);
        let ter = dia(&cn, 1, "2026-01-06").unwrap();
        assert_eq!((ter["entrada1"].as_str(), ter["fdados_entrada1"].as_i64(), ter["saida1"].as_str()), (Some("08:01"), Some(99), Some("Férias")));
        assert!(dia(&cn, 1, "2026-01-10").is_none());
        // somente vazias: não troca justificativa existente; flag e ajuste
        cn.execute("INSERT INTO justificativas (id, nome) VALUES (8, 'Atestad')", []).unwrap();
        executar(&ctx, &json!({"acao": "alterar_batidas", "funcionario_ids": [1], "inicio": "2026-01-05", "fim": "2026-01-05",
            "params": {"justificativa_id": 8, "somente_vazias": true, "folga": true, "ajuste": "-1:30"}})).unwrap();
        let seg = dia(&cn, 1, "2026-01-05").unwrap();
        assert_eq!((seg["entrada1"].as_str(), seg["folga"].as_i64(), seg["ajuste"].as_str()), (Some("Férias"), Some(1), Some("-01:30")));
        assert!(executar(&ctx, &json!({"acao": "alterar_batidas", "funcionario_ids": [1], "inicio": "2026-01-05", "fim": "2026-01-05", "params": {}})).is_err());
        assert!(executar(&ctx, &json!({"acao": "alterar_batidas", "funcionario_ids": [1], "inicio": "2026-01-05", "fim": "2026-01-05", "params": {"ajuste": "abc"}})).is_err());
    }

    #[test]
    fn alterar_horarios_apagar_memoria_e_extras() {
        let t = Temp::novo();
        let cn = banco(&t);
        let calc = sem_calc;
        let ctx = ctx_teste(&cn, &t, &calc);
        let r = executar(&ctx, &json!({"acao": "alterar_horarios", "funcionario_ids": [1], "inicio": "2026-01-05", "fim": "2026-01-06", "params": {"horario_num": 2}})).unwrap();
        assert_eq!(r["alterados"], 2);
        let seg = dia(&cn, 1, "2026-01-05").unwrap();
        assert_eq!((seg["horario_num"].as_i64(), seg["mem_entrada1"].as_str(), seg["mem_entrada2"].as_str()), (Some(2), Some("22:00"), None));
        assert!(executar(&ctx, &json!({"acao": "alterar_horarios", "funcionario_ids": [1], "inicio": "2026-01-05", "fim": "2026-01-06", "params": {"horario_num": 99}})).is_err());
        executar(&ctx, &json!({"acao": "apagar_memoria", "funcionario_ids": [1], "inicio": "2026-01-05", "fim": "2026-01-31", "params": {}})).unwrap();
        let seg = dia(&cn, 1, "2026-01-05").unwrap();
        assert!(seg["mem_entrada1"].is_null());
        assert_eq!(seg["horario_num"], 2);
        executar(&ctx, &json!({"acao": "alterar_extras", "funcionario_ids": [1], "inicio": "2026-01-01", "fim": "2026-01-31",
            "params": {"descricao": "Especial", "faixas": [{"horas": 2.0, "percentual": 50.0}, {"horas": 99.0, "percentual": 100.0}]}})).unwrap();
        let (n, per1): (i64, f64) = cn.query_row("SELECT n_faixa, per1 FROM extras_especiais", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert_eq!((n, per1), (2, 100.0));
        assert_eq!(cn.query_row("SELECT count(*) FROM batidas WHERE extra_especial_id IS NOT NULL", [], |r| r.get::<_, i64>(0)).unwrap(), 2);
    }

    #[test]
    fn realocar_usa_posicao_prevista_mais_proxima() {
        let mut d = Linha::new();
        for (p, m) in POS.iter().zip(["08:00", "12:00", "13:00", "17:00"]) {
            d.insert(format!("mem_{p}"), m.into());
        }
        // 13:02 caiu em entrada1 e 08:01 em saida1; "Atestad" em saida2 fica onde está
        d.insert("entrada1".into(), "13:02".into());
        d.insert("bac_entrada1".into(), "13:02".into());
        d.insert("fdados_entrada1".into(), 5.into());
        d.insert("saida1".into(), "08:01".into());
        d.insert("entrada2".into(), "12:05".into());
        d.insert("saida2".into(), "Atestad".into());
        realocar(&mut d);
        let v = |k: &str| d.get(k).and_then(Json::as_str).map(String::from);
        assert_eq!(v("entrada1").as_deref(), Some("08:01"));
        assert_eq!(v("saida1").as_deref(), Some("12:05"));
        assert_eq!(v("entrada2").as_deref(), Some("13:02"));
        assert_eq!(d["fdados_entrada2"], 5);
        assert_eq!(v("bac_entrada2").as_deref(), Some("13:02"));
        assert!(d["fdados_entrada1"].is_null());
        assert_eq!(v("saida2").as_deref(), Some("Atestad"));
        // sem memória: ordem crescente nas primeiras posições livres
        let mut d = Linha::new();
        d.insert("entrada1".into(), "17:00".into());
        d.insert("saida3".into(), "08:00".into());
        realocar(&mut d);
        assert_eq!((d["entrada1"].as_str(), d["saida1"].as_str(), d["saida3"].is_null()), (Some("08:00"), Some("17:00"), true));
    }

    #[test]
    fn zerar_banco_usa_bsaldo_do_calculo() {
        let t = Temp::novo();
        let cn = banco(&t);
        cn.execute("INSERT INTO calculos (id, data, funcionario_id, bajuste) VALUES (1, '2026-01-31T00:00:00', 2, 60)", []).unwrap();
        let calc = |_: &Connection, f: i64, i: &str, fim: &str| {
            Ok(ResultadoCalculo {
                funcionario_id: f,
                inicio: i.into(),
                fim: fim.into(),
                colunas: vec![ColunaCalculo { nome: "Data".into(), invisivel: false }, ColunaCalculo { nome: "BSaldo".into(), invisivel: false }],
                totais: vec![None, None],
                dias: vec![DiaCalculo { data: i.into(), no_periodo: true, valores: vec![None, Some(if f == 1 { "12:00" } else { "-15:30" }.into())] }],
            })
        };
        let ctx = ctx_teste(&cn, &t, &calc);
        let r = executar(&ctx, &json!({"acao": "zerar_banco", "funcionario_ids": [1, 2], "inicio": "2026-01-31", "params": {}})).unwrap();
        assert_eq!(r["alterados"], 2);
        let aj = |f: i64| cn.query_row("SELECT bajuste, bajuste_obs FROM calculos WHERE funcionario_id = ?1", [f], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))).unwrap();
        assert_eq!(aj(1).0, -720);
        assert_eq!(aj(2).0, 60 + 930);
        assert_eq!(aj(2).1, "Encerramento do Banco de Horas");
    }

    #[test]
    fn ajustes_parciais_e_apagar_afastamentos() {
        let t = Temp::novo();
        let cn = banco(&t);
        let calc = sem_calc;
        let ctx = ctx_teste(&cn, &t, &calc);
        let p = json!({"justificativa_id": 7, "hora_inicio": "08:00", "hora_fim": "10:00", "positivo": true});
        let r = executar(&ctx, &json!({"acao": "ajustes_parciais", "funcionario_ids": [1, 2], "inicio": "2026-01-05", "params": p})).unwrap();
        assert_eq!(r["alterados"], 2);
        assert_eq!(cn.query_row("SELECT count(*) FROM logs WHERE acao_id = 99", [], |r| r.get::<_, i64>(0)).unwrap(), 2);
        assert!(executar(&ctx, &json!({"acao": "ajustes_parciais", "funcionario_ids": [1], "inicio": "2026-01-05",
            "params": {"justificativa_id": 7, "hora_inicio": "08:00", "hora_fim": "08:00"}})).is_err());

        cn.execute_batch(
            "INSERT INTO justificativas_lancadas (id, funcionario_id, data_inicio, data_fim, justificativa_id) VALUES
               (1, 1, '2026-01-10T00:00:00', '2026-01-12T00:00:00', 7),
               (2, 1, '2025-12-20T00:00:00', '2026-01-05T00:00:00', 7),
               (3, 1, '2026-01-01T00:00:00', '2026-02-28T00:00:00', 8),
               (4, 2, '2026-01-10T00:00:00', '2026-01-12T00:00:00', 7);",
        )
        .unwrap();
        executar(&ctx, &json!({"acao": "apagar_afastamentos", "funcionario_ids": [1], "inicio": "2026-01-03", "fim": "2026-01-31", "params": {}})).unwrap();
        let mut st = cn.prepare("SELECT substr(data_inicio,1,10), substr(data_fim,1,10) FROM justificativas_lancadas WHERE funcionario_id = 1 ORDER BY 1").unwrap();
        let v: Vec<(String, String)> = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().map(Result::unwrap).collect();
        assert_eq!(
            v,
            [
                ("2025-12-20".into(), "2026-01-02".into()),
                ("2026-01-01".into(), "2026-01-02".into()),
                ("2026-02-01".into(), "2026-02-28".into())
            ]
        );
        assert_eq!(cn.query_row("SELECT count(*) FROM justificativas_lancadas WHERE funcionario_id = 2", [], |r| r.get::<_, i64>(0)).unwrap(), 1);
    }

    /// Com o banco real (somente leitura, se existir): a memória gravada nos dias deve bater, na
    /// grande maioria, com a do horário vigente — confere a regra de `aplicar_horario`.
    #[test]
    fn memoria_confere_com_banco_real_se_disponivel() {
        let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../referencia/ponto.db");
        let Ok(cn) = Connection::open_with_flags(&p, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY) else { return };
        if !p.is_file() {
            return;
        }
        let dias = util::linhas(&cn, "SELECT * FROM batidas WHERE horario_num IS NOT NULL ORDER BY data DESC LIMIT 2000", &[]).unwrap();
        let mut ex = Exec { cn: &cn, arquivos: vec![], proximo_id: 0, horarios: HashMap::new(), r: Resumo::default() };
        let (mut iguais, mut total) = (0, 0);
        for l in dias {
            let d = data(l["data"].as_str().unwrap()).unwrap();
            let hn = l["horario_num"].as_i64().unwrap();
            let Some(h) = ex.horario(hn, d).unwrap() else { continue };
            let mut novo = l.clone();
            aplicar_horario(&mut novo, hn, &h, false);
            total += 1;
            iguais += POS.iter().all(|p| {
                let k = format!("mem_{p}");
                texto(novo.get(&k)) == texto(l.get(&k))
            }) as usize;
        }
        eprintln!("memória igual em {iguais} de {total} dias");
        assert!(total == 0 || iguais * 100 >= total * 90, "memória igual em só {iguais} de {total}");
    }
}
