//! Testes de ponta a ponta: `despachar_com` contra o simulador de relógio (dados inventados).

use super::*;
use crate::simulador::{iniciar, linha_afd, Compartilhado, Estado};
use rusqlite::Connection;
use std::sync::{Arc, Mutex};
use std::time::Duration;

struct Amb {
    db: Connection,
    pasta: PathBuf,
    estado: Compartilhado,
}

fn rapidos() -> Tempos {
    Tempos {
        conexao: Duration::from_secs(2),
        quadro: Duration::from_millis(300),
        escrita: Duration::from_secs(2),
        espera_tentativa: Duration::from_millis(5),
        pausa_escrita: Duration::from_millis(5),
    }
}

/// Banco em memória + simulador; equipamento id 1 (tipo 32 = Hexa ou 19 = Prisma).
fn amb(tipo: i64, estado: Estado, config_extra: &str) -> Amb {
    let estado = Arc::new(Mutex::new(estado));
    let porta = iniciar(estado.clone());
    let db = Connection::open_in_memory().unwrap();
    db.execute_batch(ponto_core::db::SCHEMA).unwrap();
    let config = format!("PortaTCP={porta}\r\nUsuario=admin\r\nSenhaUsuario=123456\r\n{config_extra}");
    db.execute(
        "INSERT INTO equipamentos (id, codigo, descricao, tipo, tipo_com, ip, empresa_id, config) VALUES (1, '1', 'TESTE', ?1, 0, '127.0.0.1', 1, ?2)",
        params![tipo, config],
    )
    .unwrap();
    let pasta = std::env::temp_dir().join(format!("ponto-rep-teste-{porta}"));
    let _ = std::fs::remove_dir_all(&pasta);
    Amb { db, pasta, estado }
}

fn chamar(a: &Amb, acao: &str, args: Value) -> Result<Value, String> {
    let calc = |_: &Connection, _: i64, _: &str, _: &str| -> Result<ponto_core::modulo::ResultadoCalculo, String> { Err("sem cálculo".into()) };
    let ctx = Contexto { db: &a.db, caminho_db: Path::new(":memory:"), pasta_dados: &a.pasta, calcular: &calc, progresso: &ponto_core::modulo::sem_progresso, cancelado: &ponto_core::modulo::NUNCA_CANCELADO };
    despachar_com(&ctx, acao, args, &rapidos())
}

fn pedidos(a: &Amb, trecho: &str) -> usize {
    a.estado.lock().unwrap().pedidos.iter().filter(|p| p.contains(trecho)).count()
}

fn config(a: &Amb) -> String {
    a.db.query_row("SELECT config FROM equipamentos WHERE id = 1", [], |r| r.get(0)).unwrap()
}

/// Registros da spec B9.1 (NSRs anteriores preenchidos com marcações quaisquer).
fn registros_b91() -> Vec<String> {
    let mut v: Vec<String> = (1..46860).map(|n| linha_afd(n, '3', "010120260800012345678900")).collect();
    v.push(linha_afd(46860, '3', "051120261430012345678900"));
    v.push(linha_afd(46861, '3', "051120261430012345678900"));
    v.push(linha_afd(46862, '4', "0511202615000511202615010"));
    v.push(linha_afd(46863, '3', "051120261802012345678900"));
    v
}

fn hexa(registros: Vec<String>) -> Estado {
    Estado { registros, codigo_fim: 28, papel: ("D".into(), "D".into(), "8213".into()), ..Default::default() }
}

/// Chama com um `progresso` que guarda os textos e liga o cancelamento ao atingir `cancelar_em` registros.
fn chamar_acompanhando(a: &Amb, acao: &str, args: Value, cancelar_em: Option<u64>) -> (Result<Value, String>, Vec<String>) {
    use std::sync::atomic::{AtomicBool, Ordering};
    let calc = |_: &Connection, _: i64, _: &str, _: &str| -> Result<ponto_core::modulo::ResultadoCalculo, String> { Err("sem cálculo".into()) };
    let cancelado = AtomicBool::new(false);
    let textos = std::cell::RefCell::new(Vec::new());
    let progresso = |v: Value| {
        textos.borrow_mut().push(v["texto"].as_str().unwrap_or_default().to_string());
        if cancelar_em.is_some_and(|n| v["atual"].as_u64() >= Some(n)) {
            cancelado.store(true, Ordering::Relaxed);
        }
    };
    let ctx = Contexto { db: &a.db, caminho_db: Path::new(":memory:"), pasta_dados: &a.pasta, calcular: &calc, progresso: &progresso, cancelado: &cancelado };
    let r = despachar_com(&ctx, acao, args, &rapidos());
    (r, textos.into_inner())
}

