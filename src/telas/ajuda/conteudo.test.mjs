// Testes do conteúdo da Ajuda. Rodar: node --test src/telas/ajuda/conteudo.test.mjs (Node 22.6+)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { CAPITULOS, TOPICOS, buscar, trechos } from "./conteudo.ts";
import { ATALHOS, MENUS } from "../../shell/menus.ts";

test("ids únicos, capítulos válidos e links internos existentes", () => {
  const ids = new Set(TOPICOS.map((t) => t.id));
  assert.equal(ids.size, TOPICOS.length);
  for (const c of CAPITULOS) assert.ok(TOPICOS.some((t) => t.capitulo === c), c);
  for (const t of TOPICOS) {
    assert.ok(CAPITULOS.includes(t.capitulo), t.id);
    for (const v of t.veja ?? []) assert.ok(ids.has(v), `${t.id} -> ${v}`);
  }
});

test("'Abrir a tela' aponta para telas que existem nos menus", () => {
  const telas = new Set(ATALHOS.map((a) => a.tela));
  const andar = (itens) => itens.forEach((i) => { if (i.tela) telas.add(i.tela); if (i.filhos) andar(i.filhos); });
  andar(MENUS);
  for (const t of TOPICOS) if (t.tela) assert.ok(telas.has(t.tela[0]), `${t.id}: ${t.tela[0]}`);
  // Estar no menu não basta: a tela precisa estar registrada num *.tela.tsx (senão "Abrir a tela" não abre nada).
  const fontes = readdirSync(new URL("..", import.meta.url), { recursive: true })
    .filter((f) => f.endsWith(".tela.tsx")).map((f) => readFileSync(new URL(`../${f.replaceAll("\\", "/")}`, import.meta.url), "utf8")).join("\n");
  for (const t of TOPICOS) if (t.tela) assert.ok(fontes.includes(`"${t.tela[0]}"`), `${t.id}: ${t.tela[0]} não registrada`);
});

test("pesquisa ignora acentos e maiúsculas, exige todas as palavras e prioriza o título", () => {
  assert.equal(buscar("  ").length, 0);
  assert.ok(buscar("CALCULOS").some((t) => t.id === "calculos"));
  assert.equal(buscar("tolerancia clt")[0].id, "tolerancia");
  assert.equal(buscar("dsr")[0].id, "dsr");
  assert.ok(buscar("número não encontrado").some((t) => t.id === "rejeitadas"));
  assert.equal(buscar("palavrainexistente").length, 0);
});

test("negrito em **...**", () => {
  assert.deepEqual(trechos("a **b** c"), [["a ", false], ["b", true], [" c", false]]);
  assert.deepEqual(trechos("**x**"), [["x", true]]);
});
