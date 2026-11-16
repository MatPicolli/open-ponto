//! Qual horário vale num dia e a linha do tempo (minutos absolutos) do previsto e das batidas.

use crate::carregar::{Dados, HorarioDia};
use chrono::{Datelike, NaiveDate};

/// Dia da semana na numeração de `horarios.dia_semana` (1 = segunda … 7 = domingo).
pub fn dia_semana(d: NaiveDate) -> u32 {
    d.weekday().number_from_monday()
}

/// Horário de um dia sem linha de batidas: o do cadastro do funcionário. O original **não** consulta
/// `horarios_historicos` aqui (oráculo: dia sem batidas dentro de um período do histórico usou o horário atual).
pub fn horario_vigente(dados: &Dados) -> Option<i64> {
    dados.func.horario_num
}

/// O "dia de horário": opções do horário + previsto e flags do dia.
pub struct DiaHorario {
    pub opcoes: HorarioDia,
    /// Previsto do dia em minutos absolutos (já com virada de dia).
    pub previsto: [Option<i32>; 10],
    pub compensado: bool,
    pub neutro: bool,
    pub folga: bool,
    pub t_extra: i32,
    pub t_falta: i32,
}

pub fn resolver(dados: &Dados, d: NaiveDate) -> DiaHorario {
    let linha = dados.batidas.get(&d);
    let hn = linha.and_then(|l| l.horario_num).or_else(|| horario_vigente(dados));
    let opcoes = hn.and_then(|h| dados.horarios.get(&(h, dia_semana(d)))).cloned().unwrap_or_default();
    let mut dh = match linha {
        // A memória gravada na linha é a fonte de verdade do previsto (spec 01 §3.2).
        Some(l) => DiaHorario {
            previsto: l.mem,
            compensado: l.compensado,
            neutro: l.neutro,
            folga: l.folga || opcoes.folga,
            t_extra: l.t_extra.unwrap_or(opcoes.t_extra),
            t_falta: l.t_falta.unwrap_or(opcoes.t_falta),
            opcoes,
        },
        None => DiaHorario {
            previsto: if opcoes.extra || opcoes.folga { [None; 10] } else { opcoes.previsto },
            compensado: opcoes.compensado,
            neutro: opcoes.neutro,
            folga: opcoes.folga,
            t_extra: opcoes.t_extra,
            t_falta: opcoes.t_falta,
            opcoes,
        },
    };
    virada_previsto(&mut dh.previsto);
    dh
}

/// Torna a sequência monotônica: valor estritamente menor que o anterior vira o dia (+1440, cumulativo).
pub fn virada(v: &mut [Option<i32>]) {
    let (mut ant, mut soma) = (None::<i32>, 0);
    for x in v.iter_mut().flatten() {
        if ant.is_some_and(|a| *x + soma < a) {
            soma += 1440;
        }
        *x += soma;
        ant = Some(*x);
    }
}

/// Virada do previsto: além da regra geral, um par com saída = entrada vale 24 h.
pub fn virada_previsto(p: &mut [Option<i32>; 10]) {
    virada(p);
    for k in 0..5 {
        if let (Some(e), Some(s)) = (p[2 * k], p[2 * k + 1]) {
            if s == e {
                for x in p[2 * k + 1..].iter_mut().flatten() {
                    *x += 1440;
                }
            }
        }
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn virada_cumulativa() {
        let mut v = [Some(1320), Some(120), Some(180), Some(420)];
        virada(&mut v);
        assert_eq!(v, [Some(1320), Some(1560), Some(1620), Some(1860)]);
        let mut v = [Some(1080), None, Some(0)];
        virada(&mut v);
        assert_eq!(v, [Some(1080), None, Some(1440)]);
        // igual ao anterior não vira o dia
        let mut v = [Some(720), Some(720)];
        virada(&mut v);
        assert_eq!(v, [Some(720), Some(720)]);
    }

    #[test]
    fn previsto_24h() {
        let mut p = [None; 10];
        p[0] = Some(480);
        p[1] = Some(480);
        virada_previsto(&mut p);
        assert_eq!((p[0], p[1]), (Some(480), Some(1920)));
    }

    #[test]
    fn dia_semana_segunda_um() {
        assert_eq!(dia_semana(NaiveDate::from_ymd_opt(2026, 10, 5).unwrap()), 1);
        assert_eq!(dia_semana(NaiveDate::from_ymd_opt(2026, 10, 4).unwrap()), 7);
    }
}
