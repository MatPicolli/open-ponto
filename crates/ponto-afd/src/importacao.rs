//! Ações de importação: AFD (spec 04 §B3), arquivo texto com layout de `equipamentos_modelos` (§B4)
//! e prévia do AFD. Arquivos importados vão para `Recebidos/` e são renomeados `-lidoN`.

use crate::afd;
use crate::comum::*;
use crate::pipeline::{self, Funcionarios, Registro, Resumo, TipoDoc};
use chrono::NaiveDate;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

/// Filtro opcional da tela "Receber de Arquivo AFD" (campos vazios = sem filtro).
#[derive(Debug, Default, Deserialize)]
pub struct FiltroAfd {
    pub data_ini: Option<String>,
    pub data_fim: Option<String>,
    pub hora_ini: Option<String>,
    pub hora_fim: Option<String>,
    pub pis: Option<String>,
}

impl FiltroAfd {
    fn aceita(&self, m: &afd::Marcacao) -> bool {
        let d = m.data.format("%Y-%m-%d").to_string();
        let vazio = |v: &Option<String>| v.as_deref().map(str::trim).filter(|x| !x.is_empty()).map(str::to_string);
        vazio(&self.data_ini).is_none_or(|x| d.as_str() >= &x[..x.len().min(10)])
            && vazio(&self.data_fim).is_none_or(|x| d.as_str() <= &x[..x.len().min(10)])
            && vazio(&self.hora_ini).is_none_or(|x| m.hora >= x)
            && vazio(&self.hora_fim).is_none_or(|x| m.hora <= x)
            && vazio(&self.pis).is_none_or(|x| doc_normalizado(&x) == m.doc)
    }
}

fn validar_arquivo(caminho: &str) -> R<PathBuf> {
    let c = caminho.trim();
    if c.is_empty() {
        return Err("Selecione o arquivo AFD".into());
    }
    if c.chars().count() > 255 {
        return Err("Arquivo AFD com nome muito extenso".into());
    }
    let p = PathBuf::from(c);
    if !p.is_file() {
        return Err("Arquivo AFD não encontrado".into());
    }
    Ok(p)
}

/// `<nome>-lido<k><.ext>` com o menor k ≥ 1 livre (B3.4).
pub fn nome_lido(p: &Path) -> PathBuf {
    let stem = p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let ext = p.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    (1..)
        .map(|k| p.with_file_name(format!("{stem}-lido{k}{ext}")))
        .find(|n| !n.exists())
        .expect("sempre há um nome livre")
}

/// Copia para `Recebidos/<dd-MM-aaaa HH-mm-ss>.txt` (se já não estiver lá) e renomeia o original.
fn arquivar(p: &Path, pasta_dados: &Path, agora: &str, renomear: bool, copiar: bool) -> R<()> {
    let recebidos = pasta_dados.join("Recebidos");
    let ja_em_recebidos = p
        .parent()
        .and_then(|d| d.canonicalize().ok())
        .zip(recebidos.canonicalize().ok())
        .is_some_and(|(a, b)| a == b);
    if copiar && !ja_em_recebidos {
        std::fs::create_dir_all(&recebidos).map_err(s)?;
        let base = format!("{}-{}-{} {}-{}-{}", &agora[8..10], &agora[5..7], &agora[..4], &agora[11..13], &agora[14..16], &agora[17..19]);
        let destino = (1..)
            .map(|k| recebidos.join(if k == 1 { format!("{base}.txt") } else { format!("{base} ({k}).txt") }))
            .find(|n| !n.exists())
            .expect("sempre há um nome livre");
        std::fs::copy(p, destino).map_err(|e| format!("Não foi possível copiar para Recebidos: {e}"))?;
    }
    if renomear {
        std::fs::rename(p, nome_lido(p)).map_err(|e| format!("Não foi possível renomear o arquivo: {e}"))?;
    }
    Ok(())
}