#[test]
fn receber_avisa_andamento_a_cada_pacote() {
    let a = amb(32, hexa(registros_b91()), "UltimoNSR=46859");
    let (r, textos) = chamar_acompanhando(&a, "receber", json!({"equipamento_id": 1}), None);
    assert_eq!(r.unwrap()["registros"], 3);
    assert_eq!(textos[0], "Conectando ao equipamento 1...");
    assert_eq!(textos[1], "Recebendo NSR 46860, 0 registro(s)...");
    assert_eq!(textos.last().unwrap(), "Recebendo NSR 46863, 2 registro(s)...", "a contagem sobe conforme os pacotes chegam");
    let _ = std::fs::remove_dir_all(&a.pasta);
}

#[test]
fn cancelar_a_coleta_nao_grava_nada() {
    let a = amb(32, hexa(registros_b91()), "UltimoNSR=46859");
    let (r, _) = chamar_acompanhando(&a, "receber", json!({"equipamento_id": 1}), Some(1));
    assert_eq!(r, Err("Processo cancelado".to_string()));
    assert!(config(&a).contains("UltimoNSR=46859"), "o último NSR não avança: a próxima coleta pega tudo");
    assert!(!a.pasta.join("Recebidos").exists(), "nenhum arquivo de coleta gravado");
    // depois de cancelar, uma coleta normal traz tudo
    let r = chamar(&a, "receber", json!({"equipamento_id": 1})).unwrap();
    assert_eq!(r["registros"], 3);
    let _ = std::fs::remove_dir_all(&a.pasta);
}

#[test]
fn receber_hexa_fluxo_b91() {
    let a = amb(32, hexa(registros_b91()), "UltimoNSR=46859");
    let r = chamar(&a, "receber", json!({"equipamento_id": 1})).unwrap();
    assert_eq!(r["registros"], 3);
    assert_eq!(r["ultimo_nsr"], 46863);
    assert_eq!(r["erro"], Value::Null);
    let arquivo = r["arquivo"].as_str().unwrap();
    assert!(Path::new(arquivo).parent().unwrap().ends_with("Recebidos"));
    let nome = Path::new(arquivo).file_name().unwrap().to_string_lossy().to_string();
    assert!(nome.len() == "05-11-2026 18-05-10.txt".len() && nome.as_bytes()[2] == b'-' && nome.as_bytes()[10] == b' ', "{nome}");
    let texto = std::fs::read_to_string(arquivo).unwrap();
    assert!(texto.starts_with("000046860305112026143001234567890064AC\r\n"), "vetor da spec");
    assert_eq!(texto.lines().count(), 3);
    assert!(config(&a).contains("UltimoNSR=46863"));
    // handshake + RQ R + RRs de 46860 a 46863; 46864 > total ⇒ não pede
    assert_eq!(pedidos(&a, "+RA+"), 1);
    assert_eq!(pedidos(&a, "+EA+"), 1);
    assert_eq!(pedidos(&a, "+RQ+00+R"), 1);
    assert_eq!(pedidos(&a, "+RR+"), 4);
    assert_eq!(a.estado.lock().unwrap().conexoes, 1);
    // segunda coleta não traz nada e não cria arquivo
    let r = chamar(&a, "receber", json!({"equipamento_id": 1})).unwrap();
    assert_eq!((r["registros"].as_u64(), r["arquivo"].is_null()), (Some(0), true));
    let _ = std::fs::remove_dir_all(&a.pasta);
}

#[test]
fn receber_usa_nsr_de_fonte_dados_e_repete_crc_ruim() {
    let mut e = hexa(registros_b91());
    e.crc_ruim.insert(46861, 2);
    let a = amb(32, e, "");
    a.db.execute("INSERT INTO fonte_dados (nsr, equipamento_id, tipo_registro) VALUES ('46859', 1, 0)", []).unwrap();
    let r = chamar(&a, "receber", json!({"equipamento_id": 1})).unwrap();
    assert_eq!(r["registros"], 3);
    assert_eq!(pedidos(&a, "N]1]46861"), 3);
    assert_eq!(pedidos(&a, "N]1]46859"), 0);
    let _ = std::fs::remove_dir_all(&a.pasta);
}

