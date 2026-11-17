// Testes das regras puras. Rodar: node --test src/telas/movimentacoes/regras.test.mjs (Node 22.6+)
import { test } from "node:test";
import assert from "node:assert/strict";
import * as r from "./regras.ts";

test("normalizarHora segue as formas da spec 06 §0.3", () => {
  assert.equal(r.normalizarHora("8"), "08:00");
  assert.equal(r.normalizarHora("13"), "13:00");
  assert.equal(r.normalizarHora("800"), "08:00");
  assert.equal(r.normalizarHora("130"), "01:30");
  assert.equal(r.normalizarHora("0745"), "07:45");
  assert.equal(r.normalizarHora(" 7:05 "), "07:05");
  assert.equal(r.normalizarHora("24:00"), null);
  assert.equal(r.normalizarHora("1260"), null);
  assert.equal(r.normalizarHora("abc"), null);
});

test("mascaraHoraDigitando põe os dois-pontos depois de uma hora válida", () => {
  assert.equal(r.mascaraHoraDigitando("0"), "0");
  assert.equal(r.mascaraHoraDigitando("08"), "08:");
  assert.equal(r.mascaraHoraDigitando("0800"), "08:00", "colado de uma vez");
  assert.equal(r.mascaraHoraDigitando("23"), "23:");
  assert.equal(r.mascaraHoraDigitando("80"), "80", "80 não é hora: fica para virar 08:00 no 800");
  assert.equal(r.mascaraHoraDigitando("800"), "800");
  assert.equal(r.mascaraHoraDigitando("08:3"), "08:3", "já tem dois-pontos");
  assert.equal(r.mascaraHoraDigitando("Fe"), "Fe", "justificativa não é mexida");
  // o resultado digitado continua sendo entendido
  assert.deepEqual(r.interpretarBatida(r.mascaraHoraDigitando("0800"), []), { hora: "08:00" });
});

test("interpretarBatida aceita prefixo único de justificativa", () => {
  const js = ["Atestad", "Atraso", "Folga"];
  assert.deepEqual(r.interpretarBatida("0800", js), { hora: "08:00" });
  assert.deepEqual(r.interpretarBatida("fol", js), { justificativa: "Folga" });
  assert.deepEqual(r.interpretarBatida("at", js), { erro: "Hora inválida" });
  assert.deepEqual(r.interpretarBatida("atestad", js), { justificativa: "Atestad" });
  assert.deepEqual(r.interpretarBatida("99:99", js), { erro: "Hora inválida" });
});

test("normalizarQuantidade: sinal, zero vira nulo, inválido undefined", () => {
  assert.equal(r.normalizarQuantidade("-1:30", true), "-01:30");
  assert.equal(r.normalizarQuantidade("+130", true), "01:30");
  assert.equal(r.normalizarQuantidade("2", true), "02:00");
  assert.equal(r.normalizarQuantidade("0:00", true), null);
  assert.equal(r.normalizarQuantidade("", true), null);
  assert.equal(r.normalizarQuantidade("-01:00", false), undefined);
  assert.equal(r.normalizarQuantidade("1:75", true), undefined);
  assert.equal(r.normalizarQuantidade("120:00", false), "120:00");
});

test("minutos e formatos", () => {
  assert.equal(r.minutos("168:00"), 10080);
  assert.equal(r.minutos("-01:30"), -90);
  assert.equal(r.minutos(""), null);
  assert.equal(r.fmtHhmm(10080), "168:00");
  assert.equal(r.fmtHhmm(-90), "-01:30");
  assert.equal(r.fmtDecimal(90), "1,50");
  assert.equal(r.fmtDecimal(-45), "-0,75");
});

