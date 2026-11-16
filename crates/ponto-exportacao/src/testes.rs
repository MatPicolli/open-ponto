//! Testes byte a byte dos exemplos da spec 07 (dados inventados).

use crate::despachar;
use crate::texto::pis_valido;
use ponto_core::modulo::{ColunaCalculo, Contexto, DiaCalculo, ResultadoCalculo};
use rusqlite::Connection;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

const COLUNAS: [&str; 11] = ["Data", "Ent. 1", "Saí. 1", "Ent. 2", "Saí. 2", "Normais", "Faltas", "Ex50%", "Not.", "BCred.", "BDeb."];

fn dia(data: &str, no_periodo: bool, vals: &[(&str, &str)]) -> DiaCalculo {
    DiaCalculo {
        data: data.into(),
        no_periodo,
        valores: COLUNAS.iter().map(|c| vals.iter().find(|v| v.0 == *c).map(|v| v.1.to_string())).collect(),
    }
}

/// Cálculo fictício de outubro/2026: totais Normais 176:30, Faltas 04:15, Ex50% 12:45.
fn calculo_ficticio(_: &Connection, f: i64, ini: &str, fim: &str) -> Result<ResultadoCalculo, String> {
    let mut totais: Vec<Option<String>> = vec![None; COLUNAS.len()];
    totais[5] = Some("176:30".into());
    totais[6] = Some("04:15".into());
    totais[7] = Some("12:45".into());
    Ok(ResultadoCalculo {
        funcionario_id: f,
        inicio: ini.into(),
        fim: fim.into(),
        colunas: COLUNAS.iter().map(|c| ColunaCalculo { nome: c.to_string(), invisivel: false }).collect(),
        totais,
        dias: vec![
            dia("2026-09-28", false, &[("Normais", "08:00")]),
            dia("2026-10-01", true, &[("Normais", ""), ("Faltas", "00:00")]),
            dia("2026-10-02", true, &[("Ent. 1", "07:58"), ("Saí. 1", "12:01"), ("Normais", "08:00"), ("Ex50%", "01:08")]),
            dia("2026-10-03", true, &[("Ent. 1", "08:15*"), ("Normais", "07:45"), ("Faltas", "00:15")]),
        ],
    })
}

fn banco() -> Connection {
    let cn = Connection::open_in_memory().unwrap();
    cn.execute_batch(ponto_core::db::SCHEMA).unwrap();
    cn.execute_batch(
        "INSERT INTO empresas (id, nome, cnpj) VALUES (1, 'PADRAO', NULL), (2, 'EMPRESA EXEMPLO LTDA', '11.222.333/0001-81');
         INSERT INTO departamentos (id, descricao) VALUES (1, 'GERAL');
         INSERT INTO funcoes (id, descricao) VALUES (1, 'AUXILIAR');
         INSERT INTO funcionarios (id, n_folha, nome, n_identificador, n_pis, empresa_id, departamento_id, funcao_id, horario_num)
           VALUES (1, '123', 'ANA EXEMPLO', '45', '12345678900', 2, 1, 1, 2);
         INSERT INTO equipamentos (id, codigo, serial_rep) VALUES (1, '1', '00004004330012345');",
    )
    .unwrap();
    for (nome, tipo, campos) in LAYOUTS {
        for (ordem, (cmd, val)) in campos.iter().enumerate() {
            cn.execute(
                "INSERT INTO layouts (nome, comando, valor, ordem, orientacao_layout) VALUES (?, ?, ?, ?, ?)",
                rusqlite::params![nome, cmd, val, ordem, tipo],
            )
            .unwrap();
        }
    }
    cn
}