#[test]
fn receber_crc_sempre_ruim_mantem_anteriores() {
    let mut e = hexa(registros_b91());
    e.crc_ruim.insert(46861, 100);
    let a = amb(32, e, "UltimoNSR=46859");
    let r = chamar(&a, "receber", json!({"equipamento_id": 1})).unwrap();
    assert_eq!(r["erro"], "Dados do AFD estão corrompidos ou violados");
    assert_eq!(r["registros"], 1);
    assert_eq!(r["ultimo_nsr"], 46860);
    assert_eq!(pedidos(&a, "N]1]46861"), 4);
    assert!(config(&a).contains("UltimoNSR=46860"));
    let _ = std::fs::remove_dir_all(&a.pasta);
}

#[test]
fn receber_desde_nsr_e_fim_por_codigo_50_no_hexa() {
    let a = amb(32, hexa(registros_b91()), "UltimoNSR=46859");
    let r = chamar(&a, "receber", json!({"equipamento_id": 1, "desde_nsr": 46863})).unwrap();
    assert_eq!(r["registros"], 1);
    assert_eq!(pedidos(&a, "N]1]46860"), 0);

    let mut e = hexa(registros_b91());
    e.erro_fixo.insert("RR".into(), 50);
    let a = amb(32, e, "UltimoNSR=46859");
    let r = chamar(&a, "receber", json!({"equipamento_id": 1})).unwrap();
    assert_eq!((r["registros"].as_u64(), r["erro"].is_null()), (Some(0), true));
    assert_eq!(pedidos(&a, "+RR+"), 1, "50 no Hexa é fim, sem tentativas");
}

#[test]
fn receber_prisma_pacote_100_e_codigos_de_fim() {
    for fim in [28, 103, 113, 12, 111] {
        let regs = vec![
            linha_afd(1, '3', "051120260800012345678900"),
            linha_afd(2, '2', "05112026080011122233300018"),
            linha_afd(3, '3', "051120261200012345678900"),
        ];
        let a = amb(19, Estado { registros: regs, codigo_fim: fim, ..Default::default() }, "");
        let r = chamar(&a, "receber", json!({"equipamento_id": 1})).unwrap();
        assert_eq!((r["registros"].as_u64(), r["ultimo_nsr"].as_u64(), r["erro"].is_null()), (Some(2), Some(3), true), "fim {fim}");
        assert_eq!(pedidos(&a, "+RR+"), 2);
        assert_eq!(pedidos(&a, "+RR+00+N]100]101"), 1);
        assert_eq!(pedidos(&a, "+RA+"), 0, "Prisma não autentica");
        let _ = std::fs::remove_dir_all(&a.pasta);
    }
    // 50 fora do Hexa: tentativas (5 por pedido × 6 rodadas) e depois erro
    let mut e = Estado::default();
    e.erro_fixo.insert("RR".into(), 50);
    let a = amb(19, e, "");
    let r = chamar(&a, "receber", json!({"equipamento_id": 1})).unwrap();
    assert!(r["erro"].as_str().unwrap().contains("código 50"));
    assert_eq!(pedidos(&a, "+RR+"), 30);
}

#[test]
fn status_com_ruido_e_leitura_parcial() {
    let mut e = hexa(registros_b91());
    e.ruido = true;
    e.byte_a_byte = true;
    let a = amb(32, e, "");
    let r = chamar(&a, "status", json!({"equipamento_id": 1})).unwrap();
    assert_eq!(r["conectado"], true);
    assert_eq!(r["modelo"], "Hexa");
    assert_eq!(r["serie"], "00000000000012345");
    assert_eq!(r["data_hora"], "2026-11-16T14:30:07");
    assert_eq!(r["registros"], 46863);
    assert_eq!(r["colaboradores"], 0);
    let serial: String = a.db.query_row("SELECT serial_rep FROM equipamentos WHERE id = 1", [], |r| r.get(0)).unwrap();
    assert_eq!(serial, "00000000000012345");
}

#[test]
fn status_sem_relogio_ou_sem_permissao() {
    let porta = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port(); // fechada ao sair
    let a = amb(32, hexa(vec![]), "");
    a.db.execute("UPDATE equipamentos SET config = ?1", [format!("PortaTCP={porta}")]).unwrap();
    let r = chamar(&a, "status", json!({"equipamento_id": 1})).unwrap();
    assert_eq!(r["conectado"].as_bool(), Some(false));
    assert!(r["mensagem"].as_str().unwrap().starts_with("Falha ao conectar com o equipamento"));
    assert!(r["mensagem"].as_str().unwrap().contains("LogComunicacao"), "a mensagem aponta o log");

    let mut e = hexa(vec![]);
    e.credenciais = Some(("outro".into(), "senha".into()));
    let a = amb(32, e, "");
    let r = chamar(&a, "status", json!({"equipamento_id": 1})).unwrap();
    assert!(r["mensagem"].as_str().unwrap().starts_with("Falha na autenticação com o equipamento"));
    assert_eq!(pedidos(&a, "+EA+"), 3);

    let a = amb(32, hexa(vec![]), "");
    a.db.execute("UPDATE equipamentos SET ip = '', config = 'PortaTCP=3000'", []).unwrap();
    let r = chamar(&a, "status", json!({"equipamento_id": 1})).unwrap();
    assert!(r["mensagem"].as_str().unwrap().starts_with("O IP do equipamento não foi informado"));
}

