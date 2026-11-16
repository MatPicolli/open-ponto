// Cadastros de uma tabela só (spec de telas §5.6–§5.15 exceto Estruturas/Feriados/Sirene detalhados).
import { Briefcase, Building2, MapPin, Heart, Coins, UserX, Tag } from "lucide-react";
import { definirCadastro } from "../../componentes/CadastroSimples";
import type { DefTela } from "../registro";

const ic = (I: typeof Briefcase, cor: string) => <I size={30} color={cor} />;
const descricao = { coluna: "descricao", rotulo: "Descrição", tipo: "texto" as const, tamanho: 50, largura: 315, obrigatorio: true };

export const telas: DefTela[] = [
  ...definirCadastro({
    id: "mnu2FUNCAO", tabela: "funcoes", titulo: "Cadastro de Funções", tituloForm: "Funções", icone: ic(Briefcase, "#5a7394"),
    ordem: "descricao", mostrarCodigo: true, lista: { largura: 672, altura: 492 },
    colunasLista: [{ titulo: "Descrição", coluna: "descricao" }],
    campos: [{ ...descricao, unico: true }],
    referencias: [{ tabela: "funcionarios", coluna: "funcao_id", entidade: "funcionários" }],
    logAcoes: [15, 16, 17],
  }),
  ...definirCadastro({
    id: "mnu2DEPART", tabela: "departamentos", titulo: "Cadastro de Departamentos", tituloForm: "Departamentos", icone: ic(Building2, "#2a6fb5"),
    ordem: "descricao", mostrarCodigo: true, form: { largura: 718, altura: 270 },
    colunasLista: [{ titulo: "Descrição", coluna: "descricao" }],
    campos: [
      { coluna: "dep_n_folha", rotulo: "Nº Folha", tipo: "texto", tamanho: 22, largura: 180 },
      descricao,
    ],
    referencias: [
      { tabela: "funcionarios", coluna: "departamento_id", entidade: "funcionários" },
      { tabela: "feriados_departamentos", coluna: "departamento_id", entidade: "feriados" },
    ],
    logAcoes: [18, 19, 20],
  }),
  ...definirCadastro({
    id: "mnu2CIDADES", tabela: "cidades", titulo: "Cadastro de Cidades", tituloForm: "Cidades", icone: ic(MapPin, "#d0602a"),
    ordem: "descricao", mostrarCodigo: true,
    colunasLista: [{ titulo: "Descrição", coluna: "descricao" }],
    campos: [descricao],
    referencias: [
      { tabela: "funcionarios", coluna: "cidade_empresa_id", entidade: "funcionários" },
      { tabela: "feriados_cidades", coluna: "cidade_id", entidade: "feriados" },
    ],
    logAcoes: [30, 31, 32],
  }),
  ...definirCadastro({
    id: "mnu2ESTADO_CIVIL", tabela: "estados_civis", titulo: "Cadastro de Estados Civis", tituloForm: "Estados Civis", icone: ic(Heart, "#c0392b"),
    ordem: "descricao", mostrarCodigo: true,
    colunasLista: [{ titulo: "Descrição", coluna: "descricao" }],
    campos: [descricao],
    referencias: [{ tabela: "funcionarios", coluna: "estado_civil_id", entidade: "funcionários" }],
    logAcoes: [33, 34, 35],
  }),
  ...definirCadastro({
    id: "mnu2EVENTOS", tabela: "eventos", titulo: "Cadastro de Eventos", tituloForm: "Eventos", icone: ic(Tag, "#8a6d1e"),
    ordem: "codigo", form: { largura: 730, altura: 350 },
    colunasLista: [{ titulo: "Código", coluna: "codigo", largura: 75 }, { titulo: "Descrição", coluna: "descricao" }],
    campos: [
      { coluna: "codigo", rotulo: "Código", tipo: "texto", tamanho: 10, largura: 70, obrigatorio: true, unico: true },
      descricao,
      { coluna: "auto_incluir", rotulo: "Incluir automaticamente para todos os funcionários", tipo: "bool", habilita: ["padrao_dia", "padrao_unitario", "quant_dias_uteis"] },
      { coluna: "padrao_dia", rotulo: "Dia padrão", tipo: "inteiro", largura: 70, min: 1, max: 31 },
      { coluna: "padrao_unitario", rotulo: "Unitário padrão", tipo: "decimal", largura: 100 },
      { coluna: "quant_dias_uteis", rotulo: "Utilizar dias úteis do mês para quantidade", tipo: "bool" },
    ],
    referencias: [
      { tabela: "eventos_registros", coluna: "evento_id", entidade: "lançamentos" },
      { tabela: "justificativas", coluna: "evento_id", entidade: "justificativas" },
    ],
    logAcoes: [36, 37, 38],
  }),
  ...definirCadastro({
    id: "mnu2CENTRO_CUSTOS", tabela: "centro_custos", titulo: "Cadastro de Centro de Custos", tituloForm: "Centro de Custos", icone: ic(Coins, "#2e9b2e"),
    ordem: "descricao",
    colunasLista: [{ titulo: "Descrição", coluna: "descricao" }],
    campos: [
      { coluna: "codigo", rotulo: "Código", tipo: "texto", tamanho: 20, largura: 130 },
      { ...descricao, tamanho: 100 },
    ],
    referencias: [
      { tabela: "equipamentos", coluna: "centro_custo_id", entidade: "equipamentos" },
      { tabela: "centros_custos_historicos", coluna: "centro_custo_id", entidade: "históricos" },
    ],
  }),
  ...definirCadastro({
    id: "mnu2MOTIVOS_DEMISSAO", tabela: "motivos_demissao", titulo: "Cadastro de Motivos de Demissão", tituloForm: "Motivos de Demissão", icone: ic(UserX, "#7f8c8d"),
    ordem: "descricao", mostrarCodigo: true, form: { largura: 718, altura: 245 },
    colunasLista: [{ titulo: "Descrição", coluna: "descricao" }],
    campos: [descricao],
    referencias: [{ tabela: "funcionarios", coluna: "motivo_demissao_id", entidade: "funcionários" }],
    logAcoes: [93, 94, 95],
  }),
];
