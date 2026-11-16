// Regras puras dos relatórios (spec 08): formatação, datas, paginação e critérios de seleção.
// Sem React nem Tauri, para poder ser testado com `node regras.teste.ts`.

// ---------- Horas (§1.6) ----------

/** "HH:MM", "-HH:MM", "189:30" → minutos; vazio/inválido → null. */
export function minutos(v: unknown): number | null {
  const m = /^\s*(-?)(\d+):(\d{2})\s*$/.exec(String(v ?? ""));
  if (!m) return null;
  const t = Number(m[2]) * 60 + Number(m[3]);
  return m[1] ? -t : t;
}

/** Minutos → "HH:MM" (mínimo 2 dígitos na hora, "-" à frente quando negativo). */
export function fmtHHMM(min: number): string {
  const a = Math.abs(Math.round(min));
  const s = `${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
  return min < 0 ? "-" + s : s;
}

/** Minutos → horas decimais com vírgula, meio-para-cima no centésimo. */
export function fmtDecimal(min: number): string {
  const c = Math.floor((Math.abs(min) * 100) / 60 + 0.5);
  const s = `${Math.floor(c / 100)},${String(c % 100).padStart(2, "0")}`;
  return min < 0 ? "-" + s : s;
}

/** Percentual com 2 casas e vírgula; previsto 0 → "0,00". */
export function percentual(parte: number, todo: number): string {
  if (!todo) return "0,00";
  return ((parte / todo) * 100).toFixed(2).replace(".", ",");
}

// ---------- Datas ----------

/** "AAAA-MM-DD..." → "dd/mm/aaaa"; vazio → "". */
export function dataBr(iso: unknown): string {
  const s = String(iso ?? "");
  return s.length >= 10 ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : "";
}

/** "dd/mm/aaaa" válida → "AAAA-MM-DD"; senão null. */
export function brParaDia(d: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(d.trim());
  if (!m) return null;
  const dt = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
  return dt.getUTCDate() === +m[1] && dt.getUTCMonth() === +m[2] - 1 ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

const utc = (dia: string) => Date.UTC(+dia.slice(0, 4), +dia.slice(5, 7) - 1, +dia.slice(8, 10));
const paraDia = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function somarDias(dia: string, n: number): string {
  return paraDia(utc(dia) + n * 86400000);
}

/** Datas "AAAA-MM-DD" de `ini` a `fim`, inclusive. */
export function diasEntre(ini: string, fim: string): string[] {
  const r: string[] = [];
  for (let t = utc(ini); t <= utc(fim); t += 86400000) r.push(paraDia(t));
  return r;
}

export function difDias(ini: string, fim: string): number {
  return Math.round((utc(fim.slice(0, 10)) - utc(ini.slice(0, 10))) / 86400000);
}

/** 1 = segunda … 7 = domingo (mesma numeração de `horarios.dia_semana`). */
export function diaSemana(dia: string): number {
  return ((new Date(utc(dia)).getUTCDay() + 6) % 7) + 1;
}

export const SIGLA_DIA = ["", "SEG", "TER", "QUA", "QUI", "SEX", "SÁB", "DOM"];
export const NOME_DIA = ["", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado", "domingo"];

/** Valida o período digitado (§1.7.4); devolve a mensagem de erro ou as datas. */
export function validarPeriodo(de: string, ate: string): { erro: string } | { de: string; ate: string } {
  const a = brParaDia(de), b = brParaDia(ate);
  if (!a || !b || a > b) return { erro: "Informe um período válido." };
  if (difDias(a, b) > 365) return { erro: "O período não pode ser maior que um ano." };
  return { de: a, ate: b };
}

/** Filtro de aniversário "dd/mm" com virada de ano (§5.1). Sem nascimento nunca passa. */
export function aniversarioNoIntervalo(nascimento: unknown, de: string, ate: string): boolean {
  const n = String(nascimento ?? "");
  if (n.length < 10) return false;
  const chave = (dd: string, mm: string) => Number(mm) * 100 + Number(dd);
  const v = chave(n.slice(8, 10), n.slice(5, 7));
  const [d1, m1] = de.split("/"), [d2, m2] = ate.split("/");
  const a = chave(d1, m1), b = chave(d2, m2);
  return a <= b ? v >= a && v <= b : v >= a || v <= b;
}

// ---------- Ordenação ----------

/** Só dígitos dos dois lados → compara como número; senão texto sem caixa/acento. */
export function compararNatural(a: unknown, b: unknown): number {
  const x = String(a ?? "").trim(), y = String(b ?? "").trim();
  if (/^\d+$/.test(x) && /^\d+$/.test(y)) return Number(x) - Number(y);
  return x.localeCompare(y, "pt-BR", { sensitivity: "base" });
}

// ---------- Paginação (§1.4) ----------

export type BlocoBase = {
  altura: number; // mm
  /** Não deixar sozinho no fim da página (vai junto com o próximo). */
  manter?: boolean;
  /** Começa sempre em página nova. */
  quebra?: boolean;
  /** Blocos repetidos no topo da página quando este bloco cai numa página nova por falta de espaço. */
  continuacao?: BlocoBase[];
};

/** Distribui os blocos em páginas de `util` mm. */
export function paginar<B extends BlocoBase>(blocos: B[], util: number): B[][] {
  const paginas: B[][] = [[]];
  let y = 0;
  const nova = () => { paginas.push([]); y = 0; };
  blocos.forEach((b, i) => {
    let pag = paginas[paginas.length - 1];
    if (b.quebra && pag.length) nova();
    pag = paginas[paginas.length - 1];
    const teste = b.altura + (b.manter && blocos[i + 1] ? blocos[i + 1].altura : 0);
    if (y + teste > util && pag.length) {
      nova();
      for (const r of (b.continuacao ?? []) as B[]) { paginas[paginas.length - 1].push(r); y += r.altura; }
    }
    paginas[paginas.length - 1].push(b);
    y += b.altura;
  });
  return paginas.filter((p, i) => p.length || i === 0);
}

/** Altura estimada (mm) de um texto com quebra de linha.
 *  shortcut: largura de caractere monoespaçado (pior caso) em vez de medir no DOM; medir se sobrar espaço demais. */
export function alturaTexto(texto: string, largura: number, pt = 8): number {
  const porLinha = Math.max(1, Math.floor(largura / (pt * 0.212)));
  const linhas = texto.split(/\r?\n/).reduce((s, l) => s + Math.max(1, Math.ceil(l.length / porLinha)), 0);
  return Math.ceil(linhas * pt * 0.45 * 10) / 10;
}

// ---------- Inconsistências (§4.1) ----------

export type Comparador = { ativo: boolean; op: "superior" | "inferior"; limite: number };

export function comparar(v: number | null, c: Comparador): boolean {
  if (!c.ativo) return true;
  if (v === null) return false;
  return c.op === "superior" ? v > c.limite : v < c.limite;
}

/** Minutos entre a última batida do dia anterior e a primeira do dia. */
export function interjornada(ultimaAnterior: number | null, primeira: number | null): number | null {
  if (ultimaAnterior === null || primeira === null) return null;
  return 24 * 60 - ultimaAnterior + primeira;
}

/** Batidas-hora presentes nas células Ent/Saí do dia. */
export function horasDasCelulas(celulas: (string | null)[]): number[] {
  return celulas.map((c) => minutos(String(c ?? "").replace(/[^\d:]/g, ""))).filter((m): m is number => m !== null);
}

// ---------- Espelho de ponto (§3.2.4) ----------

export type Marcacao = { hora: string; tipo: number; motivo: string };

export type LinhaEspelho = { dia: string; marcacoes: string; jornada: string[]; ch: string; trat?: Marcacao };

/** Linhas de um dia do espelho; [] quando o dia deve ser omitido. */
export function linhasEspelho(dia: string, originais: string[], tratamentos: Marcacao[], jornada: string[], ch: string): LinhaEspelho[] {
  if (!originais.length && !tratamentos.length && !jornada.some((j) => j)) return [];
  const grupos: string[] = [];
  for (let i = 0; i < originais.length; i += 12) grupos.push(originais.slice(i, i + 12).join(" "));
  const n = Math.max(grupos.length, tratamentos.length, 1);
  const r: LinhaEspelho[] = [];
  for (let k = 0; k < n; k++) {
    r.push({ dia: k ? "" : dia, marcacoes: grupos[k] ?? "", jornada: k ? [] : jornada, ch: k ? "" : ch, trat: tratamentos[k] });
  }
  return r;
}

export const LETRA_TRATAMENTO: Record<number, string> = { 1: "I", 2: "P", 3: "D" };

// ---------- Ocorrências (§4.2) ----------

/** SUB-TOTAL de "Agrupado por Justificativa": funcionários distintos. */
export function funcionariosDistintos(linhas: { funcionario: number }[]): number {
  return new Set(linhas.map((l) => l.funcionario)).size;
}

// ---------- Extrato do banco de horas (§3.4) ----------

/** Subperíodos de [de, ate]: corte no último dia do mês (`dia` = null) ou todo dia `dia` (1–31). */
export function dividirPeriodos(de: string, ate: string, dia: number | null): [string, string][] {
  const r: [string, string][] = [];
  let ini = de;
  while (ini <= ate) {
    let ano = +ini.slice(0, 4), mes = +ini.slice(5, 7);
    let corte = "";
    for (;;) {
      const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
      const d = dia === null ? ultimo : Math.min(dia, ultimo);
      corte = `${ano}-${String(mes).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      if (corte >= ini) break;
      mes++;
      if (mes > 12) { mes = 1; ano++; }
    }
    const fim = corte < ate ? corte : ate;
    r.push([ini, fim]);
    ini = somarDias(fim, 1);
  }
  return r;
}

