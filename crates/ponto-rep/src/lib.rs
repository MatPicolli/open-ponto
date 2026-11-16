//! Módulo rep do Ponto Livre: comunicação TCP com relógios REP da família Prisma/Hexa
//! (spec 04, parte A). Só coleta e envia; a importação das batidas é do módulo `afd`.
//!
//! Ações de `despachar`:
//! - `status` {equipamento_id} → {conectado, modelo, serie, data_hora, registros, colaboradores, mensagem}
//! - `receber` {equipamento_id, desde_nsr?} → {registros, ultimo_nsr, arquivo, mensagem, erro}
//! - `enviar_funcionarios` {equipamento_id, funcionario_ids?, excluir?, documentos?} →
//!   {enviados, erros: [texto], rejeitados: [{funcionario_id, n_identificador, nome, documento, motivo}], mensagem, erro}
//!   (`documentos` = exclusões pendentes sem funcionário, B8.2; sempre enviadas como E)
//! - `lista_envio` {equipamento_id} → [{funcionario_id, n_identificador, nome, documento, status: I|A|E|""}] (B8.2)
//! - `enviar_empresa` {equipamento_id} → {ok, mensagem}
//! - `ajustar_data_hora` {equipamento_id, data_hora?} → {ok, mensagem}
//! - `status_bobina` {equipamento_id} → {texto}

mod cliente;
mod cripto;
mod doc;
mod equipamento;
mod quadro;
/// Relógio simulado (servidor TCP local) usado nos testes e pelo exemplo
/// `cargo run -p ponto-rep --example simulador`, para desenvolver sem um equipamento real.
#[cfg(any(test, feature = "simulador"))]
#[doc(hidden)]
pub mod simulador;

use cliente::{fim_coleta, tentavel, Cliente, Erro, Modelo, Tempos};
use equipamento::{agora, cfg_ler, cfg_sim, salvar_config, Equip};
use ponto_core::modulo::{arg, arg_opc, Contexto};
use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

/// Porta de entrada do módulo (ver `ponto_core::modulo`).
pub fn despachar(ctx: &Contexto, acao: &str, args: Value) -> Result<Value, String> {
    despachar_com(ctx, acao, args, &Tempos::default())
}

pub(crate) fn despachar_com(ctx: &Contexto, acao: &str, args: Value, tempos: &Tempos) -> Result<Value, String> {
    let eq = Equip::carregar(ctx.db, arg(&args, "equipamento_id")?)?;
    match acao {
        "status" => status(ctx, &eq, tempos),
        "receber" => receber(ctx, &eq, arg_opc(&args, "desde_nsr")?, tempos),
        "enviar_funcionarios" => enviar_funcionarios(
            ctx,
            &eq,
            &arg_opc::<Vec<i64>>(&args, "funcionario_ids")?.unwrap_or_default(),
            &arg_opc::<Vec<String>>(&args, "documentos")?.unwrap_or_default(),
            arg_opc(&args, "excluir")?.unwrap_or(false),
            tempos,
        ),
        "lista_envio" => lista_envio(ctx, &eq),
        "enviar_empresa" => enviar_empresa(ctx, &eq, tempos),
        "ajustar_data_hora" => ajustar_data_hora(ctx, &eq, arg_opc(&args, "data_hora")?, tempos),
        "status_bobina" => status_bobina(ctx, &eq, tempos),
        _ => Err(format!("rep: ação desconhecida: {acao}")),
    }
}

fn conectar(ctx: &Contexto, eq: &Equip, tempos: &Tempos) -> Result<Cliente, String> {
    // Um arquivo de log por equipamento e dia em <dados>/LogComunicacao, para diagnóstico.
    let hoje: String = ctx.db.query_row("SELECT date('now', 'localtime')", [], |r| r.get(0)).unwrap_or_default();
    let log = ctx.pasta_dados.join("LogComunicacao").join(format!("equip{}-{hoje}.txt", eq.id));
    let mut c = Cliente::new(eq.conexao()?, tempos.clone()).com_log(&log);
    c.conectar().map_err(|e| format!("{e}\n\nDetalhes da comunicação gravados em:\n{}", log.display()))?;
    Ok(c)
}

// ------------------------------------------------------------------ status (A10.8)