/// Layouts de fábrica (§4.4) e os dos exemplos de §6.10.
const LAYOUTS: &[(&str, i64, &[(i64, &str)])] = &[
    ("Alterdata", 0, &[(2, "000000"), (11, "00000"), (4, "ddmmyy"), (3, "ddmmyy"), (11, "00000000000000"), (1, "000"), (8, "00000000000000"), (18, "00000"), (11, "F")]),
    ("Metadados", 0, &[(0, "*** DataInicio(ddmmyyyy) DataFim(ddmmyyyy)"), (11, "0000"), (9, "000000"), (1, "000"), (19, "1|0"), (15, "000000000"), (14, "00")]),
    ("Microsiga", 0, &[(9, "000000"), (1, "000"), (11, "H"), (7, "ddd"), (11, "."), (6, "00")]),
    (
        "RM Folha",
        0,
        &[(9, "eeeeeeeeeeeeeeee"), (11, "0000000"), (4, "mm"), (1, "000000"), (7, "000000000000"), (11, "."), (6, "00"), (7, "000000000000"), (11, "."), (6, "00"), (11, "N"), (0, "RM FOLHA")],
    ),
    ("Tags", 0, &[(0, "PONTO DataInicio(dd/MM/yyyy) A DataFim(dd/MM/yyyy)"), (9, "000000"), (1, "000"), (11, "H"), (7, "ddd"), (11, "."), (6, "00"), (10, "TOTAL Contador(0000)")]),
    ("Tipo1", 1, &[(9, "000000"), (1, "000"), (8, "00000"), (11, ";")]),
    ("Tipo2", 2, &[(25, "dd/mm/yyyy"), (5, "1"), (1, "0000"), (5, "1"), (7, "00"), (11, ":"), (6, "00")]),
    ("Tipo3", 3, &[(9, "s"), (11, ";"), (25, "dd/mm/yyyy"), (11, ";"), (7, "00"), (11, ":"), (6, "00"), (11, ";")]),
];

fn tmp(nome: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("ponto-exportacao-testes-{}", std::process::id()));
    std::fs::create_dir_all(&d).unwrap();
    d.join(nome)
}

fn chamar(cn: &Connection, acao: &str, args: Value) -> Result<Value, String> {
    let calc = calculo_ficticio;
    let ctx = Contexto { db: cn, caminho_db: Path::new(":memory:"), pasta_dados: Path::new("."), calcular: &calc, progresso: &ponto_core::modulo::sem_progresso, cancelado: &ponto_core::modulo::NUNCA_CANCELADO };
    despachar(&ctx, acao, args)
}

fn linhas(v: &Value) -> Vec<String> {
    serde_json::from_value(v["linhas"].clone()).unwrap()
}

fn previa(cn: &Connection, layout: &str, extra: Value) -> Vec<String> {
    let mut a = json!({ "layout_id": layout, "inicio": "2026-10-01", "fim": "2026-10-31",
        "colunas": [{"coluna": "Normais", "evento": "001"}, {"coluna": "Faltas", "evento": "002"}, {"coluna": "Ex50%", "evento": "003"}],
        "decimais": false, "incluir_eventos": false });
    a.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
    linhas(&chamar(cn, "previa_calculos", a).unwrap())
}

#[test]
fn layouts_de_fabrica() {
    let cn = banco();
    assert_eq!(previa(&cn, "Microsiga", json!({})), ["000123001H176.30", "000123002H  4.15", "000123003H 12.45"]);
    assert_eq!(previa(&cn, "Microsiga", json!({"decimais": true})), ["000123001H176.50", "000123002H  4.25", "000123003H 12.75"]);
    assert_eq!(
        previa(&cn, "RM Folha", json!({})),
        [
            "RM FOLHA",
            "123             000000010000001000000000176.30000000000176.30N",
            "123             000000010000002000000000004.15000000000004.15N",
            "123             000000010000003000000000012.45000000000012.45N"
        ]
    );
    assert_eq!(previa(&cn, "Metadados", json!({})), ["*** 01102026 31102026", "0000000123001100000017630", "0000000123002100000000415", "0000000123003100000001245"]);
    assert_eq!(
        previa(&cn, "Alterdata", json!({})),
        [
            "00000100000011026311026000000000000000010000000001059000045F",
            "00000200000011026311026000000000000000020000000000025500045F",
            "00000300000011026311026000000000000000030000000000076500045F"
        ]
    );
    // pelo id de uma linha do layout
    let id: i64 = cn.query_row("SELECT id FROM layouts WHERE nome = 'Microsiga' LIMIT 1", [], |r| r.get(0)).unwrap();
    assert_eq!(previa(&cn, "x", json!({"layout_id": id})).len(), 3);
}

