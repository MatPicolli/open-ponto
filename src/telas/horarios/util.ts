// Regras puras das telas de horários, escalas e configurações (spec 05 §5.2–§5.5, §6.1, §6.9, §6.11).
// Sem React nem Tauri: testadas em util.test.mjs (node --test).
import { normalizar } from "../../componentes/formato.ts";

export type Linha = Record<string, unknown>;

export const DIAS = ["segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado", "domingo"];
export const DIAS_CURTOS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
export const BATIDAS = ["entrada1", "saida1", "entrada2", "saida2", "entrada3", "saida3", "entrada4", "saida4", "entrada5", "saida5"];
export const TITULOS_BATIDA = ["Entrada 1", "Saída 1", "Entrada 2", "Saída 2", "Entrada 3", "Saída 3", "Entrada 4", "Saída 4", "Entrada 5", "Saída 5"];

const dd = (n: number) => String(n).padStart(2, "0");
export const sim = (v: unknown) => v === 1 || v === true || v === "1" || v === "True";

/** "08:30" → 510 (aceita 3 dígitos de hora); vazio/inválido → null. */
export function horaParaMin(h: unknown): number | null {
  const m = /^(-?)(\d{1,3}):(\d{2})$/.exec(String(h ?? "").trim());
  if (!m || Number(m[3]) > 59) return null;
  const v = Number(m[2]) * 60 + Number(m[3]);
  return m[1] ? -v : v;
}

/** 510 → "08:30"; negativo leva "-". */
export function minParaHora(min: number): string {
  const a = Math.abs(Math.round(min));
  return `${min < 0 ? "-" : ""}${dd(Math.floor(a / 60))}:${dd(a % 60)}`;
}

