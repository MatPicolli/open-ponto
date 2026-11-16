// Testes das regras puras. Rodar: node --test src/telas/horarios/util.test.mjs (Node 22.6+)
import { test } from "node:test";
import assert from "node:assert/strict";
import * as u from "./util.ts";

test("carga do dia soma pares e vira a meia-noite (spec 05 §5.2.2)", () => {
  assert.equal(u.cargaDia({ entrada1: "08:00", saida1: "12:00", entrada2: "13:12", saida2: "18:00" }), 528); // 08:48
  assert.equal(u.minParaHora(528), "08:48");
  assert.equal(u.cargaDia({ entrada1: "22:00", saida1: "05:00" }), 420); // 07:00
  assert.equal(u.cargaDia({ entrada1: "08:00", saida1: null, entrada2: "13:00", saida2: "17:00" }), 240);
  assert.equal(u.cargaDia({ entrada1: "08:00", saida1: "12:00", extra: 1 }), null);
  assert.equal(u.cargaDia({ entrada1: "08:00", saida1: "12:00", folga: 1 }), null);
  assert.equal(u.cargaDia({}), null);
});

test("horas e validações", () => {
  assert.equal(u.horaParaMin("-00:30"), -30);
  assert.equal(u.horaParaMin("08:61"), null);
  assert.equal(u.minParaHora(-90), "-01:30");
  assert.equal(u.horaRelogio("23:59"), true);
  assert.equal(u.horaRelogio("24:00"), false);
  assert.equal(u.acrescimoValido("-00:30"), true);
  assert.equal(u.acrescimoValido("00:15"), true);
  assert.equal(u.acrescimoValido("0:15"), false);
});

test("estado do dia alterna normal → Extra → Folga → normal", () => {
  assert.deepEqual(u.proximoEstadoDia({ extra: 0, folga: 0 }), { extra: 1, folga: 0 });
  assert.deepEqual(u.proximoEstadoDia({ extra: 1, folga: 0 }), { extra: 0, folga: 1 });
  assert.deepEqual(u.proximoEstadoDia({ extra: 0, folga: 1 }), { extra: 0, folga: 0 });
});

test("copiar segunda replica horas/tolerâncias mas não Extra/Folga", () => {
  const dias = [{ entrada1: "08:00", t_extra: "5", extra: 0 }, ...Array.from({ length: 6 }, () => ({ entrada1: "09:00", extra: 1 }))];
  const r = u.copiarSegunda(dias);
  assert.equal(r[3].entrada1, "08:00");
  assert.equal(r[3].t_extra, "5");
  assert.equal(r[3].extra, 1);
  assert.equal(r[3].saida5, null);
});

test("valor do DSR padrão = média da carga de seg a sáb com expediente", () => {
  const h = { entrada1: "08:00", saida1: "12:00", entrada2: "13:00", saida2: "17:00" };
  const dias = [h, h, h, h, h, { entrada1: "08:00", saida1: "12:00" }, { extra: 1 }];
  assert.equal(u.mediaCargaUteis(dias), Math.round((480 * 5 + 240) / 6));
  assert.equal(u.mediaCargaUteis([]), 0);
});

test("seções de extras seguem o Acumular (captura com (Úteis + Sáb.) e (Dom. + Fer.))", () => {
  const nomes = u.secoesExtras(7).map((s) => s.nome);
  assert.deepEqual(nomes, [
    "Gerais", "Dias Úteis", "Domingos", "Dia Especial", "Folgas",
    "Noturnas - Dias Úteis", "Noturnas - Domingos", "Noturnas - Folgas", "Banco de Horas",
    "Intervalo - Dias Úteis", "Intervalo - Domingos", "Intervalo - Folgas", "Divisões Noturnas",
  ]);
  const indep = u.secoesExtras(0);
  assert.equal(indep.length, 1 + 4 + 2 + 5 + 1 + 5 + 1);
  assert.equal(indep.find((s) => s.nome === "Noturnas - Folgas").codigo, 14);
  assert.equal(indep.find((s) => s.nome === "Intervalo - Sábados").codigo, 21);
  assert.equal(indep.find((s) => s.nome === "Folgas").codigo, 5);
  assert.deepEqual(u.secoesExtras(3).filter((s) => s.codigo !== undefined && s.codigo < 10).map((s) => s.codigo), [0, 4, 5]);
});

