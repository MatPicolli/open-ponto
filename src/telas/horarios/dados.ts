// Leitura e gravação de um horário e suas tabelas auxiliares (spec 05 §5.2) via CRUD genérico.
// Regra de preservação: grava só as colunas que as telas expõem (listas abaixo).
import { dbContar, dbListar, dbLote, type Operacao, type Registro } from "../../api";
import { hojeIso } from "../../componentes/formato";
import { sessao, registrarLog } from "../../sessao";
import { BATIDAS, CATEGORIAS_PADRAO, faixaPadrao, horaParaMin, mediaCargaUteis, type Linha } from "./util";

const seq = (p: string, n: number, w = 1) => Array.from({ length: n }, (_, i) => p + String(i).padStart(w, "0"));

/** Colunas de `horarios` que variam por dia. */
export const COLS_DIA = [
  ...BATIDAS, ...BATIDAS.map((b) => "tipo_" + b), "Acrescimo", "t_extra", "t_falta", "extra", "folga",
  "almoco_livre", "compensado", "neutro", "fechamento", "grupo_extras", "somar_t", "bh_valor", "bh_percentual",
];
/** Colunas "do horário" (iguais nas 7 linhas): Opções Avançadas e Tipo/Tolerância específica. */
export const COLS_OPCOES = [
  "fixar_tol_extras_faltas", "somar_adiantado", "ex_superior_limite", "descontar_atrasado", "ft_superior_limite",
  "descontar_t_extra", "descontar_t_falta", "tolerancia_almoco", "minimo_extras", "minimo_faltas", "substituir_tol",
  "alocar_sentido", "alocar_horario_24",
  "avisar_almoco_curto", "sem_hora_noturna", "falta_inteira", "nao_desc_faltas", "preencher_faltas", "separar_banco_horas",
  "separar_normais_not", "normais_reduzido", "folgas_automaticas", "horas_espera_percentual",
  "grupo_almoco_livre", "carga_diaria", "carga_semanal", "carga_mensal", "carga", "carga_mensal_dsr", "mensalista",
  "considerar_feriados", "not_somar_intervalo", "t_carga_superior", "not_sem_comp", "intermediarias", "intermediarias_nfalta",
  "desconsiderar_neutro", "ad_noturno_ini", "ad_noturno_fim", "separa_not_dom_fer",
  "initinere", "somar_initinere", "itinere_ininterrupta", "copiar_de", "tolerancia_especifica", "calcular_tol_esp",
];
export const COLS_VALORES = [
  "copia_horario_num", "acumulo", "multiplicar_percentual", "arredondar_extras", "valor_arredondar", "tipo_arredondamento",
  "nao_arredondar_noturnas", "desc_faltas_extras", "interjornada", "interjornada_separada", "separar_ex_noturnas",
  "separar_ex_intervalo", "agrupar_extras", "grupo_extra", "bh_habilitado", "bh_primeira_faixa", "bh_ultima_faixa",
  "bh_variavel", "bh_feriado_valor", "bh_feriado_perc", "bh_folga_valor", "bh_folga_perc", "bh_usar_multiplicador",
  "bh_usar_multi_somen_saldo_posi", "bh_faltas", "bh_faltas_limite", "bh_faltas_percentual", "bh_n_desc_dsr_faltas",
  "bh_atrasos", "dividir_extras_noite", "nao_dividir_feriado", "nao_dividir_domingo", "dividir_jornada_extra",
  "d_jornada_nao_feriado", "d_jornada_nao_folga", "nao_reiniciar_divisao",
];
export const COLS_DESCANSOS = [
  "tipo", "copia_horario_num", "n_faixas", ...seq("f", 20, 2), ...seq("d", 20, 2), "descontar_feriados", "calculo_diario",
  "limite_faltas", "valor_dsr", "config_feriado", "incluir_extras", "semana_seguinte", "nao_descontar_feriado_domingo",
  "nao_descontar_admissao", "incluir_extras_separadas", "incluir_extras_uteis", "dsr_especial", "separar_dsr_cc",
  "nao_descontar_afastamento", "incluir_atrasos_desconto",
];
export const COLS_FAIXAS = ["controle", "n_faixa", ...seq("v", 10), ...seq("per", 10), "dia_especial", "ignorar_faixa_banco_horas"];
export const COLS_TOLESP = [1, 2, 3, 4, 5].flatMap((i) => [`e${i}_de`, `e${i}_ate`, `s${i}_de`, `s${i}_ate`]);

/** Só as colunas presentes no objeto (ausente = não mexer; colunas NOT NULL nunca recebem NULL por omissão). */
export const pick = (o: Linha, cols: string[]): Registro => Object.fromEntries(cols.filter((c) => c in o).map((c) => [c, o[c] ?? null]));

export type DadosHorario = {
  nome: string;
  alt: { usuario: string; data: string } | null;
  dias: Linha[]; // 7 linhas completas (segunda..domingo)
  opc: Linha; // colunas do horário
  valores: Linha;
  descansos: Linha;
  faixas: Record<number, Linha>;
  tolEsp: Linha[];
  initinere: Linha[];
  sobreAviso: Linha[];
  calcDias: Linha[];
};