fn status(ctx: &Contexto, eq: &Equip, tempos: &Tempos) -> Result<Value, String> {
    let cfg = eq.conexao()?;
    let mut c = match conectar(ctx, eq, tempos) {
        Ok(c) => c,
        Err(m) => return Ok(json!({"conectado": false, "modelo": cfg.modelo.nome(), "mensagem": m})),
    };
    // RH: "dd/MM/yy HH:mm:ss]..." → ISO
    let data_hora = c.executar("RH", "").ok().and_then(|d| {
        let dh = d.split(']').next()?.to_string();
        chrono::NaiveDateTime::parse_from_str(&dh, "%d/%m/%y %H:%M:%S").ok().map(|x| x.format("%Y-%m-%dT%H:%M:%S").to_string())
    });
    let serie = c.executar("RC", "NR_REP").ok().and_then(|d| {
        d.split(']').find_map(|p| p.split_once('[').filter(|(k, _)| *k == "NR_REP").map(|(_, v)| v.trim().to_string()))
    });
    let registros = c.rq("R").ok().and_then(|v| v.trim().parse::<i64>().ok());
    let colaboradores = c.rq("U").ok().and_then(|v| v.trim().parse::<i64>().ok());
    c.desconectar();
    if let Some(s) = serie.as_deref().filter(|s| !s.is_empty()) {
        if eq.serial_rep.trim().is_empty() {
            ctx.db.execute("UPDATE equipamentos SET serial_rep = ?1 WHERE id = ?2", params![s, eq.id]).map_err(|e| e.to_string())?;
        }
    }
    Ok(json!({
        "conectado": true, "modelo": cfg.modelo.nome(), "serie": serie, "data_hora": data_hora,
        "registros": registros, "colaboradores": colaboradores, "mensagem": "Comunicação estabelecida com êxito",
    }))
}

// ------------------------------------------------------------------ receber (A10.2)

/// Linhas tipo 3 de uma resposta RR (A8.4): tira o prefixo `<x>]`, separa por CR, ignora eventos.
fn linhas_rr(dados: &str) -> Vec<String> {
    let texto = dados.split_once(']').map(|x| x.1).unwrap_or("");
    texto
        .split('\r')
        .map(|l| l.replace('\n', " ").trim().to_string())
        .filter(|l| l.len() > 10 && l.as_bytes()[9] == b'3' && !l.contains("EV"))
        .collect()
}

fn nsr(linha: &str) -> u64 {
    linha.get(..9).and_then(|s| s.parse().ok()).unwrap_or(0)
}

/// Um pacote RR com as rodadas extras de A9.2 e a revalidação de CRC (A8.4).
/// `Ok(None)` = fim normal da coleta.
fn coletar_pacote(c: &mut Cliente, pedido: &str, pausa_ms: u64) -> Result<Option<Vec<String>>, Erro> {
    let modelo = c.cfg.modelo;
    let mut repeticoes_crc = 0;
    let mut rodada = 0;
    loop {
        if pausa_ms > 0 {
            std::thread::sleep(std::time::Duration::from_millis(pausa_ms));
        }
        let dados = match c.executar("RR", pedido) {
            Ok(d) => d,
            Err(Erro::Rep(x)) if fim_coleta(x, modelo) => return Ok(None),
            Err(e) if tentavel(&e, "RR", modelo) && rodada < 5 => {
                rodada += 1;
                c.desconectar();
                std::thread::sleep(c.tempos.espera_tentativa);
                let _ = c.conectar(); // se falhar, o próximo executar tenta de novo
                continue;
            }
            Err(e) => return Err(e),
        };
        let linhas = linhas_rr(&dados);
        let valida = |l: &String| if modelo == Modelo::Hexa || l.len() == 38 { doc::crc_linha_ok(l) } else { l.len() == 34 };
        // shortcut: com pacote > 1 um CRC ruim descarta o pacote todo (no Hexa o pacote é 1 linha)
        if linhas.iter().all(valida) {
            return Ok(Some(linhas));
        }
        repeticoes_crc += 1;
        if repeticoes_crc > 3 {
            return Err(Erro::Crc);
        }
    }
}