/// Equipamento cujo nº de fabricação (normalizado) bate com o do cabeçalho.
fn equipamento_por_serial(cn: &Connection, serial: &str) -> R<Option<i64>> {
    let alvo = doc_normalizado(serial);
    if alvo.is_empty() {
        return Ok(None);
    }
    let mut st = cn.prepare("SELECT id, serial_rep FROM equipamentos").map_err(s)?;
    let v = st
        .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, Option<String>>(1)?)))
        .map_err(s)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(s)?;
    Ok(v.into_iter().find(|(_, sr)| doc_normalizado(sr.as_deref().unwrap_or("")) == alvo).map(|(id, _)| id))
}

/// Atualiza `UltimoNSR` em `equipamentos.config` (texto `Chave=Valor`) se o novo for maior.
pub fn atualizar_ultimo_nsr(cn: &Connection, equip: i64, nsr: u64) -> R<()> {
    let cfg: Option<String> = cn
        .query_row("SELECT config FROM equipamentos WHERE id = ?1", [equip], |r| r.get(0))
        .optional()
        .map_err(s)?
        .flatten();
    let cfg = cfg.unwrap_or_default();
    let chave = |l: &str| l.split('=').next().unwrap_or("").trim().eq_ignore_ascii_case("UltimoNSR");
    let atual = cfg.lines().find(|l| chave(l)).and_then(|l| l.split_once('=')).and_then(|(_, v)| v.trim().parse::<u64>().ok());
    if atual.is_some_and(|a| a >= nsr) {
        return Ok(());
    }
    let nova = format!("UltimoNSR={nsr}");
    let texto = if atual.is_some() || cfg.lines().any(chave) {
        cfg.split("\r\n").flat_map(|l| l.split('\n')).map(|l| if chave(l) { nova.as_str() } else { l }).collect::<Vec<_>>().join("\r\n")
    } else if cfg.is_empty() {
        nova
    } else {
        format!("{}\r\n{nova}", cfg.trim_end())
    };
    cn.execute("UPDATE equipamentos SET config = ?1 WHERE id = ?2", params![texto, equip]).map_err(s)?;
    Ok(())
}

pub struct OpcoesAfd {
    pub equipamento_id: Option<i64>,
    pub verificar_crc: bool,
    pub alocar: bool,
    pub nao_renomear: bool,
    pub filtro: FiltroAfd,
}

pub fn importar_afd(cn: &Connection, pasta_dados: &Path, caminho: &str, op: OpcoesAfd) -> R<Resumo> {
    let p = validar_arquivo(caminho)?;
    let nome = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let lido = afd::ler(&ler_texto(&p)?, &nome, op.verificar_crc)?;
    let equip = match op.equipamento_id {
        Some(e) => Some(e),
        None => match &lido.cabecalho {
            Some(c) => equipamento_por_serial(cn, &c.serial_rep)?,
            None => None,
        },
    };
    let regs: Vec<Registro> = lido
        .marcacoes
        .iter()
        .filter(|m| op.filtro.aceita(m))
        .map(|m| Registro {
            nsr: Some(m.nsr),
            data: m.data,
            hora: m.hora.clone(),
            doc: m.doc.clone(),
            tipo_doc: if m.cpf { TipoDoc::Cpf } else { TipoDoc::Pis },
            equipamento_id: equip,
            sentido: None,
        })
        .collect();
    let mut r = pipeline::processar(cn, pasta_dados, regs, op.alocar)?;
    r.invalidas = lido.invalidas.len();
    r.ultimo_nsr = lido.maior_nsr;
    if let (Some(e), Some(n)) = (equip, lido.maior_nsr) {
        atualizar_ultimo_nsr(cn, e, n)?;
    }
    arquivar(&p, pasta_dados, &agora(cn)?, !op.nao_renomear, true)?;
    Ok(r)
}

pub fn previa_afd(caminho: &str) -> R<Value> {
    let p = validar_arquivo(caminho)?;
    let lido = afd::ler(&ler_texto(&p)?, "", false)?;
    let primeiros: Vec<Value> = lido
        .marcacoes
        .iter()
        .take(50)
        .map(|m| json!({"nsr": m.nsr, "data": m.data.format("%Y-%m-%d").to_string(), "hora": m.hora, "pis_cpf": m.doc}))
        .collect();
    Ok(json!({
        "cabecalho": lido.cabecalho.map(|c| serde_json::to_value(c).unwrap_or_default()).unwrap_or_else(|| json!({})),
        "total_registros": lido.marcacoes.len(),
        "primeiros": primeiros,
        "invalidas": lido.invalidas.len(),
        "ultimo_nsr": lido.maior_nsr,
    }))
}