#[test]
fn evento_monetario_metadados() {
    let cn = banco();
    cn.execute_batch(
        "INSERT INTO eventos (id, codigo, descricao) VALUES (1, '050', 'VALE TRANSPORTE');
         INSERT INTO eventos_registros (evento_id, funcionario_id, data, quantidade, unidade, total) VALUES (1, 1, '2026-10-05T00:00:00', 2, 20, 40.0);",
    )
    .unwrap();
    let l = previa(&cn, "Metadados", json!({"incluir_eventos": true}));
    assert_eq!(l[1..], ["0000000123001100000017630", "0000000123002100000000415", "0000000123003100000001245", "0000000123050000000004000"]);
}

#[test]
fn outros_tipos_e_tags() {
    let cn = banco();
    assert_eq!(previa(&cn, "Tipo1", json!({})), ["00012300110590;00200255;00300765;"]);
    assert_eq!(previa(&cn, "Tipo2", json!({})), ["02/10/2026 0001 08:00", "02/10/2026 0003 01:08", "03/10/2026 0001 07:45", "03/10/2026 0002 00:15"]);
    let t3 = previa(&cn, "Tipo3", json!({"colunas": [{"coluna": "Ent. 1", "evento": "E1"}, {"coluna": "Saí. 1", "evento": "S1"}, {"coluna": "Normais", "evento": "001"}]}));
    assert_eq!(t3, ["123;02/10/2026;07:58;12:01;08:00;", "123;03/10/2026;08:15;00:00;07:45;"]);
    assert_eq!(previa(&cn, "Tags", json!({})), ["PONTO 01/10/2026 A 31/10/2026", "000123001H176.30", "000123002H  4.15", "000123003H 12.45", "TOTAL 0003"]);
}

#[test]
fn validacoes_e_arquivo_dos_calculos() {
    let cn = banco();
    let base = |extra: Value| {
        let mut a = json!({ "layout_id": "Microsiga", "inicio": "2026-10-01", "fim": "2026-10-31", "decimais": false,
            "colunas": [{"coluna": "Normais", "evento": "001"}] });
        a.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
        a
    };
    let err = |a| chamar(&cn, "previa_calculos", a).unwrap_err();
    assert_eq!(err(base(json!({"layout_id": "Nenhum"}))), "Selecione um layout");
    assert_eq!(err(base(json!({"colunas": [{"coluna": "Faltas", "evento": " "}]}))), "Preencha o código do evento da coluna Faltas");
    assert!(err(base(json!({"colunas": [{"coluna": "Ent. 1", "evento": "1"}]}))).starts_with("Não é possível exportar colunas de Entradas"));
    assert_eq!(err(base(json!({"colunas": []}))), "Selecione algo para exportar");
    let falta = chamar(&cn, "exportar_calculos", base(json!({"caminho": "Z:/nao/existe/x.txt"}))).unwrap_err();
    assert!(falta.starts_with("Caminho "), "{falta}");

    let arq = tmp("calc.txt");
    let r = chamar(&cn, "exportar_calculos", base(json!({"caminho": arq.to_str().unwrap()}))).unwrap();
    assert_eq!((r["linhas"].as_u64(), r["funcionarios"].as_u64()), (Some(1), Some(1)));
    assert_eq!(std::fs::read(&arq).unwrap(), b"000123001H176.30\r\n");
}

