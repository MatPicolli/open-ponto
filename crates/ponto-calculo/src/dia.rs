//! Cálculo de um dia (spec 01): normais, faltas, extras, atrasos, noturno.
//!
//! `calcular_jornada` é puro (sem banco) para ser testado com dados inventados;
//! `calcular_dia` monta a jornada a partir do banco e acrescenta o que é só de exibição.
//! Regras marcadas "(oráculo)" foram conferidas rodando o motor antigo com dias sintéticos.

use crate::carregar::{hora, Dados};
use crate::horario::{resolver, virada};
use chrono::NaiveDate;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Celula {
    Vazia,
    /// Minutos absolutos (já com virada de dia).
    Batida(i32),
    /// Justificativa; `true` = lança falta.
    Just(bool),
}

#[derive(Clone, Copy, Default)]
pub struct Regras {
    pub t_extra: i32,
    pub t_falta: i32,
    pub minimo_extras: i32,
    pub minimo_faltas: i32,
    /// "Qualquer minuto adiantado é extra": desliga a tolerância de extras (todas as batidas, oráculo).
    pub somar_adiantado: bool,
    /// "Qualquer minuto atrasado é falta": desliga a tolerância de faltas (todas as batidas, oráculo).
    pub descontar_atrasado: bool,
    pub ex_superior_limite: bool,
    pub ft_superior_limite: bool,
    /// Regra CLT art. 58 §1º (5 min por batida, 10 por dia).
    pub clt: bool,
    pub descontar_t_extra: bool,
    pub descontar_t_falta: bool,
}

pub struct Jornada {
    pub previsto: [Option<i32>; 10],
    pub celulas: [Celula; 10],
    pub compensado: bool,
    /// false em feriado, folga, dia sem expediente: tudo o que for trabalhado é extra.
    pub com_carga: bool,
    pub neutro: bool,
    pub regras: Regras,
}

#[derive(Debug, Default, PartialEq)]
pub struct Calculo {
    /// Carga da memória antes dos abonos (0 em dia sem carga).
    pub carga_prevista: i32,
    pub carga: i32,
    pub normais: i32,
    pub faltas: i32,
    /// Valor previsto coberto por justificativa "lançar falta" (Ajuste/JustFaltaEsp; fora da conta do DSR).
    pub just_falta: i32,
    pub extras: i32,
    /// Coluna "Adian.": soma dos desvios de extra por batida, antes de tolerância diária/mínimo.
    pub extras_batida: i32,
    /// Coluna "Atras.": soma dos desvios de falta por batida, antes de tolerância diária/mínimo.
    pub atrasos: i32,
    /// Coluna "Sai.Ant": parte de `atrasos` que vem de saídas antecipadas.
    pub saida_antecipada: i32,
    /// Batidas do intervalo de refeição (2 = Saí.1, 3 = Ent.2) que geraram extra.
    pub col_extra_int: String,
    pub noturno: i32,
    pub ex_noturno: i32,
}

fn sobreposicao(a: (i32, i32), b: (i32, i32)) -> i32 {
    (a.1.min(b.1) - a.0.max(b.0)).max(0)
}

/// Minutos de `t` dentro do adicional noturno (22:00–05:00), olhando a madrugada anterior e a seguinte.
fn noturno(t: (i32, i32)) -> i32 {
    [(-120, 300), (1320, 1740), (2760, 3180)].iter().map(|&j| sobreposicao(t, j)).sum()
}

/// Valor contado de um desvio pela tolerância por batida: só conta se passar dela (oráculo).
fn tolerar(m: i32, tol: i32, descontar: bool) -> i32 {
    if m > tol { m - if descontar { tol } else { 0 } } else { 0 }
}

/// Regra CLT por batida: até 5 min não conta, acima conta inteiro; se a soma do dia passa de 10, conta tudo (oráculo).
fn clt(minutos: &[i32]) -> i32 {
    let soma: i32 = minutos.iter().sum();
    if soma > 10 { soma } else { minutos.iter().filter(|&&m| m > 5).sum() }
}