// ---------- Batidas rejeitadas (§4.5) ----------

export type Rejeitada = { identificador: string; data: string; hora: string; equipamento: string; motivo: string };

/** Linha de largura fixa do arquivo de rejeitadas; curta demais → null. */
export function lerRejeitada(linha: string): Rejeitada | null {
  if (linha.length < 44) return null;
  return {
    identificador: linha.slice(0, 21).trim(),
    data: linha.slice(21, 31).trim(),
    hora: linha.slice(32, 37).trim(),
    equipamento: linha.slice(38, 43).trim(),
    motivo: linha.slice(44).trim(),
  };
}

// ---------- Escalas cíclicas (§6.1) ----------

/** Número do horário do dia numa escala: ciclos em sequência a partir de `dataBase`, cada um por `duracao` dias. */
export function horarioDaEscala(itens: { ciclo: number; horario_num: number; duracao: number }[], dataBase: string, dia: string): number | null {
  const ord = [...itens].sort((a, b) => a.ciclo - b.ciclo);
  const tamanho = ord.reduce((s, i) => s + Math.max(1, i.duracao || 1), 0);
  if (!tamanho) return null;
  let p = ((difDias(dataBase, dia) % tamanho) + tamanho) % tamanho;
  for (const i of ord) {
    const d = Math.max(1, i.duracao || 1);
    if (p < d) return i.horario_num;
    p -= d;
  }
  return null;
}

