// Regras puras das telas de movimentação (spec 06): sem React nem Tauri, testadas em regras.test.mjs.
// Datas aqui são "AAAA-MM-DD" (dia); o banco guarda "AAAA-MM-DDT00:00:00" (use diaParaBanco).

export const POSICOES = ["entrada1", "saida1", "entrada2", "saida2", "entrada3", "saida3", "entrada4", "saida4", "entrada5", "saida5"];
export const TITULOS_POSICAO = ["Entrada 1", "Saída 1", "Entrada 2", "Saída 2", "Entrada 3", "Saída 3", "Entrada 4", "Saída 4", "Entrada 5", "Saída 5"];
/** Atributos que acompanham a hora de uma posição quando ela muda de coluna (spec 06 §1.9). */
export const ATRIBUTOS_POSICAO = ["fdados_", "equip_", "bac_", "auto_"];

export const ehHora = (v: unknown): v is string => typeof v === "string" && /^\d{2}:\d{2}$/.test(v);

const doisDig = (n: number) => String(n).padStart(2, "0");

/** Hora digitada numa célula de batida (spec 06 §0.3). Devolve "HH:MM" ou null se inválida. */
export function normalizarHora(texto: string): string | null {
  const s = texto.replace(/\s/g, "");
  let h: number, m: number;
  let r: RegExpExecArray | null;
  if ((r = /^(\d{1,2}):(\d{2})$/.exec(s))) [h, m] = [Number(r[1]), Number(r[2])];
  else if (/^\d{1,2}$/.test(s)) [h, m] = [Number(s), 0];
  else if (/^\d{3}$/.test(s)) [h, m] = [Number(s[0]), Number(s.slice(1))];
  else if (/^\d{4}$/.test(s)) [h, m] = [Number(s.slice(0, 2)), Number(s.slice(2))];
  else return null;
  return h <= 23 && m <= 59 ? `${doisDig(h)}:${doisDig(m)}` : null;
}

export type EntradaBatida = { hora: string } | { justificativa: string } | { erro: string };

/** Hora ou nome (prefixo único, sem diferenciar caixa) de justificativa digitado numa célula de batida. */
export function interpretarBatida(texto: string, justificativas: string[]): EntradaBatida {
  const hora = normalizarHora(texto);
  if (hora) return { hora };
  const t = texto.trim().toLowerCase();
  if (t && !/^[\d:]+$/.test(t)) {
    const exata = justificativas.find((j) => j.toLowerCase() === t);
    if (exata) return { justificativa: exata };
    const achadas = justificativas.filter((j) => j.toLowerCase().startsWith(t));
    if (achadas.length === 1) return { justificativa: achadas[0] };
  }
  return { erro: "Hora inválida" };
}

/**
 * Máscara de hora enquanto se digita numa célula de batida (spec 06 §0.3): depois de 2 dígitos que
 * formam uma hora válida (00–23) entra o ":" — "08" → "08:", "0800" (colado) → "08:00".
 * Texto com letras (justificativa) e horas acima de 23 ("800" = 08:00) ficam como estão.
 */
export function mascaraHoraDigitando(v: string): string {
  if (!/^\d{2,4}$/.test(v) || Number(v.slice(0, 2)) > 23) return v;
  return `${v.slice(0, 2)}:${v.slice(2)}`;
}

/** Quantidade de horas (Ajuste/Abonos). `sinal` aceita negativo. Vazio/zero → null; inválido → undefined. */
export function normalizarQuantidade(texto: string, sinal: boolean): string | null | undefined {
  const s = texto.replace(/\s/g, "");
  if (s === "") return null;
  const r = /^([+-]?)(?:(\d{1,3}):(\d{2})|(\d{1,4}))$/.exec(s);
  if (!r || (r[1] === "-" && !sinal)) return undefined;
  let h: number, m: number;
  if (r[2] !== undefined) [h, m] = [Number(r[2]), Number(r[3])];
  else {
    const d = r[4];
    if (d.length <= 2) [h, m] = [Number(d), 0];
    else [h, m] = [Number(d.slice(0, d.length - 2)), Number(d.slice(-2))];
  }
  if (m > 59) return undefined;
  if (h === 0 && m === 0) return null;
  return `${r[1] === "-" ? "-" : ""}${doisDig(h)}:${doisDig(m)}`;
}

