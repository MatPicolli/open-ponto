// Regras puras das telas de exportação (spec 07 §1, §4, §7). Sem React, para poder testar com node --test.
import type { Operacao, Registro } from "../../api";

// ---------------------------------------------------------------- Layouts de cálculos (§4.2, §4.3)
export const CAMPOS_LAYOUT: Record<number, string> = {
  0: "Cabeçalho", 1: "Código do Evento", 2: "Contador Sequencial", 3: "Data Fim", 4: "Data Início", 5: "Espaços", 6: "Horas (Decimal)",
  7: "Horas (Inteiro)", 8: "Horas em minutos", 9: "Nº Folha", 10: "Rodapé", 11: "Texto fixo", 12: "Valor (Decimal)", 13: "Valor (Inteiro)",
  14: "Valor / Horas (Decimal)", 15: "Valor / Horas (Inteiro)", 16: "Código Filtro 1", 17: "Código Filtro 2", 18: "Nº Identificador",
  19: "Tipo do Evento", 20: "Contador por Funcionário", 21: "Nº Folha da Empresa", 22: "Nº PIS/PASEP", 23: "CPF", 24: "Nº Folha do Departamento",
  25: "Data Evento", 26: "Nome", 27: "Departamento", 28: "Função",
};
export const TIPOS_LAYOUT: [number, string][] = [[0, "Um evento por linha"], [1, "Um funcionário por linha"], [2, "Agrupado por dia e evento"], [3, "Por funcionário e dia"]];

/** Opções [código, rótulo] em ordem alfabética do rótulo (como o combo do original). */
export const opcoesAlfabeticas = (m: Record<number, string>): [number, string][] =>
  Object.entries(m).map(([k, v]) => [Number(k), v] as [number, string]).sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));

const DATAS = [3, 4, 25];
const MASCARA = "Preencha 'e' para alinhar à esquerda, 'd' para alinhar à direita ou zeros para completar com zeros à esquerda. Ex.: 000000";

export function dicaLayout(cod: number | ""): string {
  if (cod === "") return "";
  if (DATAS.includes(cod)) return "Preencha 'dd' para dia, 'mm' para mês e 'yy' ou 'yyyy' para ano. Ex.: dd/mm/yyyy";
  if (cod === 5) return "Preencha a quantidade de espaços. Ex.: 3";
  if (cod === 11) return "Preencha o texto que será repetido em todas as linhas.";
  if (cod === 0 || cod === 10) return "Tags: DataInicio(formato), DataFim(formato), Contador(formato).";
  if (cod === 19) return "Preencha o texto para eventos de horas e para eventos de valor separados por '|'. Ex.: 1|0";
  return MASCARA;
}

/** Valida a configuração de um campo do layout; devolve a mensagem de erro ou null. Espaços vazio = 1. */
export function validarCampoLayout(cod: number | "", valor: string): string | null {
  if (cod === "") return "Selecione o campo corretamente";
  if (cod === 5) return null; // vazio vira "1" ao salvar
  if (valor === "") return "Preencha a configuração do campo corretamente";
  const mascara = !DATAS.includes(cod) && ![0, 10, 11, 19].includes(cod);
  if (mascara && !/^[0\p{L}]/u.test(valor)) return "Preencha a configuração do campo corretamente";
  return null;
}

/** Largura que o campo ocupa na linha (texto para a grade): "var." para sem formatação, "—" para cabeçalho/rodapé. */
export function tamanhoCampo(cod: number, valor: string): string {
  if (cod === 0 || cod === 10) return "—";
  if (cod === 5) return String(/^\s*\d+\s*$/.test(valor) ? Number(valor) : valor.length);
  if (cod === 11) return String(valor.length);
  if (cod === 19) return String(Math.max(...(valor || "1|0").split("|").map((p) => p.length)));
  if (/^[sS]/.test(valor) || valor === "") return "var.";
  return String([...valor].length);
}

export type CampoLayout = { id?: number; comando: number; valor: string };

/**
 * Linha de detalhe do "Exemplo do arquivo" (§4.7) com dados fictícios: período 01–31/01/2026, evento de horas
 * código 15 = 08:30, decimais desligados (como `calculos::avaliar` do backend). Cabeçalho/rodapé não entram.
 */