// ---------- arquivo texto com layout ----------

#[derive(Clone, Copy, PartialEq, Debug, Default)]
enum Ordem {
    #[default]
    Dma,
    Mda,
    Amd,
}

/// `DMA`/`MDA`/`AMD` (ou `dd/MM/aaaa`, `aaaa-MM-dd`...) → ordem, pela primeira letra.
fn ordem(formato: &str) -> Ordem {
    match formato.trim().to_uppercase().chars().next() {
        Some('A') | Some('Y') => Ordem::Amd,
        Some('M') => Ordem::Mda,
        _ => Ordem::Dma,
    }
}

/// (início 1-based, tamanho); (0, 0) = campo desligado.
type Pos = (usize, usize);

/// Layout de arquivo texto (B4.1), vindo de `equipamentos_modelos` ou do JSON de `configs.LayoutArquivoTexto`.
#[derive(Debug, Default)]
pub struct LayoutTexto {
    campo: &'static str,
    ordem: Ordem,
    cracha: Pos,
    data: Pos,
    hora: Pos,
    equip: Pos,
    sentido: Pos,
    funcao: Pos,
    nsr: Pos,
    refeicao: Pos,
    palavra_ent: String,
    palavra_sai: String,
    palavra_refeicao: String,
    filtro_ini: Option<NaiveDate>,
    filtro_fim: Option<NaiveDate>,
    filtro_ident: Option<String>,
}

impl LayoutTexto {
    pub fn do_modelo(cn: &Connection, modelo_id: i64) -> R<Self> {
        let f = filtro(&[("id", modelo_id.into())]);
        let m = ponto_core::db::listar(cn, "equipamentos_modelos", &f, None)
            .map_err(s)?
            .into_iter()
            .next()
            .ok_or("Você deve configurar o layout do arquivo primeiramente")?;
        let pos = |c: &str| (int(&m, &format!("rec_{c}_ini")).unwrap_or(0).max(0) as usize, int(&m, &format!("rec_{c}_tam")).unwrap_or(0).max(0) as usize);
        // shortcut: códigos de `tipo_numero` seguem a ordem do combo do layout (INCERTO; tabela vazia na empresa)
        let campo = match int(&m, "tipo_numero").unwrap_or(0) {
            1 => "n_folha",
            2 => "n_pis",
            3 => "n_provisorio",
            _ => "n_identificador",
        };
        Ok(Self {
            campo,
            ordem: ordem(&txt(&m, "formato_data")),
            cracha: pos("cracha"),
            data: pos("data"),
            hora: pos("hora"),
            equip: pos("equip"),
            sentido: pos("sentido"),
            funcao: pos("funcao"),
            nsr: pos("nsr"),
            palavra_sai: txt(&m, "rec_sentido_palavra_sai").trim().to_lowercase(),
            ..Default::default()
        })
    }

    /// JSON da tela "Configuração do Layout" (B4.1). Campos opcionais só valem com `ativo: true`.
    pub fn do_json(v: &Value) -> Self {
        let pos = |k: &str, opcional: bool| -> Pos {
            let c = &v[k];
            if opcional && !c["ativo"].as_bool().unwrap_or(false) {
                return (0, 0);
            }
            (c["ini"].as_u64().unwrap_or(0) as usize, c["tam"].as_u64().unwrap_or(0) as usize)
        };
        let palavra = |k: &str, p: &str| v[k][p].as_str().unwrap_or("").trim().to_lowercase();
        let texto = |p: &str| v["filtro"][p].as_str().map(str::trim).filter(|x| !x.is_empty());
        Self {
            campo: match v["identificador"]["campo"].as_str() {
                Some("n_folha") => "n_folha",
                Some("n_pis") => "n_pis",
                Some("n_provisorio") => "n_provisorio",
                _ => "n_identificador",
            },
            ordem: ordem(v["data"]["formato"].as_str().unwrap_or("")),
            cracha: pos("identificador", false),
            data: pos("data", false),
            hora: pos("hora", false),
            equip: pos("equipamento", true),
            sentido: pos("sentido", true),
            funcao: pos("funcao", true),
            nsr: pos("nsr", true),
            refeicao: pos("refeicao", true),
            palavra_ent: palavra("sentido", "palavra_entrada"),
            palavra_sai: palavra("sentido", "palavra_saida"),
            palavra_refeicao: palavra("refeicao", "palavra"),
            filtro_ini: texto("data_ini").and_then(|d| ler_data(d).ok()),
            filtro_fim: texto("data_fim").and_then(|d| ler_data(d).ok()),
            filtro_ident: texto("identificador").map(str::to_string),
        }
    }
}

