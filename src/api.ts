// Chamadas ao backend Rust (comandos Tauri).
import { invoke } from "@tauri-apps/api/core";

export type Registro = Record<string, unknown>;

/** Lista linhas de uma tabela, com filtro por igualdade e ordenação opcional. */
export function dbListar<T = Registro>(tabela: string, filtro?: Registro, ordem?: string): Promise<T[]> {
  return invoke("db_listar", { tabela, filtro, ordem });
}

/** Conta linhas com filtro por igualdade. */
export function dbContar(tabela: string, filtro?: Registro): Promise<number> {
  return invoke("db_contar", { tabela, filtro });
}

/** Insere (sem chave) ou atualiza (com chave). Devolve a linha gravada. */
export function dbSalvar<T = Registro>(tabela: string, registro: Registro): Promise<T> {
  return invoke("db_salvar", { tabela, registro });
}

export type Operacao =
  | { op: "salvar"; tabela: string; registro: Registro }
  | { op: "excluir"; tabela: string; chave: Registro };

/** Várias gravações numa transação única (tudo ou nada). Devolve linha gravada / nº excluídas por operação. */
export function dbLote(operacoes: Operacao[]): Promise<unknown[]> {
  return invoke("db_lote", { operacoes });
}

/** Próximo valor livre (max + 1) de uma coluna numérica. */
export function dbProximo(tabela: string, coluna: string): Promise<number> {
  return invoke("db_proximo", { tabela, coluna });
}

/** Ação de um módulo Rust (crates/ponto-<modulo>): calculo, afd, rep, exportacao, manutencao. */
export function chamar<T = unknown>(modulo: string, acao: string, args?: Registro): Promise<T> {
  return invoke("chamar", { modulo, acao, args });
}

/** Resultado do cálculo (mesmo formato da tela Cálculos / do oráculo). */
export type ResultadoCalculo = {
  funcionario_id: number;
  inicio: string;
  fim: string;
  colunas: { nome: string; invisivel: boolean }[];
  totais: (string | null)[];
  dias: { data: string; no_periodo: boolean; valores: (string | null)[] }[];
};

/** Exclui pela chave primária completa. */
export function dbExcluir(tabela: string, chave: Registro): Promise<number> {
  return invoke("db_excluir", { tabela, chave });
}
