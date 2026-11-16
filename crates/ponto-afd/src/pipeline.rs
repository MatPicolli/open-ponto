//! Pipeline comum de entrada de marcações (spec 04 §B6/§B7; spec 01 §4):
//! registro bruto → `fonte_dados` + posição na linha `batidas` do dia, com rejeições no arquivo Rej-Seg.

use crate::comum::*;
use chrono::{Duration, NaiveDate};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Path, PathBuf};

/// Como o funcionário é identificado no registro.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum TipoDoc {
    Pis,
    Cpf,
    /// Coluna de `funcionarios` escolhida no layout de arquivo texto.
    Campo(&'static str),
}

#[derive(Debug, Clone)]
pub struct Registro {
    pub nsr: Option<u64>,
    pub data: NaiveDate,
    /// `HH:MM`
    pub hora: String,
    /// Documento/identificador já normalizado (sem zeros à esquerda).
    pub doc: String,
    pub tipo_doc: TipoDoc,
    pub equipamento_id: Option<i64>,
    /// 'E' ou 'S' quando o arquivo informa o sentido.
    pub sentido: Option<char>,
}

#[derive(Debug, Default, Serialize, PartialEq)]
pub struct Resumo {
    pub lidos: usize,
    pub importados: usize,
    /// NSR já existente em `fonte_dados` para o mesmo equipamento (ignorados sem gravar).
    pub duplicados: usize,
    pub rejeitados: usize,
    pub nao_encontrados: usize,
    /// Linhas ilegíveis do arquivo (data/hora/tamanho inválidos).
    pub invalidas: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub arquivo_rejeitados: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ultimo_nsr: Option<u64>,
}

/// Cadastro mínimo para resolver funcionários por documento.
pub struct Funcionarios(Vec<Linha>);

impl Funcionarios {
    pub fn carregar(cn: &Connection) -> R<Self> {
        let nomes = ["id", "n_pis", "cpf", "n_identificador", "n_folha", "n_provisorio", "provisorio_data_ini", "provisorio_data_fim", "admissao", "demissao"];
        let sel = nomes.map(|c| format!("CAST({c} AS TEXT)")).join(", ");
        let mut st = cn.prepare(&format!("SELECT {sel} FROM funcionarios")).map_err(s)?;
        let v = st
            .query_map([], |r| {
                let mut m = Linha::new();
                for (i, n) in nomes.iter().enumerate() {
                    m.insert(n.to_string(), r.get::<_, Option<String>>(i)?.map(Value::from).unwrap_or(Value::Null));
                }
                Ok(m)
            })
            .map_err(s)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(s)?;
        Ok(Self(v))
    }

    /// B6.3: casa pelo documento normalizado; havendo vários, prefere o com vínculo na data,
    /// depois a maior admissão, depois o maior id.
    pub fn resolver(&self, tipo: TipoDoc, doc: &str, data: NaiveDate) -> Option<i64> {
        if doc.is_empty() {
            return None;
        }
        let d = data.format("%Y-%m-%d").to_string();
        let dia = |v: String| v.get(..10).map(str::to_string);
        self.0
            .iter()
            .filter(|f| match tipo {
                TipoDoc::Pis => doc_normalizado(&txt(f, "n_pis")) == doc,
                TipoDoc::Cpf => doc_normalizado(&txt(f, "cpf")) == doc,
                TipoDoc::Campo("n_pis") => doc_normalizado(&txt(f, "n_pis")) == doc,
                TipoDoc::Campo(c) => {
                    txt(f, c).trim().trim_start_matches('0') == doc
                        && (c != "n_provisorio"
                            || (dia(txt(f, "provisorio_data_ini")).is_none_or(|i| i <= d)
                                && dia(txt(f, "provisorio_data_fim")).is_none_or(|x| x >= d)))
                }
            })
            .max_by_key(|f| {
                let adm = dia(txt(f, "admissao"));
                let dem = dia(txt(f, "demissao"));
                let vigente = adm.as_ref().is_none_or(|a| *a <= d) && dem.is_none_or(|x| x >= d);
                (vigente, adm, int(f, "id"))
            })
            .and_then(|f| int(f, "id"))
    }
}