// ---------- Documentos ----------

/** CNPJ 99.999.999/9999-99 ou, se `cpf`, 999.999.999-99; fora do tamanho → como está. */
export function fmtDocumento(v: unknown, cpf = false): string {
  const d = String(v ?? "").replace(/\D/g, "");
  if (cpf && d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  if (!cpf && d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  return String(v ?? "");
}

// ---------- Cartão ponto (§3.1.2) ----------

/** Larguras (mm) das colunas de dados do cartão e o tamanho da fonte; null = não cabe na página. */
export function larguraColunasCartao(n: number, paisagem: boolean): { larguras: number[]; fonte: number } | null {
  const L = paisagem ? 235 : 148, limite = paisagem ? 16 : 10;
  if (n <= limite) {
    const w = Array<number>(n).fill(14);
    if (n) w[n - 1] = Math.min(20, L - 14 * (n - 1));
    return { larguras: w, fonte: 8.25 };
  }
  if (n * 10 > L) return null;
  return { larguras: Array<number>(n).fill(L / n), fonte: 7 };
}

/** Altura da linha de dia: 4,5 mm; 4,0 mm se só assim o funcionário cabe numa página (§1.4). */
export function alturaLinhaDia(dias: number, fixo: number, util: number): number {
  return fixo + (dias + 1) * 4.5 > util && fixo + (dias + 1) * 4 <= util ? 4 : 4.5;
}

/** Hoje (data local) em "AAAA-MM-DD". */
export function hojeDia(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// ---------- Absenteísmo (§4.3) ----------

/** Minutos de ausência atribuídos à justificativa `nome` num dia.
 *  `celulas` = Ent.1..Saí.5 do dia; `previsto` = entrada1..saida5 do horário do dia.
 *  Dia inteiro (todas as células preenchidas são a justificativa) → `valorDia` se houver, senão a carga prevista;
 *  parcial → soma dos pares previstos cujas duas células são a justificativa. */
export function horasJustificativa(celulas: (string | null)[], nome: string, previsto: (string | null)[], valorDia: number | null): number {
  const eh = (c: string | null | undefined) => String(c ?? "").trim().toLowerCase() === nome.trim().toLowerCase();
  if (!celulas.some(eh)) return 0;
  let cobertos = 0, total = 0;
  for (let i = 0; i + 1 < previsto.length; i += 2) {
    const a = minutos(previsto[i]), b = minutos(previsto[i + 1]);
    if (a === null || b === null) continue;
    const dur = b >= a ? b - a : b + 1440 - a;
    total += dur;
    if (eh(celulas[i]) && eh(celulas[i + 1])) cobertos += dur;
  }
  const inteiro = celulas.filter((c) => String(c ?? "").trim()).every(eh);
  return inteiro ? valorDia ?? total : cobertos;
}

// ---------- Inconsistências (§4.1) ----------

/** Batidas incompletas: nº ímpar de horas ou menos que as previstas; texto (justificativa/folga/feriado) nunca é incompleto. */
export function marcacaoIncompleta(celulas: (string | null)[], previstas: number): boolean {
  const preenchidas = celulas.filter((c) => String(c ?? "").trim());
  if (preenchidas.some((c) => minutos(String(c).replace(/[^\d:]/g, "")) === null)) return false;
  const n = preenchidas.length;
  return n % 2 === 1 || (n > 0 && n < previstas);
}
