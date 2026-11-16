// Testes das regras puras. Rodar: node src/telas/cadastros2/regras.teste.ts  (Node 22.6+ remove os tipos sozinho)
import {
  cnpjValido, cpfValido, diasSirene, feriadosPadrao, filtrarPesquisa, gravarCentros, gravarEtiqueta, juntarMensagem, lerCentros,
  lerEtiqueta, menusParaGravar, mudouParaRep, ordenarArvore, pisValido, planoHistorico, resumoAgenda, separarMensagem, dentroPeriodo,
  emailValido, codFilho, ehDescendente, hashSenha, senhaConfere, limitesPeriodo, logsXml,
} from "./regras.ts";

let falhas = 0;
function igual(obtido: unknown, esperado: unknown, nome: string) {
  const a = JSON.stringify(obtido), b = JSON.stringify(esperado);
  if (a !== b) { falhas++; console.error(`FALHOU ${nome}: obtido ${a}, esperado ${b}`); }
}

// Validadores (exemplos inventados da spec 05 §4.4)
igual(pisValido("12045678905"), true, "pis ok");
igual(pisValido("12045678904"), false, "pis dv errado");
igual(pisValido("11111111111"), false, "pis repetido");
igual(pisValido("1204567890"), false, "pis curto");
igual(cpfValido("111.444.777-35"), true, "cpf ok");
igual(cpfValido("111.444.777-36"), false, "cpf dv errado");
igual(cpfValido("000.000.000-00"), false, "cpf repetido");
igual(cnpjValido("11.222.333/0001-81"), true, "cnpj ok");
igual(cnpjValido("11.222.333/0001-80"), false, "cnpj dv errado");
igual(emailValido("a@b.com"), true, "email ok");
igual(emailValido("a@b"), false, "email sem domínio");

// Sirene
igual(diasSirene({ dom: 0, seg: 1, ter: 1, qua: 1, qui: 1, sex: 1, sab: 0, fer: 1 }), "Seg, Ter, Qua, Qui, Sex, Fer", "dias sirene");

// Comprovante da empresa
igual(lerEtiqueta("0,1,0,1,"), { manual: true, flags: [false, true, false, true] }, "etiqueta ler");
igual(lerEtiqueta(null).manual, false, "etiqueta vazia = automático");
igual(gravarEtiqueta(true, [true, false, false, true]), "1,0,0,1,", "etiqueta gravar");
igual(gravarEtiqueta(false, [true, true, true, true]), null, "etiqueta automática");

// Centros de custo
igual(lerCentros("|1|4|"), [1, 4], "centros ler");
igual(gravarCentros(false, [1, 4]), "|1|4|", "centros gravar");
igual(gravarCentros(true, [1]), null, "centros todos");

// Mensagem do visor
igual(juntarMensagem("FELIZ", "ANIVERSARIO"), "FELIZ           ANIVERSARIO", "mensagem juntar");
igual(separarMensagem("FELIZ           ANIVERSARIO"), ["FELIZ", "ANIVERSARIO"], "mensagem separar");
igual(juntarMensagem("SO UMA ", ""), "SO UMA", "mensagem uma linha");

// Agenda
igual(resumoAgenda({ tarefa: 0, enviar_funcionarios: 1, receber_registros: 1 }), "Diariamente, enviar funcionários, receber registros", "resumo agenda");

// Estruturas
const arv = ordenarArvore([
  { id: 3, descricao: "Gerente", cod_estrutura: "1.3" }, { id: 1, descricao: "Diretor", cod_estrutura: "1" },
  { id: 7, descricao: "Encarregado", cod_estrutura: "1.3.7" }, { id: 9, descricao: "Avulsa", cod_estrutura: null },
]);
igual(arv.map((n) => [n.id, n.nivel]), [[9, 0], [1, 0], [3, 1], [7, 2]], "árvore pré-ordem");
igual(codFilho("1.3", 8), "1.3.8", "cod filho");
igual(codFilho(null, 8), "8", "cod raiz");
igual([ehDescendente("1.3.7", "1.3"), ehDescendente("1.30", "1.3")], [true, false], "descendente");