pub fn calcular_jornada(j: &Jornada) -> Calculo {
    let r = &j.regras;
    let prev: [Option<(i32, i32)>; 5] = std::array::from_fn(|k| Some((j.previsto[2 * k]?, j.previsto[2 * k + 1]?)));
    // O original só forma par com Ent.k + Saí.k; batida sem o par da mesma coluna não conta (oráculo).
    let real: [Option<(i32, i32)>; 5] = std::array::from_fn(|k| match (j.celulas[2 * k], j.celulas[2 * k + 1]) {
        (Celula::Batida(a), Celula::Batida(b)) => Some((a, b)),
        _ => None,
    });
    let trabalhado: i32 = real.iter().flatten().map(|p| p.1 - p.0).sum();
    let mut c = Calculo::default();

    // Justificativa num par previsto: abona (tira da carga) ou lança falta.
    let mut abonado = 0;
    let mut livres = [None; 5]; // pares previstos sem justificativa
    for k in 0..5 {
        let Some((e, s)) = prev[k] else { continue };
        match [j.celulas[2 * k], j.celulas[2 * k + 1]].into_iter().find_map(|x| if let Celula::Just(f) = x { Some(f) } else { None }) {
            Some(true) => c.just_falta += s - e,
            Some(false) => abonado += s - e,
            None => livres[k] = Some((e, s)),
        }
    }

    // Noturno: dentro do previsto conta em Not., fora em ExNot.
    let total_not: i32 = real.iter().flatten().map(|&p| noturno(p)).sum();
    if j.com_carga {
        for p in real.iter().flatten() {
            for l in livres.iter().flatten() {
                if p.0.max(l.0) < p.1.min(l.1) {
                    c.noturno += noturno((p.0.max(l.0), p.1.min(l.1)));
                }
            }
        }
    }
    c.ex_noturno = total_not - c.noturno;

    if !j.com_carga {
        c.extras = trabalhado;
        return c;
    }
    c.carga_prevista = prev.iter().flatten().map(|p| p.1 - p.0).sum();
    c.carga = c.carga_prevista - abonado;

    // Compensado: "Faltou" não tem tratamento próprio, entra no saldo contra a carga inteira
    // (oráculo: manhã "Faltou" e tarde com 23 min a mais → falta 3:37).
    c.faltas = if j.compensado {
        compensado(r, trabalhado - c.carga, &mut c)
    } else {
        por_batida(r, &livres, &real, &mut c) + c.just_falta
    };
    c.normais = (c.carga - c.faltas).max(0);
    if j.neutro {
        c.faltas = 0;
    }
    c
}

/// Modo compensado: só o saldo do dia, com tolerância diária (oráculo). Devolve as faltas.
fn compensado(r: &Regras, saldo: i32, c: &mut Calculo) -> i32 {
    let (ex, ft) = (saldo.max(0), (-saldo).max(0));
    if r.clt {
        // Até 10 min no dia não conta; acima conta inteiro (oráculo).
        c.extras = if ex > 10 { ex } else { 0 };
        return if ft > 10 { ft } else { 0 };
    }
    let ex = tolerar(ex, if r.somar_adiantado { 0 } else { r.t_extra }, r.descontar_t_extra);
    let ft = tolerar(ft, if r.descontar_atrasado { 0 } else { r.t_falta }, r.descontar_t_falta);
    // Mínimo vale aqui, mas "superior ao limite" não salva extras pequenas (oráculo).
    c.extras = if ex < r.minimo_extras { 0 } else { ex };
    if ft < r.minimo_faltas { 0 } else { ft }
}