fn receber(ctx: &Contexto, eq: &Equip, desde_nsr: Option<u64>, tempos: &Tempos) -> Result<Value, String> {
    let inicio = agora(ctx.db)?;
    let ultimo_cfg = eq.ultimo_nsr(ctx.db)?;
    let mut ultimo = match desde_nsr {
        Some(n) => n.saturating_sub(1),
        None => ultimo_cfg,
    };
    (ctx.progresso)(json!({"texto": format!("Conectando ao equipamento {}...", eq.codigo), "atual": 0}));
    let mut c = conectar(ctx, eq, tempos)?;
    let modelo = c.cfg.modelo;
    let total = if modelo == Modelo::Hexa {
        Some(c.rq("R").map_err(|e| e.to_string())?.trim().parse::<u64>().map_err(|_| Erro::Insuficiente.to_string())?)
    } else {
        None
    };
    let tam = modelo.pacote_coleta() as u64;
    let pausa = cfg_ler(&eq.config, "PausaRRms").and_then(|v| v.trim().parse().ok()).unwrap_or(0);
    let mut acumulado: Vec<String> = Vec::new();
    let mut repeticoes = 0;
    let mut erro = None;
    loop {
        if total.is_some_and(|t| ultimo + 1 > t) {
            break;
        }
        (ctx.progresso)(json!({
            "texto": format!("Recebendo NSR {}, {} registro(s)...", ultimo + 1, acumulado.len()),
            "atual": acumulado.len(),
            "nsr": ultimo + 1,
            "ultimo_nsr_relogio": total,
        }));
        if ctx.foi_cancelado() {
            // Nada é gravado: o UltimoNSR não avança, então a próxima coleta pega tudo de novo.
            c.desconectar();
            return Err("Processo cancelado".into());
        }
        match coletar_pacote(&mut c, &format!("N]{tam}]{}", ultimo + 1), pausa) {
            Ok(None) => break,
            Ok(Some(linhas)) if linhas.is_empty() => ultimo += tam, // só registros de outros tipos
            Ok(Some(linhas)) => {
                let maior = linhas.iter().map(|l| nsr(l)).max().unwrap_or(0);
                if acumulado.last().is_some_and(|l| maior <= nsr(l)) {
                    repeticoes += 1; // resposta repetida: pedir de novo, aceitar após 5
                    if repeticoes < 5 {
                        continue;
                    }
                    registrar_coleta(
                        ctx.pasta_dados,
                        &format!(
                            "{inicio} Erro na coleta do equipamento [{}] Pode haver incoerência em marcações a partir do NSR [{}]",
                            eq.codigo,
                            ultimo + 1
                        ),
                    );
                }
                repeticoes = 0;
                acumulado.extend(linhas);
                ultimo += tam;
            }
            Err(e) => {
                erro = Some(e.to_string());
                break;
            }
        }
    }
    c.desconectar();
    let mut arquivo = None;
    let mut ultimo_nsr = ultimo_cfg;
    if let Some(ult) = acumulado.last() {
        arquivo = Some(gravar_recebidos(ctx.pasta_dados, &inicio, &acumulado)?);
        ultimo_nsr = ultimo_cfg.max(nsr(ult));
        salvar_config(ctx.db, eq.id, "UltimoNSR", &ultimo_nsr.to_string())?;
    }
    Ok(json!({
        "registros": acumulado.len(),
        "ultimo_nsr": ultimo_nsr,
        "arquivo": arquivo.map(|p| p.to_string_lossy().to_string()),
        "mensagem": erro.clone().unwrap_or_else(|| "Coleta concluída com êxito".into()),
        "erro": erro,
    }))
}

/// `<dados>/Recebidos/dd-MM-aaaa HH-mm-ss.txt` (com ` (2)`... se já existir), CRLF.
fn gravar_recebidos(pasta: &Path, inicio: &str, linhas: &[String]) -> Result<PathBuf, String> {
    let dir = pasta.join("Recebidos");
    std::fs::create_dir_all(&dir).map_err(|e| format!("Não foi possível criar {}: {e}", dir.display()))?;
    let (d, h) = inicio.split_once('T').unwrap_or((inicio, "00:00:00"));
    let base = format!("{}-{}-{} {}", &d[8..10], &d[5..7], &d[..4], h.replace(':', "-"));
    let mut caminho = dir.join(format!("{base}.txt"));
    let mut n = 2;
    while caminho.exists() {
        caminho = dir.join(format!("{base} ({n}).txt"));
        n += 1;
    }
    let texto: String = linhas.iter().map(|l| format!("{l}\r\n")).collect();
    std::fs::write(&caminho, texto.as_bytes()).map_err(|e| format!("Não foi possível gravar {}: {e}", caminho.display()))?;
    Ok(caminho)
}

fn registrar_coleta(pasta: &Path, linha: &str) {
    use std::io::Write;
    let dir = pasta.join("logs");
    let _ = std::fs::create_dir_all(&dir);
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("coleta.log")) {
        let _ = writeln!(f, "{linha}");
    }
}

// ------------------------------------------------------------------ enviar funcionários (A10.5, A8.6, B8.3)

struct Usuario {
    funcionario_id: Option<i64>,
    op: char,
    doc: String,
    chave: String,
    nome: String,
    ident: String,
    item: String,
}

fn rejeicao(id: Option<i64>, ident: &str, nome: &str, doc: &str, motivo: &str) -> Value {
    json!({"funcionario_id": id, "n_identificador": ident, "nome": nome, "documento": doc, "motivo": motivo})
}

