//! Cálculo do período (spec 02): dias desde a segunda-feira da semana inicial, DSR por semana e totais.

use crate::carregar::{carregar, data, Dados};
use crate::dia::{calcular_dia, ResultadoDia};
use crate::formatar::{linha, linha_fora, totais, COLUNAS};
use crate::horario::{horario_vigente, dia_semana};
use chrono::{Days, NaiveDate};
use ponto_core::modulo::{ColunaCalculo, DiaCalculo, ResultadoCalculo};
use rusqlite::Connection;

/// Horário do dia: o da linha de batidas, senão o do cadastro.
fn horario_do_dia(dados: &Dados, d: NaiveDate) -> Option<i64> {
    dados.batidas.get(&d).and_then(|l| l.horario_num).or_else(|| horario_vigente(dados))
}

/// DSR sobre horas (descanso com "incluir horas", spec 02 §4.6), como o oráculo faz:
/// soma normais+extras e conta os dias com carga desde o início do período; todo domingo de um horário
/// sem a opção zera a soma; cada domingo de horário com a opção fica pendente (nada no domingo, nem perda)
/// e no último dia do período entra em DSR `pendentes × arredondar(horas / dias)`.
// shortcut: só a forma usada na empresa ("na coluna de DSR", base normais+extras, dias úteis pela carga);
// as variantes separada/somente extras/dias úteis fixos (§4.6) não foram sondadas no oráculo.
#[derive(Default)]
struct DsrHoras {
    horas: i32,
    dias: i32,
    pendentes: i32,
}

impl DsrHoras {
    fn valor(&self) -> i32 {
        if self.dias == 0 {
            return 0;
        }
        self.pendentes * arredondar_par(self.horas, self.dias)
    }
}

/// Divisão arredondada "para o par" no meio (arredondamento bancário do original): 262,5 → 262, 263,5 → 264.
fn arredondar_par(n: i32, d: i32) -> i32 {
    let (q, r) = (n / d, n % d);
    match (2 * r).cmp(&d) {
        std::cmp::Ordering::Greater => q + 1,
        std::cmp::Ordering::Equal => q + (q & 1),
        std::cmp::Ordering::Less => q,
    }
}

/// DSR pago e perdido no domingo `dom` (modo Automático, spec 02 §4.3).
/// `faltas` = faltas da semana seg–dom, sem as de justificativa "lançar falta" (oráculo).
pub fn dsr_domingo(dados: &Dados, dom: NaiveDate, faltas: i32) -> (i32, i32) {
    let hn = horario_do_dia(dados, dom);
    let Some(cfg) = hn.and_then(|h| dados.descansos.get(&h)) else { return (0, 0) };
    // (oráculo) domingo que é folga no horário não recebe DSR.
    if hn.and_then(|h| dados.horarios.get(&(h, 7))).is_some_and(|o| o.folga) {
        return (0, 0);
    }
    if cfg.tipo != 1 || cfg.valor_dsr == 0 {
        return (0, 0);
    }
    let f = &dados.func;
    // (oráculo) domingo depois da demissão: nada; antes da admissão: DSR perdido.
    if f.demissao.is_some_and(|x| dom > x) {
        return (0, 0);
    }
    let antes = f.admissao.is_some_and(|a| dom < a);
    // Faltas iguais ao limite já perdem o DSR (oráculo).
    if antes || (faltas > 0 && faltas >= cfg.limite_faltas) { (0, cfg.valor_dsr) } else { (cfg.valor_dsr, 0) }
}

pub fn calcular(cn: &Connection, funcionario_id: i64, inicio: &str, fim: &str) -> Result<ResultadoCalculo, String> {
    calcular_em(cn, funcionario_id, inicio, fim, hoje())
}

/// Data de hoje no horário de Brasília.
// shortcut: fuso fixo UTC−3 (o chrono do workspace está sem o recurso "clock"); trocar se o app sair do Brasil.
pub fn hoje() -> NaiveDate {
    let s = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64);
    chrono::DateTime::from_timestamp(s - 3 * 3600, 0).map_or(NaiveDate::MIN, |t| t.date_naive())
}