/// Modo por batida (spec 01 §8). Preenche extras/atrasos e devolve as faltas parciais (sem justificativas).
fn por_batida(r: &Regras, livres: &[Option<(i32, i32)>; 5], real: &[Option<(i32, i32)>; 5], c: &mut Calculo) -> i32 {
    // Desvios: (minutos, coluna da batida). Extras e faltas não se compensam entre si.
    let (mut ext, mut flt) = (Vec::new(), Vec::new());
    let (mut ausencia, mut pares_extra) = (0, 0);
    for k in 0..5 {
        match (livres[k], real[k]) {
            (Some((e, s)), Some((a, b))) => {
                for (m, col) in [(e - a, 2 * k), (b - s, 2 * k + 1)] {
                    if m > 0 {
                        ext.push((m, col));
                    } else if m < 0 {
                        flt.push((-m, col));
                    }
                }
            }
            (Some((e, s)), None) => ausencia += s - e,
            // Par trabalhado em colunas sem previsto: extra inteira, fora da coluna Adian. (oráculo).
            (None, Some((a, b))) => pares_extra += b - a,
            (None, None) => {}
        }
    }
    let mins = |v: &[(i32, usize)]| v.iter().map(|d| d.0).collect::<Vec<_>>();
    let (tol_x, tol_f) = (if r.somar_adiantado { 0 } else { r.t_extra }, if r.descontar_atrasado { 0 } else { r.t_falta });
    let clt_tudo = |v: &[(i32, usize)]| v.iter().map(|d| d.0).sum::<i32>() > 10;
    let ext_tudo = clt_tudo(&ext);
    let contar = |m: i32, extra: bool| if r.clt { if ext_tudo || m > 5 { m } else { 0 } } else if extra { tolerar(m, tol_x, r.descontar_t_extra) } else { tolerar(m, tol_f, r.descontar_t_falta) };
    let bruto = |m: i32, tol: i32, desc: bool| if desc { (m - tol).max(0) } else { m };

    c.extras_batida = ext.iter().map(|d| if r.clt { d.0 } else { bruto(d.0, tol_x, r.descontar_t_extra) }).sum();
    let bruto_ft = |d: &(i32, usize)| if r.clt { d.0 } else { bruto(d.0, tol_f, r.descontar_t_falta) };
    c.atrasos = flt.iter().map(bruto_ft).sum();
    c.saida_antecipada = flt.iter().filter(|d| d.1 % 2 == 1).map(bruto_ft).sum();
    for (col, dig) in [(1, '2'), (2, '3')] {
        if ext.iter().any(|d| d.1 == col && contar(d.0, true) > 0) {
            c.col_extra_int.push(dig);
        }
    }

    let (extras, faltas) = if r.clt {
        // Sem limite mínimo diário na regra CLT (oráculo).
        (clt(&mins(&ext)), clt(&mins(&flt)))
    } else {
        let ex: i32 = ext.iter().map(|d| contar(d.0, true)).sum::<i32>() + pares_extra;
        let ft: i32 = flt.iter().map(|d| contar(d.0, false)).sum();
        // Abaixo do mínimo: some, salvo "superior ao limite" (fica o que passou da tolerância).
        let ex = if ex > 0 && ex < r.minimo_extras && !r.ex_superior_limite { 0 } else { ex };
        let ft = if ft > 0 && ft < r.minimo_faltas && !r.ft_superior_limite { 0 } else { ft };
        (ex, ft)
    };
    c.extras = extras + if r.clt { pares_extra } else { 0 };
    faltas + ausencia
}

/// Resultado de um dia para a grade.
#[derive(Default)]
pub struct ResultadoDia {
    pub celulas: [Option<String>; 10],
    pub fora_vinculo: bool,
    pub calc: Calculo,
    pub intervalo: Option<i32>,
    pub bat_rest: Option<i32>,
    pub compensado_linha: bool,
    pub refeicao: bool,
    pub feriado: bool,
    /// Texto do Tempo +/- do dia (linha de batidas, senão horário).
    pub acrescimo: Option<String>,
}

/// As 10 células de um feriado sem batidas (oráculo).
fn celulas_feriado() -> [Option<String>; 10] {
    std::array::from_fn(|_| Some("Feriado".to_string()))
}