/// Data da jornada (spec 01 §4.1): fechamento do horário do dia registrado, em horas.
pub fn dia_de_alocacao(cn: &Connection, func: i64, data: NaiveDate, hora: &str, janelamento: i64) -> R<NaiveDate> {
    let fech = match horario_vigente(cn, func, data)? {
        Some(hn) => horario_dia(cn, hn, data)?.and_then(|h| int(&h, "fechamento")).unwrap_or(0),
        None => 0,
    };
    let min = minutos(hora).unwrap_or(0) as i64;
    Ok(if fech == 0 {
        data
    } else if fech < janelamento && min < fech * 60 {
        data - Duration::days(1)
    } else if fech > janelamento && min > fech * 60 {
        data + Duration::days(1)
    } else {
        data
    })
}

/// Escolha da posição (B6.7 / spec 01 §4.3). Devolve (índice, substitui batida do relógio).
/// `celulas[i]` vazio = posição livre; `relogio[i]` = a posição tem batida original do equipamento.
pub fn escolher_posicao(
    celulas: &[String; 10],
    relogio: &[bool; 10],
    previsto: &[Option<i32>; 10],
    hora: i32,
    n: usize,
    aproximar: bool,
    sentido: Option<char>,
    horario_24: bool,
) -> Option<(usize, bool)> {
    if aproximar {
        let dist = |p: i32| {
            let d = (hora - p).abs();
            if horario_24 { d.min(1440 - d) } else { d }
        };
        let melhor = (0..n)
            .filter(|&i| match sentido {
                Some('E') => i % 2 == 0,
                Some('S') => i % 2 == 1,
                _ => true,
            })
            .filter_map(|i| previsto[i].map(|p| (dist(p), i)))
            .min();
        if let Some((_, i)) = melhor {
            if celulas[i].is_empty() {
                return Some((i, false));
            }
            if relogio[i] {
                return Some((i, true));
            }
            // digitada ou justificativa: não substitui; segue para a primeira vazia
        }
    }
    (0..n).find(|&i| celulas[i].is_empty()).map(|i| (i, false))
}

pub fn tipo_registro(cn: &Connection, fdados: Option<i64>) -> R<Option<i64>> {
    let Some(id) = fdados else { return Ok(None) };
    cn.query_row("SELECT tipo_registro FROM fonte_dados WHERE id = ?1", [id], |r| r.get(0))
        .optional()
        .map_err(s)
        .map(Option::flatten)
}

/// Linha do arquivo Rej-Seg (B7.1). No arquivo o acento agudo do motivo vira apóstrofo.
pub fn linha_rejeicao(ident: &str, data: NaiveDate, hora: &str, codigo_equip: &str, motivo: &str) -> String {
    format!("{ident:<21}{} {hora} {codigo_equip:<6}{}", data_br(data), motivo.replace('´', "'"))
}

/// Pasta das rejeições e nome do arquivo do dia, no padrão do sistema antigo (B7.1).
pub fn arquivo_rejeicoes(pasta_dados: &Path, agora: &str) -> PathBuf {
    let d = ler_data(agora).map(|d| d.format("%d-%m-%Y").to_string()).unwrap_or_default();
    pasta_dados.join("Rej-Seg").join(format!("Rej-Seg - {d}.txt"))
}

/// Arquivos de rejeitadas de uma data `dd-mm-aaaa`: o automático (`Rej-Seg/`) e o salvo pelo usuário
/// na pasta de dados (`Rej - dd-mm-aaaa.txt`, legado B7.2).
fn arquivos_rejeitadas(pasta_dados: &Path, data: &str) -> [PathBuf; 2] {
    [pasta_dados.join("Rej-Seg").join(format!("Rej-Seg - {data}.txt")), pasta_dados.join(format!("Rej - {data}.txt"))]
}