#[test]
fn timeout_repete_e_desiste() {
    // silêncio no 1º RA: o handshake tenta de novo
    let mut e = hexa(vec![]);
    e.silenciar = 1;
    let a = amb(32, e, "");
    let r = chamar(&a, "ajustar_data_hora", json!({"equipamento_id": 1, "data_hora": "2026-11-16T14:30:05"})).unwrap();
    assert_eq!(r["ok"], true);
    assert_eq!(pedidos(&a, "+RA+"), 2);

    let a = amb(19, Estado { silenciar: 1000, ..Default::default() }, "");
    let inicio = std::time::Instant::now();
    let r = chamar(&a, "ajustar_data_hora", json!({"equipamento_id": 1, "data_hora": "2026-11-16T14:30:05"}));
    assert_eq!(r, Err("Falha ao receber dados".to_string()));
    assert_eq!(pedidos(&a, "+EH+"), 5);
    assert!(a.estado.lock().unwrap().conexoes >= 3, "reconecta a partir da 3ª tentativa");
    assert!(inicio.elapsed() >= Duration::from_millis(1500));
}

#[test]
fn checksum_errado_da_resposta_e_aceito_como_no_original() {
    // O sistema original nunca confere o checksum das respostas do relógio; conferir fazia o
    // relógio real ser recusado na autenticação.
    let args = json!({"equipamento_id": 1, "data_hora": "2026-11-16T14:30:05"});
    let a = amb(19, Estado { falhar_checksum: 1000, ..Default::default() }, "");
    chamar(&a, "ajustar_data_hora", args.clone()).unwrap();
    assert_eq!(pedidos(&a, "+EH+00+16/11/26 14:30:05]01/01/01]02/02/02"), 1);

    // no Hexa a resposta do RA com checksum diferente também é aceita: sem repetir o handshake
    let a = amb(32, Estado { falhar_checksum: 1000, ..hexa(vec![]) }, "");
    chamar(&a, "ajustar_data_hora", args).unwrap();
    assert_eq!((pedidos(&a, "+RA+"), pedidos(&a, "+EH+")), (1, 1));
}

#[test]
fn data_hora_com_e_sem_horario_de_verao() {
    let args = json!({"equipamento_id": 1, "data_hora": "2026-11-16T14:30:05"});
    let a = amb(19, Estado::default(), "");
    chamar(&a, "ajustar_data_hora", args.clone()).unwrap();
    assert_eq!(pedidos(&a, "66+EH+00+16/11/26 14:30:05]01/01/01]02/02/02"), 1);

    let a = amb(32, hexa(vec![]), "HabilitaHorarioVerao=True\r\nHorarioVeraoInicio=01/11/2026\r\nHorarioVeraoFim=21/02/2027");
    chamar(&a, "ajustar_data_hora", args).unwrap();
    assert_eq!(pedidos(&a, "66+EH+00+16/11/26 14:30:05]01/11/26]21/02/27"), 1);

    let r = chamar(&a, "ajustar_data_hora", json!({"equipamento_id": 1}));
    assert!(r.is_ok(), "sem data usa o relógio do PC");
    assert!(chamar(&a, "ajustar_data_hora", json!({"equipamento_id": 1, "data_hora": "16/11/2026"})).is_err());
}

#[test]
fn bobina_hexa_e_prisma() {
    let a = amb(32, hexa(vec![]), "");
    let r = chamar(&a, "status_bobina", json!({"equipamento_id": 1})).unwrap();
    assert_eq!(r["texto"], "Normal - 8213 tickets restantes (aprox.)");
    assert!(config(&a).contains("StatusBobina=Normal - 8213"));

    let e = Estado { papel: ("D".into(), "A".into(), "950[12.5[100".into()), ..Default::default() };
    let a = amb(19, e, "");
    let r = chamar(&a, "status_bobina", json!({"equipamento_id": 1})).unwrap();
    assert_eq!(r["texto"], "Pouco Papel - 950 tickets (12,5 m. de 100 m.)");

    let a = amb(21, Estado::default(), "");
    let r = chamar(&a, "status_bobina", json!({"equipamento_id": 1})).unwrap();
    assert_eq!(r["texto"], "Não suportado");
}