/// Monta a jornada do dia a partir do banco e calcula. `hoje`: dias futuros sem batidas ficam vazios (oráculo).
pub fn calcular_dia(dados: &Dados, d: NaiveDate, hoje: NaiveDate) -> ResultadoDia {
    let f = &dados.func;
    let linha = dados.batidas.get(&d);
    // Fora do vínculo (antes da admissão / depois da demissão): dia sem linha fica vazio; com linha,
    // as batidas aparecem e tudo é extra (oráculo: funcionário readmitido com batidas antigas).
    let fora = f.admissao.is_some_and(|a| d < a) || f.demissao.is_some_and(|x| d > x);
    let mut dh = resolver(dados, d);
    let feriado = dh.opcoes.considerar_feriados && dados.feriados.contains(&d);
    let acrescimo = match linha {
        Some(l) => l.acrescimo.clone(),
        None => dh.opcoes.acrescimo.clone(),
    };
    if fora && linha.is_none() {
        // Mesmo fora do vínculo o feriado e o Tempo +/- aparecem (oráculo).
        let celulas = if feriado { celulas_feriado() } else { Default::default() };
        return ResultadoDia { fora_vinculo: true, feriado, celulas, acrescimo, ..Default::default() };
    }
    if linha.is_none() && d > hoje {
        dh.previsto = [None; 10];
    }

    let textos: [Option<String>; 10] = linha.map(|l| l.celulas.clone()).unwrap_or_default();
    let mut minutos: [Option<i32>; 10] = std::array::from_fn(|i| textos[i].as_deref().and_then(hora));
    // Madrugada de turno noturno: batida muito antes do primeiro previsto da noite pertence ao dia seguinte.
    if let Some(p0) = dh.previsto.iter().flatten().next().copied().filter(|&p| p >= 1080) {
        for m in minutos.iter_mut().flatten() {
            if *m < p0 - 720 {
                *m += 1440;
            }
        }
    }
    virada(&mut minutos);
    let celulas: [Celula; 10] = std::array::from_fn(|i| match (&textos[i], minutos[i]) {
        (_, Some(m)) => Celula::Batida(m),
        // Justificativa desconhecida abona (sem flags).
        (Some(t), None) => Celula::Just(dados.justificativas.get(t).copied().unwrap_or(false)),
        (None, None) => Celula::Vazia,
    });

    let o = &dh.opcoes;
    let tem_previsto = dh.previsto.iter().any(|p| p.is_some());
    let jornada = Jornada {
        previsto: dh.previsto,
        celulas,
        compensado: dh.compensado,
        com_carga: !fora && !feriado && !dh.folga && tem_previsto,
        neutro: dh.neutro,
        regras: Regras {
            t_extra: dh.t_extra,
            t_falta: dh.t_falta,
            minimo_extras: o.minimo_extras,
            minimo_faltas: o.minimo_faltas,
            somar_adiantado: o.somar_adiantado,
            descontar_atrasado: o.descontar_atrasado,
            ex_superior_limite: o.ex_superior_limite,
            ft_superior_limite: o.ft_superior_limite,
            clt: o.fixar_tol,
            descontar_t_extra: o.descontar_t_extra,
            descontar_t_falta: o.descontar_t_falta,
        },
    };
    let calc = calcular_jornada(&jornada);

    let mut texto_cel: [Option<String>; 10] = std::array::from_fn(|i| {
        let t = textos[i].as_ref()?;
        Some(match minutos[i] {
            Some(_) if linha.is_some_and(|l| l.manual[i]) => format!("{t}*"),
            Some(_) => t.clone(),
            None => t.chars().take(7).collect(),
        })
    });
    // Feriado sem batidas: "Feriado" nas 10 células (oráculo). Dia de folga não ganha texto (oráculo).
    if feriado && textos.iter().all(|t| t.is_none()) {
        texto_cel = celulas_feriado();
    }

    let n_prev = dh.previsto.iter().filter(|p| p.is_some()).count() as i32;
    let n_cel = textos.iter().filter(|t| t.is_some()).count() as i32;
    // Duração do intervalo: Saí.1 → Ent.2 batidas, em dia com intervalo previsto (oráculo).
    let intervalo = match (celulas[1], celulas[2], dh.previsto[2]) {
        (Celula::Batida(s), Celula::Batida(e), Some(_)) => Some(e - s),
        _ => None,
    };
    ResultadoDia {
        celulas: texto_cel,
        fora_vinculo: false,
        calc,
        intervalo,
        // Batidas que faltam para completar o previsto; com linha gravada sempre aparece; feriado sem linha não (oráculo).
        bat_rest: (linha.is_some() || (n_prev > 0 && !feriado)).then(|| (n_prev - n_cel).max(0)),
        compensado_linha: linha.is_some_and(|l| l.compensado),
        refeicao: linha.is_some_and(|l| l.reserva_refeicao),
        feriado,
        acrescimo,
    }
}