/// Datas (`dd-mm-aaaa`) que têm arquivo de rejeitadas, mais recente primeiro.
pub fn rejeitadas_datas(pasta_dados: &Path) -> Vec<String> {
    let mut datas: Vec<NaiveDate> = [(pasta_dados.join("Rej-Seg"), "Rej-Seg - "), (pasta_dados.to_path_buf(), "Rej - ")]
        .iter()
        .flat_map(|(dir, prefixo)| {
            std::fs::read_dir(dir)
                .into_iter()
                .flatten()
                .flatten()
                .filter_map(|e| {
                    let nome = e.file_name().to_string_lossy().into_owned();
                    let d = nome.strip_prefix(prefixo)?.strip_suffix(".txt")?.to_string();
                    NaiveDate::parse_from_str(&d, "%d-%m-%Y").ok()
                })
                .collect::<Vec<_>>()
        })
        .collect();
    datas.sort_unstable_by(|a, b| b.cmp(a));
    datas.dedup();
    datas.into_iter().map(|d| d.format("%d-%m-%Y").to_string()).collect()
}

/// Linhas brutas (não vazias) dos arquivos de rejeitadas da data `dd-mm-aaaa`.
pub fn rejeitadas_linhas(pasta_dados: &Path, data: &str) -> R<Vec<String>> {
    // a data vira nome de arquivo: só aceita dd-mm-aaaa válida
    let d = NaiveDate::parse_from_str(data.trim(), "%d-%m-%Y").map_err(|_| format!("data inválida: {data}"))?;
    let mut v = Vec::new();
    for arq in arquivos_rejeitadas(pasta_dados, &d.format("%d-%m-%Y").to_string()) {
        if arq.is_file() {
            v.extend(linhas(&ler_texto(&arq)?).into_iter().filter(|l| !l.trim().is_empty()).map(str::to_string));
        }
    }
    Ok(v)
}

/// Acrescenta linhas (cp1252, CRLF).
fn acrescentar(caminho: &Path, linhas: &[String]) -> R<()> {
    use std::io::Write;
    if let Some(p) = caminho.parent() {
        std::fs::create_dir_all(p).map_err(s)?;
    }
    let mut f = std::fs::OpenOptions::new().create(true).append(true).open(caminho).map_err(s)?;
    let bytes: Vec<u8> = linhas
        .iter()
        .flat_map(|l| l.chars().map(|c| if (c as u32) < 256 { c as u8 } else { b'?' }).chain(*b"\r\n"))
        .collect();
    f.write_all(&bytes).map_err(s)
}

struct Lote<'a> {
    cn: &'a Connection,
    agora: String,
    codigos: HashMap<i64, String>,
    rejeicoes: Vec<String>,
    resumo: Resumo,
}

impl Lote<'_> {
    fn fonte(&self, r: &Registro, func: Option<i64>, tipo: i64, motivo: Option<&str>) -> R<i64> {
        self.cn
            .execute(
                "INSERT INTO fonte_dados (nsr, data, hora, equipamento_id, funcionario_id, funcionario_pis, tipo_registro, motivo, data_inclusao)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![r.nsr.map(|n| n.to_string()), data_db(r.data), r.hora, r.equipamento_id, func, r.doc, tipo, motivo, self.agora],
            )
            .map_err(s)?;
        Ok(self.cn.last_insert_rowid())
    }

    fn rejeitar(&mut self, r: &Registro, func: Option<i64>, motivo: &str) -> R<()> {
        self.fonte(r, func, 3, Some(motivo))?;
        self.anotar(&r.doc, r.data, &r.hora, r.equipamento_id, motivo);
        Ok(())
    }

    fn anotar(&mut self, ident: &str, data: NaiveDate, hora: &str, equip: Option<i64>, motivo: &str) {
        let cod = equip.and_then(|e| self.codigos.get(&e)).map(String::as_str).unwrap_or("");
        self.rejeicoes.push(linha_rejeicao(ident, data, hora, cod, motivo));
        self.resumo.rejeitados += 1;
    }
}