/// Data com ou sem separadores, ano com 2 ou 4 dígitos (B4.2).
fn data_texto(v: &str, ordem: Ordem) -> Option<NaiveDate> {
    let partes: Vec<&str> = v.split(|c: char| !c.is_ascii_digit()).filter(|x| !x.is_empty()).collect();
    let (a, b, c): (&str, &str, &str) = match partes.as_slice() {
        [a, b, c] => (a, b, c),
        [x] if x.len() == 8 && ordem == Ordem::Amd => (&x[..4], &x[4..6], &x[6..]),
        [x] if x.len() == 8 => (&x[..2], &x[2..4], &x[4..]),
        [x] if x.len() == 6 => (&x[..2], &x[2..4], &x[4..]),
        _ => return None,
    };
    let (d, m, y) = match ordem {
        Ordem::Dma => (a, b, c),
        Ordem::Mda => (b, a, c),
        Ordem::Amd => (c, b, a),
    };
    let mut ano: i32 = y.parse().ok()?;
    if y.len() <= 2 {
        // shortcut: corte de século em 79 (proposta da spec, INCERTO)
        ano += if ano <= 79 { 2000 } else { 1900 };
    }
    NaiveDate::from_ymd_opt(ano, m.parse().ok()?, d.parse().ok()?)
}

/// `HH:MM`, `HHMM` ou `HH:MM:SS` → `HH:MM`.
fn hora_texto(v: &str) -> Option<String> {
    let dig: String = v.chars().filter(|c| c.is_ascii_digit()).collect();
    let dig = if dig.len() == 3 { format!("0{dig}") } else { dig };
    let h = format!("{}:{}", dig.get(..2)?, dig.get(2..4)?);
    eh_hora(&h).then_some(h)
}

pub struct OpcoesTexto {
    pub equipamento_id: Option<i64>,
    pub alocar: bool,
    pub nao_renomear: bool,
}