#[cfg(test)]
mod testes {
    use super::*;
    use Celula::*;

    /// Jornada com o previsto e as batidas em texto ("" = vazia, "Faltou" = falta, outro texto = abono).
    fn jornada(prev: &[&str], bat: &[&str], compensado: bool, regras: Regras) -> Jornada {
        let mut previsto = [None; 10];
        for (i, p) in prev.iter().enumerate() {
            previsto[i] = hora(p);
        }
        crate::horario::virada_previsto(&mut previsto);
        let mut min = [None; 10];
        for (i, b) in bat.iter().enumerate() {
            min[i] = hora(b);
        }
        virada(&mut min);
        let celulas = std::array::from_fn(|i| match (bat.get(i).copied().unwrap_or(""), min[i]) {
            (_, Some(m)) => Batida(m),
            ("", None) => Vazia,
            (t, None) => Just(t == "Faltou"),
        });
        Jornada { previsto, celulas, compensado, com_carga: !prev.is_empty(), neutro: false, regras }
    }

    fn calc(prev: &[&str], bat: &[&str], compensado: bool, regras: Regras) -> Calculo {
        calcular_jornada(&jornada(prev, bat, compensado, regras))
    }

    /// Opções do horário de 44 h (sem pessoas): t 0/10, mínimos 10/10, adiantado/atrasado e superior ao limite.
    fn h44() -> Regras {
        Regras {
            t_extra: 0,
            t_falta: 10,
            minimo_extras: 10,
            minimo_faltas: 10,
            somar_adiantado: true,
            descontar_atrasado: true,
            ex_superior_limite: true,
            ..Default::default()
        }
    }

    /// Regra CLT com tolerância 5/5 e mínimos 10/10 (horário de meio período).
    fn meio() -> Regras {
        Regras { t_extra: 5, t_falta: 5, minimo_extras: 10, minimo_faltas: 10, clt: true, ..Default::default() }
    }

    /// Tolerância comum 10/10, sem as opções de "qualquer minuto", sem mínimos.
    fn tol10() -> Regras {
        Regras { t_extra: 10, t_falta: 10, ..Default::default() }
    }

    const SEMANA: [&str; 4] = ["08:00", "12:00", "13:30", "17:30"];
    const SAB: [&str; 2] = ["08:30", "12:30"];

    fn tupla(c: &Calculo) -> (i32, i32, i32, i32, i32) {
        (c.normais, c.faltas, c.extras, c.extras_batida, c.atrasos)
    }

    #[test]
    fn clt_por_batida() {
        // (oráculo) soma > 10 conta tudo; senão só desvio > 5, inteiro; sem limite mínimo.
        assert_eq!(tupla(&calc(&["08:00", "12:00"], &["07:56", "12:07"], false, meio())), (240, 0, 11, 11, 0));
        assert_eq!(tupla(&calc(&["08:00", "13:00"], &["08:07", "12:58"], false, meio())), (293, 7, 0, 0, 9));
        assert_eq!(tupla(&calc(&["08:00", "13:00"], &["08:12", "13:00"], false, meio())), (288, 12, 0, 0, 12));
        assert_eq!(tupla(&calc(&["08:00", "12:00"], &["07:57", "12:04"], false, meio())), (240, 0, 0, 7, 0));
        assert_eq!(tupla(&calc(&["08:00", "12:00"], &["07:51", "12:03"], false, meio())), (240, 0, 12, 12, 0));
        assert_eq!(tupla(&calc(&["08:00", "13:00"], &["08:06", "13:00"], false, meio())), (294, 6, 0, 0, 6));
        assert_eq!(tupla(&calc(&["08:00", "12:00"], &["07:54", "12:00"], false, meio())), (240, 0, 6, 6, 0));
        assert_eq!(tupla(&calc(&["08:00", "12:00"], &["08:03", "11:56"], false, meio())), (240, 0, 0, 0, 7));
    }