/// Processa um lote numa única transação e grava o Rej-Seg do dia.
/// `alocar` = opção "Alocar batidas" do recebimento.
pub fn processar(cn: &Connection, pasta_dados: &Path, mut regs: Vec<Registro>, alocar: bool) -> R<Resumo> {
    let funcs = Funcionarios::carregar(cn)?;
    let n = n_posicoes(cn);
    let alocar_comp = config_bool(cn, "Alocar_Batidas_Comp");
    let janelamento = config(cn, "JanelamentoFechamento").and_then(|v| v.trim().parse().ok()).unwrap_or(20);
    let codigos = {
        let mut st = cn.prepare("SELECT id, codigo FROM equipamentos").map_err(s)?;
        let v = st
            .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, Option<String>>(1)?.unwrap_or_default())))
            .map_err(s)?
            .collect::<Result<HashMap<_, _>, _>>()
            .map_err(s)?;
        v
    };
    regs.sort_by(|a, b| (&a.doc, a.data, &a.hora, a.nsr).cmp(&(&b.doc, b.data, &b.hora, b.nsr)));

    let tx = cn.unchecked_transaction().map_err(s)?;
    let mut lote = Lote { cn, agora: agora(cn)?, codigos, rejeicoes: vec![], resumo: Resumo::default() };
    for r in &regs {
        lote.resumo.lidos += 1;
        if let (Some(e), Some(nsr)) = (r.equipamento_id, r.nsr) {
            let existe: bool = cn
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM fonte_dados WHERE equipamento_id = ?1 AND nsr = ?2)",
                    params![e, nsr.to_string()],
                    |x| x.get(0),
                )
                .map_err(s)?;
            if existe {
                lote.resumo.duplicados += 1;
                continue;
            }
        }
        let Some(func) = funcs.resolver(r.tipo_doc, &r.doc, r.data) else {
            lote.rejeitar(r, None, "Número não encontrado")?;
            lote.resumo.nao_encontrados += 1;
            continue;
        };
        let dia = dia_de_alocacao(cn, func, r.data, &r.hora, janelamento)?;
        if periodo_arquivado(cn, dia)? {
            lote.rejeitar(r, Some(func), "Período já finalizado")?;
            continue;
        }
        if let Some(l) = linha_batidas(cn, func, dia)? {
            if POSICOES.iter().any(|p| txt(&l, p) == r.hora) {
                lote.rejeitar(r, Some(func), "Batida duplicada")?;
                continue;
            }
        }
        let linha = garantir_linha(cn, func, dia, true)?;
        let celulas: [String; 10] = POSICOES.map(|p| txt(&linha, p).trim().to_string());
        let mut relogio = [false; 10];
        for (i, p) in POSICOES.iter().enumerate() {
            relogio[i] = eh_hora(&celulas[i]) && tipo_registro(cn, int(&linha, &format!("fdados_{p}")))? == Some(0);
        }
        let previsto: [Option<i32>; 10] = POSICOES.map(|p| minutos(&txt(&linha, &format!("mem_{p}"))));
        let aproximar = alocar && (!flag(&linha, "compensado") || alocar_comp);
        let (sentido_horario, h24) = match int(&linha, "horario_num") {
            Some(hn) if aproximar => horario_dia(cn, hn, dia)?
                .map(|h| (flag(&h, "alocar_sentido"), flag(&h, "alocar_horario_24")))
                .unwrap_or_default(),
            _ => (false, false),
        };
        let sentido = r.sentido.filter(|_| sentido_horario);
        let hora = minutos(&r.hora).unwrap_or(0);
        let Some((i, substitui)) = escolher_posicao(&celulas, &relogio, &previsto, hora, n, aproximar, sentido, h24) else {
            lote.rejeitar(r, Some(func), "Jornada já concluída")?;
            continue;
        };
        let p = POSICOES[i];
        if substitui {
            let antigo = int(&linha, &format!("fdados_{p}"));
            let motivo = format!("Substituida por ´{}´ - Alocar batidas", r.hora);
            let dados: Option<(String, Option<String>, Option<i64>, Option<String>)> = cn
                .query_row(
                    "SELECT data, hora, equipamento_id, funcionario_pis FROM fonte_dados WHERE id = ?1",
                    [antigo],
                    |x| Ok((x.get(0)?, x.get(1)?, x.get(2)?, x.get(3)?)),
                )
                .optional()
                .map_err(s)?;
            cn.execute(
                "UPDATE fonte_dados SET tipo_registro = 3, motivo = ?1 WHERE id = ?2",
                params![motivo, antigo],
            )
            .map_err(s)?;
            if let Some((d, h, e, pis)) = dados {
                let d = ler_data(&d).unwrap_or(r.data);
                lote.anotar(&pis.unwrap_or_default(), d, &h.unwrap_or_default(), e, &motivo);
            }
        }
        let id = lote.fonte(r, Some(func), 0, None)?;
        let mut cols = Linha::new();
        cols.insert(p.into(), r.hora.clone().into());
        cols.insert(format!("bac_{p}"), r.hora.clone().into());
        cols.insert(format!("equip_{p}"), r.equipamento_id.into());
        cols.insert(format!("fdados_{p}"), id.into());
        cols.insert(format!("auto_{p}"), 0.into());
        gravar_batidas(cn, func, dia, cols)?;
        lote.resumo.importados += 1;
    }
    tx.commit().map_err(s)?;

    if !lote.rejeicoes.is_empty() {
        let arq = arquivo_rejeicoes(pasta_dados, &lote.agora);
        acrescentar(&arq, &lote.rejeicoes)?;
        lote.resumo.arquivo_rejeitados = Some(arq.display().to_string());
    }
    Ok(lote.resumo)
}