// Histórico de horários
igual(planoHistorico(true, null, 1, []), { fechar: [], abrir: true }, "hist inclusão");
igual(planoHistorico(false, 1, 1, [{ id: 5 }]), { fechar: [], abrir: false }, "hist sem troca");
igual(planoHistorico(false, 1, 2, [{ id: 5 }]), { fechar: [5], abrir: true }, "hist troca");

// Dados enviados ao relógio
igual(mudouParaRep({ nome: "A", obs: "x" }, { nome: "A", obs: "y" }), false, "rep sem mudança");
igual(mudouParaRep({ nome: "A", demissao: null }, { nome: "A", demissao: "2026-01-01T00:00:00" }), true, "rep demissão");

// Feriados padrão
const fp = feriadosPadrao(2026, ["2026-12-25T00:00:00"]);
igual([fp.length, fp[0].data, fp.some((f) => f.descricao === "Natal")], [8, "2026-01-01T00:00:00", false], "feriados padrão");

// Pesquisa
const fs = [{ nome: "Ana Lúcia", n_folha: "10" }, { nome: "Bruno", n_folha: "101" }, { nome: "Luana", n_folha: "2" }];
igual(filtrarPesquisa(fs, { nome: "lu", n_folha: "" }, false).map((f) => f.nome), ["Luana"], "pesquisa começa com");
igual(filtrarPesquisa(fs, { nome: "lu", n_folha: "" }, true).map((f) => f.nome), ["Ana Lúcia", "Luana"], "pesquisa contém sem acento");
igual(filtrarPesquisa(fs, { nome: "", n_folha: "10" }, false).length, 2, "pesquisa folha");

// Menus
igual(menusParaGravar(["mnu2EMPRESA"], ["mnu2HORARIOS", "mnuANTIGO"], new Set(["mnu2EMPRESA", "mnu2HORARIOS"])), ["mnu2EMPRESA", "mnuANTIGO"], "menus preserva desconhecidos");

// Log: período
igual(dentroPeriodo("2026-03-01T07:59:00", "2026-03-01T00:00:00", null, "08:00", ""), false, "log antes da hora inicial");
igual(dentroPeriodo("2026-03-02T07:59:00", "2026-03-01T00:00:00", "2026-03-02T00:00:00", "08:00", "18:00"), true, "log hora só nas pontas");
igual(dentroPeriodo("2026-03-02T18:30:00", null, "2026-03-02T00:00:00", "", "18:00"), false, "log depois da hora final");
igual(limitesPeriodo("2026-03-01T00:00:00", "2026-03-02T00:00:00", "", ""), { de: "2026-03-01T00:00:00", ate: "2026-03-02T23:59:59" }, "limites dia inteiro");
igual(limitesPeriodo(null, null, "08:00", "18:00"), { de: null, ate: null }, "limites sem datas");
igual(logsXml([["Adm", "Insere <batida>", 'a & "b"', "01/03/2026 08:00:00"]]),
  '<?xml version="1.0" encoding="UTF-8"?>\n<logs>\n  <registro><usuario>Adm</usuario><descricao>Insere &lt;batida&gt;</descricao><obs>a &amp; &quot;b&quot;</obs><data_hora>01/03/2026 08:00:00</data_hora></registro>\n</logs>\n',
  "log xml escapa");

// Senhas
const h = await hashSenha("abc");
igual([h.startsWith("sha256:"), h.length], [true, 71], "hash formato");
igual([await senhaConfere(h, "abc"), await senhaConfere(h, "abd"), await senhaConfere("antiga", "antiga"), await senhaConfere(null, "")], [true, false, true, true], "senha confere");

if (falhas) { console.error(`${falhas} falha(s)`); throw new Error("testes falharam"); }
console.log("regras: todos os testes passaram");