    #[test]
    fn clt_compensado_ate_10_nao_conta() {
        // (oráculo) +51 → 51; +12 → 12; +4/+8/+5/−6/−8 → 0; −11 → 11.
        assert_eq!(calc(&["08:00", "12:00"], &["08:07", "12:58"], true, meio()).extras, 51);
        assert_eq!(calc(&["08:00", "13:00"], &["08:00", "13:12"], true, meio()).extras, 12);
        assert_eq!(calc(&["08:00", "12:00"], &["08:00", "12:08"], true, meio()).extras, 0);
        assert_eq!(calc(&["08:00", "13:00"], &["08:08", "13:00"], true, meio()).faltas, 0);
        assert_eq!(tupla(&calc(&["08:00", "13:00"], &["08:11", "13:00"], true, meio())), (289, 11, 0, 0, 0));
    }

    #[test]
    fn compensado_saldo_positivo_e_negativo() {
        // E9 / E10 / E11 (Adian./Atras. não são calculados)
        assert_eq!(tupla(&calc(&SEMANA, &["08:05", "12:04", "13:25", "18:00"], true, h44())), (480, 0, 34, 0, 0));
        assert_eq!(tupla(&calc(&SEMANA, &["08:10", "12:00", "13:30", "17:25"], true, h44())), (465, 15, 0, 0, 0));
        assert_eq!(tupla(&calc(&SEMANA, &["08:06", "12:00", "13:30", "17:30"], true, h44())), (480, 0, 0, 0, 0));
    }

    #[test]
    fn compensado_minimo_e_tolerancia() {
        // (oráculo) +7 com mínimo 10 some mesmo com "superior ao limite"; falta exatamente 10 conta
        // porque "qualquer minuto atrasado" desliga a tolerância.
        assert_eq!(calc(&SEMANA, &["08:03", "12:00", "13:50", "18:00"], true, h44()).extras, 0);
        assert_eq!(calc(&SAB, &["08:39", "12:50"], true, h44()).extras, 11);
        assert_eq!(calc(&SEMANA, &["08:30", "12:00", "13:40", "18:00"], true, h44()).faltas, 10);
        // (oráculo) sem essas opções a tolerância diária vale: até 10 não conta, 11 conta inteiro.
        for (s2, ft, ex) in [("17:25", 0, 0), ("17:20", 0, 0), ("17:19", 11, 0), ("17:35", 0, 0), ("17:40", 0, 0), ("17:41", 0, 11)] {
            let c = calc(&SEMANA, &["08:00", "12:00", "13:30", s2], true, tol10());
            assert_eq!((c.faltas, c.extras), (ft, ex), "saída {s2}");
        }
        let desc = Regras { descontar_t_falta: true, ..tol10() };
        assert_eq!(calc(&SEMANA, &["08:00", "12:00", "13:30", "17:15"], true, desc).faltas, 5);
    }

    #[test]
    fn compensado_batida_sem_par_nao_conta() {
        assert_eq!(tupla(&calc(&SAB, &["08:33", "08:44", "12:30"], true, h44())), (11, 229, 0, 0, 0));
        assert_eq!(tupla(&calc(&SAB, &["12:30"], true, h44())), (0, 240, 0, 0, 0));
        // E33: Ent.4 avulsa depois da Saí.2 não conta.
        assert_eq!(calc(&SEMANA, &["08:05", "12:00", "13:29", "18:15", "", "", "18:00"], true, h44()).extras, 41);
    }