/// Igual a `calcular`, com a data de hoje explícita: o original não calcula faltas nem DSR de dias futuros.
pub fn calcular_em(cn: &Connection, funcionario_id: i64, inicio: &str, fim: &str, hoje: NaiveDate) -> Result<ResultadoCalculo, String> {
    let ini = data(inicio).ok_or_else(|| format!("data inicial inválida: {inicio}"))?;
    let fim_d = data(fim).ok_or_else(|| format!("data final inválida: {fim}"))?;
    if fim_d < ini {
        return Err("período inválido: data final antes da inicial".into());
    }
    // A grade começa na segunda-feira da semana do início (para o DSR da primeira semana).
    let seg = ini - Days::new(dia_semana(ini) as u64 - 1);
    let dados = carregar(cn, funcionario_id, seg, fim_d)?;

    let datas: Vec<NaiveDate> = seg.iter_days().take_while(|d| *d <= fim_d).collect();
    let res: Vec<ResultadoDia> = datas.iter().map(|&d| calcular_dia(&dados, d, hoje)).collect();

    let mut dias = Vec::with_capacity(datas.len());
    let mut linhas_periodo = Vec::new();
    let mut refeicoes = 0;
    let mut dsr_horas = DsrHoras::default();
    for (i, (&d, r)) in datas.iter().zip(&res).enumerate() {
        if d < ini {
            dias.push(DiaCalculo { data: d.to_string(), no_periodo: false, valores: linha_fora(d) });
            continue;
        }
        if !r.fora_vinculo {
            dsr_horas.horas += r.calc.normais + r.calc.extras;
            dsr_horas.dias += (r.calc.carga > 0) as i32;
        }
        let (mut dsr, deb) = if dia_semana(d) == 7 && d <= hoje {
            let cfg = horario_do_dia(&dados, d).and_then(|h| dados.descansos.get(&h));
            if cfg.is_some_and(|c| c.tipo == 1 && c.incluir_extras) {
                dsr_horas.pendentes += 1;
                (0, 0)
            } else {
                dsr_horas.horas = 0;
                dsr_horas.dias = 0;
                let faltas = res[i - 6..=i].iter().map(|x| (x.calc.faltas - x.calc.just_falta).max(0)).sum();
                dsr_domingo(&dados, d, faltas)
            }
        } else {
            (0, 0)
        };
        if d == fim_d {
            dsr += dsr_horas.valor();
        }
        let v = linha(d, r, dsr, deb);
        refeicoes += r.refeicao as usize;
        linhas_periodo.push(v.clone());
        dias.push(DiaCalculo { data: d.to_string(), no_periodo: true, valores: v });
    }

    Ok(ResultadoCalculo {
        funcionario_id,
        inicio: ini.to_string(),
        fim: fim_d.to_string(),
        colunas: COLUNAS.iter().map(|&(n, inv)| ColunaCalculo { nome: n.into(), invisivel: inv }).collect(),
        totais: totais(&linhas_periodo, refeicoes),
        dias,
    })
}

#[cfg(test)]
mod testes {
    use super::*;