/** Hora do relógio válida (00:00–23:59). */
export const horaRelogio = (h: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(h);

/** Tempo +/- do horário: "±hh:mm" (ex. "-00:30", "00:15"). */
export const acrescimoValido = (s: string) => /^[+-]?\d{2}:[0-5]\d$/.test(s);

/**
 * Carga do dia (spec 05 §5.2.2): soma (saída − entrada) dos pares completos; saída menor que a entrada
 * vira a meia-noite (+24h). Dia Extra/Folga ou sem pares → null.
 */
export function cargaDia(d: Linha): number | null {
  if (sim(d.extra) || sim(d.folga)) return null;
  let total = 0;
  let algum = false;
  for (let i = 1; i <= 5; i++) {
    const e = horaParaMin(d["entrada" + i]);
    const s = horaParaMin(d["saida" + i]);
    if (e === null || s === null) continue;
    algum = true;
    total += s >= e ? s - e : s + 1440 - e;
  }
  return algum ? total : null;
}

/** Valor do DSR padrão de um horário novo: média da carga dos dias de segunda a sábado com expediente. */
export function mediaCargaUteis(dias: Linha[]): number {
  const cargas = dias.slice(0, 6).map(cargaDia).filter((c): c is number => c !== null && c > 0);
  return cargas.length ? Math.round(cargas.reduce((a, b) => a + b, 0) / cargas.length) : 0;
}

/** Estado do dia ao clicar no rótulo: normal → Extra → Folga → normal. */
export function proximoEstadoDia(d: Linha): { extra: number; folga: number } {
  if (sim(d.extra)) return { extra: 0, folga: 1 };
  if (sim(d.folga)) return { extra: 0, folga: 0 };
  return { extra: 1, folga: 0 };
}

/** Colunas por dia que "Copiar de Segunda até Domingo" replica (não copia o estado Extra/Folga). */
export const COLUNAS_COPIAR_DIA = [
  ...BATIDAS, ...BATIDAS.map((b) => "tipo_" + b),
  "Acrescimo", "t_extra", "t_falta", "almoco_livre", "compensado", "neutro", "fechamento", "grupo_extras", "somar_t",
];

export function copiarSegunda(dias: Linha[]): Linha[] {
  const seg = dias[0];
  return dias.map((d, i) => (i === 0 ? d : { ...d, ...Object.fromEntries(COLUNAS_COPIAR_DIA.map((c) => [c, seg[c] ?? null])) }));
}

/** Próximo número livre de horário (max + 1). */
export const proximoNumero = (nums: number[]) => (nums.length ? Math.max(...nums) + 1 : 1);

// ---------- Tipos de marcação (diálogo Tipo, §5.2.6) ----------
// shortcut: códigos 2..5 são PROPOSTA da spec (INCERTO); trocar aqui quando houver banco do original com tipos pintados.
export const TIPOS = {
  normal: 1, livre: 2, preAssinalado: 3, extraAnterior: 4, extraPosterior: 5,
} as const;
export const COR_TIPO: Record<number, string> = { 2: "#2E9B2E", 3: "#1F3AB5", 4: "#8A8A00", 5: "#D010C0" };
/** Cor do texto da célula de horário; o tipo 1 (padrão) usa a cor normal, salvo "Tolerância" na outra orientação. */
export function corTipo(tipo: unknown, legislacao: number): string | undefined {
  const t = Number(tipo ?? 1);
  if (t === 1) return legislacao === 1 ? "#E0201C" : undefined;
  return COR_TIPO[t];
}

// ---------- Faixas de extras (§5.2.5) ----------
export type Secao = { nome: string; codigo?: number };

export const ACUMULOS = [
  "Independentes", "Úteis + Sábados", "Úteis + Sábados + Domingos", "Úteis + Sáb. + Dom. + Feriados",
  "Sábados + Domingos", "Sábados + Domingos + Feriados", "Domingos + Feriados",
  "(Úteis + Sáb.) e (Dom. + Fer.)", "(Úteis + Dom.) e (Sáb. + Fer.)",
];
// Grupos de categorias (0 úteis, 1 sáb, 2 dom, 3 fer) que cada "Acumular" junta; só a 1ª de cada grupo tem seção.
const GRUPOS: number[][][] = [[], [[0, 1]], [[0, 1, 2]], [[0, 1, 2, 3]], [[1, 2]], [[1, 2, 3]], [[2, 3]], [[0, 1], [2, 3]], [[0, 2], [1, 3]]];
const BASE: [string, number][] = [["Dias Úteis", 0], ["Sábados", 1], ["Domingos", 2], ["Feriados", 3]];

/**
 * Seções da lista lateral do diálogo de extras, conforme "Acumular".
 * Códigos de `faixas.dia_semana`: 0–3 base, 4 Dia Especial, 5 Folgas; Noturnas 10–14 e Intervalo 20–24
 * (úteis, sáb, dom, fer, folgas — códigos ≥ 10 são PROPOSTA da spec 01 §11.2).
 */
export function secoesExtras(acumulo: number): Secao[] {
  const ocultas = new Set((GRUPOS[acumulo] ?? []).flatMap((g) => g.slice(1)));
  const base = BASE.filter(([, c]) => !ocultas.has(c));
  const derivadas = (prefixo: string, desloc: number): Secao[] => [
    ...base.map(([n, c]) => ({ nome: `${prefixo} - ${n}`, codigo: desloc + c })),
    { nome: `${prefixo} - Folgas`, codigo: desloc + 4 },
  ];
  return [
    { nome: "Gerais" },
    ...base.map(([nome, codigo]) => ({ nome, codigo })),
    { nome: "Dia Especial", codigo: 4 },
    { nome: "Folgas", codigo: 5 },
    ...derivadas("Noturnas", 10),
    { nome: "Banco de Horas" },
    ...derivadas("Intervalo", 20),
    { nome: "Divisões Noturnas" },
  ];
}

/** Linha padrão de `faixas` para um horário/categoria novos (valores observados no banco real). */
export const faixaPadrao = (horario_num: number, dia_semana: number): Linha => ({
  horario_num, dia_semana, controle: 0, n_faixa: 1, v0: 0, per0: 0, limite_extras: 1320, ignorar_faixa_banco_horas: 0, ignorar_mult: 0,
});
export const CATEGORIAS_PADRAO = [0, 1, 2, 3, 5];

/** Rótulos das linhas da grade de faixas: "De 0 até", "De X até"…, "Acima de". */
export function rotulosFaixas(n: number, horas: (number | null)[]): string[] {
  return Array.from({ length: n }, (_, i) =>
    i === n - 1 ? "Acima de" : i === 0 ? "De 0 até" : `De ${horas[i - 1] ?? 0} até`);
}

// ---------- Cores (escala mensal) ----------
/** Cor do banco no formato Win32 0x00BBGGRR → "#rrggbb". */
export function corVbParaCss(n: number): string {
  const r = n & 255, g = (n >> 8) & 255, b = (n >> 16) & 255;
  return "#" + [r, g, b].map((x) => x.toString(16).padStart(2, "0")).join("");
}
/** "#rrggbb" → inteiro 0x00BBGGRR. Preto vira 1 porque 0 significa "fora da paleta". */
export function cssParaCorVb(c: string): number {
  const v = parseInt(c.slice(1), 16);
  return Math.max(1, ((v & 255) << 16) | (v & 0xff00) | ((v >> 16) & 255));
}

// ---------- Datas ("AAAA-MM-DD") ----------
export function diasDoPeriodo(ini: string, fim: string): string[] {
  const out: string[] = [];
  const d = new Date(Date.UTC(+ini.slice(0, 4), +ini.slice(5, 7) - 1, +ini.slice(8, 10)));
  const f = Date.UTC(+fim.slice(0, 4), +fim.slice(5, 7) - 1, +fim.slice(8, 10));
  while (d.getTime() <= f && out.length < 400) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}
export function ultimoDiaMes(ano: number, mes: number): number {
  return new Date(Date.UTC(ano, mes, 0)).getUTCDate();
}
/** 1 = segunda … 7 = domingo (numeração de `horarios.dia_semana`). */
export function diaSemana(dia: string): number {
  const w = new Date(Date.UTC(+dia.slice(0, 4), +dia.slice(5, 7) - 1, +dia.slice(8, 10))).getUTCDay();
  return w === 0 ? 7 : w;
}
/**
 * "Copiar para outro mês" da escala mensal: para cada dia do mês de origem ("MM/AA") devolve o dia
 * correspondente no destino; dias que não existem no destino (ex. 31) ficam de fora.
 */
export function mapaCopiaMes(origem: string, destino: string): [string, string][] | null {
  const p = (s: string) => {
    const m = /^(\d{2})\/(\d{2})$/.exec(s.trim());
    return m && +m[1] >= 1 && +m[1] <= 12 ? { ano: 2000 + +m[2], mes: +m[1] } : null;
  };
  const o = p(origem), d = p(destino);
  if (!o || !d) return null;
  const nd = ultimoDiaMes(d.ano, d.mes);
  const out: [string, string][] = [];
  for (let dia = 1; dia <= ultimoDiaMes(o.ano, o.mes); dia++) {
    if (dia > nd) break;
    out.push([`${o.ano}-${dd(o.mes)}-${dd(dia)}`, `${d.ano}-${dd(d.mes)}-${dd(dia)}`]);
  }
  return out;
}

// ---------- Perguntas adicionais (§6.9) ----------
// shortcut: a lista padrão do original continua abaixo da área visível da captura (INCERTO); completar quando conhecida.
export const PERGUNTAS_PADRAO: [grupo: string, descricao: string, tamanho: number][] = [
  ["FISIONOMIA", "COR DA PELE", 50], ["FISIONOMIA", "ALTURA", 5], ["FISIONOMIA", "PESO", 5],
  ["INFO. MEDICA", "TIPO SANGÜÍNEO", 50], ["INFO. MEDICA", "ALERGIAS", 50], ["INFO. MEDICA", "MEDICAÇÃO EM USO", 50],
  ["INFO. MEDICA", "DEFICIÊNCIA FÍSICA", 50], ["INFO. MEDICA", "FUMANTE (SIM/NÃO)", 50],
  ["INFO. MEDICA", "DATA EXAME MÉDICO ADMISSIONAL", 10], ["INFO. MEDICA", "DATA EXAME MÉDICO PERIÓDICO", 10],
  ["GERAL", "FILHOS", 50], ["GERAL", "NOME DO(A) CÔNJUGE", 50], ["GERAL", "GRAU DE ESCOLARIDADE", 50],
  ["GERAL", "INDICAÇÃO", 50], ["GERAL", "ADVERTÊNCIAS", 50], ["GERAL", "SUSPENSÕES", 50], ["GERAL", "CERTIFICADOS", 50],
];

/** Ordena perguntas por grupo (na ordem em que o grupo aparece pela 1ª vez por id) e depois por `ordem`. */
export function ordenarPerguntas<T extends Linha>(ps: T[]): T[] {
  const primeiro = new Map<string, number>();
  for (const p of [...ps].sort((a, b) => Number(a.id) - Number(b.id))) {
    const g = String(p.grupo ?? "");
    if (!primeiro.has(g)) primeiro.set(g, Number(p.id));
  }
  return [...ps].sort((a, b) =>
    (primeiro.get(String(a.grupo ?? ""))! - primeiro.get(String(b.grupo ?? ""))!) || Number(a.ordem ?? 0) - Number(b.ordem ?? 0) || Number(a.id) - Number(b.id));
}

/**
 * Próxima `ordem` dentro do grupo (sem diferenciar maiúsculas/acentos). `ignorar` = id da pergunta em edição;
 * linhas ainda sem id (lote de "Padrões" sendo montado) contam.
 */
export function proximaOrdem(todas: Linha[], grupo: string, ignorar?: unknown): number {
  const doGrupo = todas.filter((p) => normalizar(p.grupo) === normalizar(grupo) && (ignorar === undefined || p.id !== ignorar));
  return Math.max(0, ...doGrupo.map((p) => Number(p.ordem ?? 0))) + 1;
}

/** Vizinho de mesmo grupo para as setas de Ordem (−1 acima, +1 abaixo); null se não há. */
export function vizinhoNoGrupo<T extends Linha>(ordenadas: T[], i: number, dir: -1 | 1): T | null {
  const v = ordenadas[i + dir];
  return v && v.grupo === ordenadas[i]?.grupo ? v : null;
}

// ---------- Colunas Mix (spec 06 §18, spec 02 §9) ----------
/** Colunas de tempo da tela Cálculos que podem compor um mix (ids originais). */
export const COLUNAS_MIXAVEIS = [
  "Normais", "Faltas", "Extras", "DSR", "DSR.Deb", "Not.", "ExNot", "Ajuste", "Abono2", "Abono3", "Abono4",
  "Adian.", "Atras.", "Carga", "JustPa.", "T+/-", "BTotal", "BCred.", "BDeb.", "BAjus.",
];

/** Valida o nome de um mix: obrigatório, até 10 caracteres, único e diferente de coluna existente. */
export function erroNomeMix(nome: string, outrosMix: string[]): string | null {
  const n = nome.trim();
  if (!n) return 'O campo "Nome" é obrigatório.';
  if (n.length > 10) return "O nome deve ter no máximo 10 caracteres.";
  const igual = (a: string) => a.toLowerCase() === n.toLowerCase();
  if (outrosMix.some(igual)) return "Já existe um registro com este Nome.";
  if (COLUNAS_MIXAVEIS.some(igual)) return "O nome não pode ser igual ao de uma coluna de cálculo.";
  return null;
}

// ---------- Configurações (§6.11) ----------
export const cfgBool = (v: boolean) => (v ? "True" : "False");
/** Valor numérico de config com padrão (vazio/ausente → padrão). */
export function cfgNum(v: unknown, padrao: number): number {
  const n = Number(String(v ?? "").replace(",", "."));
  return v === null || v === undefined || String(v).trim() === "" || Number.isNaN(n) ? padrao : n;
}

/** Duração total da escala cíclica (Σ duração dos ciclos). */
export const tamanhoEscala = (ciclos: { duracao: unknown }[]) => ciclos.reduce((a, c) => a + (Number(c.duracao) || 0), 0);

/** Posição (início 1-based, tamanho) dos campos obrigatórios do arquivo de coleta (spec 04 B4.2). */
export type Posicoes = { identificador: [number, number]; data: [number, number]; hora: [number, number] };
export function erroLayoutColeta(p: Posicoes): string | null {
  const nomes: [keyof Posicoes, string][] = [["identificador", "nº identificador"], ["data", "data"], ["hora", "hora"]];
  for (const [k, nome] of nomes) {
    const [ini, tam] = p[k];
    if (!(ini >= 1 && tam >= 1)) return `Você deve configurar o posicionamento ${k === "identificador" ? "do" : "da"} ${nome} corretamente.`;
  }
  return null;
}