pub fn importar_texto(cn: &Connection, pasta_dados: &Path, caminho: &str, layout: &LayoutTexto, op: OpcoesTexto) -> R<Resumo> {
    let LayoutTexto { campo, ordem, cracha, data, hora, equip: equip_pos, sentido: sentido_pos, funcao: funcao_pos, nsr: nsr_pos, .. } = *layout;
    let ativo = |(i, t): Pos| i > 0 && t > 0;
    for (p, nome) in [(cracha, "do nº identificador"), (data, "da data"), (hora, "da hora")] {
        if !ativo(p) {
            return Err(format!("Você deve configurar o posicionamento {nome} corretamente"));
        }
    }
    let p = validar_arquivo(caminho)?;
    let texto = ler_texto(&p)?;
    let equipamentos: Vec<(i64, String)> = {
        let mut st = cn.prepare("SELECT id, codigo FROM equipamentos").map_err(s)?;
        let v = st
            .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, Option<String>>(1)?.unwrap_or_default())))
            .map_err(s)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(s)?;
        v
    };
    let funcs = Funcionarios::carregar(cn)?;
    let mut regs = Vec::new();
    let mut invalidas = 0;
    // B4.2: compara sem zeros à esquerda; n_pis só com dígitos (arquivo e filtro do layout)
    let normalizar = |v: &str| if campo == "n_pis" { doc_normalizado(v) } else { v.trim().trim_start_matches('0').to_string() };
    let filtro_ident = layout.filtro_ident.as_deref().map(normalizar);
    for l in linhas(&texto).into_iter().filter(|l| !l.trim().is_empty()) {
        let campo_txt = |(i, t): (usize, usize)| trecho(l, i, t).trim().to_string();
        let doc = normalizar(&campo_txt(cracha));
        let (Some(d), Some(h)) = (data_texto(&campo_txt(data), ordem), hora_texto(&campo_txt(hora))) else {
            invalidas += 1;
            continue;
        };
        if layout.filtro_ini.is_some_and(|x| d < x)
            || layout.filtro_fim.is_some_and(|x| d > x)
            || filtro_ident.as_ref().is_some_and(|x| *x != doc)
        {
            continue;
        }
        // refeição: marca o dia (B4.2) e não conta como batida
        if ativo(layout.refeicao) && !layout.palavra_refeicao.is_empty() && campo_txt(layout.refeicao).to_lowercase() == layout.palavra_refeicao {
            if let Some(func) = funcs.resolver(TipoDoc::Campo(campo), &doc, d) {
                if !periodo_arquivado(cn, d)? {
                    garantir_linha(cn, func, d, true)?;
                    gravar_batidas(cn, func, d, Linha::from_iter([("reserva_refeicao".to_string(), Value::from(1))]))?;
                }
            }
            continue;
        }
        let equipamento_id = op.equipamento_id.or_else(|| {
            let cod = campo_txt(equip_pos);
            let cod = cod.trim_start_matches('0');
            (ativo(equip_pos) && !cod.is_empty())
                .then(|| equipamentos.iter().find(|(_, c)| c.trim().trim_start_matches('0') == cod).map(|(id, _)| *id))
                .flatten()
        });
        if ativo(funcao_pos) {
            let cod: i64 = campo_txt(funcao_pos).parse().unwrap_or(0);
            let funcao: Option<(i64, bool)> = cn
                .query_row("SELECT id, marcar_ponto FROM equipamentos_funcoes WHERE codigo = ?1", [cod], |r| Ok((r.get(0)?, r.get(1)?)))
                .optional()
                .map_err(s)?;
            if let Some((funcao_id, false)) = funcao.filter(|_| cod != 0) {
                cn.execute(
                    "INSERT INTO registros_funcoes (funcionario_id, funcao_id, data, hora, equipamento_id) VALUES (?1, ?2, ?3, ?4, ?5)",
                    params![funcs.resolver(TipoDoc::Campo(campo), &doc, d), funcao_id, data_db(d), h, equipamento_id],
                )
                .map_err(s)?;
                continue;
            }
        }
        let palavra = campo_txt(sentido_pos).to_lowercase();
        let sentido = match ativo(sentido_pos) && !palavra.is_empty() {
            true if palavra == layout.palavra_sai => Some('S'),
            true if palavra == layout.palavra_ent => Some('E'),
            _ => None,
        };
        let nsr = campo_txt(nsr_pos).parse::<u64>().ok().filter(|_| ativo(nsr_pos));
        regs.push(Registro { nsr, data: d, hora: h, doc, tipo_doc: TipoDoc::Campo(campo), equipamento_id, sentido });
    }
    let mut r = pipeline::processar(cn, pasta_dados, regs, op.alocar)?;
    r.invalidas = invalidas;
    arquivar(&p, pasta_dados, &agora(cn)?, !op.nao_renomear, false)?;
    Ok(r)
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::afd::testes::linha_crc;
    use crate::pipeline::testes::{banco, d, pasta};

    fn opcoes() -> OpcoesAfd {
        OpcoesAfd { equipamento_id: None, verificar_crc: true, alocar: false, nao_renomear: false, filtro: FiltroAfd::default() }
    }

    #[test]
    fn importa_afd_copia_e_renomeia() {
        let cn = banco();
        let dir = pasta();
        let arq = dir.join("coleta.txt");
        let conteudo = [
            linha_crc(46860, "05112026", "0800", "012345678900"),
            linha_crc(46861, "05112026", "1200", "012345678900"),
            linha_crc(46862, "05112026", "0800", "019876543210"),
        ]
        .join("\r\n");
        std::fs::write(&arq, &conteudo).unwrap();
        let op = OpcoesAfd { equipamento_id: Some(2), ..opcoes() };
        let r = importar_afd(&cn, &dir, arq.to_str().unwrap(), op).unwrap();
        assert_eq!((r.lidos, r.importados, r.rejeitados, r.nao_encontrados, r.ultimo_nsr), (3, 2, 1, 1, Some(46862)));
        assert!(!arq.exists());
        assert!(dir.join("coleta-lido1.txt").exists());
        let recebidos: Vec<_> = std::fs::read_dir(dir.join("Recebidos")).unwrap().collect();
        assert_eq!(recebidos.len(), 1);
        let cfg: String = cn.query_row("SELECT config FROM equipamentos WHERE id = 2", [], |r| r.get(0)).unwrap();
        assert_eq!(cfg, "UltimoNSR=46862");

        // de novo, a partir da cópia em Recebidos: tudo já importado, sem nova cópia
        let copia = recebidos[0].as_ref().unwrap().path();
        let op = OpcoesAfd { equipamento_id: Some(2), ..opcoes() };
        let r = importar_afd(&cn, &dir, copia.to_str().unwrap(), op).unwrap();
        assert_eq!((r.duplicados, r.importados), (3, 0));
        assert_eq!(std::fs::read_dir(dir.join("Recebidos")).unwrap().count(), 1);
    }

    #[test]
    fn crc_invalido_nao_grava_nada() {
        let cn = banco();
        let dir = pasta();
        let arq = dir.join("ruim.txt");
        let mut l2 = linha_crc(2, "05112026", "1200", "012345678900");
        l2.replace_range(34.., "0000");
        std::fs::write(&arq, format!("{}\n{l2}\n", linha_crc(1, "05112026", "0800", "012345678900"))).unwrap();
        let e = importar_afd(&cn, &dir, arq.to_str().unwrap(), opcoes()).unwrap_err();
        assert_eq!(e, "CRC-16 inválido. Linha 2 do arquivo ruim.txt.");
        let n: i64 = cn.query_row("SELECT count(*) FROM fonte_dados", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 0);
        assert!(arq.exists());
    }

    #[test]
    fn equipamento_pelo_cabecalho_e_filtro() {
        let cn = banco();
        let dir = pasta();
        let cab = format!("0000000001111222333000181000000000000{:<150}00000000000012345011120263011202630112026{}", "EMPRESA EXEMPLO LTDA", "1015");
        assert_eq!(cab.len(), 232);
        let arq = dir.join("afd.txt");
        std::fs::write(&arq, format!("{cab}\r\n0000000023051120260800012345678900\r\n0000000033061120260800012345678900\r\n")).unwrap();
        let op = OpcoesAfd { filtro: FiltroAfd { data_fim: Some("2026-11-05".into()), ..Default::default() }, nao_renomear: true, ..opcoes() };
        let r = importar_afd(&cn, &dir, arq.to_str().unwrap(), op).unwrap();
        assert_eq!((r.lidos, r.importados), (1, 1));
        let (nsr, eq): (String, i64) = cn.query_row("SELECT nsr, equipamento_id FROM fonte_dados", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert_eq!((nsr.as_str(), eq), ("2", 2));
        assert!(arq.exists());
        let pv = previa_afd(arq.to_str().unwrap()).unwrap();
        assert_eq!(pv["total_registros"], 2);
        assert_eq!(pv["cabecalho"]["razao_social"], "EMPRESA EXEMPLO LTDA");
        assert_eq!(pv["primeiros"][0]["pis_cpf"], "12345678900");
    }

    #[test]
    fn validacoes_de_arquivo() {
        let cn = banco();
        assert_eq!(importar_afd(&cn, &pasta(), " ", opcoes()).unwrap_err(), "Selecione o arquivo AFD");
        assert_eq!(importar_afd(&cn, &pasta(), "C:/nao/existe.txt", opcoes()).unwrap_err(), "Arquivo AFD não encontrado");
    }

    #[test]
    fn datas_e_horas_de_texto() {
        assert_eq!(data_texto("05/11/2026", Ordem::Dma), Some(d(2026, 11, 5)));
        assert_eq!(data_texto("11-05-26", Ordem::Mda), Some(d(2026, 11, 5)));
        assert_eq!(data_texto("20261105", Ordem::Amd), Some(d(2026, 11, 5)));
        assert_eq!(data_texto("051126", Ordem::Dma), Some(d(2026, 11, 5)));
        assert_eq!(data_texto("31/02/2026", Ordem::Dma), None);
        assert_eq!(hora_texto("14:30:59").as_deref(), Some("14:30"));
        assert_eq!(hora_texto("930").as_deref(), Some("09:30"));
        assert_eq!(hora_texto("25:00"), None);
    }

    #[test]
    fn importa_texto_com_layout() {
        let cn = banco();
        cn.execute("UPDATE funcionarios SET n_identificador = '123'", []).unwrap();
        cn.execute(
            "INSERT INTO equipamentos_modelos (id, rec_cracha_ini, rec_cracha_tam, rec_data_ini, rec_data_tam, rec_hora_ini, rec_hora_tam,
               rec_equip_ini, rec_equip_tam, formato_data, tipo_numero) VALUES (1, 1, 8, 10, 10, 21, 5, 27, 2, 'DMA', 0)",
            [],
        )
        .unwrap();
        let dir = pasta();
        let arq = dir.join("batidas.txt");
        std::fs::write(&arq, "00000123 05/11/2026 08:00 01\n00000123 05/11/2026 12:00 01\nxxxxxxxx 99/99/9999 08:00 01\n").unwrap();
        let op = OpcoesTexto { equipamento_id: None, alocar: false, nao_renomear: false };
        let layout = LayoutTexto::do_modelo(&cn, 1).unwrap();
        let r = importar_texto(&cn, &dir, arq.to_str().unwrap(), &layout, op).unwrap();
        assert_eq!((r.lidos, r.importados, r.invalidas), (2, 2, 1));
        let eq: i64 = cn.query_row("SELECT equipamento_id FROM fonte_dados LIMIT 1", [], |r| r.get(0)).unwrap();
        assert_eq!(eq, 2);
        assert!(dir.join("batidas-lido1.txt").exists());
        assert!(!dir.join("Recebidos").exists());
        assert!(LayoutTexto::do_modelo(&cn, 9).is_err());
    }

    #[test]
    fn importa_texto_com_layout_json_da_tela() {
        let cn = banco();
        cn.execute("UPDATE funcionarios SET n_folha = '42'", []).unwrap();
        // mesmo formato que a tela "Configuração do Layout" grava (campos opcionais com `ativo`)
        let layout = LayoutTexto::do_json(&json!({
            "identificador": {"campo": "n_folha", "ini": 1, "tam": 8},
            "data": {"ini": 10, "tam": 8, "formato": "AMD"},
            "hora": {"ini": 19, "tam": 4},
            "equipamento": {"ativo": false, "ini": 24, "tam": 2},
            "sentido": {"ativo": true, "ini": 27, "tam": 3, "palavra_entrada": "ENT", "palavra_saida": "SAI"},
            "refeicao": {"ativo": true, "ini": 27, "tam": 3, "palavra": "ref"},
            "liberado": {"ativo": false, "ini": 0, "tam": 0, "palavra": ""},
            "funcao": {"ativo": false, "ini": 0, "tam": 0},
            "nsr": {"ativo": false, "ini": 0, "tam": 0},
            "filtro": {"data_ini": "2026-11-05", "data_fim": null, "identificador": "042"}
        }));
        assert_eq!((layout.equip, layout.sentido), ((0, 0), (27, 3)));
        let dir = pasta();
        let arq = dir.join("ponto.txt");
        let linhas = [
            "00000042 20261104 0800 99 ENT", // fora do período do filtro
            "00000042 20261105 0805 99 ent",
            "00000042 20261105 1200 99 REF", // refeição: marca o dia, não é batida
            "00000077 20261105 0800 99 ENT", // outro identificador: filtrado
            "00000042 20261105 1730 99 sai",
        ];
        std::fs::write(&arq, linhas.join("\r\n")).unwrap();
        let op = OpcoesTexto { equipamento_id: Some(2), alocar: true, nao_renomear: true };
        let r = importar_texto(&cn, &dir, arq.to_str().unwrap(), &layout, op).unwrap();
        assert_eq!((r.lidos, r.importados, r.rejeitados), (2, 2, 0));
        let l = linha_batidas(&cn, 501, d(2026, 11, 5)).unwrap().unwrap();
        assert_eq!((txt(&l, "entrada1"), txt(&l, "saida2"), flag(&l, "reserva_refeicao")), ("08:05".into(), "17:30".into(), true));
        assert_eq!(int(&l, "equip_saida2"), Some(2));
        assert!(arq.exists());
        // sem as posições obrigatórias
        let ruim = LayoutTexto::do_json(&json!({"identificador": {"ini": 1, "tam": 8}, "data": {"ini": 0, "tam": 0}}));
        assert_eq!(
            importar_texto(&cn, &dir, arq.to_str().unwrap(), &ruim, OpcoesTexto { equipamento_id: None, alocar: false, nao_renomear: true }).unwrap_err(),
            "Você deve configurar o posicionamento da data corretamente"
        );
    }

    #[test]
    fn filtro_do_layout_por_pis_ignora_pontuacao() {
        let cn = banco();
        let layout = LayoutTexto::do_json(&json!({
            "identificador": {"campo": "n_pis", "ini": 1, "tam": 14},
            "data": {"ini": 16, "tam": 10, "formato": "DMA"},
            "hora": {"ini": 27, "tam": 5},
            "filtro": {"identificador": "123.45678.90-0"}
        }));
        let dir = pasta();
        let arq = dir.join("pis.txt");
        std::fs::write(&arq, "123.45678.90-0 05/11/2026 08:00\n198.76543.21-0 05/11/2026 08:00\n").unwrap();
        let op = OpcoesTexto { equipamento_id: Some(2), alocar: false, nao_renomear: true };
        let r = importar_texto(&cn, &dir, arq.to_str().unwrap(), &layout, op).unwrap();
        assert_eq!((r.lidos, r.importados, r.nao_encontrados), (1, 1, 0));
    }

    /// Conferência manual com dados reais (cópia descartável): PONTO_AFD_DB=<cópia do banco>
    /// PONTO_AFD_ARQ=<arquivo de Recebidos já importado> cargo test -p ponto-afd -- --ignored
    #[test]
    #[ignore]
    fn reimportar_arquivo_real_nao_duplica() {
        let (Ok(db), Ok(arq)) = (std::env::var("PONTO_AFD_DB"), std::env::var("PONTO_AFD_ARQ")) else { return };
        let cn = Connection::open(db).unwrap();
        let op = OpcoesAfd { equipamento_id: Some(2), nao_renomear: true, ..opcoes() };
        let r = importar_afd(&cn, &pasta(), &arq, op).unwrap();
        println!("{r:?}");
        // o sistema antigo não guardava o NSR dos "Número não encontrado": esses voltam como rejeitados
        assert_eq!(r.importados, 0);
        assert_eq!(r.duplicados + r.nao_encontrados, r.lidos);
    }

    #[test]
    fn ultimo_nsr_preserva_outras_chaves() {
        let cn = banco();
        cn.execute("UPDATE equipamentos SET config = 'PortaTCP=3000\r\nUltimoNSR=10\r\nModelo=Hexa' WHERE id = 2", []).unwrap();
        atualizar_ultimo_nsr(&cn, 2, 5).unwrap();
        atualizar_ultimo_nsr(&cn, 2, 20).unwrap();
        let cfg: String = cn.query_row("SELECT config FROM equipamentos WHERE id = 2", [], |r| r.get(0)).unwrap();
        assert_eq!(cfg, "PortaTCP=3000\r\nUltimoNSR=20\r\nModelo=Hexa");
    }
}