test("datas e rótulos", () => {
  assert.deepEqual(r.diasEntre("2026-02-27", "2026-03-02"), ["2026-02-27", "2026-02-28", "2026-03-01", "2026-03-02"]);
  assert.equal(r.rotuloData("2026-09-14", false), "14/09/26 - seg");
  assert.equal(r.rotuloData("2026-09-07", true), "07/09/26 - fer");
  assert.equal(r.brParaDia("31/02/2026"), null);
  assert.equal(r.brParaDia("01/03/2026"), "2026-03-01");
  assert.deepEqual(r.mesCorrente("2026-02-10"), ["2026-02-01", "2026-02-28"]);
  assert.ok(r.periodoValido("2026-01-01", "2026-12-31"));
  assert.ok(!r.periodoValido("2026-01-02", "2026-01-01"));
  assert.ok(!r.periodoValido("2026-01-01", "2027-01-02"));
});

test("feriadoAplica: vínculo vazio vale para todos; preenchido precisa casar", () => {
  const f = { empresa_id: 1, departamento_id: 5, cidade_empresa_id: 9 };
  assert.ok(r.feriadoAplica({ empresas: [], departamentos: [], cidades: [] }, f));
  assert.ok(r.feriadoAplica({ empresas: [1], departamentos: [], cidades: [9] }, f));
  assert.ok(!r.feriadoAplica({ empresas: [2], departamentos: [], cidades: [] }, f));
});

test("ordenarColunas segue colunas_sequencia e mantém o resto na ordem original", () => {
  const nomes = ["Normais", "Faltas", "Extras", "DSR"];
  assert.deepEqual(r.ordenarColunas([0, 1, 2, 3], nomes, ["DSR", "Faltas"]), [3, 1, 0, 2]);
  assert.deepEqual(r.ordenarColunas([0, 1, 2, 3], nomes, []), [0, 1, 2, 3]);
});

test("passaConsistencia (spec 06 §3.7)", () => {
  const c = (modo, comparacao = "qualquer", limite = "") => ({ coluna: "Faltas", modo, comparacao, limite });
  assert.ok(r.passaConsistencia(c("branco"), ""));
  assert.ok(!r.passaConsistencia(c("branco"), "01:00"));
  assert.ok(r.passaConsistencia(c("valor"), "00:10"));
  assert.ok(r.passaConsistencia(c("valor", "maior", "03:00"), "03:30"));
  assert.ok(!r.passaConsistencia(c("valor", "maior", "03:00"), "02:00"));
  assert.ok(!r.passaConsistencia(c("valor", "menor", "03:00"), ""));
  assert.ok(r.passaConsistencia(c("valor", "menor", "03:00"), "02:00"));
  assert.ok(r.passaConsistencia(null, "x"));
});

test("filtros especiais do Ponto Diário", () => {
  const dia = { batidas: ["08:00", "12:00", "13:30", null], memoria: ["08:00", "12:00", "13:00", "17:00"], refeicao: false, normais: 240, carga: 480 };
  assert.ok(r.passaFiltroEspecial("falta_marcacoes", dia, ""));
  assert.ok(r.passaFiltroEspecial("incompleta", dia, ""));
  assert.ok(r.passaFiltroEspecial("intervalo_maior", dia, "01:00"));
  assert.ok(!r.passaFiltroEspecial("intervalo_menor", dia, "01:00"));
  assert.ok(!r.passaFiltroEspecial("branco", dia, ""));
  assert.ok(r.passaFiltroEspecial("branco", { ...dia, batidas: ["Atestad", null] }, ""));
});

test("colunaDiario mapeia valores legados", () => {
  assert.equal(r.colunaDiario("9", 3), "Carga");
  assert.equal(r.colunaDiario("7", 1), "Faltas");
  assert.equal(r.colunaDiario(null, 2), "Extras");
  assert.equal(r.colunaDiario("DSR", 0), "DSR");
});

test("copiasEvento (spec 06 §8.3)", () => {
  assert.deepEqual(r.copiasEvento("2026-10-05", "Vale Transporte", 2, 30, false, true), [
    { data: "2026-11-04", obs: "Vale Transporte 2/3" },
    { data: "2026-12-04", obs: "Vale Transporte 3/3" },
  ]);
  assert.deepEqual(r.copiasEvento("2026-01-31", "X", 1, 30, true, false), [{ data: "2026-02-28", obs: "X" }]);
});