    #[test]
    fn por_batida_opcoes_qualquer_minuto() {
        // E12 (oráculo: 75/out): atraso 5 conta mas fica abaixo do mínimo de faltas.
        let c = calc(&SEMANA, &["08:05", "12:04", "13:25", "18:00"], false, h44());
        assert_eq!(tupla(&c), (480, 0, 39, 39, 5));
        assert_eq!(c.col_extra_int, "23");
        // E30: atraso igual ao mínimo conta.
        assert_eq!(tupla(&calc(&SEMANA, &["08:10", "12:00", "13:30", "17:30"], false, h44())), (470, 10, 0, 0, 10));
        // (oráculo) "qualquer minuto atrasado" vale também para saída antecipada.
        let sem_min = Regras { minimo_extras: 0, minimo_faltas: 0, ..h44() };
        assert_eq!(calc(&SEMANA, &["08:00", "12:00", "13:30", "17:25"], false, sem_min).faltas, 5);
        assert_eq!(calc(&SEMANA, &["08:00", "11:55", "13:30", "17:30"], false, sem_min).faltas, 5);
        assert_eq!(calc(&SAB, &["08:30", "12:40"], false, Regras { t_extra: 10, ..sem_min }).extras, 10);
    }

    #[test]
    fn por_batida_tolerancia_por_batida() {
        // (oráculo) cada desvio só conta se passar da tolerância; Adian./Atras. mostram o bruto.
        assert_eq!(tupla(&calc(&SEMANA, &["08:05", "12:00", "13:30", "17:30"], false, tol10())), (480, 0, 0, 0, 5));
        assert_eq!(tupla(&calc(&SEMANA, &["08:10", "12:00", "13:30", "17:30"], false, tol10())), (480, 0, 0, 0, 10));
        assert_eq!(tupla(&calc(&SEMANA, &["08:11", "12:00", "13:30", "17:30"], false, tol10())), (469, 11, 0, 0, 11));
        assert_eq!(tupla(&calc(&SEMANA, &["07:55", "12:00", "13:30", "17:30"], false, tol10())), (480, 0, 0, 5, 0));
        assert_eq!(tupla(&calc(&SEMANA, &["08:00", "12:00", "13:30", "17:41"], false, tol10())), (480, 0, 11, 11, 0));
        assert_eq!(tupla(&calc(&SEMANA, &["08:06", "12:00", "13:30", "17:24"], false, tol10())), (480, 0, 0, 0, 12));
        assert_eq!(tupla(&calc(&SEMANA, &["07:54", "12:00", "13:30", "17:24"], false, tol10())), (480, 0, 0, 6, 6));
        let t3 = Regras { t_extra: 3, t_falta: 3, ..tol10() };
        assert_eq!(tupla(&calc(&SEMANA, &["08:06", "12:00", "13:30", "17:24"], false, t3)), (468, 12, 0, 0, 12));
        // descontar a tolerância: só o excesso conta (e aparece em Atras./Adian.).
        let desc = Regras { descontar_t_extra: true, descontar_t_falta: true, ..tol10() };
        assert_eq!(tupla(&calc(&SEMANA, &["08:15", "12:00", "13:30", "17:30"], false, desc)), (475, 5, 0, 0, 5));
        assert_eq!(tupla(&calc(&SEMANA, &["08:00", "12:00", "13:30", "17:45"], false, desc)), (480, 0, 5, 5, 0));
    }

    #[test]
    fn por_batida_minimo_e_superior_ao_limite() {
        // E13 e caso real de sábado: 08:42 12:31 → falta 12, extra 1.
        assert_eq!(calc(&SAB, &["08:30", "12:31"], false, h44()).extras, 1);
        let c = calc(&SAB, &["08:42", "12:31"], false, h44());
        assert_eq!((c.extras, c.faltas, c.normais, c.col_extra_int.as_str()), (1, 12, 228, "2"));
        // (oráculo) sem "superior ao limite" a extra abaixo do mínimo some, mas Adian. continua.
        let c = calc(&SEMANA, &["08:00", "12:00", "13:30", "17:35"], false, Regras { ex_superior_limite: false, ..h44() });
        assert_eq!((c.extras, c.extras_batida), (0, 5));
    }

