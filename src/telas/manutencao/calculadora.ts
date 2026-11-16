// Regras puras da Calculadora de horas e do Cálculo de Jornadas (spec 06 §11).
// Testes: node --test src/telas/manutencao/calculadora.test.mjs

export type Valor = { hora: true; min: number } | { hora: false; v: number };

/** "HH:MM" com horas ilimitadas e sinal → minutos; null se inválido. */
export function lerHora(s: string): number | null {
  const m = /^(-?)(\d+):(\d{1,2})$/.exec(s.trim());
  if (!m || Number(m[3]) > 59) return null;
  const v = Number(m[2]) * 60 + Number(m[3]);
  return m[1] ? -v : v;
}

/** Minutos → "HH:MM" (horas com 2+ dígitos, "-" quando negativo). */
export function fmtHora(min: number): string {
  const a = Math.abs(min);
  return (min < 0 ? "-" : "") + String(Math.floor(a / 60)).padStart(2, "0") + ":" + String(a % 60).padStart(2, "0");
}

function fmtNum(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(".", ",");
}

export function fmtValor(x: Valor): string {
  return x.hora ? fmtHora(x.min) : fmtNum(x.v);
}

function operando(s: string): Valor | null {
  if (s.includes(":")) {
    const m = lerHora(s);
    return m === null ? null : { hora: true, min: m };
  }
  if (!/^-?\d+(,\d*)?$/.test(s)) return null;
  return { hora: false, v: Number(s.replace(",", ".")) };
}

const minutos = (x: Valor) => (x.hora ? x.min : Math.round(x.v * 60));

/** Uma operação. Número em soma/subtração vale horas inteiras. null = "Erro". */
export function operar(a: Valor, op: string, b: Valor): Valor | null {
  switch (op) {
    case "+": return { hora: true, min: minutos(a) + minutos(b) };
    case "-": return { hora: true, min: minutos(a) - minutos(b) };
    case "*":
      if (a.hora && b.hora) return null;
      if (!a.hora && !b.hora) return { hora: false, v: a.v * b.v };
      return { hora: true, min: Math.round(a.hora ? a.min * (b as { v: number }).v : (a as { v: number }).v * (b as { min: number }).min) };
    case "/":
      if (b.hora) {
        if (b.min === 0) return null;
        return a.hora ? { hora: false, v: Math.round((a.min / b.min) * 100) / 100 } : null;
      }
      if (b.v === 0) return null;
      // hora / número: minutos arredondados para baixo
      return a.hora ? { hora: true, min: Math.floor(a.min / b.v) } : { hora: false, v: a.v / b.v };
  }
  return null;
}

/** Separa "02:00*83" em operandos e operadores (o "-" no início ou após operador é sinal). */
export function separar(expr: string): string[] | null {
  const partes: string[] = [];
  let atual = "";
  for (const c of expr.replace(/\s/g, "")) {
    if ("+-*/".includes(c) && atual !== "" && atual !== "-") {
      partes.push(atual, c);
      atual = "";
    } else atual += c;
  }
  if (atual === "" || atual === "-") return null;
  partes.push(atual);
  return partes;
}

/** Avalia da esquerda para a direita, como a calculadora de mesa. */
export function avaliar(expr: string): Valor | null {
  const p = separar(expr);
  if (!p) return null;
  let acc = operando(p[0]);
  for (let i = 1; acc && i < p.length; i += 2) {
    const b = operando(p[i + 1]);
    acc = b && operar(acc, p[i], b);
  }
  return acc;
}

/** Expressão formatada para o histórico: "02:00 * 83". */
export const exprHistorico = (expr: string) => (separar(expr) ?? [expr]).join(" ");

// ---------- Jornadas ----------

export type Jornada = { normais: number; not: number; notRed: number; normNot: number; normNotRed: number };

/** Minutos de [ini, ini+dur) dentro da janela noturna [ni, nf) (ambas podem virar a meia-noite). */
function minutosNoturnos(ini: number, dur: number, ni: number, nf: number): number {
  const durNoite = (nf - ni + 1440) % 1440;
  let n = 0;
  // Interseção com a janela noturna do dia anterior, do próprio dia e do seguinte.
  for (const base of [-1440, 0, 1440]) {
    const a = ni + base, b = a + durNoite;
    n += Math.max(0, Math.min(ini + dur, b) - Math.max(ini, a));
  }
  return n;
}

/** Uma linha do Cálculo de Jornadas; `reduzida` = minutos da hora noturna reduzida (52,5). */
export function jornada(entrada: number, saida: number, ni: number, nf: number, reduzida: number): Jornada {
  const dur = (saida - entrada + 1440) % 1440;
  const not = minutosNoturnos(entrada, dur, ni, nf);
  const normais = dur - not;
  const notRed = reduzida > 0 ? (not * 60) / reduzida : 0;
  return { normais, not, notRed, normNot: normais + not, normNotRed: normais + notRed };
}

export type Modo = "horas" | "minutos" | "decimais";

/** Exibição de um valor em minutos (pode ser fracionário na hora reduzida). */
export function fmtJornada(min: number, modo: Modo): string {
  if (modo === "minutos") return Number.isInteger(min) ? String(min) : min.toFixed(2).replace(".", ",");
  if (modo === "decimais") return (min / 60).toFixed(2).replace(".", ",");
  return fmtHora(Math.floor(min + 1e-9));
}