/** Linha de dia padrão de um horário novo (spec 05 §5.2.2). */
const diaPadrao = (): Linha => ({
  ...Object.fromEntries(BATIDAS.map((b) => ["tipo_" + b, 1])), t_extra: "10", t_falta: "10", fechamento: 0, extra: 0, folga: 0,
});
const opcPadrao = (): Linha => ({ considerar_feriados: 1, minimo_extras: 10, minimo_faltas: 10 });

export function horarioNovo(): DadosHorario {
  return {
    nome: "", alt: null,
    dias: Array.from({ length: 7 }, diaPadrao), opc: opcPadrao(),
    valores: { acumulo: 3, agrupar_extras: 1, bh_faltas: 0, bh_faltas_limite: 0 },
    descansos: { tipo: 1, n_faixas: 1, limite_faltas: "06:00", valor_dsr: null, f00: "00:00", d00: "00:00" },
    faixas: Object.fromEntries(CATEGORIAS_PADRAO.map((c) => [c, faixaPadrao(0, c)])),
    tolEsp: Array.from({ length: 7 }, () => ({})), initinere: [], sobreAviso: [], calcDias: [],
  };
}

export async function carregarHorario(n: number): Promise<DadosHorario> {
  const f = { horario_num: n };
  const [linhas, valores, descansos, faixas, tol, iti, sa, cd] = await Promise.all([
    dbListar("horarios", { numero: n }, "dia_semana"), dbListar("valores", f), dbListar("descansos", f), dbListar("faixas", f),
    dbListar("tolerancia_especifica", f), dbListar("horarios_initinere", f, "ordem"), dbListar("horarios_sobre_aviso", f),
    dbListar("calculos_dias", f, "id"),
  ]);
  const dias = Array.from({ length: 7 }, (_, i) => linhas.find((l) => Number(l.dia_semana) === i + 1) ?? diaPadrao());
  const base = linhas[0] ?? {};
  let alt: DadosHorario["alt"] = null;
  if (base.alt_usuario_id != null) {
    const us = await dbListar("usuarios", { id: base.alt_usuario_id });
    alt = { usuario: String(us[0]?.nome ?? ""), data: String(base.alt_data ?? "") };
  }
  return {
    nome: String(base.nome ?? ""), alt, dias, opc: pick(base, COLS_OPCOES),
    valores: valores[0] ?? horarioNovo().valores, descansos: descansos[0] ?? horarioNovo().descansos,
    faixas: Object.fromEntries(faixas.map((x) => [Number(x.dia_semana), x])),
    tolEsp: Array.from({ length: 7 }, (_, i) => tol.find((l) => Number(l.dia_semana) === i + 1) ?? {}),
    initinere: iti, sobreAviso: sa, calcDias: cd,
  };
}

/** Referências que impedem excluir/renumerar um horário. */
const REFERENCIAS: [tabela: string, coluna: string, entidade: string][] = [
  ["funcionarios", "horario_num", "funcionários"], ["funcionarios", "alt2_horario_num", "funcionários"],
  ["funcionarios", "alt3_horario_num", "funcionários"], ["funcionarios", "alt4_horario_num", "funcionários"],
  ["escalas_itens", "horario_num", "ciclos de escala"], ["horarios_historicos", "horario_numero", "históricos de horário"],
  ["batidas", "horario_num", "dias de cartão ponto"], ["equipamentos_horarios", "horario_num", "equipamentos"],
];
/** "Copiar do horário" de outros horários (Opções, Extras, Descanso): [tabela, coluna da cópia, coluna do dono]. */
const COPIAS: [string, string, string][] = [
  ["horarios", "copiar_de", "numero"], ["valores", "copia_horario_num", "horario_num"], ["descansos", "copia_horario_num", "horario_num"],
];
export async function referenciasHorario(n: number): Promise<string | null> {
  for (const [t, c, ent] of REFERENCIAS) {
    const q = await dbContar(t, { [c]: n });
    if (q > 0) return `Existem ${q} ${ent} vinculados a este horário.`;
  }
  const outros = new Set<number>();
  for (const [t, c, dono] of COPIAS) for (const l of await dbListar(t, { [c]: n })) if (Number(l[dono]) !== n) outros.add(Number(l[dono]));
  if (outros.size) return `Os horários ${[...outros].sort((a, b) => a - b).join(", ")} copiam configurações deste horário.`;
  return null;
}

/** Operações que apagam as linhas que batem com o filtro, cada uma pela sua chave primária. */
async function apagarOnde(tabela: string, filtro: Registro, chave: string[]): Promise<Operacao[]> {
  return (await dbListar(tabela, filtro)).map((l) => ({ op: "excluir", tabela, chave: pick(l, chave) }));
}

const TABELAS_FILHAS: [string, string[]][] = [
  ["faixas", ["horario_num", "dia_semana"]], ["valores", ["horario_num"]], ["descansos", ["horario_num"]],
  ["tolerancia_especifica", ["horario_num", "dia_semana"]], ["horarios_initinere", ["id"]],
  ["horarios_sobre_aviso", ["id"]], ["calculos_dias", ["id"]],
];