/// Documento enviado ao relógio: CPF com 11 ou PIS com 12 dígitos (ignora o prefixo `d` dos demitidos).
fn doc_envio(bruto: &str, portaria671: bool) -> String {
    if portaria671 { format!("{:0>11}", doc::digitos(bruto)) } else { format!("{:0>12}", doc::digitos(bruto)) }
}

/// Chave de `ultimo_envio_rep.funcionario_pis`: só dígitos, sem zeros à esquerda (B8.1).
fn chave_envio(bruto: &str) -> String {
    doc::digitos(bruto).trim_start_matches('0').to_string()
}

/// B8.2: não invisível e sem demissão (vazia conta como nula) ou demissão hoje ou depois.
fn ativo(invisivel: i64, demissao: Option<&str>, hoje: &str) -> bool {
    invisivel == 0 && demissao.map(str::trim).filter(|d| !d.is_empty()).is_none_or(|d| d.get(..10).unwrap_or(d) >= hoje)
}

/// (id, chave do documento) dos funcionários ativos. Demitidos ganham o prefixo `d` no PIS para liberar o
/// número a um novo cadastro (spec 03), então um desligado pode ter a mesma chave de um ativo: excluir esse
/// documento do relógio apagaria o ativo.
/// shortcut: considera ativos de qualquer empresa; restringir às empresas do equipamento se aparecer caso real.
fn ativos_por_doc(db: &rusqlite::Connection, p671: bool, hoje: &str) -> Result<Vec<(i64, String)>, String> {
    let col = if p671 { "cpf" } else { "n_pis" };
    let mut st = db.prepare(&format!("SELECT id, COALESCE({col},''), demissao, invisivel FROM funcionarios")).map_err(|e| e.to_string())?;
    let linhas = st
        .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, Option<String>>(2)?, r.get::<_, i64>(3)?)))
        .and_then(|x| x.collect::<Result<Vec<_>, _>>())
        .map_err(|e| e.to_string())?;
    Ok(linhas.into_iter().filter(|(_, d, dem, inv)| !d.is_empty() && ativo(*inv, dem.as_deref(), hoje)).map(|(id, d, ..)| (id, chave_envio(&d))).collect())
}

/// Origem de um usuário a enviar: funcionário cadastrado ou exclusão pendente sem funcionário.
struct Fonte {
    id: Option<i64>,
    nome: String,
    doc: String,
    ident: String,
    provisorio: String,
    nao_digital: i64,
    excluir: bool,
}

