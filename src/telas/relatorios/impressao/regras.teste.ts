// Testes das regras dos relatórios. Rodar:  node src/telas/relatorios/impressao/regras.teste.ts
// (Node 22.18+/24 executa TypeScript direto; não há dependência de framework de testes.)
import {
  aniversarioNoIntervalo, compararNatural, comparar, dividirPeriodos, fmtDecimal, fmtHHMM, funcionariosDistintos,
  horarioDaEscala, interjornada, lerRejeitada, linhasEspelho, minutos, paginar, percentual, validarPeriodo, diaSemana, fmtDocumento, larguraColunasCartao, alturaLinhaDia, horasJustificativa, marcacaoIncompleta,
} from "./regras.ts";

let falhas = 0, total = 0;
function igual(obtido: unknown, esperado: unknown, nome: string) {
  total++;
  const a = JSON.stringify(obtido), b = JSON.stringify(esperado);
  if (a !== b) { falhas++; console.error(`FALHOU ${nome}: obtido ${a}, esperado ${b}`); }
}

// §1.6
for (const [m, s] of [[0, "00:00"], [75, "01:15"], [11370, "189:30"], [-90, "-01:30"], [-30, "-00:30"], [-600, "-10:00"]] as const) {
  igual(fmtHHMM(m), s, `fmtHHMM ${m}`);
  igual(minutos(s), m === 0 ? 0 : m, `minutos ${s}`);
}
for (const [m, s] of [[11370, "189,50"], [20, "0,33"], [-90, "-1,50"], [1, "0,02"]] as const) igual(fmtDecimal(m), s, `decimal ${m}`);
igual(minutos("Férias"), null, "minutos texto");

// §1.7
igual(validarPeriodo("10/10/2026", "01/10/2026"), { erro: "Informe um período válido." }, "período invertido");
igual(validarPeriodo("01/01/2026", "05/01/2027"), { erro: "O período não pode ser maior que um ano." }, "período longo");
igual(validarPeriodo("01/10/2026", "31/10/2026"), { de: "2026-10-01", ate: "2026-10-31" }, "período ok");
igual(compararNatural("10", "9") > 0, true, "natural numérico");
igual(compararNatural("A10", "A9") < 0, true, "natural texto");
igual(diaSemana("2026-10-12"), 1, "12/10/2026 é segunda");

// §1.4: cartão 31 dias = 1 página; bloco que não cabe vai para a próxima com continuação.
const cartao = [{ altura: 64 }, ...Array.from({ length: 31 }, () => ({ altura: 4.5 })), { altura: 4.5 }, { altura: 42 }];
igual(paginar(cartao, 257).length, 1, "cartão em 1 página");
const cont = { altura: 6 };
const longo = [{ altura: 100, quebra: true }, ...Array.from({ length: 50 }, () => ({ altura: 4, continuacao: [cont] }))];
const pags = paginar(longo, 257);
igual(pags.length, 2, "transborda para 2 páginas");
igual(pags[1][0], cont, "continuação no topo");
igual(paginar([{ altura: 10 }, { altura: 10, quebra: true }], 257).length, 2, "quebra antes");
igual(paginar([{ altura: 250 }, { altura: 5, manter: true }, { altura: 5 }], 257).map((p) => p.length), [1, 2], "manter com próximo");

// §3.4
igual(dividirPeriodos("2026-09-01", "2026-10-31", null), [["2026-09-01", "2026-09-30"], ["2026-10-01", "2026-10-31"]], "último dia do mês");
igual(dividirPeriodos("2026-10-01", "2026-10-31", 10), [["2026-10-01", "2026-10-10"], ["2026-10-11", "2026-10-31"]], "todo dia 10");
igual(dividirPeriodos("2026-09-01", "2026-10-31", 10), [["2026-09-01", "2026-09-10"], ["2026-09-11", "2026-10-10"], ["2026-10-11", "2026-10-31"]], "todo dia 10, 2 meses");
igual(dividirPeriodos("2026-02-01", "2026-03-10", 31)[0], ["2026-02-01", "2026-02-28"], "dia 31 em fevereiro");

// §3.2.4
const quatorze = Array.from({ length: 14 }, (_, i) => `0${Math.floor(i / 6) + 7}:${String(i * 4).padStart(2, "0")}`);
igual(linhasEspelho("05/10", quatorze, [], [], "0001").length, 2, "14 marcações = 2 linhas");
igual(linhasEspelho("05/10", ["08:00"], [{ hora: "1", tipo: 1, motivo: "" }, { hora: "2", tipo: 1, motivo: "" }, { hora: "3", tipo: 3, motivo: "" }], [], "0001").length, 3, "3 tratamentos");
igual(linhasEspelho("05/10", [], [], ["", ""], "0000"), [], "dia vazio omitido");

