// Leitura dos cadastros usados pelos relatórios e regras comuns de seleção de funcionários (spec 08 §1.7).
import { chamar, dbListar, type Registro, type ResultadoCalculo } from "../../../api";
import { normalizar } from "../../../componentes/formato";
import { compararNatural } from "./regras";

export type Func = Registro & {
  id: number; nome: string; n_folha: string | null; n_identificador: string | null; n_pis: string | null;
  empresa_id: number | null; departamento_id: number | null; funcao_id: number | null; horario_num: number | null;
  invisivel: number; estado: number | null; admissao: string | null; demissao: string | null;
};
export type Empresa = Registro & { id: number; nome: string };
export type Desc = { id: number; descricao: string };
export type LinhaHorario = Registro & { numero: number; dia_semana: number; nome: string };

export type Cadastros = {
  empresas: Empresa[];
  departamentos: Desc[];
  funcoes: Desc[];
  horarios: LinhaHorario[];
  /** Todos (inclusive invisíveis); use `visiveis` para relatórios. */
  funcionarios: Func[];
  justificativas: (Registro & { id: number; nome: string; descricao: string | null })[];
};

export async function carregarCadastros(): Promise<Cadastros> {
  const [empresas, departamentos, funcoes, horarios, funcionarios, justificativas] = await Promise.all([
    dbListar<Empresa>("empresas", undefined, "nome"),
    dbListar<Desc>("departamentos", undefined, "descricao"),
    dbListar<Desc>("funcoes", undefined, "descricao"),
    dbListar<LinhaHorario>("horarios", undefined, "numero"),
    dbListar<Func>("funcionarios"),
    dbListar<Cadastros["justificativas"][number]>("justificativas", undefined, "nome"),
  ]);
  const porNome = (a: { descricao: string }, b: { descricao: string }) => compararNatural(a.descricao, b.descricao);
  departamentos.sort(porNome);
  funcoes.sort(porNome);
  funcionarios.sort(ordemFuncionario);
  return { empresas, departamentos, funcoes, horarios, funcionarios, justificativas };
}

/** Por nome (sem caixa/acento), desempate por nº folha (§1.7.5). */
export function ordemFuncionario(a: Func, b: Func): number {
  return normalizar(a.nome).localeCompare(normalizar(b.nome)) || compararNatural(a.n_folha, b.n_folha);
}

export type FiltroFunc = { empresa?: number | ""; departamento?: number | ""; funcao?: number | ""; horario?: number | ""; funcionario?: number | null };

/** Funcionários visíveis que passam nos filtros, em ordem de nome. Invisíveis nunca entram (§1.7.1). */
export function selecionar(c: Cadastros, f: FiltroFunc): Func[] {
  return c.funcionarios.filter((x) =>
    !x.invisivel &&
    (f.empresa === undefined || f.empresa === "" || x.empresa_id === f.empresa) &&
    (f.departamento === undefined || f.departamento === "" || x.departamento_id === f.departamento) &&
    (f.funcao === undefined || f.funcao === "" || x.funcao_id === f.funcao) &&
    (f.horario === undefined || f.horario === "" || x.horario_num === f.horario) &&
    (!f.funcionario || x.id === f.funcionario));
}

/** Horários distintos [numero, nome], ordenados por número. */
export function listaHorarios(c: Cadastros): [number, string][] {
  const m = new Map<number, string>();
  for (const h of c.horarios) if (!m.has(h.numero)) m.set(h.numero, h.nome ?? "");
  return [...m].sort((a, b) => a[0] - b[0]);
}

export const descricao = (lista: Desc[], id: unknown) => lista.find((d) => d.id === id)?.descricao ?? "";
export const nomeEmpresa = (c: Cadastros, id: unknown) => c.empresas.find((e) => e.id === id)?.nome ?? "";
export function nomeHorario(c: Cadastros, numero: unknown): string {
  if (numero === null || numero === undefined) return "";
  const h = c.horarios.find((x) => x.numero === numero);
  return `${numero} - ${h?.nome ?? ""}`;
}

/** Linhas do horário indexadas por dia da semana (1=seg … 7=dom). */
export function diasDoHorario(c: Cadastros, numero: unknown): Record<number, LinhaHorario | undefined> {
  const r: Record<number, LinhaHorario | undefined> = {};
  for (const h of c.horarios) if (h.numero === numero) r[h.dia_semana] = h;
  return r;
}

/** Situação do funcionário (§5.2). */
export const situacao = (estado: unknown) => (!estado ? "Ativo" : `Situação ${estado}`);

/** Calcula vários funcionários no período (datas "AAAA-MM-DD"). */
export function calcularVarios(ids: number[], inicio: string, fim: string): Promise<ResultadoCalculo[]> {
  return chamar<ResultadoCalculo[]>("calculo", "calcular_varios", { funcionario_ids: ids, inicio, fim });
}

/** Índice da coluna pelo nome (primeira ocorrência). */
export const indiceColuna = (r: ResultadoCalculo, nome: string) => r.colunas.findIndex((c) => c.nome === nome);

export const BATIDAS = ["entrada1", "saida1", "entrada2", "saida2", "entrada3", "saida3", "entrada4", "saida4", "entrada5", "saida5"];
export const COLUNAS_BATIDA = ["Ent. 1", "Saí. 1", "Ent. 2", "Saí. 2", "Ent. 3", "Saí. 3", "Ent. 4", "Saí. 4", "Ent. 5", "Saí. 5"];
