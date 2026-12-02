// Acesso a dados comum às telas de movimentação (configs, funcionários, feriados, linhas de batidas).
import { chamar, dbListar, dbSalvar, type Registro } from "../../api";
import { registrarLog } from "../../sessao";
import { ATRIBUTOS_POSICAO, POSICOES, bancoParaDia, diaParaBanco, diaParaBr, ehHora, feriadoAplica, somarDias, trocarPosicoes, type Pendencias } from "./regras";
export type { PendLinha, Pendencias } from "./regras";

// ---------- configs ----------

export async function lerConfig(nome: string): Promise<string | null> {
  const r = await dbListar<{ valor: string | null }>("configs", { nome });
  return r[0]?.valor ?? null;
}
export const gravarConfig = (nome: string, valor: string | null) => dbSalvar("configs", { nome, valor });
export const configLigada = (v: string | null) => v === "True" || v === "1" || v === "true";

/** Próximo id para tabelas cujo `id` não é autoincremento (observacoes, calculos). */
export async function proximoId(tabela: string): Promise<number> {
  const rs = await dbListar<{ id: number | null }>(tabela);
  return rs.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0) + 1;
}

/** Renomeações de colunas feitas em Cálculos (nomes_colunas, tela 0). */
export async function renomes(): Promise<Map<string, string>> {
  const rs = await dbListar("nomes_colunas", { tela: 0 });
  return new Map(rs.filter((r) => r.novo_nome).map((r) => [String(r.nome_coluna), String(r.novo_nome)]));
}

// ---------- funcionários e filtros ----------

export type Funcionario = Registro & { id: number; nome: string; n_folha: string | null };

export type FiltroFunc = { empresa: number | ""; departamento: number | ""; funcao: number | ""; tipo: "todos" | "ativos" | "demitidos"; ordem: "nome" | "n_folha" | "departamento" };
export const FILTRO_VAZIO: FiltroFunc = { empresa: "", departamento: "", funcao: "", tipo: "todos", ordem: "nome" };

/** Funcionários visíveis (não `invisivel`) que passam no filtro, na ordenação pedida. */
export async function listarFuncionarios(f: FiltroFunc = FILTRO_VAZIO): Promise<Funcionario[]> {
  const todos = await dbListar<Funcionario>("funcionarios");
  const hoje = new Date().toISOString().slice(0, 10);
  const lista = todos.filter((x) =>
    !x.invisivel &&
    (f.empresa === "" || x.empresa_id === f.empresa) &&
    (f.departamento === "" || x.departamento_id === f.departamento) &&
    (f.funcao === "" || x.funcao_id === f.funcao) &&
    (f.tipo === "todos" || (f.tipo === "demitidos") === (!!x.demissao && bancoParaDia(x.demissao) <= hoje)));
  const chave = (x: Funcionario) =>
    f.ordem === "n_folha" ? String(x.n_folha ?? "").padStart(22, "0") : f.ordem === "departamento" ? `${x.departamento_id ?? ""}`.padStart(9, "0") + x.nome : x.nome;
  return lista.sort((a, b) => String(chave(a)).localeCompare(String(chave(b)), "pt-BR"));
}

export const mesmoNumero = (a: unknown, b: unknown) => String(a ?? "").trim().replace(/^0+/, "") === String(b ?? "").trim().replace(/^0+/, "");

export type Opcao = [number, string];
/** Opções [id, descrição] de uma tabela de cadastro. */
export async function opcoes(tabela: string, texto = "descricao"): Promise<Opcao[]> {
  const rs = await dbListar(tabela);
  return rs.map((r) => [Number(r.id), String(r[texto] ?? "")] as Opcao).sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
}

export async function equipamentos(): Promise<Opcao[]> {
  const rs = await dbListar("equipamentos");
  return rs
    .sort((a, b) => String(a.codigo ?? "").localeCompare(String(b.codigo ?? ""), "pt-BR", { numeric: true }))
    .map((r) => [Number(r.id), `${r.codigo ?? ""} - ${r.descricao ?? ""}`]);
}

export async function nomesJustificativas(): Promise<string[]> {
  const rs = await dbListar<{ nome: string | null }>("justificativas");
  return rs.map((r) => r.nome ?? "").filter(Boolean).sort((a, b) => a.localeCompare(b, "pt-BR"));
}

// ---------- calendário ----------

/** Função (funcionário, dia) → é feriado para ele. */
export async function carregarFeriados() {
  const [fer, emp, dep, cid] = await Promise.all([
    dbListar("feriados"), dbListar("feriados_empresas"), dbListar("feriados_departamentos"), dbListar("feriados_cidades"),
  ]);
  const vinc = (rs: Registro[], col: string, id: unknown) => rs.filter((r) => r.feriado_id === id).map((r) => Number(r[col]));
  const porDia = new Map(fer.map((f) => [bancoParaDia(f.data), { empresas: vinc(emp, "empresa_id", f.id), departamentos: vinc(dep, "departamento_id", f.id), cidades: vinc(cid, "cidade_id", f.id) }]));
  return (func: Registro, dia: string) => {
    const v = porDia.get(dia);
    return !!v && feriadoAplica(v, func);
  };
}

