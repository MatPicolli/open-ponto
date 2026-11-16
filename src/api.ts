// Chamadas ao backend Rust (comandos Tauri).
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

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

/** Andamento de uma operação longa, enviado pelo backend durante `chamar` (evento "progresso"). */
export type Progresso = {
  modulo: string;
  acao: string;
  texto?: string;
  /** quantidade feita até agora (registros recebidos, funcionários enviados...) */
  atual?: number;
  total?: number | null;
  /** coleta do relógio: NSR sendo pedido e último NSR que o relógio tem (quando ele informa) */
  nsr?: number;
  ultimo_nsr_relogio?: number | null;
};

/** Escuta o andamento; devolve a função que para de escutar. */
export function ouvirProgresso(f: (p: Progresso) => void): Promise<() => void> {
  return listen<Progresso>("progresso", (e) => f(e.payload));
}

/** Pede o cancelamento da operação longa em andamento (o backend confere entre um passo e outro). */
export function cancelarOperacao(): Promise<void> {
  return invoke("cancelar");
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
