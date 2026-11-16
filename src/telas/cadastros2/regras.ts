// Regras puras dos cadastros (sem acesso a banco/tela) — testadas em regras.teste.ts
// (rodar com: node src/telas/cadastros2/regras.teste.ts).

export const soDigitos = (s: unknown) => String(s ?? "").replace(/\D/g, "");

/** PIS/PASEP: pesos 3,2,9,8,7,6,5,4,3,2; DV = 11 − (soma mod 11), 10/11 → 0 (spec 05 §4.4). */
export function pisValido(pis: string): boolean {
  const d = soDigitos(pis);
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  const s = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2].reduce((t, p, i) => t + p * Number(d[i]), 0);
  const r = 11 - (s % 11);
  return (r >= 10 ? 0 : r) === Number(d[10]);
}

/** DV módulo 11 com os pesos dados: r = soma mod 11; DV = 0 se r < 2, senão 11 − r. */
function dvMod11(digitos: string, pesos: number[]): number {
  const r = pesos.reduce((t, p, i) => t + p * Number(digitos[i]), 0) % 11;
  return r < 2 ? 0 : 11 - r;
}

export function cpfValido(cpf: string): boolean {
  const d = soDigitos(cpf);
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  const dv1 = dvMod11(d, [10, 9, 8, 7, 6, 5, 4, 3, 2]);
  const dv2 = dvMod11(d, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  return dv1 === Number(d[9]) && dv2 === Number(d[10]);
}

export function cnpjValido(cnpj: string): boolean {
  const d = soDigitos(cnpj);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const dv1 = dvMod11(d, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const dv2 = dvMod11(d, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return dv1 === Number(d[12]) && dv2 === Number(d[13]);
}

export const emailValido = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());

export const UFS = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");

/** Sirene: texto "Seg, Ter, ..." dos dias marcados, na ordem da semana. */
export const DIAS_SIRENE: [coluna: string, abrev: string, nome: string][] = [
  ["dom", "Dom", "domingo"], ["seg", "Seg", "segunda-feira"], ["ter", "Ter", "terça-feira"], ["qua", "Qua", "quarta-feira"],
  ["qui", "Qui", "quinta-feira"], ["sex", "Sex", "sexta-feira"], ["sab", "Sáb", "sábado"], ["fer", "Fer", "Feriado"],
];
export function diasSirene(r: Record<string, unknown>): string {
  return DIAS_SIRENE.filter(([c]) => r[c] === 1 || r[c] === true).map(([, a]) => a).join(", ");
}

/** Empresa: `config_etiqueta` = 4 flags "0/1," (Endereço,Bairro,Cidade,Estado); vazio = automático. */
export function lerEtiqueta(v: unknown): { manual: boolean; flags: boolean[] } {
  const partes = String(v ?? "").split(",").filter((x) => x !== "");
  if (partes.length < 4) return { manual: false, flags: [false, false, false, false] };
  return { manual: true, flags: partes.slice(0, 4).map((x) => x === "1") };
}
export const gravarEtiqueta = (manual: boolean, flags: boolean[]) => (manual ? flags.map((f) => (f ? "1," : "0,")).join("") : null);

/** Funcionário: `centro_custos` = "|1|4|" (mesmo formato usado pela comunicação e importação); vazio = todos. */
export const lerCentros = (v: unknown) => String(v ?? "").split("|").filter((x) => x !== "").map(Number);
export const gravarCentros = (todos: boolean, ids: number[]) => (todos || !ids.length ? null : `|${ids.join("|")}|`);

/** Mensagem específica: duas linhas do visor de 16 caracteres; a 1ª é completada com espaços. */
export const LARGURA_VISOR = 16;
export const juntarMensagem = (l1: string, l2: string) => (l2.trim() ? l1.padEnd(LARGURA_VISOR, " ") + l2 : l1).trimEnd();
export function separarMensagem(texto: unknown): [string, string] {
  const t = String(texto ?? "");
  return [t.slice(0, LARGURA_VISOR).trimEnd(), t.slice(LARGURA_VISOR).trim()];
}

/** Agendamento: resumo "Diariamente, enviar funcionários, receber registros". */
export const TAREFAS_AGENDA = ["Diariamente", "Semanalmente", "Mensalmente", "Repetidamente"];
export function resumoAgenda(r: Record<string, unknown>): string {
  const acoes: [string, string][] = [
    ["enviar_data", "enviar data e hora"], ["enviar_funcionarios", "enviar funcionários"], ["enviar_horarios", "horários"],
    ["enviar_acionamentos", "acionamentos"], ["receber_registros", "receber registros"],
  ];
  return [TAREFAS_AGENDA[Number(r.tarefa)] ?? "", ...acoes.filter(([c]) => r[c] === 1).map(([, t]) => t)].filter(Boolean).join(", ");
}

/** Estruturas: hierarquia em `cod_estrutura` = caminho de ids "3.7.12"; `nivel` = profundidade (0 = raiz). */
export type NoEstrutura = { id: number; descricao: string; cod: string; nivel: number };
export function caminhoEstrutura(e: Record<string, unknown>): string {
  return String(e.cod_estrutura ?? "").trim() || String(e.id);
}
/** Ordem de exibição da árvore (pré-ordem; irmãos por descrição). */
export function ordenarArvore(rs: Record<string, unknown>[]): NoEstrutura[] {
  const nos = rs.map((r) => ({ id: Number(r.id), descricao: String(r.descricao ?? ""), cod: caminhoEstrutura(r) }));
  const existe = new Set(nos.map((n) => n.cod));
  const pai = (cod: string) => {
    const p = cod.split(".").slice(0, -1).join(".");
    return p && existe.has(p) ? p : ""; // pai inexistente → vira raiz
  };
  const saida: NoEstrutura[] = [];
  const visitar = (p: string, nivel: number) => {
    for (const n of nos.filter((x) => pai(x.cod) === p).sort((a, b) => a.descricao.localeCompare(b.descricao))) {
      saida.push({ ...n, nivel });
      visitar(n.cod, nivel + 1);
    }
  };
  visitar("", 0);
  return saida;
}
export const ehDescendente = (cod: string, de: string) => cod.startsWith(de + ".");
export const codFilho = (codPai: string | null, id: number) => (codPai ? `${codPai}.${id}` : String(id));

/** Histórico de horários (spec 05 §5.3.2 passo 3). */
export function planoHistorico(novo: boolean, horarioAntigo: unknown, horarioNovo: unknown, abertas: Record<string, unknown>[]) {
  if (novo) return { fechar: [] as unknown[], abrir: true };
  if (horarioAntigo === horarioNovo) return { fechar: [], abrir: false };
  return { fechar: abertas.map((a) => a.id), abrir: true };
}

/** Campos enviados ao relógio: mudou algum → `data_alteracao_portaria = agora`. */
export const CAMPOS_REP = ["nome", "n_pis", "cpf", "n_identificador", "n_provisorio", "empresa_id", "master", "nao_digital", "demissao", "invisivel"];
export function mudouParaRep(antigo: Record<string, unknown> | undefined, novo: Record<string, unknown>): boolean {
  if (!antigo) return true;
  return CAMPOS_REP.some((c) => c in novo && (antigo[c] ?? null) !== (novo[c] ?? null));
}

/** Feriados nacionais de data fixa (Padrões), pulando datas já cadastradas. */
export const FERIADOS_PADRAO: [mmdd: string, descricao: string][] = [
  ["01-01", "Confraternização Universal"], ["04-21", "Tiradentes"], ["05-01", "Dia do Trabalho"], ["09-07", "Independência"],
  ["10-12", "Nossa Senhora Aparecida"], ["11-02", "Finados"], ["11-15", "Proclamação da República"],
  ["11-20", "Dia Nacional de Zumbi e da Consciência Negra"], ["12-25", "Natal"],
];
export function feriadosPadrao(ano: number, datasExistentes: unknown[]) {
  const ja = new Set(datasExistentes.map((d) => String(d ?? "").slice(0, 10)));
  return FERIADOS_PADRAO.map(([md, descricao]) => ({ data: `${ano}-${md}T00:00:00`, descricao })).filter((f) => !ja.has(f.data.slice(0, 10)));
}

/** Pesquisa de funcionário (§4.8): campos preenchidos combinados com E; começa com / contém. */
const norm = (s: unknown) => String(s ?? "").trim().normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
export function filtrarPesquisa<T extends Record<string, unknown>>(lista: T[], criterios: Record<string, string>, qualquerParte: boolean): T[] {
  const ativos = Object.entries(criterios).filter(([, v]) => v.trim() !== "");
  return lista.filter((f) => ativos.every(([c, v]) => (qualquerParte ? norm(f[c]).includes(norm(v)) : norm(f[c]).startsWith(norm(v)))));
}

/** Restrições aos menus: grava os marcados + ids desconhecidos que já estavam no banco. */
export function menusParaGravar(marcados: string[], existentes: string[], conhecidos: Set<string>): string[] {
  return [...new Set([...marcados, ...existentes.filter((m) => !conhecidos.has(m))])];
}

/** Log: filtros de data/hora — hora inicial vale para a data inicial e a final para a data final. */
export function limitesPeriodo(de: string | null, ate: string | null, horaDe: string, horaAte: string) {
  return { de: de ? `${de.slice(0, 10)}T${horaDe || "00:00"}:00` : null, ate: ate ? `${ate.slice(0, 10)}T${horaAte || "23:59"}:59` : null };
}
export function dentroPeriodo(dataHora: string, de: string | null, ate: string | null, horaDe: string, horaAte: string): boolean {
  const l = limitesPeriodo(de, ate, horaDe, horaAte);
  return (!l.de || dataHora >= l.de) && (!l.ate || dataHora <= l.ate);
}

/** Log › Salvar (.xml, spec 05 §6.4): uma <registro> por linha [usuário, descrição, obs, data/hora]. */
export function logsXml(linhas: string[][]): string {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const tags = ["usuario", "descricao", "obs", "data_hora"];
  const regs = linhas.map((l) => `  <registro>${tags.map((t, i) => `<${t}>${esc(l[i] ?? "")}</${t}>`).join("")}</registro>\n`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<logs>\n${regs}</logs>\n`;
}

/** Data ISO "AAAA-MM-DD..."→ comparável; vazio = null. */
export const diaIso = (v: unknown) => (typeof v === "string" && v.length >= 10 ? v.slice(0, 10) : null);

/** Senhas gravadas como "sha256:<hex>" de "ponto-livre:<senha>"; senhas antigas (formato desconhecido) comparam como texto. */
export async function hashSenha(senha: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("ponto-livre:" + senha));
  return "sha256:" + [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export async function senhaConfere(gravada: unknown, digitada: string): Promise<boolean> {
  const g = String(gravada ?? "");
  if (!g) return digitada === "";
  return g.startsWith("sha256:") ? g === (await hashSenha(digitada)) : g === digitada;
}