/** Função dia → pertence a um período de cálculos arquivado (spec 06 §0.7). */
export async function carregarArquivados() {
  const ps = await dbListar("arq_calculos_periodos");
  return (dia: string) => ps.some((p) => bancoParaDia(p.data_inicio) <= dia && dia <= bancoParaDia(p.data_fim));
}

// ---------- linhas de batidas ----------

export type Fonte = { tipo: number; motivo: string };

/** Linha editável de batidas: um dia de um funcionário. */
export type LinhaBatida = {
  chave: string;
  funcionario_id: number;
  dia: string;
  rotulo: string;
  rotuloVermelho?: boolean;
  /** Dia de período arquivado: não editável, fundo cinza. */
  arquivado?: boolean;
  /** Fora do contrato (antes da admissão / após a demissão): não editável, texto cinza. */
  fora?: boolean;
  registro: Registro | null;
  fonte: Map<number, Fonte>;
  /** Valores das colunas calculadas (Ponto Diário). */
  calc?: (string | null)[];
};

/** Lê a linha `batidas` de cada (funcionário, dia) e os `fonte_dados` dos dias (e do dia seguinte, turnos noturnos). */
export async function lerBatidas(pares: { funcionario_id: number; dia: string }[]) {
  const registros = await Promise.all(pares.map((p) => dbListar("batidas", { funcionario_id: p.funcionario_id, data: diaParaBanco(p.dia) })));
  const chavesFonte = new Map<string, { funcionario_id: number; dia: string }>();
  for (const p of pares) for (const d of [p.dia, somarDias(p.dia, 1)]) chavesFonte.set(`${p.funcionario_id}|${d}`, { funcionario_id: p.funcionario_id, dia: d });
  const fontes = await Promise.all([...chavesFonte.values()].map((p) => dbListar("fonte_dados", { funcionario_id: p.funcionario_id, data: diaParaBanco(p.dia) })));
  const fonte = new Map<number, Fonte>();
  for (const f of fontes.flat()) fonte.set(Number(f.id), { tipo: Number(f.tipo_registro), motivo: String(f.motivo ?? "") });
  return { registros: registros.map((r) => r[0] ?? null), fonte };
}

// ---------- pendências (spec 06 §0.5) ----------

export const valorAtual = (l: LinhaBatida, pend: Pendencias, col: string): unknown =>
  pend[l.chave] && col in pend[l.chave].valores ? pend[l.chave].valores[col] : l.registro?.[col] ?? null;

/** Erro do Salvar: dias gravados por inteiro e, no dia que falhou, quantas operações já foram aplicadas. */
export type ErroSalvar = { gravadas: string[]; parcial?: { chave: string; aplicadas: number }; erro: unknown };

/**
 * Grava as pendências, dia a dia, aplicando as operações de cada dia na ordem em que foram feitas.
 * Devolve as chaves gravadas; em erro para e lança `ErroSalvar` (para não reaplicar o que já foi).
 */
export async function salvarPendencias(linhas: LinhaBatida[], pend: Pendencias): Promise<string[]> {
  const gravadas: string[] = [];
  for (const [chave, p] of Object.entries(pend)) {
    const l = linhas.find((x) => x.chave === chave);
    if (!l) continue;
    let aplicadas = 0;
    try {
      for (const op of p.ops) {
        let valores = op.tipo === "valores" ? op.valores : {};
        if (op.tipo === "mover") {
          // Troca a partir do dia como já está gravado até aqui (com as operações anteriores aplicadas).
          const { batidas } = await chamar<{ batidas: Registro | null }>("afd", "dia", { funcionario_id: l.funcionario_id, data: l.dia });
          valores = trocarPosicoes((c) => batidas?.[c] ?? null, op.de, op.para);
        }
        const motivo = op.tipo === "valores" ? op.motivo ?? null : null;
        await chamar("afd", "salvar_dia", { funcionario_id: l.funcionario_id, data: l.dia, valores, motivo });
        aplicadas++;
      }
    } catch (e) {
      const erro: ErroSalvar = { gravadas, parcial: aplicadas ? { chave, aplicadas } : undefined, erro: e };
      throw erro;
    }
    const marcouBatida = POSICOES.some((c) => c in p.valores);
    if (marcouBatida) await registrarLog(p.incluiu ? 85 : 86, `FUNCIONÁRIO_ID ${l.funcionario_id}, DATA ${diaParaBr(l.dia)}`);
    gravadas.push(chave);
  }
  return gravadas;
}

/** Tipo de registro exibido numa posição: "manual" ("!"), "pre" (azul) ou "original". */
export function tipoPosicao(l: LinhaBatida, col: string): "manual" | "pre" | "original" {
  const r = l.registro;
  if (!r || !ehHora(r[col])) return "original";
  const fd = r[`fdados_${col}`];
  if (fd === null || fd === undefined) return r[`bac_${col}`] ? "original" : "manual";
  const t = l.fonte.get(Number(fd))?.tipo;
  return t === 1 ? "manual" : t === 2 ? "pre" : "original";
}

export const atributosDe = (col: string) => ATRIBUTOS_POSICAO.map((a) => a + col);
