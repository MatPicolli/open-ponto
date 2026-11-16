// Árvore de menus da janela principal (spec de telas §2.3).
// `id` é o identificador legado (tabela `menus`, usada em Restrições aos menus).
// `tela` é o id da tela registrada que o item abre; `params` vai para a tela.

export const NOME_APP = "Ponto Livre";

export type ItemMenu =
  | { sep: true }
  | {
      texto: string; // "&" marca a letra de atalho
      id?: string;
      tela?: string;
      params?: Record<string, unknown>;
      atalho?: string;
      acao?: "sair" | "fechar-todas";
      filhos?: ItemMenu[];
    };

const t = (texto: string, id: string | undefined, tela?: string, params?: Record<string, unknown>): ItemMenu => ({ texto, id, tela: tela ?? id, params });

export const MENUS: { texto: string; id: string; filhos: ItemMenu[] }[] = [
  {
    texto: "&Cadastros", id: "mnu1CADASTRO", filhos: [
      t("Empresa", "mnu2EMPRESA"),
      t("Horários", "mnu2HORARIOS"),
      t("Funcionários", "mnu2FUNCIONARIOS"),
      { texto: "Escalas", id: "mnu2ESCALAS", filhos: [t("Cíclicas", "mnu3CICLICA"), t("Mensais", "mnu3ESC_MEN")] },
      t("Funções", "mnu2FUNCAO"),
      t("Departamentos", "mnu2DEPART"),
      t("Estruturas", "mnu2ESTRUTURAS"),
      t("Cidades", "mnu2CIDADES"),
      t("Estados Civis", "mnu2ESTADO_CIVIL"),
      t("Eventos", "mnu2EVENTOS"),
      t("Centro de custos", "mnu2CENTRO_CUSTOS"),
      t("Motivos de Demissão", "mnu2MOTIVOS_DEMISSAO"),
      t("Feriados", "mnu2FERIADOS"),
      t("Sirene", "mnu2SIRENE"),
      { sep: true },
      { texto: "Sair", id: "mnu2FECHAR", acao: "sair" },
    ],
  },
  {
    texto: "&Movimentações", id: "mnu1MOV", filhos: [
      { texto: "Cartão Ponto", id: "mnu2CARTAO", filhos: [
        t("Acesso completo", "mnu3CARTAO_C", "cartao-ponto"),
        t("Somente leitura", "mnu3CARTAO_L", "cartao-ponto", { somenteLeitura: true }),
      ] },
      t("Lançamento de Eventos", "mnu2LANC_EVE"),
      t("Receber de Arquivo AFD", "mnu2REC_ARQUIVO_AFD"),
      { texto: "Comunicação", id: "mnu2COMUNICACAO", filhos: [
        t("Enviar e Receber", "mnu3ENVIAR_RECEBER"),
        t("Receber de Arquivo", undefined, "receber-arquivo"),
      ] },
    ],
  },
  {
    texto: "M&anutenção", id: "mnu1MANU", filhos: [
      { texto: "Usuários", id: "mnu2USUARIOS", filhos: [
        t("Cadastro", "mnu3USU_CADASTRO"),
        t("Restrições aos menus", "mnu3USU_MENUS"),
        t("Logs de Informações", "mnu3USU_LOGS"),
      ] },
      { texto: "Equipamentos", id: "mnu2COLETORES", filhos: [
        t("Cadastro", "mnu3RELOGIOS"),
        t("Agendar Comunicação", "mnu3AG_COM"),
        t("Mensagens Específicas", undefined, "mensagens-especificas"),
        t("Funções do Equipamento", undefined, "funcoes-equipamento"),
        t("Status da Bobina", "mnu3STATUS_BOBINA"),
      ] },
      { texto: "Banco de Dados", id: "mnu2BANCO", filhos: [
        t("Importar", "mnu3IMPORT"),
        t("Compactar", "mnu3COMPAC"),
        t("Cópia de Segurança", "mnu3BACKUP"),
      ] },
      { texto: "Exportação de dados", id: "mnu2EXPORT", filhos: [
        t("Exportar funcionários", "mnu2EXPORTAR_FUNCIONARIOS"),
        t("Exportar Batidas", undefined, "exportar-batidas"),
        t("Layouts de Exportação de cálculos", "mnu2LAY"),
      ] },
      t("Importação de Funcionários", "mnu2IMP_FUNCIONARIO"),
      t("Arquivar Cálculos", "mnu2ARQUIVAR_CALCULOS"),
      t("Perguntas Adicionais", "mnu2PERG_CONFIG"),
      t("Colunas Mix", "mnu2MIX"),
      t("Justificativas", "mnu2JUST"),
      t("Alterações em massa", "mnu2ABONO"),
      t("Rodapé do Cartão Ponto", undefined, "rodape-cartao"),
      t("Visualizar Funcionários", "mnu2VISU_FUN"),
      t("Configurações Especiais", "mnu2CONFIG"),
    ],
  },
  {
    texto: "&Relatórios", id: "mnu1RELATORIOS", filhos: [
      t("Cartão Ponto", undefined, "rel-cartao-ponto"),
      t("Listagem de Horários", "mnu2LST_HORA"),
      { texto: "Cálculos", id: "mnu2CAB", filhos: [
        t("Acesso completo", "mnu3CALCULO_COMP", "calculos"),
        t("Somente leitura", "mnu3CALCULO_LEITURA", "calculos", { somenteLeitura: true }),
      ] },
      { texto: "Ponto Diário", id: "mnu2P_DIARIO", filhos: [
        t("Acesso completo", "mnu3COMP", "ponto-diario"),
        t("Somente leitura", "mnu3SOM", "ponto-diario", { somenteLeitura: true }),
      ] },
      t("Geração de Arquivos Fiscais", "mnu2AR_FISCAIS"),
      { texto: "Funcionários", id: "mnu2R_FU", filhos: [
        t("Listagem", "mnu3L_F"),
        t("por Situação", "mnu3P_SIT"),
        t("por Departamento", "mnu3P_DEPAR"),
        t("por Função", "mnu3P_FUNCAO"),
        t("por Centro de Custo", "mnu3P_CENTRO"),
      ] },
      t("Distribuição de Horários", "mnu2DIST"),
      t("Escalas Cíclicas", "mnu2ESC"),
      t("Ocorrências", "mnu2OCO"),
      t("Absenteísmo", "mnu2AU"),
      t("Batidas Rejeitadas", "mnu2REJ"),
      t("Funções", "mnu2REL_FUNCOES"),
      t("Inconsistências", "mnu2INCO"),
      t("Afastamentos", "mnu2REL_AFAST"),
      t("Quadro de Horários", "mnu2QUADRO_HORARIOS"),
      t("Números Provisórios", "mnu2REL_N_PROVISORIOS"),
      t("Histórico de Horários", "mnu2REL_HIST_HORARIOS"),
      t("Histórico de Centro de Custos", "mnu2REL_HIST_CENTRO_CUSTO"),
      t("Etiquetas", "mnu2ETIQUETAS"),
      t("Banco de Horas", undefined, "rel-banco-horas"),
    ],
  },
  { texto: "&Janela", id: "mnu1JANELA", filhos: [] }, // preenchido dinamicamente
  {
    texto: "A&juda", id: "mnu1AJUDA", filhos: [
      t("Conteúdo de Ajuda", "mnu2CONT"),
      t("Projeto e suporte", "mnu2OBTER_SUPORTE"),
      t("Licença", "mnu2SCONTRATO_LICENCIAMENTO"),
      { sep: true },
      t("Sobre o sistema", "mnu2SOBRE"),
    ],
  },
];

/** Barra de atalhos (spec §2.2): texto, tela e params. */
export const ATALHOS = [
  { texto: "Funcionários", tela: "mnu2FUNCIONARIOS", id: "mnu2FUNCIONARIOS" },
  { texto: "Horários", tela: "mnu2HORARIOS", id: "mnu2HORARIOS" },
  { texto: "Enviar e Receber", tela: "mnu3ENVIAR_RECEBER", id: "mnu3ENVIAR_RECEBER" },
  { texto: "Cartão Ponto", tela: "cartao-ponto", id: "mnu3CARTAO_C" },
  { texto: "Ponto Diário", tela: "ponto-diario", id: "mnu3COMP" },
  { texto: "Cálculos", tela: "calculos", id: "mnu3CALCULO_COMP" },
  { texto: "Calculadora", tela: "calculadora", id: "calculadora" },
  { texto: "Sair", acao: "sair" as const, id: "mnu2FECHAR" },
];