#[test]
fn selecao_salva_na_lista_padrao() {
    let cn = banco();
    cn.execute_batch(
        "INSERT INTO selecao_arquivo (coluna, evento, lista) VALUES ('Faltas', '002', NULL), ('Normais', '001', 'OUTRA');
         INSERT INTO ultimo_acesso (calculos_decimais, incluir_eventos) VALUES (1, 0);",
    )
    .unwrap();
    let r = chamar(&cn, "previa_calculos", json!({"layout_id": "Microsiga", "inicio": "2026-10-01", "fim": "2026-10-31"})).unwrap();
    assert_eq!(linhas(&r), ["000123002H  4.25"]);
}

// ---------------------------------------------------------------- batidas

fn batida(cn: &Connection, data: &str, cels: &[&str], fdados: &[Option<i64>]) {
    let cols = ["entrada1", "saida1", "entrada2", "saida2", "entrada3"];
    let mut sql = format!("INSERT INTO batidas (id, funcionario_id, data, horario_num, {}", cols[..cels.len()].join(", "));
    let fd: Vec<String> = cols[..fdados.len()].iter().map(|c| format!("fdados_{c}")).collect();
    for c in &fd {
        sql += &format!(", {c}");
    }
    sql += &format!(") VALUES ((SELECT COUNT(*) + 1 FROM batidas), 1, '{data}T00:00:00', 1");
    for c in cels {
        sql += &format!(", '{c}'");
    }
    for f in fdados {
        sql += &f.map_or(", NULL".into(), |v| format!(", {v}"));
    }
    cn.execute(&(sql + ")"), []).unwrap();
}

#[test]
fn exportar_batidas_exemplos() {
    let cn = banco();
    batida(&cn, "2026-10-02", &["08:00", "12:00", "13:12", "18:00"], &[]);
    let arq = tmp("batidas.txt");
    let r = chamar(
        &cn,
        "exportar_batidas",
        json!({"inicio": "2026-10-01", "fim": "2026-10-31", "caminho": arq.to_str().unwrap(),
            "layout": [{"campo": 5, "formato": "s"}, {"campo": 10, "formato": "2"}, {"campo": 0, "formato": "dd/mm/yyyy"}, {"campo": 10, "formato": "2"}, {"campo": 1, "formato": "hh:mm"}]}),
    )
    .unwrap();
    assert_eq!(r["linhas"], 4);
    let b = std::fs::read(&arq).unwrap();
    assert_eq!(b[..24], [0x31, 0x32, 0x33, 9, 9, 0x30, 0x32, 0x2F, 0x31, 0x30, 0x2F, 0x32, 0x30, 0x32, 0x36, 9, 9, 0x30, 0x38, 0x3A, 0x30, 0x30, 0x0D, 0x0A]);
    assert!(String::from_utf8(b).unwrap().ends_with("123\t\t02/10/2026\t\t18:00\r\n"));

    let cn = banco();
    batida(&cn, "2026-10-02", &["08:00", "12:00"], &[]);
    batida(&cn, "2026-10-03", &["08:30", "12:30"], &[]);
    let lay = json!([{"campo": 0, "formato": "dd-mm-yyyy"}, {"campo": 4, "formato": "1"}, {"campo": 1, "formato": "hh:mm"}, {"campo": 4, "formato": "1"}, {"campo": 6, "formato": "00000"}]);
    let args = json!({"inicio": "2026-10-01", "fim": "2026-10-31", "layout": lay, "usar_separador": true, "separador": "*"});
    assert_eq!(
        crate::batidas::exportar(&cn, &args).unwrap(),
        ["02-10-2026 08:00 00045", "02-10-2026 12:00 00045", "*", "03-10-2026 08:30 00045", "03-10-2026 12:30 00045", "*"]
    );
    let args = json!({"inicio": "2026-10-01", "fim": "2026-10-31", "layout": lay, "hora_ini": "12:00", "hora_fim": "12:59", "ordenacao": "data", "decrescente": true});
    assert_eq!(crate::batidas::exportar(&cn, &args).unwrap(), ["03-10-2026 12:30 00045", "02-10-2026 12:00 00045"]);

    let cn = banco();
    batida(&cn, "2026-10-02", &["08:00", "12:00"], &[]);
    batida(&cn, "2026-10-03", &["Férias"], &[]);
    let lay = json!([{"campo": 7, "formato": "0000"}, {"campo": 2, "formato": "E|S"}, {"campo": 1, "formato": "hhmm"}, {"campo": 5, "formato": "000000"}]);
    let args = json!({"inicio": "2026-10-01", "fim": "2026-10-31", "layout": lay, "com_justificativas": true});
    assert_eq!(crate::batidas::exportar(&cn, &args).unwrap(), ["0001E0800000123", "0002S1200000123", "0003EFérias000123"]);
    let args = json!({"inicio": "2026-10-01", "fim": "2026-10-31", "layout": lay});
    assert_eq!(crate::batidas::exportar(&cn, &args).unwrap().len(), 2);
}