export function exemploLayout(campos: CampoLayout[]): string {
  const f: Record<number, string> = {
    1: "15", 2: "1", 7: "8", 8: "510", 9: "123", 13: "0", 15: "8", 16: "1", 17: "2", 18: "45", 20: "1", 21: "1",
    22: "12345678900", 23: "000.000.000-00", 24: "10", 26: "NOME DO FUNCIONARIO", 27: "DEPARTAMENTO", 28: "FUNCAO",
  };
  return campos.map(({ comando: c, valor: cfg }) => {
    switch (c) {
      case 0: case 10: return "";
      case 3: return mascaraData([2026, 1, 31], cfg);
      case 25: return mascaraData([2026, 1, 31], cfg || "dd/mm/yyyy");
      case 4: return mascaraData([2026, 1, 1], cfg);
      case 5: return " ".repeat(/^\s*\d+\s*$/.test(cfg) ? Number(cfg) : [...cfg].length);
      case 6: case 14: return mascara("30", cfg);
      case 11: return cfg;
      case 12: return mascara("0".repeat(!cfg || cfg[0] === "s" ? 2 : [...cfg].length), cfg);
      case 19: return (cfg || "1|0").split("|")[0];
      default: return f[c] !== undefined ? mascara(f[c], cfg) : "";
    }
  }).join("");
}

/**
 * Operações (um único dbLote) que deixam o layout `nome` igual a `campos`, na ordem dada (ordem 1..n):
 * exclui as linhas antigas que saíram e grava (atualiza/insere) as demais com nome e tipo do layout.
 */
export function opsGravarLayout(nome: string, tipo: number, campos: CampoLayout[], antigos: Registro[]): Operacao[] {
  const ficam = new Set(campos.filter((c) => c.id !== undefined).map((c) => c.id));
  return [
    ...antigos.filter((r) => !ficam.has(Number(r.id))).map((r): Operacao => ({ op: "excluir", tabela: "layouts", chave: { id: r.id } })),
    ...campos.map((c, i): Operacao => ({
      op: "salvar", tabela: "layouts",
      registro: { ...(c.id !== undefined ? { id: c.id } : {}), nome, comando: c.comando, valor: c.valor, ordem: i + 1, orientacao_layout: tipo },
    })),
  ];
}