test("rótulos das faixas", () => {
  assert.deepEqual(u.rotulosFaixas(3, [2, 5, 5]), ["De 0 até", "De 2 até", "Acima de"]);
  assert.deepEqual(u.rotulosFaixas(1, []), ["Acima de"]);
});

test("cores no formato 0x00BBGGRR", () => {
  assert.equal(u.corVbParaCss(0x0000ff), "#ff0000");
  assert.equal(u.corVbParaCss(0xff0000), "#0000ff");
  assert.equal(u.cssParaCorVb("#00ff00"), 0x00ff00);
  assert.equal(u.cssParaCorVb("#ff0000"), 0x0000ff);
  assert.equal(u.cssParaCorVb("#000000"), 1);
});

test("datas do período, dia da semana e cópia entre meses", () => {
  assert.deepEqual(u.diasDoPeriodo("2026-02-27", "2026-03-02"), ["2026-02-27", "2026-02-28", "2026-03-01", "2026-03-02"]);
  assert.equal(u.diaSemana("2026-03-02"), 1); // segunda
  assert.equal(u.diaSemana("2026-03-01"), 7); // domingo
  const m = u.mapaCopiaMes("01/26", "02/26");
  assert.equal(m.length, 28);
  assert.deepEqual(m[0], ["2026-01-01", "2026-02-01"]);
  assert.equal(u.mapaCopiaMes("13/26", "02/26"), null);
});

test("perguntas: ordem por grupo e vizinho para as setas", () => {
  const ps = [
    { id: 1, grupo: "B", ordem: 2 }, { id: 2, grupo: "A", ordem: 1 }, { id: 3, grupo: "B", ordem: 1 },
  ];
  const o = u.ordenarPerguntas(ps);
  assert.deepEqual(o.map((p) => p.id), [3, 1, 2]);
  assert.equal(u.vizinhoNoGrupo(o, 0, 1).id, 1);
  assert.equal(u.vizinhoNoGrupo(o, 1, 1), null);
  assert.equal(u.vizinhoNoGrupo(o, 0, -1), null);
});

test("perguntas: próxima ordem conta linhas ainda sem id e ignora só a pergunta em edição", () => {
  const todas = [{ id: 1, grupo: "Médico", ordem: 3 }, { id: 2, grupo: "Outro", ordem: 9 }];
  assert.equal(u.proximaOrdem(todas, "MEDICO"), 4);
  assert.equal(u.proximaOrdem(todas, "medico", 1), 1);
  // lote de "Padrões" montado em memória: cada nova pergunta do grupo recebe a ordem seguinte
  const lote = [];
  for (const d of ["A", "B", "C"]) lote.push({ grupo: "NOVO", descricao: d, ordem: u.proximaOrdem(lote, "NOVO") });
  assert.deepEqual(lote.map((p) => p.ordem), [1, 2, 3]);
});

test("nome de coluna mix", () => {
  assert.equal(u.erroNomeMix("Not.Tot.", []), null);
  assert.match(u.erroNomeMix("", []), /obrigatório/);
  assert.match(u.erroNomeMix("12345678901", []), /10/);
  assert.match(u.erroNomeMix("not.tot.", ["Not.Tot."]), /Já existe/);
  assert.match(u.erroNomeMix("Normais", []), /coluna/);
});

test("configs e escala", () => {
  assert.equal(u.cfgNum("", 20), 20);
  assert.equal(u.cfgNum("52,5", 60), 52.5);
  assert.equal(u.cfgBool(true), "True");
  assert.equal(u.sim("True"), true);
  assert.equal(u.tamanhoEscala([{ duracao: 2 }, { duracao: "3" }]), 5);
  assert.equal(u.proximoNumero([1, 5, 3]), 6);
  assert.equal(u.proximoNumero([]), 1);
});

test("layout do arquivo de coleta exige identificador, data e hora (spec 04 B4.2)", () => {
  const ok = { identificador: [1, 8], data: [9, 10], hora: [20, 5] };
  assert.equal(u.erroLayoutColeta(ok), null);
  assert.equal(u.erroLayoutColeta({ ...ok, identificador: [0, 8] }), "Você deve configurar o posicionamento do nº identificador corretamente.");
  assert.equal(u.erroLayoutColeta({ ...ok, data: [9, 0] }), "Você deve configurar o posicionamento da data corretamente.");
  assert.equal(u.erroLayoutColeta({ ...ok, hora: [NaN, 5] }), "Você deve configurar o posicionamento da hora corretamente.");
});