#[cfg(test)]
pub mod testes {
    use super::*;
    use ponto_core::db::SCHEMA;

    pub fn banco() -> Connection {
        let cn = Connection::open_in_memory().unwrap();
        cn.execute_batch(SCHEMA).unwrap();
        // Horário 1: 08:00 12:00 13:30 17:30 de segunda a sábado; domingo "extra".
        for d in 1..=7 {
            cn.execute(
                "INSERT INTO horarios (numero, dia_semana, entrada1, saida1, entrada2, saida2, t_extra, t_falta, extra, fechamento)
                 VALUES (1, ?1, '08:00', '12:00', '13:30', '17:30', '0', '10', ?2, 0)",
                params![d, (d == 7) as i64],
            )
            .unwrap();
        }
        cn.execute(
            "INSERT INTO funcionarios (id, nome, n_pis, n_folha, horario_num, admissao) VALUES (501, 'MARIA EXEMPLO', '012345678900', '0042', 1, '2020-01-01T00:00:00')",
            [],
        )
        .unwrap();
        cn.execute("INSERT INTO equipamentos (id, codigo, descricao, serial_rep) VALUES (2, '1', 'REP TESTE', '00000000000012345')", [])
            .unwrap();
        cn
    }

    pub fn pasta() -> PathBuf {
        use std::sync::atomic::{AtomicUsize, Ordering};
        static N: AtomicUsize = AtomicUsize::new(0);
        let p = std::env::temp_dir().join(format!("ponto-afd-teste-{}-{}", std::process::id(), N.fetch_add(1, Ordering::SeqCst)));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    pub fn d(a: i32, m: u32, dd: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(a, m, dd).unwrap()
    }

    fn reg(nsr: u64, data: NaiveDate, hora: &str, pis: &str) -> Registro {
        Registro { nsr: Some(nsr), data, hora: hora.into(), doc: pis.into(), tipo_doc: TipoDoc::Pis, equipamento_id: Some(2), sentido: None }
    }

    fn fonte(cn: &Connection, nsr: &str) -> (i64, Option<String>, Option<i64>) {
        cn.query_row("SELECT tipo_registro, motivo, funcionario_id FROM fonte_dados WHERE nsr = ?1", [nsr], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })
        .unwrap()
    }