fn enviar_funcionarios(ctx: &Contexto, eq: &Equip, ids: &[i64], documentos: &[String], excluir: bool, tempos: &Tempos) -> Result<Value, String> {
    let cfg = eq.conexao()?;
    let tipo_doc = if cfg.portaria671 { "CPF" } else { "PIS" };
    let mut rejeitados = Vec::new();
    let mut fontes = Vec::new();
    for &id in ids {
        let f = ctx
            .db
            .query_row(
                "SELECT COALESCE(nome,''), COALESCE(n_pis,''), COALESCE(cpf,''), COALESCE(n_identificador,''),
                        COALESCE(n_provisorio,''), nao_digital FROM funcionarios WHERE id = ?1",
                [id],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?, r.get::<_, String>(4)?, r.get::<_, i64>(5)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        let Some((nome, pis, cpf, ident, provisorio, nao_digital)) = f else {
            rejeitados.push(rejeicao(Some(id), "", "", "", "Funcionário não encontrado"));
            continue;
        };
        let doc = if cfg.portaria671 { cpf } else { pis };
        fontes.push(Fonte { id: Some(id), nome, doc, ident: ident.trim().to_string(), provisorio, nao_digital, excluir });
    }
    for d in documentos {
        // identificador gravado na exclusão pendente; nome pelo funcionário que o usa, se houver
        let ident: String = ctx
            .db
            .query_row(
                "SELECT COALESCE(n_identificador,'') FROM ultimo_envio_rep WHERE funcionario_pis = ?1 AND equipamento_id = ?2",
                params![chave_envio(d), eq.id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?
            .unwrap_or_default();
        let nome: String = ctx
            .db
            .query_row("SELECT COALESCE(nome,'') FROM funcionarios WHERE TRIM(n_identificador) = ?1 AND ?1 <> '' LIMIT 1", [ident.trim()], |r| r.get(0))
            .optional()
            .map_err(|e| e.to_string())?
            .unwrap_or_default();
        fontes.push(Fonte { id: None, nome, doc: d.clone(), ident: ident.trim().to_string(), provisorio: String::new(), nao_digital: 0, excluir: true });
    }

    let ativos = if fontes.iter().any(|f| f.excluir) { ativos_por_doc(ctx.db, cfg.portaria671, &agora(ctx.db)?[..10])? } else { Vec::new() };
    let mut usuarios = Vec::new();
    for Fonte { id, nome, doc: bruto, ident, provisorio, nao_digital, excluir } in fontes {
        let doc = doc_envio(&bruto, cfg.portaria671);
        let valido = if cfg.portaria671 { doc::cpf_valido(&bruto) } else { doc::pis_valido(&bruto) };
        if !valido {
            rejeitados.push(rejeicao(id, &ident, &nome, &doc, &format!("{tipo_doc} inválido")));
            continue;
        }
        let chave = chave_envio(&doc);
        if excluir && ativos.iter().any(|(f, c)| *c == chave && Some(*f) != id) {
            rejeitados.push(rejeicao(id, &ident, &nome, &doc, &format!("{tipo_doc} em uso por funcionário ativo")));
            continue;
        }
        let op = if excluir {
            'E'
        } else {
            let enviado: Option<i64> = ctx
                .db
                .query_row(
                    "SELECT exclusao FROM ultimo_envio_rep WHERE funcionario_pis = ?1 AND equipamento_id = ?2",
                    params![chave, eq.id],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?;
            if enviado == Some(0) { 'A' } else { 'I' }
        };
        let item = if op == 'E' {
            format!("E[{doc}[0[0[1[{}", "9".repeat(20))
        } else {
            if ident.is_empty() {
                rejeitados.push(rejeicao(id, &ident, &nome, &doc, "N.Identificador vazio"));
                continue;
            }
            let sem_zeros = |s: &str| match s.trim_start_matches('0') {
                "" => "0".to_string(),
                x => x.to_string(),
            };
            let refs = match provisorio.trim() {
                "" => format!("1[{}", sem_zeros(&ident)),
                p => format!("2[{}}}{}", sem_zeros(&ident), sem_zeros(p)),
            };
            let bio = if nao_digital == 0 { 1 } else { 0 };
            format!("{op}[{doc}[{}[{bio}[{refs}", doc::normalizar(&nome, 52))
        };
        usuarios.push(Usuario { funcionario_id: id, op, doc, chave, nome, ident, item });
    }

    let mut enviados = 0;
    let mut erro = None;
    if !usuarios.is_empty() {
        let mut c = conectar(ctx, eq, tempos)?;
        let agora = agora(ctx.db)?;
        let blocos: Vec<&[Usuario]> = usuarios.chunks(cfg.modelo.pacote_envio()).collect();
        let n_total = usuarios.len();
        'blocos: for (b, bloco) in blocos.iter().enumerate() {
            let feitos: usize = blocos[..b].iter().map(|x| x.len()).sum();
            (ctx.progresso)(json!({"texto": format!("Enviando {} de {}", feitos + bloco.len(), n_total), "atual": feitos, "total": n_total}));
            if ctx.foi_cancelado() {
                // Os blocos já confirmados ficam gravados em ultimo_envio_rep; o resto volta como rejeitado.
                for u in blocos[b..].iter().flat_map(|x| x.iter()) {
                    rejeitados.push(rejeicao(u.funcionario_id, &u.ident, &u.nome, &u.doc, "Processo cancelado"));
                }
                erro = Some("Processo cancelado".to_string());
                break 'blocos;
            }
            let mut pendentes: Vec<&Usuario> = bloco.iter().collect();
            for tentativa in 0..2 {
                let codigos = match enviar_eu(&mut c, &pendentes) {
                    Ok(v) => v,
                    Err(e) => {
                        // a comunicação caiu: quem não foi confirmado volta como rejeitado
                        let m = e.to_string();
                        for u in pendentes.iter().copied().chain(blocos[b + 1..].iter().flat_map(|x| x.iter())) {
                            rejeitados.push(rejeicao(u.funcionario_id, &u.ident, &u.nome, &u.doc, &m));
                        }
                        erro = Some(m);
                        break 'blocos;
                    }
                };
                let mut repetir = Vec::new();
                for (i, u) in pendentes.iter().enumerate() {
                    match codigos.get(i).copied() {
                        Some(0) => {
                            gravar_envio(ctx, eq.id, u, &agora)?;
                            enviados += 1;
                        }
                        Some(41) if tentativa == 0 => repetir.push(*u),
                        Some(x) => rejeitados.push(rejeicao(u.funcionario_id, &u.ident, &u.nome, &u.doc, &doc::mensagem_codigo(x, tipo_doc))),
                        None => rejeitados.push(rejeicao(u.funcionario_id, &u.ident, &u.nome, &u.doc, "Sem resposta do equipamento")),
                    }
                }
                if repetir.is_empty() {
                    break;
                }
                pendentes = repetir;
            }
        }
        c.desconectar();
    }
    let mensagem = erro.clone().unwrap_or_else(|| "Funcionários enviados com êxito".into());
    let erros: Vec<&String> = erro.iter().collect();
    Ok(json!({"enviados": enviados, "erros": erros, "rejeitados": rejeitados, "mensagem": mensagem, "erro": erro}))
}

// ------------------------------------------------------------------ lista de envio (B8.2)

/// Situação de um funcionário candidato. `envio` = (data_envio, exclusao) da linha de `ultimo_envio_rep`.
/// None = fora da lista (desligado sem nada a excluir); "" = já enviado e sem alteração.
fn situacao(ativo: bool, alteracao: Option<&str>, envio: Option<(Option<&str>, bool)>) -> Option<&'static str> {
    match (ativo, envio) {
        (true, None) | (true, Some((_, true))) => Some("I"),
        (true, Some((data, false))) => Some(if alteracao.is_some_and(|a| data.is_none_or(|d| a > d)) { "A" } else { "" }),
        // exclusão pendente (data NULL) do próprio funcionário também vai como E
        (false, Some((data, exclusao))) if !exclusao || data.is_none() => Some("E"),
        (false, _) => None,
    }
}

fn lista_envio(ctx: &Contexto, eq: &Equip) -> Result<Value, String> {
    let db = ctx.db;
    let p671 = eq.conexao()?.portaria671;
    let hoje = agora(db)?[..10].to_string();
    let e = |e: rusqlite::Error| e.to_string();
    let (somente_cc, cc): (i64, Option<i64>) =
        db.query_row("SELECT enviar_somente_cc, centro_custo_id FROM equipamentos WHERE id = ?1", [eq.id], |r| Ok((r.get(0)?, r.get(1)?))).map_err(e)?;
    let filtro_cc = cc.filter(|_| somente_cc != 0).map(|c| format!("|{c}|"));
    let nao_bloqueados = db
        .query_row("SELECT valor FROM configs WHERE nome = 'Nao_Enviar_Bloqueados'", [], |r| r.get::<_, Option<String>>(0))
        .optional()
        .map_err(e)?
        .flatten()
        .is_some_and(|v| v.trim().eq_ignore_ascii_case("true") || v.trim() == "1");
    let empresas: Vec<i64> = db
        .prepare(
            "SELECT empresa_id FROM equipamentos WHERE id = ?1 AND empresa_id IS NOT NULL
             UNION SELECT empresa_id FROM equips_empresas WHERE equipamento_id = ?1 AND empresa_id IS NOT NULL",
        )
        .and_then(|mut s| s.query_map([eq.id], |r| r.get(0))?.collect())
        .map_err(e)?;
    // (data_envio, exclusao, n_identificador) por chave normalizada
    let envios: std::collections::BTreeMap<String, (Option<String>, bool, String)> = db
        .prepare("SELECT funcionario_pis, data_envio, exclusao, COALESCE(n_identificador,'') FROM ultimo_envio_rep WHERE equipamento_id = ?1")
        .and_then(|mut s| {
            s.query_map([eq.id], |r| Ok((chave_envio(&r.get::<_, Option<String>>(0)?.unwrap_or_default()), (r.get(1)?, r.get::<_, i64>(2)? != 0, r.get(3)?))))?
                .collect()
        })
        .map_err(e)?;

    let mut st = db
        .prepare(
            "SELECT id, COALESCE(nome,''), TRIM(COALESCE(n_identificador,'')), COALESCE(n_pis,''), COALESCE(cpf,''), empresa_id,
                    demissao, invisivel, COALESCE(data_alteracao_portaria, alt_data), COALESCE(centro_custos,''), COALESCE(estado,0)
             FROM funcionarios ORDER BY nome, id",
        )
        .map_err(e)?;
    type Linha = (i64, String, String, String, String, Option<i64>, Option<String>, i64, Option<String>, String, i64);
    let funcs: Vec<Linha> = st
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?, r.get(8)?, r.get(9)?, r.get(10)?)))
        .and_then(|x| x.collect())
        .map_err(e)?;
    let ativos: std::collections::BTreeSet<String> = ativos_por_doc(db, p671, &hoje)?.into_iter().map(|x| x.1).collect();

    let mut lista = Vec::new();
    let mut vistos = std::collections::BTreeSet::new();
    for (id, nome, ident, pis, cpf, empresa, demissao, invisivel, alteracao, centros, estado) in &funcs {
        let bruto = if p671 { cpf } else { pis };
        let chave = chave_envio(bruto);
        if chave.is_empty() || (!empresas.is_empty() && !empresa.is_some_and(|x| empresas.contains(&x))) {
            continue;
        }
        if filtro_cc.as_ref().is_some_and(|f| !centros.trim().is_empty() && !centros.contains(f.as_str())) {
            continue;
        }
        // "bloqueado" = funcionarios.estado 1 (enum TFuncionarioEstados, spec 03)
        if nao_bloqueados && *estado == 1 {
            continue;
        }
        let ativo = ativo(*invisivel, demissao.as_deref(), &hoje);
        // desligado com o documento de um ativo (PIS liberado com "d") ou repetido: não gera E
        let novo = vistos.insert(chave.clone());
        if !ativo && (!novo || ativos.contains(&chave)) {
            continue;
        }
        let envio = envios.get(&chave).map(|(d, x, _)| (d.as_deref(), *x));
        if let Some(s) = situacao(ativo, alteracao.as_deref(), envio) {
            lista.push(json!({"funcionario_id": id, "n_identificador": ident, "nome": nome, "documento": doc_envio(bruto, p671), "status": s}));
        }
    }
    // exclusões pendentes sem funcionário com aquele documento (ex.: PIS antigo após troca)
    for (chave, (data, exclusao, ident)) in &envios {
        if *exclusao && data.is_none() && !chave.is_empty() && !vistos.contains(chave) && !ativos.contains(chave) {
            let nome = funcs.iter().find(|f| !ident.trim().is_empty() && f.2 == ident.trim()).map(|f| f.1.as_str()).unwrap_or("");
            lista.push(json!({"funcionario_id": null, "n_identificador": ident.trim(), "nome": nome, "documento": doc_envio(chave, p671), "status": "E"}));
        }
    }
    Ok(Value::Array(lista))
}