#[test]
fn batidas_somente_manuais() {
    let cn = banco();
    cn.execute_batch("INSERT INTO fonte_dados (id, tipo_registro, motivo) VALUES (10, 0, NULL), (11, 1, 'ESQUECEU');").unwrap();
    batida(&cn, "2026-10-02", &["08:00", "12:00"], &[Some(10), Some(11)]);
    let lay = json!([{"campo": 1, "formato": "hhmm"}, {"campo": 12, "formato": "M|A"}]);
    let todas = crate::batidas::exportar(&cn, &json!({"inicio": "2026-10-01", "fim": "2026-10-31", "layout": lay})).unwrap();
    assert_eq!(todas, ["0800", "1200M"]);
    let man = crate::batidas::exportar(&cn, &json!({"inicio": "2026-10-01", "fim": "2026-10-31", "layout": lay, "somente_manuais": true})).unwrap();
    assert_eq!(man, ["1200M"]);
}

// ---------------------------------------------------------------- funcionários

#[test]
fn exportar_funcionarios_exemplo() {
    let cn = banco();
    let arq = tmp("funcs.txt");
    let r = chamar(
        &cn,
        "exportar_funcionarios",
        json!({"caminho": arq.to_str().unwrap(), "layout": [{"campo": 0, "formato": "000"}, {"campo": 1, "formato": "aaaaaaaaaaaaaa"}, {"campo": 11, "formato": "000000000000"}, {"campo": 13, "formato": "ddmmyyyy"}]}),
    )
    .unwrap();
    assert_eq!(r["linhas"], 1);
    assert_eq!(std::fs::read_to_string(&arq).unwrap(), "123ANA EXEMPLO   012345678900        \r\n");
}

/// PIS válido a partir de 10 dígitos.
fn pis(base: &str) -> String {
    (0..10).map(|d| format!("{base}{d}")).find(|p| pis_valido(p)).unwrap()
}