    #[test]
    fn por_batida_pares_pela_coluna() {
        // (oráculo) Ent.1 + Saí.2 sem Saí.1/Ent.2 não formam par: falta do dia inteiro.
        assert_eq!(tupla(&calc(&SEMANA, &["08:00", "", "", "17:30"], false, h44())), (0, 480, 0, 0, 0));
        // E20: entrada da manhã sem par → falta do par inteiro, fora de Atras.
        assert_eq!(tupla(&calc(&SEMANA, &["08:00", "", "13:30", "17:30"], false, h44())), (240, 240, 0, 0, 0));
        assert_eq!(tupla(&calc(&SEMANA, &["08:00", "12:00", "13:30"], false, h44())), (240, 240, 0, 0, 0));
        // E32 (oráculo): batidas do relógio depois das digitadas viram o dia e são extra inteira, fora de Adian.
        let c = calc(&SEMANA, &["08:00", "12:00", "13:30", "18:00", "08:05", "13:28"], false, h44());
        assert_eq!(tupla(&c), (480, 0, 353, 30, 0));
    }

    #[test]
    fn justificativas() {
        // (oráculo) abono parcial tira da carga; "Faltou" vai para faltas.
        let c = calc(&SEMANA, &["08:00", "12:00", "Atestad", "Atestad"], false, h44());
        assert_eq!((c.carga, c.normais, c.faltas, c.carga_prevista), (240, 240, 0, 480));
        let c = calc(&SEMANA, &["08:05", "12:00", "Atestad", "Atestad"], true, h44());
        assert_eq!((c.carga, c.normais, c.faltas), (240, 240, 0));
        let c = calc(&SEMANA, &["08:16", "10:04", "Faltou", "Faltou"], true, h44());
        assert_eq!((c.carga, c.normais, c.faltas, c.just_falta), (480, 108, 372, 240));
        // (oráculo) compensado: o que sobra na tarde abate a falta da manhã "Faltou"; −9 + 4 h → 4:09.
        assert_eq!(calc(&SEMANA, &["Faltou", "Faltou", "13:38", "18:01"], true, h44()).faltas, 217);
        assert_eq!(calc(&SEMANA, &["08:07", "11:58", "Faltou", "Faltou"], true, h44()).faltas, 249);
        let c = calc(&SEMANA, &["Faltou"; 4], false, h44());
        assert_eq!((c.carga, c.normais, c.faltas), (480, 0, 480));
        // Abono do dia inteiro: carga, normais e faltas vazias.
        let c = calc(&SEMANA, &["Atestad"; 4], false, h44());
        assert_eq!((c.carga, c.normais, c.faltas, c.carga_prevista), (0, 0, 0, 480));
        // Justificativa num só lado do par cobre o par.
        let c = calc(&SAB, &["Atestad", "12:30"], true, h44());
        assert_eq!((c.carga, c.normais, c.faltas), (0, 0, 0));
    }

    #[test]
    fn neutro_zera_faltas_sem_virar_normais() {
        let mut j = jornada(&SEMANA, &["08:30", "12:00", "13:30", "17:30"], false, h44());
        j.neutro = true;
        assert_eq!(tupla(&calcular_jornada(&j)), (450, 0, 0, 0, 30));
    }

    #[test]
    fn sem_carga_tudo_extra() {
        let c = calc(&[], &["09:00", "11:00"], false, meio());
        assert_eq!((c.extras, c.normais, c.carga, c.extras_batida), (120, 0, 0, 0));
    }

    #[test]
    fn dia_sem_batidas_falta_integral() {
        assert_eq!(tupla(&calc(&SEMANA, &[], true, h44())), (0, 480, 0, 0, 0));
        assert_eq!(tupla(&calc(&SEMANA, &[], false, h44())), (0, 480, 0, 0, 0));
    }

    #[test]
    fn noturno_dentro_e_fora_do_previsto() {
        // E26: previsto 22:00–05:00, batidas 21:50 e 05:20 (dia seguinte).
        let c = calc(&["22:00", "05:00"], &["21:50", "05:20"], false, Regras { t_extra: 5, t_falta: 5, ..Default::default() });
        assert_eq!((c.noturno, c.ex_noturno, c.extras), (420, 0, 30));
    }
}