fn pis(base: &str) -> String {
    let s: u32 = base.bytes().zip([3, 2, 9, 8, 7, 6, 5, 4, 3, 2]).map(|(b, p)| (b - b'0') as u32 * p).sum();
    let dv = 11 - s % 11;
    format!("{base}{}", if dv >= 10 { 0 } else { dv })
}

#[test]
fn enviar_funcionarios_blocos_rejeicoes_e_41() {
    let mut e = hexa(vec![]);
    let p = |n: u32| pis(&format!("10000000{n:02}"));
    e.codigos_eu.insert(format!("0{}", p(6)), [41, 0].into());
    e.codigos_eu.insert(format!("0{}", p(7)), [23].into());
    let a = amb(32, e, "");
    let funcs = [
        (1, "Maria Exemplo", p(1), "123", ""),
        (2, "José Conceição", p(2), "0042", "9001"),
        (3, "Pis Errado", "12345678901".to_string(), "3", ""),
        (4, "Sem Crachá", p(4), "", ""),
        (5, "Já Enviado", p(5), "5", ""),
        (6, "Repete Uma Vez", p(6), "6", ""),
        (7, "Duplicado", p(7), "7", ""),
        (8, "Outro Bloco", p(8), "8", ""),
    ];
    for (id, nome, pis, ident, prov) in &funcs {
        a.db.execute(
            "INSERT INTO funcionarios (id, nome, n_pis, n_identificador, n_provisorio) VALUES (?1, ?2, ?3, NULLIF(?4,''), ?5)",
            params![id, nome, pis, ident, prov],
        )
        .unwrap();
    }
    a.db.execute("INSERT INTO ultimo_envio_rep (funcionario_pis, equipamento_id, data_envio) VALUES (?1, 1, '2020-01-01T00:00:00')", [p(5)])
        .unwrap();
    let r = chamar(&a, "enviar_funcionarios", json!({"equipamento_id": 1, "funcionario_ids": [1, 2, 3, 4, 5, 6, 7, 8]})).unwrap();
    assert_eq!(r["enviados"], 5);
    let motivos: Vec<(i64, String)> =
        r["rejeitados"].as_array().unwrap().iter().map(|e| (e["funcionario_id"].as_i64().unwrap(), e["motivo"].as_str().unwrap().into())).collect();
    assert_eq!(r["erros"], json!([]));
    assert_eq!(
        motivos,
        vec![(3, "PIS inválido".into()), (4, "N.Identificador vazio".into()), (7, "Usuário já cadastrado".into())]
    );
    let est = a.estado.lock().unwrap();
    assert_eq!(est.usuarios[0], format!("I[0{}[Maria Exemplo[1[1[123", p(1)));
    assert_eq!(est.usuarios[1], format!("I[0{}[Jose Conceicao[1[2[42}}9001", p(2)));
    assert!(est.usuarios[2].starts_with("A["), "já enviado vai como alteração");
    assert_eq!(est.pedidos.iter().filter(|x| x.contains("+EU+00+5+")).count(), 1, "bloco de 5 no Hexa");
    assert_eq!(est.pedidos.iter().filter(|x| x.contains("+EU+00+1+")).count(), 2, "reenvio do 41 e o 2º bloco");
    drop(est);
    let n: i64 = a
        .db
        .query_row("SELECT COUNT(*) FROM ultimo_envio_rep WHERE equipamento_id = 1 AND exclusao = 0 AND data_envio > '2021'", [], |r| r.get(0))
        .unwrap();
    assert_eq!(n, 5);

    let r = chamar(&a, "enviar_funcionarios", json!({"equipamento_id": 1, "funcionario_ids": [1], "excluir": true})).unwrap();
    assert_eq!(r["enviados"], 1);
    assert!(a.estado.lock().unwrap().usuarios.last().unwrap().starts_with(&format!("E[0{}[0[0[1[999", p(1))));
    let (exc, ident): (i64, Option<String>) = a
        .db
        .query_row("SELECT exclusao, n_identificador FROM ultimo_envio_rep WHERE funcionario_pis = ?1", [p(1)], |r| Ok((r.get(0)?, r.get(1)?)))
        .unwrap();
    assert_eq!((exc, ident.as_deref()), (1, None), "upsert mantém o identificador existente");
}