/** "HH:MM", "-HH:MM", "168:00" → minutos; vazio/inválido → null. */
export function minutos(v: unknown): number | null {
  if (typeof v !== "string") return null;
  const r = /^\s*([+-]?)(\d+):(\d{2})\s*$/.exec(v);
  if (!r) return null;
  const n = Number(r[2]) * 60 + Number(r[3]);
  return r[1] === "-" ? -n : n;
}

export function fmtHhmm(min: number): string {
  const a = Math.abs(min);
  return `${min < 0 ? "-" : ""}${doisDig(Math.floor(a / 60))}:${doisDig(a % 60)}`;
}

export function fmtDecimal(min: number): string {
  return (min / 60).toFixed(2).replace(".", ",");
}

// ---------- Pendências de edição (spec 06 §0.5) ----------

export type PendLinha = { valores: Record<string, unknown>; motivos: Record<string, string>; incluiu?: boolean };
export type Pendencias = Record<string, PendLinha>;

/** Separa as alterações de uma linha em chamadas de `afd.salvar_dia`: primeiro as sem motivo (movimentos, flags), depois uma por motivo. */
export function gruposSalvar(p: PendLinha): { valores: Record<string, unknown>; motivo?: string }[] {
  const semMotivo: Record<string, unknown> = {};
  const porMotivo = new Map<string, Record<string, unknown>>();
  for (const [col, v] of Object.entries(p.valores)) {
    const m = p.motivos[col];
    if (m === undefined) semMotivo[col] = v;
    else porMotivo.set(m, { ...(porMotivo.get(m) ?? {}), [col]: v });
  }
  const r: { valores: Record<string, unknown>; motivo?: string }[] = [];
  if (Object.keys(semMotivo).length) r.push({ valores: semMotivo });
  for (const [motivo, valores] of porMotivo) r.push({ valores, motivo });
  return r;
}

// ---------- Datas ----------

const utc = (dia: string) => new Date(Date.UTC(Number(dia.slice(0, 4)), Number(dia.slice(5, 7)) - 1, Number(dia.slice(8, 10))));
const paraDia = (d: Date) => d.toISOString().slice(0, 10);

export const somarDias = (dia: string, n: number) => {
  const d = utc(dia);
  d.setUTCDate(d.getUTCDate() + n);
  return paraDia(d);
};
export const diaParaBanco = (dia: string) => `${dia}T00:00:00`;
export const bancoParaDia = (v: unknown) => (typeof v === "string" ? v.slice(0, 10) : "");
/** "AAAA-MM-DD" ↔ "dd/mm/aaaa". */
export const diaParaBr = (dia: string) => (dia ? `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}` : "");
export function brParaDia(br: string): string | null {
  const r = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(br.trim());
  if (!r) return null;
  const dia = `${r[3]}-${r[2]}-${r[1]}`;
  return paraDia(utc(dia)) === dia ? dia : null;
}

/** Todos os dias de `ini` a `fim`, inclusive. */
export function diasEntre(ini: string, fim: string): string[] {
  const r: string[] = [];
  for (let d = ini; d <= fim; d = somarDias(d, 1)) r.push(d);
  return r;
}

/** Período válido: datas válidas, início ≤ fim e no máximo 366 dias (spec 06 §0.9). */
export function periodoValido(ini: string | null, fim: string | null): boolean {
  if (!ini || !fim || ini > fim) return false;
  return (utc(fim).getTime() - utc(ini).getTime()) / 86400000 < 366;
}

export const mesCorrente = (hoje: string): [string, string] => {
  const ini = hoje.slice(0, 8) + "01";
  return [ini, somarDias(somarDias(ini, 32).slice(0, 8) + "01", -1)];
};

const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
export const diaSemana = (dia: string) => utc(dia).getUTCDay();

/** Coluna Data do Cartão Ponto: "dd/MM/aa - ddd" (feriado mostra "fer"). */
export function rotuloData(dia: string, feriado: boolean): string {
  return `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(2, 4)} - ${feriado ? "fer" : SEMANA[diaSemana(dia)]}`;
}