    #[test]
    fn coleta_com_duplicada_no_mesmo_lote() {
        // spec 04 B9.1 (quinta-feira 05/11/2026)
        let cn = banco();
        let dir = pasta();
        let regs = vec![
            reg(46860, d(2026, 11, 5), "14:30", "12345678900"),
            reg(46861, d(2026, 11, 5), "14:30", "12345678900"),
            reg(46863, d(2026, 11, 5), "18:02", "12345678900"),
        ];
        let r = processar(&cn, &dir, regs, false).unwrap();
        assert_eq!((r.lidos, r.importados, r.rejeitados, r.duplicados), (3, 2, 1, 0));
        let l = linha_batidas(&cn, 501, d(2026, 11, 5)).unwrap().unwrap();
        assert_eq!((txt(&l, "entrada1"), txt(&l, "saida1"), txt(&l, "bac_entrada1")), ("14:30".into(), "18:02".into(), "14:30".into()));
        assert_eq!((int(&l, "equip_entrada1"), txt(&l, "mem_entrada1"), int(&l, "t_falta")), (Some(2), "08:00".into(), Some(10)));
        assert_eq!(fonte(&cn, "46861"), (3, Some("Batida duplicada".into()), Some(501)));
        assert_eq!(fonte(&cn, "46860").0, 0);
        let rej = std::fs::read(r.arquivo_rejeitados.unwrap()).unwrap();
        assert_eq!(rej, b"12345678900          05/11/2026 14:30 1     Batida duplicada\r\n");

        // Reimportar o mesmo lote: tudo "já importado", nada gravado.
        let regs = vec![reg(46860, d(2026, 11, 5), "14:30", "12345678900"), reg(46861, d(2026, 11, 5), "14:30", "12345678900")];
        let r = processar(&cn, &dir, regs, false).unwrap();
        assert_eq!((r.duplicados, r.importados, r.rejeitados), (2, 0, 0));
    }

    #[test]
    fn funcionario_desconhecido() {
        let cn = banco();
        let dir = pasta();
        let r = processar(&cn, &dir, vec![reg(46870, d(2026, 11, 5), "08:00", "19876543210")], false).unwrap();
        assert_eq!((r.rejeitados, r.nao_encontrados), (1, 1));
        assert_eq!(fonte(&cn, "46870"), (3, Some("Número não encontrado".into()), None));
        let rej = std::fs::read(r.arquivo_rejeitados.unwrap()).unwrap();
        let esperado: Vec<u8> = "19876543210          05/11/2026 08:00 1     Número não encontrado\r\n".chars().map(|c| c as u8).collect();
        assert_eq!(rej, esperado);
    }

    #[test]
    fn arquivos_de_rejeitadas() {
        let cn = banco();
        let dir = pasta();
        let r = processar(&cn, &dir, vec![reg(1, d(2026, 11, 5), "08:00", "19876543210")], false).unwrap();
        let hoje = ler_data(&agora(&cn).unwrap()).unwrap().format("%d-%m-%Y").to_string();
        assert_eq!(r.arquivo_rejeitados.unwrap(), dir.join("Rej-Seg").join(format!("Rej-Seg - {hoje}.txt")).display().to_string());
        // arquivo salvo pelo usuário no legado (cp1252), de uma data antiga
        std::fs::write(dir.join("Rej - 03-09-2025.txt"), b"19876543210          03/09/2025 18:15 1     N\xfamero n\xe3o encontrado \x96 x\r\n\r\n").unwrap();
        std::fs::write(dir.join("Rej - lixo.txt"), b"x").unwrap();
        assert_eq!(rejeitadas_datas(&dir), vec![hoje.clone(), "03-09-2025".into()]);
        assert_eq!(rejeitadas_linhas(&dir, "03-09-2025").unwrap(), vec!["19876543210          03/09/2025 18:15 1     Número não encontrado – x"]);
        assert_eq!(rejeitadas_linhas(&dir, &hoje).unwrap(), vec!["19876543210          05/11/2026 08:00 1     Número não encontrado"]);
        assert!(rejeitadas_linhas(&dir, "../x").is_err());
        assert!(rejeitadas_linhas(&dir, "01-01-2020").unwrap().is_empty());
    }

    #[test]
    fn jornada_concluida_com_seis_posicoes() {
        let cn = banco();
        let dir = pasta();
        let horas = ["07:00", "08:00", "09:00", "10:00", "11:00", "12:00", "13:00"];
        let regs = horas.iter().enumerate().map(|(i, h)| reg(100 + i as u64, d(2026, 11, 5), h, "12345678900")).collect();
        let r = processar(&cn, &dir, regs, false).unwrap();
        assert_eq!((r.importados, r.rejeitados), (6, 1));
        assert_eq!(fonte(&cn, "106").1, Some("Jornada já concluída".into()));
    }