#[test]
fn enviar_funcionarios_falha_de_comunicacao_rejeita_os_nao_confirmados() {
    let mut e = hexa(vec![]);
    e.erro_fixo.insert("EU".into(), 23);
    let a = amb(32, e, "");
    for (id, n) in [(1, 1), (2, 2)] {
        a.db.execute("INSERT INTO funcionarios (id, nome, n_pis, n_identificador) VALUES (?1, 'Teste', ?2, ?1)", params![id, pis(&format!("20000000{n:02}"))]).unwrap();
    }
    let r = chamar(&a, "enviar_funcionarios", json!({"equipamento_id": 1, "funcionario_ids": [1, 2]})).unwrap();
    assert_eq!(r["enviados"], 0);
    assert_eq!(r["rejeitados"].as_array().unwrap().len(), 2);
    assert_eq!(r["erros"].as_array().unwrap().len(), 1);
    assert_eq!(r["rejeitados"][0]["motivo"], r["erro"]);
    let n: i64 = a.db.query_row("SELECT COUNT(*) FROM ultimo_envio_rep", [], |r| r.get(0)).unwrap();
    assert_eq!(n, 0);
}

#[test]
fn situacao_b82() {
    assert_eq!(situacao(true, None, None), Some("I"));
    assert_eq!(situacao(true, None, Some((Some("2026-01-01T00:00:00"), true))), Some("I"));
    assert_eq!(situacao(true, Some("2026-02-01T00:00:00"), Some((Some("2026-01-01T00:00:00"), false))), Some("A"));
    assert_eq!(situacao(true, Some("2025-12-01T00:00:00"), Some((Some("2026-01-01T00:00:00"), false))), Some(""));
    assert_eq!(situacao(true, None, Some((Some("2026-01-01T00:00:00"), false))), Some(""));
    assert_eq!(situacao(false, None, Some((Some("2026-01-01T00:00:00"), false))), Some("E"));
    assert_eq!(situacao(false, None, Some((None, true))), Some("E"));
    assert_eq!(situacao(false, None, Some((Some("2026-01-01T00:00:00"), true))), None);
    assert_eq!(situacao(false, None, None), None);
}