test("numeroBr", () => {
  assert.equal(r.numeroBr("1.234,50"), 1234.5);
  assert.equal(r.numeroBr("40"), 40);
  assert.equal(r.numeroBr("abc"), null);
  assert.equal(r.fmtNumero(40), "40,00");
});

test("gruposSalvar: alterações sem motivo primeiro, depois uma chamada por motivo", () => {
  const g = r.gruposSalvar({
    valores: { saida1: "12:00", fdados_saida1: 7, entrada1: "08:00", saida2: null, compensado: 1 },
    motivos: { entrada1: "Relógio parado", saida2: "Relógio parado" },
  });
  assert.deepEqual(g, [
    { valores: { saida1: "12:00", fdados_saida1: 7, compensado: 1 } },
    { valores: { entrada1: "08:00", saida2: null }, motivo: "Relógio parado" },
  ]);
});

test("foraTolerancia (spec 06 §3.4): direção da tolerância, dia sem carga e justificativa", () => {
  const mem = { mem_entrada1: "08:00", mem_saida1: "12:00", mem_entrada2: "13:00", mem_saida2: "17:00", t_extra: 5, t_falta: 10 };
  const d = r.foraTolerancia({ ...mem, entrada1: "07:54", saida1: "11:51", entrada2: "13:10", saida2: "17:05" });
  assert.deepEqual(d.slice(0, 4), [true, false, false, false]);
  assert.deepEqual(r.foraTolerancia({ ...mem, entrada1: "08:11", saida1: "11:49", entrada2: "12:56", saida2: "17:06" }).slice(0, 4), [true, true, false, true]);
  assert.deepEqual(r.foraTolerancia({ entrada1: "08:00", saida1: null }).slice(0, 2), [true, false]);
  assert.deepEqual(r.foraTolerancia({ ...mem, entrada1: "08:00", saida1: "Atestad" }).slice(0, 2), [true, false]);
  assert.ok(r.foraTolerancia(null).every((x) => !x));
  // turno noturno: entrada às 23:55 prevista 00:00 (antecipação de 5) e saída 00:03 prevista 23:55 (atraso de 8)
  const noite = { mem_entrada1: "00:00", mem_saida1: "23:55", t_extra: 5, t_falta: 5 };
  assert.deepEqual(r.foraTolerancia({ ...noite, entrada1: "23:55", saida1: "00:03" }).slice(0, 2), [false, true]);
});

test("horarioVigente: histórico que cobre o dia, senão o do cadastro", () => {
  const h = [
    { horario_numero: 2, data_inicio: "2026-01-01T00:00:00", data_fim: "2026-05-31T00:00:00" },
    { horario_numero: 3, data_inicio: "2026-06-01T00:00:00", data_fim: null },
  ];
  assert.equal(r.horarioVigente(h, "2026-03-10", 1), 2);
  assert.equal(r.horarioVigente(h, "2026-07-10", 1), 3);
  assert.equal(r.horarioVigente(h, "2025-12-31", 1), 1);
  assert.equal(r.horarioVigente([], "2026-01-01", null), null);
});

test("situacaoEnvio (spec 06 §4.2.1)", () => {
  const hoje = "2026-11-16";
  assert.equal(r.situacaoEnvio({ alt_data: "2026-01-01T00:00:00" }, undefined, hoje), "I");
  assert.equal(r.situacaoEnvio({ alt_data: "2026-03-01T10:00:00" }, { data_envio: "2026-02-01T00:00:00" }, hoje), "A");
  assert.equal(r.situacaoEnvio({ alt_data: "2026-01-01T00:00:00" }, { data_envio: "2026-02-01T00:00:00" }, hoje), null);
  assert.equal(r.situacaoEnvio({ demissao: "2026-10-01T00:00:00" }, { data_envio: "2026-02-01T00:00:00", exclusao: 0 }, hoje), "E");
  assert.equal(r.situacaoEnvio({ invisivel: 1 }, undefined, hoje), null);
  assert.equal(r.situacaoEnvio({ demissao: "2026-12-01T00:00:00" }, undefined, hoje), "I");
});