/// EU com N usuários; devolve o código de cada um (A8.6).
fn enviar_eu(c: &mut Cliente, us: &[&Usuario]) -> Result<Vec<u32>, Erro> {
    let itens: Vec<&str> = us.iter().map(|u| u.item.as_str()).collect();
    let resp = c.executar("EU", &format!("{}+{}", itens.len(), itens.join("]")))?;
    let ult = resp.rsplit('+').next().unwrap_or("");
    let sep = if ult.contains(']') { ']' } else { '[' };
    Ok(ult.split(sep).map(|x| x.trim().parse().unwrap_or(u32::MAX)).collect())
}

fn gravar_envio(ctx: &Contexto, equip: i64, u: &Usuario, agora: &str) -> Result<(), String> {
    let sql = if u.op == 'E' {
        "INSERT INTO ultimo_envio_rep (funcionario_pis, equipamento_id, data_envio, exclusao, n_identificador)
         VALUES (?1, ?2, ?3, 1, ?4)
         ON CONFLICT (funcionario_pis, equipamento_id) DO UPDATE SET data_envio = excluded.data_envio, exclusao = 1"
    } else {
        "INSERT INTO ultimo_envio_rep (funcionario_pis, equipamento_id, data_envio, exclusao, n_identificador)
         VALUES (?1, ?2, ?3, 0, NULL)
         ON CONFLICT (funcionario_pis, equipamento_id) DO UPDATE SET data_envio = excluded.data_envio, exclusao = 0, n_identificador = NULL"
    };
    let r = if u.op == 'E' {
        let ident = Some(u.ident.as_str()).filter(|s| !s.is_empty());
        ctx.db.execute(sql, params![u.chave, equip, agora, ident])
    } else {
        ctx.db.execute(sql, params![u.chave, equip, agora])
    };
    r.map_err(|e| e.to_string())?;
    Ok(())
}