/** Feriado vale para o funcionário: cada tabela de vínculo preenchida precisa casar (spec 01 §3.4). */
export function feriadoAplica(
  vinculos: { empresas: number[]; departamentos: number[]; cidades: number[] },
  func: { empresa_id?: unknown; departamento_id?: unknown; cidade_empresa_id?: unknown },
): boolean {
  const casa = (lista: number[], v: unknown) => lista.length === 0 || lista.includes(Number(v));
  return casa(vinculos.empresas, func.empresa_id) && casa(vinculos.departamentos, func.departamento_id) && casa(vinculos.cidades, func.cidade_empresa_id);
}

// ---------- Cálculos ----------

/**
 * Ordem das colunas de cálculo (spec 06 §3.2): as que estão em `sequencia` primeiro, nessa ordem;
 * as demais depois, na ordem original. Recebe e devolve índices.
 */
export function ordenarColunas(indices: number[], nomes: string[], sequencia: string[]): number[] {
  const pos = (i: number) => {
    const p = sequencia.indexOf(nomes[i]);
    return p < 0 ? sequencia.length : p;
  };
  return [...indices].sort((a, b) => pos(a) - pos(b) || a - b);
}

export type Consistencia = { coluna: string; modo: "branco" | "valor"; comparacao: "qualquer" | "maior" | "menor"; limite: string };

/** Um dia passa no filtro de consistência (spec 06 §3.7). `valor` é o texto da célula. */
export function passaConsistencia(c: Consistencia | null, valor: string | null | undefined): boolean {
  if (!c || !c.coluna) return true;
  // Colunas "em dias" (mix) vêm como número com vírgula: tratadas como horas.
  const v = minutos(valor) ?? (Number((valor ?? "").replace(",", ".")) || 0) * 60;
  if (c.modo === "branco") return v === 0;
  if (c.comparacao === "qualquer") return v !== 0;
  const lim = minutos(c.limite) ?? 0;
  return c.comparacao === "maior" ? v > lim : v !== 0 && v < lim;
}

/**
 * Batidas a destacar em negrito (spec 06 §3.4, "Destacar batidas fora da tolerância"): todas as do dia se ele
 * não tem horário previsto (memória vazia) ou tem justificativa; senão as que fogem da prevista além da
 * tolerância — antecipação de entrada/atraso de saída usam `t_extra`, atraso de entrada/saída antecipada `t_falta`.
 * Devolve um booleano por posição (entrada1..saida5).
 */
export function foraTolerancia(dia: Record<string, unknown> | null | undefined): boolean[] {
  if (!dia) return POSICOES.map(() => false);
  const semCarga = POSICOES.every((p) => !ehHora(dia[`mem_${p}`]));
  const justificado = POSICOES.some((p) => typeof dia[p] === "string" && dia[p] !== "" && !ehHora(dia[p]));
  const tExtra = Number(dia.t_extra) || 0, tFalta = Number(dia.t_falta) || 0;
  return POSICOES.map((p, i) => {
    const b = minutos(dia[p]);
    if (b === null) return false;
    if (semCarga || justificado) return true;
    const prev = minutos(dia[`mem_${p}`]);
    if (prev === null) return true;
    const d = ((b - prev + 2160) % 1440) - 720; // > 0: depois do previsto; turno noturno vira o dia
    const entrada = i % 2 === 0;
    return d > 0 ? d > (entrada ? tFalta : tExtra) : -d > (entrada ? tExtra : tFalta);
  });
}

/** Horário vigente no dia (spec 06 §0.9 "H"): histórico que cobre o dia (o de início mais recente) ou o do cadastro. */
export function horarioVigente(historicos: { horario_numero?: unknown; data_inicio?: unknown; data_fim?: unknown }[], dia: string, padrao: unknown): number | null {
  const h = historicos
    .filter((x) => bancoParaDia(x.data_inicio) <= dia && (!x.data_fim || bancoParaDia(x.data_fim) >= dia))
    .sort((a, b) => bancoParaDia(b.data_inicio).localeCompare(bancoParaDia(a.data_inicio)))[0];
  const n = Number(h?.horario_numero ?? padrao);
  return n > 0 ? n : null;
}

/** Colunas cujo total aparece em vermelho (spec 06 §3.3). */
export const totalVermelho = (nome: string) => nome === "Faltas" || nome.startsWith("Ex") || nome === "DSR.Deb" || nome === "Atras.";

// ---------- Ponto Diário ----------