#[test]
fn lista_envio_e_envio_atualiza_situacao() {
    let a = amb(32, hexa(vec![]), "");
    let p = |n: u32| pis(&format!("30000000{n:02}"));
    let antigo = p(9);
    a.db.execute_batch("INSERT INTO empresas (id, nome) VALUES (1, 'A'), (2, 'B');").unwrap();
    let funcs = [
        // id, nome, pis, ident, empresa, demissao, invisivel, data_alteracao_portaria
        (1, "Ana Nova", p(1), "1", 1, None, 0, None),
        (2, "Beto Alterado", p(2), "2", 1, None, 0, Some("2026-03-01T00:00:00")),
        (3, "Caio Enviado", p(3), "3", 1, None, 0, Some("2025-01-01T00:00:00")),
        (4, "Dora Demitida", format!("d{}", p(4)), "4", 1, Some("2020-01-01T00:00:00"), 1, None),
        (5, "Eva Outra Empresa", p(5), "5", 2, None, 0, None),
        (6, "Fabio Sem Pis", String::new(), "6", 1, None, 0, None),
        (7, "Gil Desligado Nunca Enviado", p(7), "7", 1, Some("2020-01-01T00:00:00"), 0, None),
    ];
    for (id, nome, pis, ident, emp, dem, inv, alt) in &funcs {
        a.db.execute(
            "INSERT INTO funcionarios (id, nome, n_pis, n_identificador, empresa_id, demissao, invisivel, data_alteracao_portaria)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![id, nome, pis, ident, emp, dem, inv, alt],
        )
        .unwrap();
    }
    for (chave, data, exc, ident) in [
        (p(2), Some("2026-01-01T00:00:00"), 0, None),
        (p(3), Some("2026-01-01T00:00:00"), 0, None),
        (p(4), Some("2019-01-01T00:00:00"), 0, None),
        (antigo.clone(), None, 1, Some("3")), // PIS antigo do Caio, exclusão pendente
    ] {
        a.db.execute(
            "INSERT INTO ultimo_envio_rep (funcionario_pis, equipamento_id, data_envio, exclusao, n_identificador) VALUES (?1, 1, ?2, ?3, ?4)",
            params![chave, data, exc, ident],
        )
        .unwrap();
    }
    let lista = |a: &Amb| -> Vec<(Option<i64>, String, String)> {
        chamar(a, "lista_envio", json!({"equipamento_id": 1}))
            .unwrap()
            .as_array()
            .unwrap()
            .iter()
            .map(|x| (x["funcionario_id"].as_i64(), x["documento"].as_str().unwrap().into(), x["status"].as_str().unwrap().into()))
            .collect()
    };
    let d = |s: &str| format!("0{s}");
    assert_eq!(
        lista(&a),
        vec![
            (Some(1), d(&p(1)), "I".into()),
            (Some(2), d(&p(2)), "A".into()),
            (Some(3), d(&p(3)), "".into()),
            (Some(4), d(&p(4)), "E".into()),
            (None, d(&antigo), "E".into()),
        ]
    );
    let r = chamar(&a, "lista_envio", json!({"equipamento_id": 1})).unwrap();
    assert_eq!((r[4]["nome"].as_str(), r[4]["n_identificador"].as_str()), (Some("Caio Enviado"), Some("3")));

    // envia I/A, depois as exclusões (funcionário e documento pendente)
    let r = chamar(&a, "enviar_funcionarios", json!({"equipamento_id": 1, "funcionario_ids": [1, 2]})).unwrap();
    assert_eq!((r["enviados"].as_i64(), r["rejeitados"].as_array().map(Vec::len)), (Some(2), Some(0)));
    let r = chamar(&a, "enviar_funcionarios", json!({"equipamento_id": 1, "funcionario_ids": [4], "documentos": [d(&antigo)], "excluir": true})).unwrap();
    assert_eq!(r["enviados"], 2);
    assert!(a.estado.lock().unwrap().usuarios.last().unwrap().starts_with(&format!("E[{}[", d(&antigo))));
    assert_eq!(lista(&a), vec![(Some(1), d(&p(1)), "".into()), (Some(2), d(&p(2)), "".into()), (Some(3), d(&p(3)), "".into())]);

    // filtro por centro de custo
    a.db.execute_batch(
        "INSERT INTO centro_custos (id, descricao) VALUES (7, 'CC');
         UPDATE equipamentos SET enviar_somente_cc = 1, centro_custo_id = 7;
         UPDATE funcionarios SET centro_custos = '|8|' WHERE id = 1;
         UPDATE funcionarios SET centro_custos = '|7|8|' WHERE id = 2;",
    )
    .unwrap();
    assert_eq!(lista(&a).iter().map(|x| x.0).collect::<Vec<_>>(), vec![Some(2), Some(3)]);
}

/// PIS liberado com "d" e readmitido, desligados repetidos, bloqueados (estado 1) e demissão vazia.
#[test]
fn lista_envio_nao_exclui_documento_de_ativo() {
    let a = amb(32, hexa(vec![]), "");
    let p = |n: u32| pis(&format!("40000000{n:02}"));
    a.db.execute_batch(
        "INSERT INTO empresas (id, nome) VALUES (1, 'A'), (2, 'B');
         INSERT INTO configs (nome, valor) VALUES ('Nao_Enviar_Bloqueados', 'True');",
    )
    .unwrap();
    let dem = Some("2020-01-01T00:00:00");
    let funcs = [
        // id, nome, pis, empresa, demissao, invisivel, estado
        (1, "Ana Demitida", format!("d{}", p(1)), 1, dem, 1, 0),
        (2, "Ana Readmitida", p(1), 1, None, 0, 0),
        (3, "Bia Demitida 1", format!("d{}", p(3)), 1, dem, 1, 0),
        (4, "Bia Demitida 2", format!("dd{}", p(3)), 1, dem, 1, 0),
        (5, "Caio Bloqueado", p(5), 1, None, 0, 1),
        (6, "Davi Invisivel", p(6), 1, dem, 1, 0),
        (7, "Eli Demissao Vazia", p(7), 1, Some(""), 0, 0),
        (8, "Fred Outra Empresa", p(8), 2, None, 0, 0),
    ];
    for (id, nome, pis, emp, dem, inv, estado) in &funcs {
        a.db.execute(
            "INSERT INTO funcionarios (id, nome, n_pis, n_identificador, empresa_id, demissao, invisivel, estado) VALUES (?1, ?2, ?3, ?1, ?4, ?5, ?6, ?7)",
            params![id, nome, pis, emp, dem, inv, estado],
        )
        .unwrap();
    }
    for (chave, data, exc) in [(p(1), Some("2026-01-01T00:00:00"), 0), (p(3), Some("2026-01-01T00:00:00"), 0), (p(6), Some("2026-01-01T00:00:00"), 0), (p(8), None, 1)] {
        a.db.execute(
            "INSERT INTO ultimo_envio_rep (funcionario_pis, equipamento_id, data_envio, exclusao, n_identificador) VALUES (?1, 1, ?2, ?3, '9')",
            params![chave, data, exc],
        )
        .unwrap();
    }
    let r = chamar(&a, "lista_envio", json!({"equipamento_id": 1})).unwrap();
    let l: Vec<(i64, String)> = r.as_array().unwrap().iter().map(|x| (x["funcionario_id"].as_i64().unwrap(), x["status"].as_str().unwrap().into())).collect();
    assert_eq!(l, vec![(2, "".into()), (3, "E".into()), (6, "E".into()), (7, "I".into())]);

    // o envio também recusa excluir o documento de um ativo (por funcionário ou por documento pendente)
    let r = chamar(&a, "enviar_funcionarios", json!({"equipamento_id": 1, "funcionario_ids": [1], "documentos": [p(8)], "excluir": true})).unwrap();
    assert_eq!(r["enviados"], 0);
    let motivos: Vec<&str> = r["rejeitados"].as_array().unwrap().iter().map(|x| x["motivo"].as_str().unwrap()).collect();
    assert_eq!(motivos, ["PIS em uso por funcionário ativo"; 2]);
    assert_eq!(pedidos(&a, "+EU+"), 0, "nada enviado ao relógio");
}