// §4.1 interjornada 22:30 → 07:00
const ij = interjornada(minutos("22:30"), minutos("07:00"));
igual(ij, 510, "interjornada");
igual(comparar(ij, { ativo: true, op: "inferior", limite: 660 }), true, "inferior a 11:00");
igual(comparar(ij, { ativo: true, op: "superior", limite: 660 }), false, "superior a 11:00");
igual(comparar(null, { ativo: true, op: "inferior", limite: 660 }), false, "indefinido não entra");

// §4.2
const atestad = [{ funcionario: 1 }, { funcionario: 1 }, { funcionario: 2 }];
const ferias = [1, 2, 3, 4].map(() => ({ funcionario: 3 }));
igual([funcionariosDistintos(atestad), funcionariosDistintos(ferias)], [2, 1], "subtotais por justificativa");

// §4.3
igual(percentual(20 * 60, 168 * 60), "11,90", "absenteísmo sem faltas");
igual(percentual(28 * 60, 168 * 60), "16,67", "absenteísmo com faltas");

// §5.1
igual(aniversarioNoIntervalo("1990-01-05T00:00:00", "20/12", "10/01"), true, "aniversário virada entra");
igual(aniversarioNoIntervalo("1990-01-15T00:00:00", "20/12", "10/01"), false, "aniversário virada fora");
igual(aniversarioNoIntervalo(null, "01/01", "31/12"), false, "sem nascimento");

// §4.5
const linha = "12345678901".padEnd(21) + "05/10/2026 08:01 1     Batida duplicada";
igual(lerRejeitada(linha), { identificador: "12345678901", data: "05/10/2026", hora: "08:01", equipamento: "1", motivo: "Batida duplicada" }, "rejeitada");
igual(lerRejeitada("curta"), null, "rejeitada curta");

// §6.1 escala 2 dias do horário 1, 1 dia do horário 2
const esc = [{ ciclo: 1, horario_num: 1, duracao: 2 }, { ciclo: 2, horario_num: 2, duracao: 1 }];
igual(["2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04", "2026-09-30"].map((d) => horarioDaEscala(esc, "2026-10-01", d)), [1, 1, 2, 1, 2], "escala cíclica");

igual([fmtDocumento("12345678000199"), fmtDocumento("12345678901", true), fmtDocumento("x")], ["12.345.678/0001-99", "123.456.789-01", "x"], "documento");

igual(larguraColunasCartao(9, false)?.larguras, [14, 14, 14, 14, 14, 14, 14, 14, 20], "9 colunas retrato");
igual(larguraColunasCartao(12, false)?.fonte, 7, "12 colunas fonte menor");
igual(larguraColunasCartao(15, false), null, "15 colunas não cabem");
// §1.4: 31 dias, bloco 64 + rodapé 42 cabe a 4,5; com termos (+12) cai para 4,0.
igual(alturaLinhaDia(31, 64 + 42, 257), 4.5, "linhas 4,5");
igual(alturaLinhaDia(31, 64 + 54, 257), 4, "linhas 4,0 com termos");

// §4.3: dia inteiro de atestado = carga prevista (8:00); manhã = 4:00; valor_dia fixo prevalece.
const prev = ["08:00", "12:00", "13:00", "17:00"];
igual(horasJustificativa(["Atestad", "Atestad", "Atestad", "Atestad"], "atestad", prev, null), 480, "atestado dia inteiro");
igual(horasJustificativa(["Atestad", "Atestad", "13:02", "17:00"], "Atestad", prev, null), 240, "atestado manhã");
igual(horasJustificativa(["Férias", "Férias", "Férias", "Férias"], "Férias", prev, 440), 440, "valor dia");
igual(horasJustificativa(["08:00", "12:00"], "Férias", prev, null), 0, "sem justificativa");
igual(marcacaoIncompleta(["08:00", "12:00", "13:00"], 4), true, "ímpar");
igual(marcacaoIncompleta(["08:00", "12:00"], 4), true, "menos que previstas");
igual(marcacaoIncompleta(["08:00*", "12:00", "13:00", "17:00"], 4), false, "completa");
igual(marcacaoIncompleta(["Férias", "Férias"], 4), false, "justificativa");
igual(marcacaoIncompleta([], 4), false, "sem batidas");

console.log(`${total - falhas}/${total} testes passaram`);
if (falhas) throw new Error(`${falhas} teste(s) falharam`);