/** Layouts distintos (nome, tipo) em ordem alfabética, a partir das linhas de `layouts`. */
export function layoutsDistintos(rs: Registro[]): { nome: string; tipo: number }[] {
  const m = new Map<string, number>();
  for (const r of rs) if (r.nome != null && !m.has(String(r.nome))) m.set(String(r.nome), Number(r.orientacao_layout ?? 0));
  return [...m].map(([nome, tipo]) => ({ nome, tipo })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" }));
}

// ---------------------------------------------------------------- Exportar batidas (§7.2)
export const CAMPOS_BATIDA: Record<number, string> = {
  0: "Data", 1: "Hora", 2: "Entrada|Saída", 3: "Equipamento", 4: "Espaços", 5: "Nº Folha", 6: "Nº Identificador", 7: "Sequência",
  8: "Nº PIS/PASEP", 9: "CPF", 10: "Tabulação", 11: "Texto Fixo", 12: "Manual|App", 13: "Nº Folha da Empresa",
};

export function dicaBatida(cod: number | ""): string {
  switch (cod) {
    case "": return "";
    case 0: return "Preencha 'dd' para dias, 'mm' para meses, 'yy' ou 'yyyy' para ano. Ex.: dd-mm-yyyy";
    case 1: return "Preencha 'hh' para horas e 'mm' para minutos. Ex.: hh:mm";
    case 2: return "Preencha o texto das entradas e o das saídas separados por '|'. Ex.: E|S";
    case 4: case 10: return "Preencha a quantidade de caracteres. Ex.: 5";
    case 11: return "Preencha o texto que será repetido em todas as linhas.";
    case 12: return "Preencha o texto das marcações manuais e o das feitas via App separados por '|'. Ex.: M|A";
    default: return "Preencha 'e' para alinhar à esquerda, 'd' para alinhar à direita ou Zeros para completar com zeros à esquerda. Ex.: 00000000";
  }
}

export function validarCampoBatida(cod: number | "", formato: string): string | null {
  if (cod === "") return "Selecione o campo corretamente";
  if (formato === "" || ((cod === 4 || cod === 10) && !/^\d+$/.test(formato.trim()))) return "Preencha a configuração do campo corretamente";
  return null;
}

export type CampoBatida = { campo: number; formato: string };

/** Regrava `layout_exp_batidas` inteira (a ordem é o id): exclui as linhas antigas (tabela sem chave → todas as colunas) e insere ids 1..n. */
export function opsGravarBatidas(antigos: Registro[], novos: CampoBatida[]): Operacao[] {
  return [
    ...antigos.map((r): Operacao => ({ op: "excluir", tabela: "layout_exp_batidas", chave: { id: r.id, campo: r.campo, formato: r.formato } })),
    ...novos.map((c, i): Operacao => ({ op: "salvar", tabela: "layout_exp_batidas", registro: { id: i + 1, campo: c.campo, formato: c.formato } })),
  ];
}

// ---------------------------------------------------------------- Máscaras (§1.2–§1.4), iguais às do backend
export function mascara(valor: string, cfg: string): string {
  const l = [...cfg].length;
  const trunc = [...valor].slice(0, l).join("");
  const c = cfg[0];
  if (c === undefined || c === "s" || c === "S") return valor;
  if (c === "0") return valor.startsWith("-") ? "-" + valor.slice(1).padStart(l, "0") : valor.padStart(l, "0");
  if (c === "d" || c === "D") return trunc.padStart(l, " ");
  return trunc.padEnd(l, " ");
}

/** `dd`, `mm` (mês), `yyyy`, `yy`; sem diferenciar maiúsculas. `d` = [ano, mês, dia]. */
export function mascaraData(d: [number, number, number], fmt: string): string {
  const p2 = (n: number) => String(n % 100).padStart(2, "0");
  let s = "";
  for (let i = 0; i < fmt.length;) {
    const r = fmt.slice(i).toLowerCase();
    if (r.startsWith("yyyy")) { s += String(d[0]).padStart(4, "0"); i += 4; }
    else if (r.startsWith("yy")) { s += p2(d[0]); i += 2; }
    else if (r.startsWith("dd")) { s += p2(d[2]); i += 2; }
    else if (r.startsWith("mm")) { s += p2(d[1]); i += 2; }
    else s += fmt[i++];
  }
  return s;
}

export function mascaraHora(min: number, fmt: string): string {
  const p2 = (n: number) => String(n).padStart(2, "0");
  let s = "";
  for (let i = 0; i < fmt.length;) {
    const r = fmt.slice(i, i + 2).toLowerCase();
    if (r === "hh") { s += p2(Math.floor(min / 60)); i += 2; }
    else if (r === "mm") { s += p2(min % 60); i += 2; }
    else s += fmt[i++];
  }
  return s;
}

/** Primeira linha do arquivo de batidas com dados fictícios (entrada de 02/10/2026 às 08:00 do Nº Folha 123). */
export function exemploBatida(layout: CampoBatida[]): string {
  const f: Record<number, string> = { 3: "1", 5: "123", 6: "45", 7: "1", 8: "12345678900", 9: "000.000.000-00", 13: "1" };
  const qtd = (cfg: string) => (/^\s*\d+\s*$/.test(cfg) ? Number(cfg) : [...cfg].length);
  return layout.map(({ campo, formato: cfg }) => {
    switch (campo) {
      case 0: return mascaraData([2026, 10, 2], cfg);
      case 1: return mascaraHora(8 * 60, cfg);
      case 2: return (cfg || "E|S").split("|")[0];
      case 4: return " ".repeat(qtd(cfg));
      case 10: return "\t".repeat(qtd(cfg));
      case 11: return cfg;
      case 12: return ""; // marcação original do relógio
      default: return f[campo] !== undefined ? mascara(f[campo], cfg) : "";
    }
  }).join("");
}

// ---------------------------------------------------------------- diversos
/** "AAAA-MM-DD[...]" ou "dd/mm/aaaa" → "AAAA-MM-DD"; outro → "". */
export function paraIso(v: unknown): string {
  const s = String(v ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
}

/** Pasta de um caminho Windows/Unix ("" se não houver). */
export function pastaDe(caminho: string): string {
  const i = Math.max(caminho.lastIndexOf("\\"), caminho.lastIndexOf("/"));
  return i > 0 ? caminho.slice(0, i) : "";
}