// ------------------------------------------------------------------ enviar empresa (A10.4, A8.8)

fn enviar_empresa(ctx: &Contexto, eq: &Equip, tempos: &Tempos) -> Result<Value, String> {
    let emp = ctx
        .db
        .query_row(
            "SELECT COALESCE(nome,''), COALESCE(cnpj,''), COALESCE(inscricao,''), COALESCE(endereco,''),
                    COALESCE(bairro,''), COALESCE(cidade,''), COALESCE(estado,'')
             FROM empresas WHERE id = ?1 OR ?1 IS NULL ORDER BY id LIMIT 1",
            [eq.empresa_id],
            |r| Ok([r.get::<_, String>(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?]),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or("Nenhuma empresa cadastrada para o equipamento")?;
    let [nome, documento, inscricao, endereco, bairro, cidade, uf] = emp;
    let num = doc::digitos(&documento);
    let tipo = if doc::cpf_valido(&num) {
        2
    } else if doc::cnpj_valido(&num) {
        1
    } else {
        return Err("Cadastre um CNPJ/CPF válido para enviar a empresa.".into());
    };
    let cei = Some(doc::digitos(&inscricao)).filter(|c| doc::cei_valido(c)).unwrap_or_default();
    let mut local = [endereco, bairro, cidade].iter().map(|s| s.trim()).filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" ");
    if !uf.trim().is_empty() {
        local = format!("{local} - {}", uf.trim());
    }
    let dados = format!("{tipo}]{num}]{cei}]{}]{}", doc::normalizar(&nome, 150), doc::normalizar(&local, 100));
    let mut c = conectar(ctx, eq, tempos)?;
    let r = c.executar("EE", &dados);
    c.desconectar();
    r.map_err(|e| e.to_string())?;
    Ok(json!({"ok": true, "mensagem": "Empresa enviada com êxito"}))
}

// ------------------------------------------------------------------ data e hora (A10.3, A8.3)

/// DADOS do EH: data/hora + início/fim do horário de verão.
fn dados_eh(eq: &Equip, modelo: Modelo, data_hora: &chrono::NaiveDateTime) -> String {
    let data_verao = |chave| {
        cfg_ler(&eq.config, chave)
            .and_then(|v| chrono::NaiveDate::parse_from_str(v.trim(), "%d/%m/%Y").ok())
            .map(|d| d.format("%d/%m/%y").to_string())
    };
    let verao = match (cfg_sim(&eq.config, "HabilitaHorarioVerao"), data_verao("HorarioVeraoInicio"), data_verao("HorarioVeraoFim")) {
        (true, Some(i), Some(f)) => format!("{i}]{f}"),
        _ if modelo.familia_sf() => "00/00/00]00/00/00".into(),
        _ => "01/01/01]02/02/02".into(),
    };
    format!("{}]{verao}", data_hora.format("%d/%m/%y %H:%M:%S"))
}

fn ajustar_data_hora(ctx: &Contexto, eq: &Equip, data_hora: Option<String>, tempos: &Tempos) -> Result<Value, String> {
    let texto = match data_hora {
        Some(t) => t,
        None => agora(ctx.db)?,
    };
    let dh = chrono::NaiveDateTime::parse_from_str(texto.trim(), "%Y-%m-%dT%H:%M:%S")
        .map_err(|_| format!("Data/hora inválida: {texto} (use AAAA-MM-DDTHH:MM:SS)"))?;
    let mut c = conectar(ctx, eq, tempos)?;
    let r = c.executar("EH", &dados_eh(eq, c.cfg.modelo, &dh));
    c.desconectar();
    r.map_err(|e| e.to_string())?;
    Ok(json!({"ok": true, "mensagem": "Data e hora enviada com êxito"}))
}

// ------------------------------------------------------------------ status da bobina (A10.6)

fn texto_bobina(c: &mut Cliente) -> Result<String, Erro> {
    let ativo = |v: &str| matches!(v.trim(), "A" | "H");
    let base = if ativo(&c.rq("SP")?) {
        "Sem Papel"
    } else if ativo(&c.rq("PP")?) {
        "Pouco Papel"
    } else {
        "Normal"
    };
    let q = c.rq("QP")?;
    Ok(if c.cfg.modelo.familia_sf() {
        format!("{base} - {} tickets restantes (aprox.)", q.trim())
    } else {
        let q = q.replace('.', ",");
        let p: Vec<&str> = q.split('[').collect();
        format!("{base} - {} tickets ({} m. de {} m.)", p[0], p.get(1).unwrap_or(&""), p.get(2).unwrap_or(&""))
    })
}

fn status_bobina(ctx: &Contexto, eq: &Equip, tempos: &Tempos) -> Result<Value, String> {
    let texto = if !eq.conexao()?.modelo.tem_impressora() {
        "Não suportado".to_string()
    } else {
        match conectar(ctx, eq, tempos) {
            Err(m) => m,
            Ok(mut c) => {
                let t = texto_bobina(&mut c).unwrap_or_else(|e| e.to_string());
                c.desconectar();
                t
            }
        }
    };
    salvar_config(ctx.db, eq.id, "StatusBobina", &texto)?;
    Ok(json!({"texto": texto}))
}

#[cfg(test)]
mod testes;