    #[test]
    fn alocar_substitui_a_batida_mais_antiga() {
        // spec 04 B9.3: dia não compensado, alocar ligado
        let cn = banco();
        let dir = pasta();
        let regs = vec![
            reg(1, d(2026, 11, 5), "08:01", "12345678900"),
            reg(2, d(2026, 11, 5), "13:32", "12345678900"),
            reg(3, d(2026, 11, 5), "15:17", "12345678900"),
        ];
        let r = processar(&cn, &dir, regs, true).unwrap();
        assert_eq!((r.importados, r.rejeitados), (3, 1));
        let l = linha_batidas(&cn, 501, d(2026, 11, 5)).unwrap().unwrap();
        assert_eq!((txt(&l, "entrada1"), txt(&l, "saida1"), txt(&l, "entrada2")), ("08:01".into(), "".into(), "15:17".into()));
        assert_eq!(fonte(&cn, "2"), (3, Some("Substituida por ´15:17´ - Alocar batidas".into()), Some(501)));
        let rej = String::from_utf8(std::fs::read(r.arquivo_rejeitados.unwrap()).unwrap()).unwrap();
        assert_eq!(rej, "12345678900          05/11/2026 13:32 1     Substituida por '15:17' - Alocar batidas\r\n");
    }

    #[test]
    fn compensado_fica_em_sequencia_e_doc_de_12_digitos() {
        let cn = banco();
        cn.execute("UPDATE horarios SET compensado = 1", []).unwrap();
        let dir = pasta();
        let regs = vec![reg(1, d(2026, 11, 5), "13:35", "12345678900"), reg(2, d(2026, 11, 5), "17:30", "12345678900")];
        processar(&cn, &dir, regs, true).unwrap();
        let l = linha_batidas(&cn, 501, d(2026, 11, 5)).unwrap().unwrap();
        assert_eq!((txt(&l, "entrada1"), txt(&l, "saida1"), flag(&l, "compensado")), ("13:35".into(), "17:30".into(), true));
    }

    #[test]
    fn escolha_de_posicao() {
        let vazio: [String; 10] = Default::default();
        let prev = [Some(480), Some(720), Some(810), Some(1050), None, None, None, None, None, None];
        // 2 batidas 08:00 / 17:30 → E1 e S2
        assert_eq!(escolher_posicao(&vazio, &[false; 10], &prev, 480, 6, true, None, false), Some((0, false)));
        assert_eq!(escolher_posicao(&vazio, &[false; 10], &prev, 1050, 6, true, None, false), Some((3, false)));
        // a mais próxima tem texto digitado → primeira vazia
        let mut c = vazio.clone();
        c[0] = "Faltou".into();
        assert_eq!(escolher_posicao(&c, &[false; 10], &prev, 485, 6, true, None, false), Some((1, false)));
        // sem alocar: sequencial
        assert_eq!(escolher_posicao(&c, &[false; 10], &prev, 1050, 6, false, None, false), Some((1, false)));
        // sentido de saída só olha saídas
        assert_eq!(escolher_posicao(&vazio, &[false; 10], &prev, 800, 6, true, Some('S'), false), Some((1, false)));
    }

    #[test]
    fn fechamento_desloca_o_dia() {
        let cn = banco();
        cn.execute("UPDATE horarios SET fechamento = 7", []).unwrap();
        assert_eq!(dia_de_alocacao(&cn, 501, d(2026, 3, 11), "04:58", 20).unwrap(), d(2026, 3, 10));
        assert_eq!(dia_de_alocacao(&cn, 501, d(2026, 3, 11), "07:30", 20).unwrap(), d(2026, 3, 11));
        cn.execute("UPDATE horarios SET fechamento = 22", []).unwrap();
        assert_eq!(dia_de_alocacao(&cn, 501, d(2026, 3, 11), "22:30", 20).unwrap(), d(2026, 3, 12));
    }

    #[test]
    fn periodo_arquivado_rejeita() {
        let cn = banco();
        cn.execute("INSERT INTO arq_calculos_periodos (id, data_inicio, data_fim) VALUES (1, '2026-11-01T00:00:00', '2026-11-30T00:00:00')", []).unwrap();
        let r = processar(&cn, &pasta(), vec![reg(9, d(2026, 11, 5), "08:00", "12345678900")], false).unwrap();
        assert_eq!(r.rejeitados, 1);
        assert_eq!(fonte(&cn, "9").1, Some("Período já finalizado".into()));
    }
}