    /// Banco em memória com um funcionário inventado num horário seg–sex 08:00–12:00/13:30–17:30, sáb 08:30–12:30,
    /// domingo "Extra"; DSR automático 07:45 com limite 06:00.
    fn banco() -> Connection {
        let cn = Connection::open_in_memory().unwrap();
        cn.execute_batch(ponto_core::db::SCHEMA).unwrap();
        cn.execute_batch(
            "INSERT INTO funcionarios (id, nome, horario_num, admissao) VALUES (1, 'Fulano de Teste', 1, '2026-03-04T00:00:00');
             INSERT INTO descansos (horario_num, tipo, limite_faltas, valor_dsr) VALUES (1, 1, '06:00', 465);
             INSERT INTO justificativas (id, nome, lancar_falta) VALUES (1, 'Faltou', 1), (2, 'Atestad', 0);
             INSERT INTO feriados (data, descricao) VALUES ('2026-03-24T00:00:00', 'Feriado inventado');",
        )
        .unwrap();
        for d in 1..=7 {
            let (e1, s1, e2, s2) = match d {
                1..=5 => ("08:00", "12:00", "13:30", "17:30"),
                6 => ("08:30", "12:30", "", ""),
                _ => ("08:00", "12:00", "", ""),
            };
            cn.execute(
                "INSERT INTO horarios (numero, dia_semana, entrada1, saida1, entrada2, saida2, t_extra, t_falta, extra,
                 minimo_extras, minimo_faltas, somar_adiantado, descontar_atrasado, ex_superior_limite, considerar_feriados)
                 VALUES (1, ?1, ?2, ?3, NULLIF(?4, ''), NULLIF(?5, ''), '0', '10', ?6, 10, 10, 1, 1, 1, 1)",
                rusqlite::params![d, e1, s1, e2, s2, (d == 7) as i32],
            )
            .unwrap();
        }
        cn
    }

    /// Grava uma linha de batidas (memória = previsto do dia útil; `equip` = veio do relógio).
    fn batidas(cn: &Connection, data: &str, b: [&str; 4], compensado: bool, equip: bool) {
        let n: i64 = cn.query_row("SELECT COUNT(*) FROM batidas", [], |r| r.get(0)).unwrap();
        let eq = equip.then_some(1);
        cn.execute(
            "INSERT INTO batidas (id, data, funcionario_id, entrada1, saida1, entrada2, saida2, mem_entrada1, mem_saida1,
             mem_entrada2, mem_saida2, compensado, horario_num, t_extra, t_falta, equip_entrada1, equip_saida1, equip_entrada2, equip_saida2)
             VALUES (?1, ?2, 1, NULLIF(?3,''), NULLIF(?4,''), NULLIF(?5,''), NULLIF(?6,''), '08:00', '12:00', '13:30', '17:30', ?7, 1, 0, 10, ?8, ?8, ?8, ?8)",
            rusqlite::params![n + 1, format!("{data}T00:00:00"), b[0], b[1], b[2], b[3], compensado as i32, eq],
        )
        .unwrap();
    }

    fn col<'a>(r: &'a ResultadoCalculo, data: &str, i: usize) -> Option<&'a str> {
        r.dias.iter().find(|d| d.data == data)?.valores[i].as_deref()
    }

    const N: [&str; 4] = ["08:00", "12:00", "13:30", "17:30"];
    const HOJE: &str = "2026-03-27";

    #[test]
    fn periodo_completo() {
        let cn = banco();
        // Semana 09–15/03: 6:00 de falta sem justificativa → perde o DSR (igual ao limite já perde).
        batidas(&cn, "2026-03-09", ["08:00", "12:00", "13:30", "14:30"], true, true);
        batidas(&cn, "2026-03-10", ["08:00", "12:00", "13:30", "14:30"], true, true);
        for d in ["2026-03-11", "2026-03-12", "2026-03-13"] {
            batidas(&cn, d, N, false, true);
        }
        batidas(&cn, "2026-03-14", ["08:30", "12:30", "", ""], false, true);
        // Semana 16–22/03: dia inteiro "Faltou" não conta para o DSR.
        batidas(&cn, "2026-03-16", ["Faltou"; 4], false, false);
        for d in ["2026-03-17", "2026-03-18", "2026-03-19", "2026-03-20"] {
            batidas(&cn, d, N, false, d != "2026-03-18");
        }
        batidas(&cn, "2026-03-21", ["08:30", "12:30", "", ""], false, true);
        // Feriado trabalhado 2 h.
        batidas(&cn, "2026-03-24", ["08:00", "10:00", "", ""], false, true);

        let hoje = data(HOJE).unwrap();
        let r = calcular_em(&cn, 1, "2026-03-04", "2026-03-31", hoje).unwrap();
        assert_eq!(r.colunas.len(), 58);
        assert_eq!(r.colunas[2].nome, "Saí. 1");
        // A grade começa na segunda-feira da semana; esses dias ficam fora do período.
        assert_eq!((r.dias[0].data.as_str(), r.dias[0].no_periodo), ("2026-03-02", false));
        // Domingo 08/03: semana com dias antes da admissão (04/03) e faltas (sem batidas) → perde.
        assert_eq!((col(&r, "2026-03-08", 19), col(&r, "2026-03-08", 21)), (None, Some("07:45")));
        assert_eq!(col(&r, "2026-03-15", 21), Some("07:45"));
        assert_eq!((col(&r, "2026-03-22", 19), col(&r, "2026-03-22", 21)), (Some("07:45"), None));
        assert_eq!(col(&r, "2026-03-16", 12), Some("08:00"));
        // Estrela só em batida sem equipamento de origem.
        assert_eq!((col(&r, "2026-03-17", 1), col(&r, "2026-03-18", 1)), (Some("08:00"), Some("08:00*")));
        assert_eq!(col(&r, "2026-03-11", 0), Some("11/03/26 - qua"));
        // Feriado: rótulo "feri", sem carga, trabalhado vira extra; sem batidas as 10 células mostram "Feriado".
        assert_eq!(col(&r, "2026-03-24", 0), Some("24/03/26 - feri"));
        assert_eq!((col(&r, "2026-03-24", 13), col(&r, "2026-03-24", 35), col(&r, "2026-03-24", 48)), (Some("02:00"), None, None));
        assert_eq!(col(&r, "2026-03-24", 53), Some("2"));
        // Sem linha e com expediente: falta do dia; batidas restantes = 4.
        assert_eq!((col(&r, "2026-03-23", 12), col(&r, "2026-03-23", 53)), (Some("08:00"), Some("4")));
        // Depois de hoje: nada de falta nem DSR.
        assert_eq!((col(&r, "2026-03-30", 12), col(&r, "2026-03-29", 19), col(&r, "2026-03-29", 21)), (None, None, None));
        assert_eq!(col(&r, "2026-03-27", 12), Some("08:00"));
        // Totais: horas somadas; contagem de BatRest com vírgula.
        assert_eq!(r.totais[19].as_deref(), Some("07:45"));
        assert_eq!(r.totais[21].as_deref(), Some("15:30"));
        assert_eq!(r.totais[0], None);
        assert!(r.totais[53].as_deref().is_some_and(|t| t.ends_with(",00")));
    }

    #[test]
    fn fora_do_vinculo_e_folga() {
        let cn = banco();
        cn.execute_batch(
            "UPDATE funcionarios SET demissao = '2026-04-08T00:00:00';
             INSERT INTO descansos (horario_num, tipo, limite_faltas, valor_dsr) VALUES (2, 1, '06:00', 265);
             INSERT INTO horarios (numero, dia_semana, folga, t_extra, t_falta) VALUES (2, 7, 1, '0', '0');",
        )
        .unwrap();
        // (oráculo) batidas antes da admissão aparecem e viram extra; sem carga, sem falta.
        batidas(&cn, "2026-03-02", N, false, true);
        // Domingo cuja linha é de um horário com folga no domingo: sem DSR.
        batidas(&cn, "2026-03-29", ["", "", "", ""], false, true);
        cn.execute("UPDATE batidas SET horario_num = 2 WHERE data LIKE '2026-03-29%'", []).unwrap();
        let r = calcular_em(&cn, 1, "2026-03-02", "2026-04-30", data("2026-11-16").unwrap()).unwrap();
        assert_eq!((col(&r, "2026-03-02", 1), col(&r, "2026-03-02", 13), col(&r, "2026-03-02", 12)), (Some("08:00"), Some("08:00"), None));
        assert_eq!((col(&r, "2026-03-03", 12), col(&r, "2026-03-03", 53)), (None, None));
        assert_eq!((col(&r, "2026-03-29", 19), col(&r, "2026-03-29", 21)), (None, None));
        // Depois da demissão: dia vazio e domingo sem DSR.
        assert_eq!((col(&r, "2026-04-09", 12), col(&r, "2026-04-12", 19), col(&r, "2026-04-12", 21)), (None, None, None));
        assert_eq!(col(&r, "2026-04-05", 21), Some("07:45"));
    }

    /// (oráculo) Fora do vínculo o feriado ainda aparece, e o Tempo +/- do horário aparece em todo dia dele,
    /// mesmo sem batidas e depois da demissão.
    #[test]
    fn feriado_fora_do_vinculo_e_tempo_mais_menos() {
        let cn = banco();
        cn.execute_batch(
            "INSERT INTO feriados (data, descricao) VALUES ('2026-03-03T00:00:00', 'Outro feriado inventado');
             UPDATE funcionarios SET demissao = '2026-03-10T00:00:00';
             UPDATE horarios SET Acrescimo = '+00:00' WHERE numero = 1 AND dia_semana = 5;",
        )
        .unwrap();
        let r = calcular_em(&cn, 1, "2026-03-02", "2026-03-15", data(HOJE).unwrap()).unwrap();
        assert_eq!((col(&r, "2026-03-03", 0), col(&r, "2026-03-03", 1)), (Some("03/03/26 - feri"), Some("Feriado")));
        assert_eq!((col(&r, "2026-03-03", 35), col(&r, "2026-03-03", 53)), (None, None));
        assert_eq!((col(&r, "2026-03-06", 37), col(&r, "2026-03-06", 12)), (Some("+00:00"), Some("08:00")));
        assert_eq!((col(&r, "2026-03-13", 37), col(&r, "2026-03-13", 12)), (Some("+00:00"), None));
        assert_eq!((col(&r, "2026-03-12", 37), r.totais[37].as_deref()), (None, Some("00:00")));
    }

    #[test]
    fn arredondamento_bancario() {
        assert_eq!((arredondar_par(525, 2), arredondar_par(527, 2)), (262, 264));
        assert_eq!((arredondar_par(1860, 7), arredondar_par(1740, 7), arredondar_par(0, 3)), (266, 249, 0));
    }

    /// Horário 2 (seg–sex 13:30–18:00, domingo folga) com "incluir horas" no DSR: o domingo dele fica pendente e o
    /// valor (normais+extras ÷ dias com carga desde o último domingo de outro horário) cai no último dia do período.
    #[test]
    fn dsr_sobre_horas_no_ultimo_dia() {
        let cn = banco();
        cn.execute("INSERT INTO descansos (horario_num, tipo, limite_faltas, valor_dsr, incluir_extras) VALUES (2, 1, '06:00', 265, 1)", [])
            .unwrap();
        for d in 1..=7 {
            let (e, s) = if d <= 5 { ("13:30", "18:00") } else { ("", "") };
            cn.execute(
                "INSERT INTO horarios (numero, dia_semana, entrada1, saida1, folga, t_extra, t_falta) VALUES (2, ?1, NULLIF(?2,''), NULLIF(?3,''), ?4, '0', '0')",
                rusqlite::params![d, e, s, (d == 7) as i32],
            )
            .unwrap();
        }
        let tarde = ["13:30", "18:00", "", ""];
        for d in ["2026-03-09", "2026-03-10", "2026-03-11", "2026-03-12", "2026-03-13", "2026-03-16"] {
            batidas(&cn, d, tarde, false, true);
        }
        batidas(&cn, "2026-03-14", ["", "", "", ""], false, true);
        batidas(&cn, "2026-03-15", ["", "", "", ""], false, true);
        batidas(&cn, "2026-03-17", ["13:30", "16:00", "", ""], false, true);
        cn.execute_batch(
            "UPDATE batidas SET horario_num = 2, mem_entrada1 = '13:30', mem_saida1 = '18:00', mem_entrada2 = NULL, mem_saida2 = NULL;
             UPDATE batidas SET mem_entrada1 = NULL, mem_saida1 = NULL WHERE data IN ('2026-03-14T00:00:00', '2026-03-15T00:00:00');",
        )
        .unwrap();
        let hoje = data(HOJE).unwrap();
        // Desde o domingo 08/03 (horário 1, zera): 5×04:30 + 04:30 + 02:30 = 29:30 em 7 dias com carga → 04:13.
        let r = calcular_em(&cn, 1, "2026-03-02", "2026-03-17", hoje).unwrap();
        assert_eq!((col(&r, "2026-03-15", 19), col(&r, "2026-03-15", 21)), (None, None));
        assert_eq!(col(&r, "2026-03-17", 19), Some("04:13"));
        // Período terminando no próprio domingo pendente: 22:30 em 5 dias.
        let r = calcular_em(&cn, 1, "2026-03-02", "2026-03-15", hoje).unwrap();
        assert_eq!(col(&r, "2026-03-15", 19), Some("04:30"));
        // Terminando num domingo de outro horário (zera a soma): nada além do DSR normal.
        let r = calcular_em(&cn, 1, "2026-03-02", "2026-03-22", hoje).unwrap();
        assert_eq!((col(&r, "2026-03-22", 19), col(&r, "2026-03-22", 21)), (None, Some("07:45")));
    }

    #[test]
    fn feriado_sem_batidas_e_erros() {
        let cn = banco();
        let r = calcular_em(&cn, 1, "2026-03-24", "2026-03-24", data(HOJE).unwrap()).unwrap();
        let v = &r.dias.iter().find(|d| d.no_periodo).unwrap().valores;
        assert!(v[1..=10].iter().all(|c| c.as_deref() == Some("Feriado")));
        // Feriado sem linha: sem falta e sem "batidas restantes".
        assert_eq!((v[12].as_deref(), v[53].as_deref()), (None, None));
        assert!(calcular_em(&cn, 99, "2026-03-01", "2026-03-31", data(HOJE).unwrap()).is_err());
        assert!(calcular_em(&cn, 1, "2026-03-31", "2026-03-01", data(HOJE).unwrap()).is_err());
    }
}