/// Banco real (somente leitura, se existir): a lista do REP ativo sai sem contatar o relógio.
#[test]
fn lista_envio_banco_real() {
    let caminho = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../referencia/ponto.db");
    let Ok(db) = Connection::open_with_flags(&caminho, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY) else { return };
    if Equip::carregar(&db, 2).is_err() {
        return;
    }
    let calc = |_: &Connection, _: i64, _: &str, _: &str| -> Result<ponto_core::modulo::ResultadoCalculo, String> { Err("sem cálculo".into()) };
    let pasta = std::env::temp_dir();
    let ctx = Contexto { db: &db, caminho_db: &caminho, pasta_dados: &pasta, calcular: &calc, progresso: &ponto_core::modulo::sem_progresso, cancelado: &ponto_core::modulo::NUNCA_CANCELADO };
    let r = despachar(&ctx, "lista_envio", json!({"equipamento_id": 2})).unwrap();
    let l = r.as_array().unwrap();
    assert!(!l.is_empty());
    assert!(l.iter().all(|x| x["documento"].as_str().unwrap().len() == 12 && x["funcionario_id"].is_i64()));
    // um documento aparece uma vez só (o banco real tem PIS de demitido reaproveitado por readmitido)
    let docs: std::collections::BTreeSet<&str> = l.iter().map(|x| x["documento"].as_str().unwrap()).collect();
    assert_eq!(docs.len(), l.len());
}

#[test]
fn enviar_empresa_valida_documento() {
    let a = amb(32, hexa(vec![]), "");
    a.db.execute(
        "INSERT INTO empresas (id, nome, cnpj, inscricao, endereco, bairro, cidade, estado)
         VALUES (1, 'Empresa Exemplo Ltda', '11.222.333/0001-81', '', 'Rua A, 100', 'Centro', 'Cidade', 'SP')",
        [],
    )
    .unwrap();
    let r = chamar(&a, "enviar_empresa", json!({"equipamento_id": 1})).unwrap();
    assert_eq!(r["mensagem"], "Empresa enviada com êxito");
    assert_eq!(pedidos(&a, "66+EE+00+1]11222333000181]]Empresa Exemplo Ltda]Rua A, 100 Centro Cidade - SP"), 1);

    a.db.execute("UPDATE empresas SET cnpj = '11222333000180'", []).unwrap();
    let r = chamar(&a, "enviar_empresa", json!({"equipamento_id": 1}));
    assert_eq!(r, Err("Cadastre um CNPJ/CPF válido para enviar a empresa.".to_string()));
}

#[test]
fn acao_desconhecida_e_modelo_nao_suportado() {
    let a = amb(15, Estado::default(), "");
    assert!(chamar(&a, "xyz", json!({"equipamento_id": 1})).unwrap_err().contains("ação desconhecida"));
    assert!(chamar(&a, "status", json!({"equipamento_id": 1})).unwrap_err().contains("não suportado"));
    assert!(chamar(&a, "status", json!({"equipamento_id": 99})).unwrap_err().contains("não encontrado"));
}
