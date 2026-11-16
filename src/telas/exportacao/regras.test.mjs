// Testes das regras puras. Rodar: node --test src/telas/exportacao/regras.test.mjs (Node 22.6+)
import { test } from "node:test";
import assert from "node:assert/strict";
import * as r from "./regras.ts";

test("máscara de texto/número (§1.2)", () => {
  assert.equal(r.mascara("123", "eeeee"), "123  ");
  assert.equal(r.mascara("123", "ddddd"), "  123");
  assert.equal(r.mascara("123", "00000"), "00123");
  assert.equal(r.mascara("123456", "000"), "123456");
  assert.equal(r.mascara("-5", "000"), "-005");
  assert.equal(r.mascara("123", "s"), "123");
  assert.equal(r.mascara("abcdef", "aaa"), "abc");
});

test("máscaras de data e hora (§1.3, §1.4)", () => {
  assert.equal(r.mascaraData([2026, 10, 1], "ddmmyy"), "011026");
  assert.equal(r.mascaraData([2026, 10, 1], "dd/MM/yyyy"), "01/10/2026");
  assert.equal(r.mascaraHora(485, "hh:mm"), "08:05");
  assert.equal(r.mascaraHora(485, "hhmm"), "0805");
});

test("exemplo de batidas usa o layout na ordem (§7.5)", () => {
  const l = [{ campo: 5, formato: "s" }, { campo: 10, formato: "2" }, { campo: 0, formato: "dd/mm/yyyy" }, { campo: 10, formato: "2" }, { campo: 1, formato: "hh:mm" }];
  assert.equal(r.exemploBatida(l), "123\t\t02/10/2026\t\t08:00");
  assert.equal(r.exemploBatida([{ campo: 2, formato: "E|S" }, { campo: 7, formato: "0000" }, { campo: 6, formato: "00000" }]), "E000100045");
});

test("validação e tamanho dos campos do layout de cálculos", () => {
  assert.equal(r.validarCampoLayout("", "000"), "Selecione o campo corretamente");
  assert.equal(r.validarCampoLayout(9, ""), "Preencha a configuração do campo corretamente");
  assert.equal(r.validarCampoLayout(9, "#00"), "Preencha a configuração do campo corretamente");
  assert.equal(r.validarCampoLayout(9, "000000"), null);
  assert.equal(r.validarCampoLayout(11, "."), null);
  assert.equal(r.validarCampoLayout(5, ""), null);
  assert.equal(r.tamanhoCampo(9, "000000"), "6");
  assert.equal(r.tamanhoCampo(9, "s"), "var.");
  assert.equal(r.tamanhoCampo(5, "3"), "3");
  assert.equal(r.tamanhoCampo(19, "1|0"), "1");
  assert.equal(r.tamanhoCampo(0, "RM FOLHA"), "—");
});

test("exemplo do layout de cálculos usa os dados fictícios (§4.7) nos layouts de fábrica", () => {
  const c = (comando, valor) => ({ comando, valor });
  assert.equal(r.exemploLayout([c(9, "000000"), c(1, "000"), c(11, "H"), c(7, "ddd"), c(11, "."), c(6, "00")]), "000123015H  8.30");
  assert.equal(
    r.exemploLayout([c(0, "*** DataInicio(ddmmyyyy)"), c(11, "0000"), c(9, "000000"), c(1, "000"), c(19, "1|0"), c(15, "000000000"), c(14, "00")]),
    "0000000123015100000000830",
  );
  assert.equal(
    r.exemploLayout([c(2, "000000"), c(11, "00000"), c(4, "ddmmyy"), c(3, "ddmmyy"), c(11, "00000000000000"), c(1, "000"), c(8, "00000000000000"), c(18, "00000"), c(11, "F")]),
    "00000100000010126310126000000000000000150000000000051000045F",
  );
  assert.equal(r.exemploLayout([c(25, ""), c(5, "2"), c(26, "s"), c(12, "000"), c(13, "00")]), "31/01/2026  NOME DO FUNCIONARIO00000");
});

test("gravar layout: exclui o que saiu, renumera ordem e repete nome/tipo", () => {
  const antigos = [{ id: 1, nome: "X" }, { id: 2, nome: "X" }, { id: 3, nome: "X" }];
  const ops = r.opsGravarLayout("Y", 2, [{ id: 3, comando: 9, valor: "000" }, { comando: 11, valor: ";" }, { id: 1, comando: 1, valor: "00" }], antigos);
  assert.deepEqual(ops, [
    { op: "excluir", tabela: "layouts", chave: { id: 2 } },
    { op: "salvar", tabela: "layouts", registro: { id: 3, nome: "Y", comando: 9, valor: "000", ordem: 1, orientacao_layout: 2 } },
    { op: "salvar", tabela: "layouts", registro: { nome: "Y", comando: 11, valor: ";", ordem: 2, orientacao_layout: 2 } },
    { op: "salvar", tabela: "layouts", registro: { id: 1, nome: "Y", comando: 1, valor: "00", ordem: 3, orientacao_layout: 2 } },
  ]);
});

test("gravar layout de batidas recria as linhas com id = ordem", () => {
  const ops = r.opsGravarBatidas([{ id: 1, campo: 5, formato: "s" }], [{ campo: 0, formato: "dd" }, { campo: 5, formato: "s" }]);
  assert.deepEqual(ops.map((o) => o.op), ["excluir", "salvar", "salvar"]);
  assert.deepEqual(ops[0].chave, { id: 1, campo: 5, formato: "s" });
  assert.deepEqual(ops[2].registro, { id: 2, campo: 5, formato: "s" });
});

test("layouts distintos e datas", () => {
  const ls = r.layoutsDistintos([{ nome: "b", orientacao_layout: 1 }, { nome: "A", orientacao_layout: 0 }, { nome: "b", orientacao_layout: 1 }]);
  assert.deepEqual(ls, [{ nome: "A", tipo: 0 }, { nome: "b", tipo: 1 }]);
  assert.equal(r.paraIso("01/10/2026"), "2026-10-01");
  assert.equal(r.paraIso("2026-10-01T00:00:00"), "2026-10-01");
  assert.equal(r.pastaDe("C:\\a\\b.txt"), "C:\\a");
  assert.equal(r.pastaDe("b.txt"), "");
});
