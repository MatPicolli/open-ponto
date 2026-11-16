// Testes das regras da calculadora. Rodar: node --test src/telas/manutencao/calculadora.test.mjs (Node 22.6+)
import { test } from "node:test";
import assert from "node:assert/strict";
import * as c from "./calculadora.ts";

const r = (e) => { const v = c.avaliar(e); return v && c.fmtValor(v); };

test("operações da calculadora de horas (spec 06 §11.2)", () => {
  assert.equal(r("02:00*83"), "166:00");
  assert.equal(r("150:30+10:45"), "161:15");
  assert.equal(r("01:00-02:30"), "-01:30");
  assert.equal(r("8+02:30"), "10:30"); // número em soma = horas inteiras
  assert.equal(r("10:00/3"), "03:20");
  assert.equal(r("10:01/3"), "03:20"); // minutos para baixo
  assert.equal(r("07:30/02:30"), "3");
  assert.equal(r("10:00/03:00"), "3,33");
  assert.equal(r("01:30*1,5"), "02:15");
  assert.equal(r("10:00/0"), null);
  assert.equal(r("01:00*02:00"), null);
  assert.equal(r("01:00+"), null);
  assert.equal(r("-01:00+03:00"), "02:00");
  assert.equal(r("01:75"), null);
  assert.equal(c.exprHistorico("02:00*83"), "02:00 * 83");
});

test("cálculo de jornadas com hora noturna reduzida (spec 06 §11.3)", () => {
  const j = c.jornada(20 * 60, 2 * 60, 22 * 60, 5 * 60, 52.5);
  assert.equal(j.normais, 120);
  assert.equal(j.not, 240);
  assert.equal(c.fmtJornada(j.notRed, "horas"), "04:34");
  assert.equal(c.fmtJornada(j.normNot, "horas"), "06:00");
  assert.equal(c.fmtJornada(j.normNotRed, "horas"), "06:34");
  assert.equal(c.fmtJornada(j.notRed, "minutos"), "274,29");
  assert.equal(c.fmtJornada(j.normNot, "decimais"), "6,00");
  // madrugada depois da meia-noite e jornada só diurna
  assert.equal(c.jornada(3 * 60, 9 * 60, 22 * 60, 5 * 60, 60).not, 120);
  assert.deepEqual(c.jornada(8 * 60, 17 * 60, 22 * 60, 5 * 60, 60).not, 0);
});