#[test]
fn importar_funcionarios() {
    let cn = banco();
    cn.execute_batch(
        "INSERT INTO horarios (numero, dia_semana) VALUES (1, 1);
         UPDATE funcionarios SET demissao = '2026-01-01T00:00:00', estado = 2 WHERE id = 1;
         INSERT INTO funcionarios (id, n_folha, nome, n_pis) VALUES (2, '777', 'OUTRA PESSOA', NULL);",
    )
    .unwrap();
    let (p1, p2) = (pis("1205641254"), pis("1300000000"));
    let linha = |folha: &str, nome: &str, pis: &str, funcao: &str, depto: &str, dem: &str| {
        format!("{folha:<10}{nome:<23}{pis:<13}{funcao:<22}{depto:<15}{dem}")
    };
    let conteudo = [
        linha("000123", "MARIA DE TESTE", &p1, "AUXILIAR ADMINIST.", "EXPEDICAO", ""),
        String::new(),
        linha("123", "ANA EXEMPLO", "", "", "", "LIMPAR"),
        linha("777", "OUTRA PESSOA", "", "", "", ""),
        linha("000124", "SEM PIS VALIDO", "12345678901", "", "", ""),
        linha("000125", "JOAO TESTE", &p2, "", "1", "15/03/2026"),
    ]
    .join("\r\n");
    let arq = tmp("importar.txt");
    std::fs::write(&arq, crate::texto::cp1252(&conteudo)).unwrap();
    let lay = json!([{"campo": 0, "posicao": 1, "tamanho": 6}, {"campo": 1, "posicao": 11, "tamanho": 19}, {"campo": 3, "posicao": 34, "tamanho": 11},
        {"campo": 7, "posicao": 47, "tamanho": 20}, {"campo": 8, "posicao": 69, "tamanho": 15}, {"campo": 10, "posicao": 84, "tamanho": 10}]);
    let r = chamar(&cn, "importar_funcionarios", json!({"caminho": arq.to_str().unwrap(), "layout": lay, "sobrescrever": false, "agora": "2026-11-16T10:00:00"})).unwrap();
    assert_eq!((r["incluidos"].as_u64(), r["alterados"].as_u64(), r["ignorados"].as_u64()), (Some(2), Some(0), Some(2)), "{r}");
    assert_eq!(r["erros"].as_array().unwrap().len(), 1, "{r}");
    assert!(r["erros"][0].as_str().unwrap().starts_with("Linha 5: Não foi possível importar o funcionário 000124: Nº PIS/PASEP inválido"));
    let (nome, funcao, depto, emp): (String, String, String, i64) = cn
        .query_row(
            "SELECT f.nome, fu.descricao, d.descricao, f.empresa_id FROM funcionarios f JOIN funcoes fu ON fu.id = f.funcao_id \
             JOIN departamentos d ON d.id = f.departamento_id WHERE f.n_folha = '000123'",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .unwrap();
    assert_eq!((nome.as_str(), funcao.as_str(), depto.as_str(), emp), ("MARIA DE TESTE", "AUXILIAR ADMINIST.", "EXPEDICAO", 2));
    let (estado, dep): (i64, i64) = cn.query_row("SELECT estado, departamento_id FROM funcionarios WHERE n_folha = '000125'", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
    assert_eq!((estado, dep), (2, 1));

    // sobrescrevendo: LIMPAR reativa; Nº Folha de outra pessoa é rejeitado sem abortar
    let conteudo = [linha("123", "ANA EXEMPLO", "", "", "", "LIMPAR"), linha("000126", "DUPLICADA", &p1, "", "", "")].join("\n");
    std::fs::write(&arq, conteudo).unwrap();
    let r = chamar(&cn, "importar_funcionarios", json!({"caminho": arq.to_str().unwrap(), "layout": lay, "sobrescrever": true})).unwrap();
    assert_eq!(r["alterados"], 1, "{r}");
    assert!(r["erros"][0].as_str().unwrap().contains("já cadastrado"), "{r}");
    let (dem, estado): (Option<String>, i64) = cn.query_row("SELECT demissao, estado FROM funcionarios WHERE id = 1", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
    assert_eq!((dem, estado), (None, 0));
    assert_eq!(cn.query_row("SELECT COUNT(*) FROM funcionarios WHERE n_folha = '000126'", [], |r| r.get::<_, i64>(0)).unwrap(), 0);
}

// ---------------------------------------------------------------- AFDT / ACJEF

fn fiscal_base() -> Connection {
    let cn = banco();
    cn.execute_batch(
        "INSERT INTO fonte_dados (id, data, hora, equipamento_id, funcionario_id, tipo_registro, motivo) VALUES
           (1, '2026-10-02T00:00:00', '07:58', 1, 1, 0, NULL),
           (2, '2026-10-02T00:00:00', '12:01', 1, 1, 0, NULL),
           (3, '2026-10-02T00:00:00', '13:00', NULL, 1, 1, 'ESQUECEU DE MARCAR'),
           (4, '2026-10-02T00:00:00', '13:05', 1, 1, 3, 'BATIDA DUPLICADA'),
           (5, '2026-10-02T00:00:00', '18:05', 1, 1, 0, NULL),
           (6, '2026-10-02T00:00:00', '09:00', 1, NULL, 3, 'Número não encontrado');
         INSERT INTO funcionarios (id, n_folha, nome, empresa_id) VALUES (3, '9', 'SEM PIS', 2);",
    )
    .unwrap();
    batida(&cn, "2026-10-02", &["07:58", "12:01", "13:00", "18:05"], &[Some(1), Some(2), Some(3), Some(5)]);
    cn
}

const CAB: &str = "0000000001111222333000181            EMPRESA EXEMPLO LTDA";

fn fiscal(cn: &Connection, acao: &str, teste: &str) -> (Vec<String>, Value) {
    let arq = tmp(&format!("{teste}.txt"));
    let r = chamar(cn, acao, json!({"empresa_id": 2, "inicio": "2026-10-01", "fim": "2026-10-31", "caminho": arq.to_str().unwrap(), "gerado_em": "2026-11-01T09:30:00"})).unwrap();
    let b = std::fs::read(&arq).unwrap();
    let s = String::from_utf8(b).unwrap();
    assert!(s.ends_with("\r\n"));
    (s.trim_end_matches("\r\n").split("\r\n").map(String::from).collect(), r)
}

#[test]
fn afdt_exemplo() {
    let cn = fiscal_base();
    let (l, r) = fiscal(&cn, "gerar_afdt", "afdt1");
    assert_eq!(l[0], format!("{CAB}{}0110202631102026011120260930", " ".repeat(130)));
    assert_eq!(l[0].len(), 215);
    let esperado = [
        "000000001202102026075801234567890000004004330012345E01O",
        "000000002202102026120101234567890000004004330012345S01O",
        "000000003202102026130001234567890000000000000000000E02IESQUECEU DE MARCAR",
        "000000004202102026130501234567890000004004330012345D00OBATIDA DUPLICADA",
        "000000005202102026180501234567890000004004330012345S02O",
    ];
    for (a, e) in l[1..6].iter().zip(esperado) {
        assert_eq!(a, &format!("{e:<155}"));
    }
    assert_eq!(l[6], "9999999999");
    assert_eq!(l.len(), 7);
    assert_eq!(r["avisos"][0], "Funcionário sem Nº PIS: SEM PIS");
}

#[test]
fn afdt_motivo_com_quebra_de_linha() {
    let cn = fiscal_base();
    cn.execute("UPDATE fonte_dados SET motivo = 'LINHA 1' || char(13, 10) || 'LINHA 2' WHERE id = 3", []).unwrap();
    let (l, _) = fiscal(&cn, "gerar_afdt", "afdt2");
    assert_eq!(l.len(), 7);
    assert_eq!(l[3], format!("{:<155}", "000000003202102026130001234567890000000000000000000E02ILINHA 1  LINHA 2"));
}

#[test]
fn acjef_exemplo() {
    let cn = fiscal_base();
    cn.execute_batch(
        "INSERT INTO horarios (numero, dia_semana, entrada1, saida1, entrada2, saida2) VALUES
           (1, 5, '08:00', '12:00', '13:00', '17:00'), (1, 6, '08:00', '12:00', '13:00', '17:00');",
    )
    .unwrap();
    batida(&cn, "2026-10-03", &["08:15"], &[]);
    let (l, _) = fiscal(&cn, "gerar_acjef", "acjef");
    assert_eq!(
        l[1..],
        [
            "000000001200010800120013001700",
            "000000002301234567890002102026075800010800000001085000D00000000N00000000N00000000N000010000",
            "000000003301234567890003102026081500010745000000000000N00000000N00000000N00000000N001510000",
            "9999999999"
        ]
    );
}