/** Todas as linhas do horário e das tabelas filhas, como exclusões. */
async function apagarHorario(n: number): Promise<Operacao[]> {
  const listas = await Promise.all([
    apagarOnde("horarios", { numero: n }, ["numero", "dia_semana"]),
    ...TABELAS_FILHAS.map(([t, ch]) => apagarOnde(t, { horario_num: n }, ch)),
  ]);
  return listas.flat();
}

export async function excluirHorario(n: number) {
  await dbLote(await apagarHorario(n));
  await registrarLog(8, `ID ${n}`);
}

const salvar = (tabela: string, registro: Registro): Operacao => ({ op: "salvar", tabela, registro });

/** Substitui as linhas de uma tabela filha com id (In Itinere, Sobre Aviso, Colunas em Dias). */
async function regravarLista(tabela: string, n: number, linhas: Linha[], cols: string[]): Promise<Operacao[]> {
  return [...(await apagarOnde(tabela, { horario_num: n }, ["id"])), ...linhas.map((l) => salvar(tabela, { ...pick(l, cols), horario_num: n }))];
}

export type Alterado = { descanso: boolean; extras: boolean };

/**
 * Grava o horário inteiro numa única transação (dbLote). `anterior` = número original em edição (undefined = inclusão).
 * Renumerar: as linhas antigas são regravadas com o número novo (todas as colunas) e apagadas.
 */
export async function salvarHorario(numero: number, anterior: number | undefined, d: DadosHorario, alterado: Alterado) {
  const ops = await operacoesSalvarHorario(numero, anterior, d);
  await dbLote(ops);
  await registrarLog(anterior === undefined ? 6 : 7, `ID ${numero}`);
  if (alterado.descanso) await registrarLog(87, `ID ${numero}`);
  if (alterado.extras) await registrarLog(88, `ID ${numero}`);
}

async function operacoesSalvarHorario(numero: number, anterior: number | undefined, d: DadosHorario): Promise<Operacao[]> {
  const renumerar = anterior !== undefined && anterior !== numero;
  const inclusao = anterior === undefined;
  const completo = inclusao || renumerar;
  const alt = { alt_usuario_id: sessao.usuarioId, alt_data: hojeIso() };
  const ops: Operacao[] = [];
  for (let i = 0; i < 7; i++) {
    const dia = completo ? { ...d.dias[i] } : pick(d.dias[i], COLS_DIA);
    ops.push(salvar("horarios", { ...dia, ...d.opc, ...alt, nome: d.nome.trim(), numero, dia_semana: i + 1 }));
  }
  const valores = completo ? { ...d.valores } : pick(d.valores, COLS_VALORES);
  ops.push(salvar("valores", { ...valores, horario_num: numero }));
  const descansos = completo ? { ...d.descansos } : pick(d.descansos, COLS_DESCANSOS);
  if (inclusao && descansos.valor_dsr == null) descansos.valor_dsr = mediaCargaUteis(d.dias);
  ops.push(salvar("descansos", { ...descansos, horario_num: numero }));
  for (const [cat, f] of Object.entries(d.faixas)) {
    const nova = !(Number(f.horario_num) > 0); // categoria criada agora no diálogo de extras
    const linha = completo || nova ? { ...faixaPadrao(numero, Number(cat)), ...f } : pick(f, COLS_FAIXAS);
    ops.push(salvar("faixas", { ...linha, horario_num: numero, dia_semana: Number(cat) }));
  }
  const temTol = d.tolEsp.some((t) => COLS_TOLESP.some((c) => t[c] != null && t[c] !== "") || t.horario_num != null);
  if (temTol) {
    for (let i = 0; i < 7; i++) ops.push(salvar("tolerancia_especifica", { ...pick(d.tolEsp[i], COLS_TOLESP), horario_num: numero, dia_semana: i + 1 }));
  }
  if (renumerar) ops.push(...(await apagarHorario(anterior)));
  const min = (v: unknown) => (typeof v === "string" ? horaParaMin(v) ?? 0 : v); // a grade guarda "hh:mm"
  const iti = d.initinere.map((l, i) => ({ ordem: i + 1, normais: min(l.normais), initinere: min(l.initinere) }));
  ops.push(...(await regravarLista("horarios_initinere", numero, iti, ["ordem", "normais", "initinere"])));
  ops.push(...(await regravarLista("horarios_sobre_aviso", numero, d.sobreAviso, ["dia_semana", "inicio", "fim"])));
  ops.push(...(await regravarLista("calculos_dias", numero, d.calcDias, ["coluna", "nome", "casas", "arredondamento", "razao_minimo", "razao_tolerancia"])));
  return ops;
}

/** Opções (do diálogo Opções Avançadas) de outro horário, para "Copiar do horário". */
export async function opcoesDe(n: number) {
  const d = await carregarHorario(n);
  return { opc: d.opc, initinere: d.initinere, sobreAviso: d.sobreAviso, calcDias: d.calcDias };
}