export type FiltroEspecial =
  | "todos" | "branco" | "incompleta" | "movimento" | "refeicao" | "branco_incompleta" | "fora_carga"
  | "falta_marcacoes" | "intervalo_maior" | "intervalo_menor";

/** Critérios dos "Filtros especiais" do Ponto Diário (spec 06 §2.5). */
export function passaFiltroEspecial(
  f: FiltroEspecial,
  dia: { batidas: (string | null)[]; memoria: (string | null)[]; refeicao: boolean; normais: number; carga: number },
  limite: string,
): boolean {
  const horas = dia.batidas.filter(ehHora);
  const branco = horas.length === 0;
  const incompleta = dia.carga > 0 && dia.normais < dia.carga;
  const intervalos: number[] = [];
  for (let i = 1; i + 1 < dia.batidas.length; i += 2) {
    const s = minutos(dia.batidas[i] ?? ""), e = minutos(dia.batidas[i + 1] ?? "");
    if (s !== null && e !== null && ehHora(dia.batidas[i]) && ehHora(dia.batidas[i + 1])) intervalos.push((e - s + 1440) % 1440);
  }
  const lim = minutos(limite) ?? 0;
  switch (f) {
    case "todos": return true;
    case "branco": return branco;
    case "incompleta": return incompleta;
    case "movimento": return !branco;
    case "refeicao": return dia.refeicao;
    case "branco_incompleta": return branco || incompleta;
    case "fora_carga": return dia.normais !== dia.carga;
    case "falta_marcacoes": return horas.length < dia.memoria.filter(ehHora).length || horas.length % 2 === 1;
    case "intervalo_maior": return intervalos.some((x) => x > lim);
    case "intervalo_menor": return intervalos.some((x) => x < lim);
  }
}

/** Valor legado numérico de DiarioColunaN → nome da coluna (spec 06 §2.4). */
export function colunaDiario(valor: string | null | undefined, posicao: number): string {
  const padrao = ["Normais", "Faltas", "Extras", "Carga"];
  const legado: Record<string, string> = { "1": "Normais", "2": "Faltas", "3": "Extras", "9": "Carga" };
  if (!valor) return padrao[posicao];
  if (/^\d+$/.test(valor)) return legado[valor] ?? padrao[posicao];
  return valor;
}

// ---------- Lançamento de Eventos ----------

/** Datas e observações das cópias de um lançamento (spec 06 §8.3). */
export function copiasEvento(dia: string, obs: string, vezes: number, intervalo: number, mesmoDia: boolean, numerar: boolean) {
  const r: { data: string; obs: string }[] = [];
  for (let k = 1; k <= vezes; k++) {
    let data: string;
    if (mesmoDia) {
      const ano = Number(dia.slice(0, 4)), mes = Number(dia.slice(5, 7)) - 1 + k;
      const ultimo = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
      data = paraDia(new Date(Date.UTC(ano, mes, Math.min(Number(dia.slice(8, 10)), ultimo))));
    } else data = somarDias(dia, k * intervalo);
    r.push({ data, obs: numerar ? `${obs} ${k + 1}/${vezes + 1}`.trim() : obs });
  }
  return r;
}

/** "1.234,5" / "40" → número; inválido → null. */
export function numeroBr(s: string): number | null {
  const t = s.trim().replace(/\./g, "").replace(",", ".");
  if (t === "" || !/^-?\d*\.?\d*$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
export const fmtNumero = (n: unknown) => (typeof n === "number" ? n.toFixed(2).replace(".", ",") : "");

// ---------- Envio de funcionários ao REP ----------

/**
 * Situação de envio (spec 06 §4.2.1): I = nunca enviado, A = alterado depois do último envio,
 * E = desligado já enviado (e não excluído), null = nada a enviar.
 */
export function situacaoEnvio(
  f: { alt_data?: unknown; demissao?: unknown; invisivel?: unknown },
  envio: { data_envio?: unknown; exclusao?: unknown } | undefined,
  hoje: string,
): "I" | "A" | "E" | null {
  const desligado = !!f.invisivel || (typeof f.demissao === "string" && f.demissao.slice(0, 10) <= hoje);
  if (desligado) return envio && !envio.exclusao ? "E" : null;
  if (!envio || envio.exclusao) return "I";
  return String(f.alt_data ?? "") > String(envio.data_envio ?? "") ? "A" : null;
}
