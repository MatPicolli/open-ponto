// Conteúdo da Ajuda (Ajuda › Conteúdo de Ajuda). Texto próprio do projeto, escrito a partir das specs
// e das telas do Ponto Livre. Marcação: **negrito**; caminhos de menu com "›".

/** Parágrafo | subtítulo | lista | tabela (1ª linha = cabeçalho) | quadro de destaque. */
export type Bloco = string | { t: string } | { l: string[] } | { tab: string[][] } | { nota: string };

export type Topico = {
  id: string;
  titulo: string;
  capitulo: string;
  /** Tela que o botão "Abrir a tela" abre (id do registro de telas) e seus parâmetros. */
  tela?: [string, Record<string, unknown>?];
  veja?: string[];
  blocos: Bloco[];
};

export const CAPITULOS = [
  "Primeiros passos",
  "Cartão Ponto",
  "Cálculos",
  "Receber batidas",
  "Exportação e arquivos",
  "Relatórios",
  "Banco de dados e manutenção",
  "Configurações especiais",
];

export const TOPICOS: Topico[] = [
  // ---------------------------------------------------------------- Primeiros passos
  {
    id: "inicio", capitulo: "Primeiros passos", titulo: "Bem-vindo ao Ponto Livre",
    veja: ["importar-antigo", "empresa", "horarios", "funcionarios"],
    blocos: [
      "O **Ponto Livre** controla a jornada dos funcionários: guarda as marcações (batidas) vindas do relógio de ponto ou de arquivos, permite corrigi-las com motivo registrado e calcula horas normais, faltas, extras, adicional noturno, DSR e banco de horas. Tudo funciona neste computador, sem internet, licença ou assinatura.",
      { t: "Como a janela está organizada" },
      { l: [
        "**Menus** no topo: Cadastros, Movimentações, Manutenção, Relatórios, Janela e Ajuda.",
        "**Barra de atalhos** logo abaixo, com as telas mais usadas: Funcionários, Horários, Enviar e Receber, Cartão Ponto, Ponto Diário, Cálculos e Calculadora.",
        "Cada tela abre numa **janela interna** que pode ser movida, minimizada ou maximizada. O menu **Janela** lista as janelas abertas e permite fechar todas.",
        "Diálogos de inclusão e edição bloqueiam a janela que os abriu até serem fechados.",
      ] },
      { t: "Roteiro para começar" },
      { l: [
        "Se você vem do sistema antigo, comece por **importar os dados** (veja o tópico abaixo). Tudo o que existia — cadastros, batidas, cálculos — vem junto.",
        "Se está começando do zero: cadastre a **empresa**, depois os **horários**, depois os **funcionários**.",
        "Cadastre o **relógio** em Manutenção › Equipamentos › Cadastro e receba as batidas em Movimentações › Comunicação › Enviar e Receber.",
        "Confira e corrija as marcações no **Cartão Ponto** e veja os resultados na tela de **Cálculos**.",
        "Faça **cópias de segurança** com frequência (Manutenção › Banco de Dados › Cópia de Segurança).",
      ] },
    ],
  },
  {
    id: "importar-antigo", capitulo: "Primeiros passos", titulo: "Importar dados do sistema antigo",
    tela: ["mnu3IMPORT"], veja: ["backup", "restaurar"],
    blocos: [
      "O Ponto Livre usa os mesmos nomes de tabelas e colunas do sistema de ponto anterior (feito em Access), por isso os dados podem ser trazidos inteiros: empresas, horários, funcionários, justificativas, feriados, batidas, motivos de alteração, cálculos arquivados e configurações.",
      { t: "Passo a passo" },
      { l: [
        "Abra **Manutenção › Banco de Dados › Importar**.",
        "Escolha **Banco de dados do sistema anterior (Access .dat / .mdb)**.",
        "Em **Banco antigo**, digite o caminho completo do arquivo de dados antigo. O arquivo original nunca é alterado: ele só é lido.",
        "Em **Novo banco**, confira onde será criado o banco convertido (já vem sugerido com a data e a hora).",
        "Clique em **Importar** e aguarde. Bancos grandes podem levar alguns minutos; ao final aparece o número de tabelas e registros importados.",
        "Clique em **Usar este banco** para que o Ponto Livre passe a usar o banco importado. Os dados atuais são copiados antes, por segurança.",
        "Feche o programa e abra-o de novo para concluir a troca.",
      ] },
      { nota: "A leitura do arquivo antigo usa o driver do Access que acompanha o Windows (versão 32 bits). Se aparecer erro de driver ou de arquivo não encontrado, confira o caminho e se o arquivo não está aberto em outro programa." },
      "Depois da importação, abra a tela de **Cálculos** de alguns funcionários e compare com o que você conhecia: os resultados devem ser os mesmos do sistema antigo.",
    ],
  },
  {
    id: "empresa", capitulo: "Primeiros passos", titulo: "Cadastrar a empresa",
    tela: ["mnu2EMPRESA"], veja: ["horarios", "funcionarios"],
    blocos: [
      "Em **Cadastros › Empresa** ficam os dados do empregador. Eles saem no cabeçalho dos relatórios, são enviados ao relógio e entram nos arquivos fiscais.",
      { l: [
        "**Empresa** (razão social) e **CNPJ** (ou CPF, para empregador pessoa física) são obrigatórios.",
        "Preencha endereço, CEI quando houver, e os demais dados que devem aparecer nos relatórios.",
        "Você pode ter várias empresas; cada funcionário pertence a uma delas e os relatórios podem ser filtrados por empresa.",
      ] },
    ],
  },
  {
    id: "horarios", capitulo: "Primeiros passos", titulo: "Cadastrar horários",
    tela: ["mnu2HORARIOS"], veja: ["tolerancia", "compensado-neutro-folga", "dsr", "extras", "banco-horas"],
    blocos: [
      "O horário diz, para cada dia da semana, em que momentos o funcionário deve entrar e sair. É a partir dele que o sistema sabe quanto o funcionário deveria trabalhar (a **carga**) e calcula faltas e extras.",
      { t: "Dados principais" },
      { l: [
        "**Número** (1 a 9999) e **Descrição** são obrigatórios.",
        "Na grade dos dias, informe as entradas e saídas previstas (Ent1/Saí1 é o primeiro período, Ent2/Saí2 o segundo, e assim por diante). **Copiar de Segunda até Domingo** repete a segunda-feira nos outros dias.",
        "**Tol. de Extra** e **Tol. de Falta**: quantos minutos de diferença são ignorados em cada batida (veja Tolerâncias).",
        "**Almoço Livre**: compara só a duração do intervalo, não o momento exato da saída e da volta.",
        "**Compensado**: o dia é calculado pelo total trabalhado, e não batida por batida.",
        "**Fechamento**: hora em que o dia de trabalho “vira”, útil para quem trabalha atravessando a meia-noite. Use 0 quando o dia começa e termina no mesmo dia do calendário.",
        "Um dia sem entradas e saídas é um dia sem expediente: o que for trabalhado nele vira extra.",
      ] },
      { t: "Botões de configuração" },
      { l: [
        "**Opções**: tolerâncias, regra da CLT, limites mínimos de extras e faltas, adicional noturno, almoço e outras opções avançadas.",
        "**Configuração de DSR**: como o descanso semanal remunerado é pago e quando é descontado.",
        "**Configuração de Horas Extras**: faixas de percentuais (50%, 100%...), arredondamentos e o banco de horas.",
      ] },
    ],
  },
  {
    id: "funcionarios", capitulo: "Primeiros passos", titulo: "Cadastrar funcionários",
    tela: ["mnu2FUNCIONARIOS"], veja: ["horarios", "receber-rep"],
    blocos: [
      "Em **Cadastros › Funcionários** ficam os dados de cada pessoa. São obrigatórios: **Nome**, **Nº PIS/PASEP**, **Empresa**, **Horário**, **Função**, **Departamento** e **Admissão**.",
      { l: [
        "O **PIS** (ou o CPF, nos relógios mais novos) é o que liga as batidas do relógio ao funcionário. Se estiver errado, as batidas serão rejeitadas como “Número não encontrado”.",
        "O **Nº Identificador** é o número usado no relógio; o **Nº Folha** é o número na folha de pagamento e também serve para localizar o funcionário nas telas de movimentação.",
        "Dias antes da admissão ou depois da demissão aparecem como fora do contrato e não geram faltas.",
        "**Início do banco de horas**: a partir de que data o saldo do banco de horas é acumulado.",
        "Afastamentos (férias, licenças) informados no cadastro preenchem automaticamente os dias sem batidas com a justificativa escolhida.",
      ] },
      "Depois de cadastrar ou alterar funcionários, envie-os ao relógio em **Enviar e Receber › Enviar › Enviar funcionários**.",
      { t: "Outros cadastros úteis" },
      { l: [
        "**Feriados**: dias em que não há expediente; o que for trabalhado neles é extra de feriado.",
        "**Escalas** cíclicas e mensais: para quem trabalha em revezamento (12x36, 6x1...).",
        "**Justificativas** (Manutenção › Justificativas): os nomes curtos (até 7 letras) que você lança no lugar das batidas, como atestados e folgas compensadas.",
        "Funções, Departamentos, Centros de custos, Estruturas, Cidades e Estados civis: usados para organizar e filtrar.",
      ] },
    ],
  },

  // ---------------------------------------------------------------- Cartão Ponto
  {
    id: "cartao", capitulo: "Cartão Ponto", titulo: "A tela Cartão Ponto",
    tela: ["cartao-ponto"], veja: ["editar-batidas", "justificativas", "marcacoes-dia", "teclado"],
    blocos: [
      "Em **Movimentações › Cartão Ponto** você vê e corrige as batidas de um funcionário, uma linha por dia do período. **Acesso completo** permite editar; **Somente leitura** só consulta.",
      { t: "Escolher funcionário e período" },
      { l: [
        "Informe o **Período** e escolha o funcionário pelo **Nome**, pelo **Nº Folha**, pelas setas anterior/próximo ou pela lupa de pesquisa. Clique em **Atualizar** depois de mudar as datas.",
        "O botão de cadastro ao lado das setas abre a ficha do funcionário.",
        "**Filtros** limita a lista de funcionários por empresa, departamento, função e tipo.",
      ] },
      { t: "O que as cores e sinais indicam" },
      { tab: [
        ["Aparência", "Significado"],
        ["Data em vermelho", "Domingo ou feriado"],
        ["Texto vermelho na célula", "Alteração ainda não salva"],
        ["Sinal ! no canto", "Batida incluída ou alterada à mão; passe o mouse para ver o motivo"],
        ["Hora em azul", "Batida pré-assinalada pelo horário (não veio do relógio)"],
        ["Nome no lugar da hora", "Justificativa lançada naquela posição"],
        ["Linha acinzentada", "Dia de período arquivado ou fora do contrato: não pode ser alterado"],
      ] },
      { t: "Salvar" },
      "Faça quantas alterações quiser — incluir, alterar e apagar batidas, lançar justificativas, mover batidas entre colunas, marcar Compensado/Folga — mesmo várias no mesmo dia. Elas ficam em vermelho até você clicar em **Salvar**, que grava tudo na ordem em que foi feito. Se trocar de funcionário, mudar o período ou fechar a janela com alterações pendentes, o sistema pergunta se deseja salvá-las (ou descartá-las).",
      { t: "Opções" },
      "O botão **Opções** dá acesso a registros que não cabem na grade: **Ajustes Parciais** (abonar ou descontar um trecho do dia com uma justificativa), **Observações** do dia (saem no cartão impresso), **Registros de funções**, **Sobre aviso** e **Horas em Espera**.",
    ],
  },
  {
    id: "editar-batidas", capitulo: "Cartão Ponto", titulo: "Incluir, alterar e apagar batidas",
    tela: ["cartao-ponto"], veja: ["cartao", "teclado", "ponto-diario"],
    blocos: [
      "A legislação (Portaria 1510) exige que toda batida incluída, alterada ou excluída à mão tenha um **motivo**. Por isso o sistema sempre pede o motivo antes de aceitar a mudança, e a batida original recebida do relógio continua guardada.",
      { t: "Incluir ou alterar" },
      { l: [
        "Selecione a célula e digite a hora só com números: os dois-pontos entram sozinhos (0800 vira 08:00). Tecle Enter para confirmar. Para editar o valor existente, use **F2** ou o menu do botão direito › **Editar**.",
        "Na janela **Justificativa de alteração de ponto**, escreva o motivo (por exemplo “esqueceu de bater”) e confirme. Sem motivo, nada é alterado.",
        "O sistema lembra o último motivo digitado para agilizar várias correções seguidas.",
      ] },
      { t: "Apagar" },
      "Selecione uma ou várias células e tecle **Delete** (ou botão direito › **Apagar**). Se houver horas entre elas, o motivo da exclusão é pedido uma única vez para todas.",
      { t: "Mover entre colunas" },
      "Quando uma batida caiu na coluna errada (por exemplo, a volta do almoço ficou como saída), selecione-a e use as pequenas setas que aparecem acima da célula para levá-la à coluna anterior ou à seguinte. Mover não muda a hora, por isso não pede motivo. Salve antes de misturar, no mesmo dia, uma mudança de coluna com uma edição de hora.",
      { t: "Ver ou corrigir o motivo" },
      "Passe o mouse sobre uma batida com **!** para ver se foi inclusão ou alteração e qual foi o motivo. Para corrigir o texto, use botão direito › **Editar motivo da alteração**.",
      { nota: "Dias de períodos arquivados e dias fora do contrato do funcionário não podem ser alterados." },
    ],
  },
  {
    id: "justificativas", capitulo: "Cartão Ponto", titulo: "Lançar justificativas",
    tela: ["cartao-ponto"], veja: ["calc-justificativas", "editar-batidas"],
    blocos: [
      "Uma **justificativa** ocupa o lugar das batidas para explicar uma ausência: atestado, férias, folga compensada, falta etc. Ela é cadastrada uma vez (Manutenção › Justificativas) e lançada quantas vezes precisar.",
      { t: "Como lançar" },
      { l: [
        "Dê **duplo clique** numa célula de batida (ou botão direito › **Lançar justificativa**) e escolha o nome na lista.",
        "Selecionando várias células (arrastando o mouse ou com Shift + setas), a justificativa é lançada em todas de uma vez.",
        "Selecionando a célula da **Data**, a justificativa preenche as posições previstas pelo horário naquele dia — é o jeito mais rápido de justificar o dia inteiro.",
        "Também é possível digitar o nome da justificativa direto na célula.",
        "A opção **<Outra>** abre o cadastro para criar uma justificativa nova e já lançá-la.",
      ] },
      "Se já houver horas nas células escolhidas, o sistema avisa que elas serão substituídas e pede o motivo da exclusão.",
      "Para períodos longos (férias, afastamentos), é mais prático usar o afastamento no cadastro do funcionário ou **Manutenção › Alterações em massa**.",
    ],
  },
  {
    id: "marcacoes-dia", capitulo: "Cartão Ponto", titulo: "Compensado, Neutro, Folga e demais colunas",
    tela: ["cartao-ponto"], veja: ["compensado-neutro-folga", "colunas"],
    blocos: [
      "Depois das batidas, a grade tem colunas que mudam a forma de calcular **aquele dia**. As de marcar alternam com a barra de espaço, com a tecla X ou com duplo clique.",
      { tab: [
        ["Coluna", "Para que serve"],
        ["Comp", "Calcula o dia como compensado: compara o total trabalhado com a carga, em vez de comparar batida por batida."],
        ["Alm Liv", "Almoço livre: só a duração do intervalo importa, não o horário de saída e volta."],
        ["Neutro", "O dia não gera faltas. As extras continuam sendo contadas."],
        ["Folga", "O dia passa a não ter carga; tudo o que for trabalhado nele é extra."],
        ["N Banco", "O dia fica fora do banco de horas: suas extras e faltas não entram no saldo."],
        ["OBS", "Observação curta do dia (até 50 caracteres)."],
        ["Ajuste", "Horas a somar (+) ou tirar (−) do resultado do dia; um ajuste positivo primeiro abate faltas e o que sobrar vira extra."],
        ["Abono 2, 3 e 4", "Horas abonadas que reduzem a carga do dia e aparecem em colunas próprias (os nomes podem ser trocados em Configurações Especiais)."],
        ["Ref.", "Marca que o funcionário reservou refeição no dia."],
      ] },
      "Essas marcações não pedem motivo e também ficam pendentes até **Salvar**. Na tela de Cálculos, o botão direito sobre um dia também marca ou desmarca Compensado, Almoço Livre e Folga.",
    ],
  },
  {
    id: "teclado", capitulo: "Cartão Ponto", titulo: "Atalhos de teclado da grade",
    tela: ["cartao-ponto"], veja: ["editar-batidas"],
    blocos: [
      "A grade de batidas (Cartão Ponto e Ponto Diário) pode ser usada inteira pelo teclado:",
      { tab: [
        ["Tecla", "Ação"],
        ["Setas", "Mudam a célula selecionada"],
        ["Shift + setas", "Ampliam a seleção"],
        ["Tab / Shift + Tab", "Próxima / anterior coluna"],
        ["Home / End", "Início / fim da linha (com Ctrl: primeira / última linha)"],
        ["Page Up / Page Down", "Sobe / desce uma página"],
        ["Digitar", "Começa a editar a célula com o que foi digitado"],
        ["F2", "Edita o valor atual"],
        ["Enter (editando)", "Confirma e segue para a próxima batida"],
        ["Esc (editando)", "Desiste da edição"],
        ["Delete ou Backspace", "Apaga as células selecionadas"],
        ["Espaço / X", "Alterna / marca as colunas de marcar (Comp, Neutro...)"],
        ["Ctrl + C", "Copia a célula ou o bloco selecionado (também cola no Excel)"],
        ["Ctrl + V", "Cola a partir da célula selecionada; um valor só preenche toda a seleção"],
        ["Ctrl + arrastar", "Move a célula ou o bloco selecionado para onde o mouse soltar (Esc cancela)"],
      ] },
      "Colar vale como digitar: horas viram batidas, nomes viram justificativas, X marca as colunas de marcar e vazio apaga. Se houver batidas na colagem, o motivo é pedido uma única vez para tudo. As alterações ficam pendentes até **Salvar**.",
      "**Mover com Ctrl + arrastar:** no mesmo dia, as batidas trocam de coluna levando junto a origem delas (relógio ou manual), sem pedir motivo — se o destino estiver ocupado, os conteúdos trocam de lugar. Para outro dia (ou outro funcionário, no Ponto Diário) a marcação não pode mudar de data: ela é apagada na origem e incluída manualmente no destino, com um motivo pedido uma vez para o movimento todo. Colunas de marcar só se movem dentro da mesma coluna.",
    ],
  },
  {
    id: "ponto-diario", capitulo: "Cartão Ponto", titulo: "Ponto Diário",
    tela: ["ponto-diario"], veja: ["editar-batidas", "teclado"],
    blocos: [
      "Em **Relatórios › Ponto Diário** a mesma grade de batidas mostra **todos os funcionários num único dia**. É a forma mais rápida de conferir o dia de ontem, lançar faltas ou corrigir quem esqueceu de bater.",
      "A edição funciona exatamente como no Cartão Ponto: motivo obrigatório, justificativas com duplo clique, alterações em vermelho até **Salvar**.",
    ],
  },

  // ---------------------------------------------------------------- Cálculos
  {
    id: "calculos", capitulo: "Cálculos", titulo: "A tela de Cálculos",
    tela: ["calculos"], veja: ["colunas", "tolerancia", "banco-horas", "arquivar"],
    blocos: [
      "Em **Relatórios › Cálculos** o sistema calcula o período escolhido para um funcionário: uma linha por dia, com as batidas e as colunas de resultado. A primeira linha da grade traz os **totais do período**.",
      "Os cálculos são refeitos sempre que a tela é atualizada, então qualquer correção feita no Cartão Ponto aparece aqui ao clicar em **Atualizar**.",
      { t: "Botão direito sobre um dia" },
      { l: [
        "**Marcar/Desmarcar Compensado, Almoço Livre ou Folga** naquele dia.",
        "**Lançar ajuste no banco de horas**: soma ou tira horas do saldo a partir daquele dia.",
        "**Zerar banco de horas neste dia**: lança um ajuste igual ao saldo com o sinal trocado.",
        "**Lançar ajuste de cálculo**: o mesmo valor da coluna Ajuste do Cartão Ponto.",
      ] },
      { t: "Opções, filtros e nomes" },
      { l: [
        "**Opções**: mostrar os totais em formato decimal (8,50 em vez de 08:30), ocultar ou exibir colunas, mudar a ordem das colunas e definir limites de aviso para o saldo do banco de horas.",
        "**Filtros**: além de empresa, departamento e função, permite duas **consistências** — por exemplo, mostrar só os dias em que Faltas tem valor maior que 01:00.",
        "**Duplo clique no título** de uma coluna de cálculo para dar outro nome a ela. Deixar o nome em branco volta ao original.",
      ] },
      "Células com **Re. H.** em vermelho indicam um dia em que as batidas não puderam ser encaixadas no horário: confira o Cartão Ponto daquele dia.",
    ],
  },
  {
    id: "colunas", capitulo: "Cálculos", titulo: "O que significa cada coluna",
    tela: ["calculos"], veja: ["tolerancia", "dsr", "noturno", "banco-horas", "calc-justificativas"],
    blocos: [
      "Todas as colunas mostram horas no formato horas:minutos. Os nomes abaixo são os padrões; eles podem ter sido renomeados na sua instalação.",
      { tab: [
        ["Coluna", "Significado"],
        ["Ent. 1 … Saí. 3", "As batidas do dia (até Saí. 5 com o ponto de 10 batidas). “Folga” e “Feriado” em azul indicam dias sem expediente."],
        ["Normais", "Horas trabalhadas dentro do horário previsto. Minutos tolerados também contam aqui; horas abonadas por justificativa não (elas reduzem a Carga)."],
        ["Faltas", "Horas que deveriam ter sido trabalhadas e não foram, já descontada a tolerância."],
        ["Extras (ou Ex50%, Ex100%...)", "Horas trabalhadas além do previsto. Com faixas configuradas, são divididas por percentual."],
        ["DSR", "Valor do descanso semanal remunerado, mostrado no dia de descanso."],
        ["DSR.Deb", "DSR perdido na semana por causa de faltas que atingiram o limite."],
        ["Not.", "Horas normais trabalhadas no período noturno (por padrão das 22:00 às 05:00)."],
        ["ExNot", "Horas extras feitas no período noturno."],
        ["Not.Tot.", "Soma de Not. e ExNot."],
        ["Ajuste", "Ajuste do dia, com sinal. O tempo de uma justificativa que lança falta também aparece aqui, negativo."],
        ["Abono2, Abono3, Abono4", "Horas abonadas que reduzem a carga do dia."],
        ["Adian.", "Minutos que o funcionário chegou adiantado (só em dias não compensados)."],
        ["Atras.", "Minutos de atraso na entrada ou de saída antecipada (só em dias não compensados)."],
        ["Carga", "Quanto o funcionário deveria trabalhar no dia, já descontados os abonos."],
        ["JustPa.", "Nome da justificativa de um ajuste parcial lançado no dia."],
        ["T+/-", "Tempo +/-: acréscimo ou desconto fixo configurado no horário."],
        ["Refeição", "Indica refeição reservada no dia."],
        ["BCred. / BDeb.", "Horas que entraram (crédito) ou saíram (débito) do banco de horas no dia."],
        ["BAjus.", "Ajustes lançados no banco de horas."],
        ["BTotal", "Movimento do banco no período exibido."],
        ["BSaldo", "Saldo acumulado do banco de horas até aquele dia."],
      ] },
      "As colunas do banco de horas só aparecem quando o banco está habilitado no horário. Colunas que não se aplicam à sua configuração podem ser ocultadas em **Opções**.",
    ],
  },
  {
    id: "tolerancia", capitulo: "Cálculos", titulo: "Tolerâncias e a regra dos 5 e 10 minutos",
    tela: ["mnu2HORARIOS"], veja: ["horarios", "compensado-neutro-folga"],
    blocos: [
      "Ninguém bate o ponto exatamente no minuto previsto. A **tolerância** define quantos minutos de diferença são ignorados.",
      { t: "Tolerância por batida (padrão)" },
      "Cada batida é comparada com o horário previsto. Se a diferença **não passar** da tolerância, ela é ignorada; se passar, conta inteira (ou só o excesso, quando “Descontar tolerância” está marcado nas Opções do horário).",
      { l: [
        "Exemplo com tolerância de falta de 10 minutos e entrada prevista às 08:00: entrar às 08:10 não gera falta; entrar às 08:11 gera 11 minutos de falta.",
        "A mesma ideia vale para extras: com tolerância de extra de 10, sair 10 minutos depois não gera extra; 11 minutos depois gera 11.",
      ] },
      { t: "Regra da CLT (art. 58, § 1º)" },
      "Com a opção **Fixar tolerância de extras/faltas em 5 minutos e 10 minutos diários (CLT - Art 58)** marcada nas Opções do horário, valem os limites da lei, no lugar das tolerâncias do horário:",
      { l: [
        "Some as diferenças de todas as batidas do dia — as de extra separadas das de falta.",
        "Se a soma **passar de 10 minutos**, todos os minutos contam.",
        "Se a soma for de **10 minutos ou menos**, cada batida tem 5 minutos de tolerância: a batida com diferença de até 5 minutos é ignorada; a que passar de 5 conta inteira.",
      ] },
      { tab: [
        ["Diferenças de extra no dia", "Soma", "Resultado"],
        ["4 + 4 + 2 minutos", "10", "nenhuma extra"],
        ["6 + 4 minutos", "10", "6 minutos (a primeira passou de 5 e conta inteira)"],
        ["6 + 5 minutos", "11", "11 minutos (passou de 10, conta tudo)"],
      ] },
      "Extras e faltas do mesmo dia **não se compensam** nessa regra: chegar 8 minutos atrasado e sair 8 minutos depois gera 8 de falta e 8 de extra. Para compensar uma coisa com a outra, o dia precisa ser compensado.",
      { t: "Limite mínimo do dia" },
      "Nas Opções do horário você pode definir um **limite mínimo de extras** e de **faltas** no dia: valores abaixo do mínimo são desprezados (um valor igual ao mínimo conta). Com a regra da CLT marcada, o limite mínimo não é usado.",
    ],
  },
  {
    id: "compensado-neutro-folga", capitulo: "Cálculos", titulo: "Dia compensado, neutro e folga",
    veja: ["marcacoes-dia", "tolerancia"],
    blocos: [
      { t: "Compensado" },
      "No dia compensado o sistema não olha batida por batida: soma tudo o que foi trabalhado e compara com a carga do dia. Se sobrou, é extra; se faltou, é falta. A tolerância é aplicada uma vez, sobre esse total.",
      "Exemplo: horário de 8 horas, tolerância de 10 minutos. Quem chegou 30 minutos atrasado e saiu 30 minutos depois trabalhou as 8 horas: não tem falta nem extra. No modo por batida, o mesmo dia teria 30 de falta e 30 de extra.",
      "Em dias compensados as colunas **Adian.** e **Atras.** não são calculadas. O compensado pode vir do horário (coluna Compen-sado) ou ser marcado num dia específico.",
      { t: "Neutro" },
      "O dia neutro não gera faltas — útil, por exemplo, num dia de paralisação. O que deixou de ser falta não vai para Normais; as extras continuam sendo contadas.",
      { t: "Folga" },
      "O dia de folga não tem carga: não há falta, e qualquer hora trabalhada é extra (na faixa de folga, quando configurada). A folga pode vir do horário, de uma escala ou ser marcada no dia.",
    ],
  },
  {
    id: "calc-justificativas", capitulo: "Cálculos", titulo: "Como as justificativas entram no cálculo",
    tela: ["mnu2JUST"], veja: ["justificativas"],
    blocos: [
      "Ao lançar uma justificativa nas posições de um período previsto, o tempo previsto daquele período passa a ser “explicado” por ela. O que acontece com esse tempo depende das opções da justificativa:",
      { tab: [
        ["Opção da justificativa", "Efeito no cálculo"],
        ["Nenhuma opção marcada", "Abona: o tempo sai da carga do dia (coluna Carga) e não gera falta. Ele não aparece em Normais."],
        ["Lançar como horas falta", "O tempo vai para Faltas (é o caso de uma justificativa “Faltou”)."],
        ["Descontar DSR", "O dia faz o funcionário perder o DSR da semana, sem gerar falta."],
        ["Não calcular DSR", "A semana que contém o dia não tem DSR."],
        ["Não abonar horas noturnas", "O trecho abonado não conta como hora noturna."],
        ["Descontar horas do banco de horas", "O tempo é debitado do banco, sem mudar Normais e Faltas."],
        ["Abono 2, 3 ou 4", "O tempo vai para a coluna de abono escolhida e reduz a carga do dia."],
      ] },
      "O campo **Valor Dia** define quanto vale a justificativa quando ela ocupa o dia inteiro; vazio usa a carga do horário.",
      "Afastamentos lançados no cadastro do funcionário funcionam como se a justificativa estivesse em todas as posições dos dias sem batidas. Batidas reais sempre prevalecem.",
    ],
  },
  {
    id: "dsr", capitulo: "Cálculos", titulo: "DSR e DSR.Deb",
    tela: ["mnu2HORARIOS"], veja: ["colunas", "calc-justificativas"],
    blocos: [
      "O **DSR** (descanso semanal remunerado) é configurado em **Horários › Configuração de DSR**. No modo **Automático**, a conta é feita semana a semana e aparece no dia de descanso (normalmente o domingo):",
      { l: [
        "Somam-se as faltas da semana.",
        "Se a soma chegar ao limite configurado (campo **Limite de horas falta**; atingir o limite exato já conta), ou se houver na semana uma justificativa que desconta DSR, o funcionário perde o descanso: o valor vai para **DSR.Deb** e a coluna DSR fica vazia.",
        "Caso contrário, o valor configurado aparece em **DSR**.",
      ] },
      "Outras opções da mesma tela: descontar também da semana seguinte, não descontar antes da admissão ou durante afastamentos, incluir as horas extras no cálculo do DSR e como tratar feriados da semana. O modo **Variável** usa uma tabela de faixas: quanto mais faltas, maior o desconto.",
      "Em **Configurações Especiais › Cálculos** há ainda a opção de gerar DSR nos dias de folga de escala mensal.",
    ],
  },
  {
    id: "extras", capitulo: "Cálculos", titulo: "Horas extras e faixas",
    tela: ["mnu2HORARIOS"], veja: ["colunas", "banco-horas"],
    blocos: [
      "Em **Horários › Configuração de Horas Extras** você define como as extras são divididas em colunas:",
      { l: [
        "Por tipo de dia (úteis, sábados, domingos, feriados, folgas, dia especial), cada um com suas faixas — por exemplo, as 2 primeiras horas a 50% e o restante a 100%.",
        "O controle pode ser diário, semanal ou mensal: no semanal/mensal, as faixas são preenchidas ao longo do período.",
        "Opções para agrupar extras de mesmo percentual numa coluna, separar extras noturnas ou de intervalo e multiplicar as horas pelo percentual.",
      ] },
      "Com uma única faixa, a coluna se chama simplesmente **Extras**; com várias, aparecem colunas como **Ex50%** e **Ex100%**.",
    ],
  },
  {
    id: "noturno", capitulo: "Cálculos", titulo: "Adicional noturno",
    tela: ["mnu2CONFIG"], veja: ["config-especiais", "colunas"],
    blocos: [
      "O período noturno é configurado em **Configurações Especiais › Adicional Noturno** (padrão: das 22:00 às 05:00). As horas normais trabalhadas nesse período aparecem em **Not.** e as extras em **ExNot**.",
      { l: [
        "**Valor do Adicional Noturno Reduzido**: a CLT considera a hora noturna com 52 minutos e 30 segundos. Informe 52,5 para que o sistema converta as horas noturnas; deixe em branco para não converter.",
        "**Calcular NOT até a última batida**: quando o trabalho começa no período noturno e continua depois dele, o restante também conta como noturno.",
        "**Independente da tolerância**: usa as batidas reais mesmo quando estão dentro da tolerância.",
        "**Calcular extra noturna**: só até o fim do período noturno ou até a última batida (com limite opcional).",
      ] },
    ],
  },
  {
    id: "banco-horas", capitulo: "Cálculos", titulo: "Banco de horas",
    tela: ["calculos"], veja: ["colunas", "extras"],
    blocos: [
      "O banco de horas é habilitado por horário, em **Horários › Configuração de Horas Extras › Banco de Horas**. Lá se escolhe quais extras vão para o banco (todas, só a primeira faixa, só a última ou uma configuração por dia) e quais faltas e atrasos são debitados.",
      { l: [
        "**BCred** e **BDeb** mostram o que entrou e saiu do banco em cada dia; **BSaldo** mostra o saldo acumulado desde o **Início do banco de horas** informado no cadastro do funcionário.",
        "Dias marcados como **N Banco** no Cartão Ponto ficam fora do banco.",
        "Para acertos, use o botão direito na tela de Cálculos: **Lançar ajuste no banco de horas** ou **Zerar banco de horas neste dia**. Para zerar de vários funcionários de uma vez, use **Manutenção › Alterações em massa › Zerar saldo do banco de horas**.",
        "Em **Cálculos › Opções** você pode definir um saldo mínimo e máximo: ao passar deles, a tela avisa e o saldo aparece em vermelho.",
      ] },
      "O relatório **Relatórios › Banco de Horas** lista os saldos.",
    ],
  },
  {
    id: "arquivar", capitulo: "Cálculos", titulo: "Arquivar cálculos (fechar o período)",
    tela: ["mnu2ARQUIVAR_CALCULOS"], veja: ["calculos", "editar-batidas"],
    blocos: [
      "Depois de fechar a folha de um mês, use **Manutenção › Arquivar Cálculos** para travar os dados até uma data. Os resultados ficam guardados como estavam e os dias arquivados não podem mais ser alterados — nem à mão, nem por batidas recebidas depois (elas são rejeitadas com o motivo “Período já finalizado”).",
      "Mudanças posteriores em horários ou configurações não alteram os períodos arquivados. Se precisar corrigir algo, exclua o arquivamento na lista de **Períodos Arquivados**.",
    ],
  },

  // ---------------------------------------------------------------- Receber batidas
  {
    id: "receber-rep", capitulo: "Receber batidas", titulo: "Receber batidas do relógio",
    tela: ["mnu3ENVIAR_RECEBER"], veja: ["alocar", "rejeitadas", "receber-afd"],
    blocos: [
      "Em **Movimentações › Comunicação › Enviar e Receber** o sistema conversa com o relógio de ponto (REP) pela rede. O relógio precisa estar cadastrado em **Manutenção › Equipamentos › Cadastro**, com endereço IP e porta.",
      { t: "Receber" },
      { l: [
        "Escolha o **Equipamento** e clique em **Receber**. O quadro **Status** mostra cada etapa.",
        "Só as marcações novas são trazidas; marcações que já tinham sido importadas são ignoradas, então receber duas vezes não duplica nada.",
        "Ao final aparece o resumo. Se houve batidas rejeitadas, o aviso informa o arquivo onde foram registradas.",
      ] },
      { t: "Enviar" },
      { l: [
        "**Enviar funcionários**: abre a lista dos funcionários a enviar, já marcada conforme a situação de cada um — **I** (incluir), **A** (alterar) ou **E** (excluir do relógio, para demitidos). **Adicionar** acrescenta todos os ativos. Funcionários sem Nº Identificador ou com PIS inválido não são enviados e aparecem num aviso.",
        "**Enviar data e hora**: acerta o relógio com a hora deste computador.",
      ] },
      "O papel do relógio pode ser consultado em **Manutenção › Equipamentos › Status da Bobina**.",
    ],
  },
  {
    id: "receber-afd", capitulo: "Receber batidas", titulo: "Receber de arquivo AFD",
    tela: ["mnu2REC_ARQUIVO_AFD"], veja: ["alocar", "rejeitadas", "receber-texto"],
    blocos: [
      "O **AFD** é o arquivo de marcações que todo relógio certificado gera (pela porta USB ou pelo próprio fiscal). Use **Movimentações › Receber de Arquivo AFD** quando não for possível receber pela rede.",
      { l: [
        "Digite o caminho completo do arquivo. Para importar vários de uma vez, separe-os com ponto e vírgula (;).",
        "**Associar ao REP**: escolha o relógio de onde o arquivo veio. Isso permite reconhecer marcações já importadas e evitar duplicidade.",
        "**Não renomear o arquivo após importação**: por padrão o arquivo é renomeado depois de lido, para não ser importado de novo por engano.",
        "Clique em **Importar**. O resumo mostra quantos registros foram lidos, importados, já existentes e rejeitados.",
      ] },
      "Arquivos no formato da Portaria 1510 e da Portaria 671 são aceitos. Os funcionários são reconhecidos pelo PIS ou pelo CPF.",
    ],
  },
  {
    id: "receber-texto", capitulo: "Receber batidas", titulo: "Receber de arquivo texto",
    tela: ["receber-arquivo"], veja: ["receber-afd", "rejeitadas"],
    blocos: [
      "Para equipamentos que geram outros formatos de texto, use **Movimentações › Comunicação › Receber de Arquivo**.",
      { l: [
        "Antes da primeira importação, clique em **Configurar** e informe, para cada informação (identificação do funcionário, data, hora, equipamento...), a posição em que ela começa na linha (**Início**) e quantos caracteres ocupa (**Tamanho**).",
        "Escolha qual número do cadastro identifica o funcionário no arquivo: Nº Identificador, Nº Folha ou Nº PIS. Indique também o formato da data (dia/mês/ano, mês/dia/ano ou ano/mês/dia).",
        "Depois, informe o arquivo e clique em **Importar**.",
      ] },
    ],
  },
  {
    id: "alocar", capitulo: "Receber batidas", titulo: "A opção “Alocar batidas”",
    veja: ["receber-rep", "editar-batidas"],
    blocos: [
      "Normalmente cada batida recebida ocupa a próxima posição livre do dia (Ent. 1, Saí. 1, Ent. 2...).",
      "Com **Alocar batidas** marcado, cada batida vai para a posição cujo horário previsto está mais próximo dela. Se essa posição já tiver outra batida do relógio, a anterior é substituída e fica registrada como rejeitada com a observação “Substituida por ... - Alocar batidas”.",
      { nota: "Use com cuidado: essa opção pode substituir marcações existentes no dia. Batidas mal posicionadas também podem ser movidas à mão no Cartão Ponto." },
    ],
  },
  {
    id: "rejeitadas", capitulo: "Receber batidas", titulo: "Batidas rejeitadas",
    tela: ["mnu2REJ"], veja: ["funcionarios", "arquivar", "alocar"],
    blocos: [
      "Uma marcação recebida pode não ser aceita. Ela nunca é perdida: fica guardada no banco e é registrada num arquivo diário na pasta **Rej-Seg**, dentro da pasta de dados do sistema. Consulte e imprima em **Relatórios › Batidas Rejeitadas**.",
      { tab: [
        ["Motivo", "O que significa e o que fazer"],
        ["Número não encontrado", "Nenhum funcionário tem aquele PIS/CPF. Confira o cadastro (ou cadastre o funcionário) e importe o arquivo de novo."],
        ["Período já finalizado", "O dia pertence a um período de cálculos arquivado."],
        ["Batida duplicada", "Já existe uma batida com a mesma hora naquele dia (por exemplo, o funcionário bateu duas vezes seguidas)."],
        ["Jornada já concluída", "Todas as posições do dia já estão ocupadas (6, ou 10 com o ponto de 10 batidas). Confira o dia no Cartão Ponto."],
        ["Substituida por ... - Alocar batidas", "Com Alocar batidas, outra marcação ocupou a posição desta."],
      ] },
      "Depois de corrigir o cadastro, basta importar de novo: as marcações que já tinham sido aceitas não são duplicadas.",
    ],
  },

  // ---------------------------------------------------------------- Exportação e arquivos
  {
    id: "exportar-folha", capitulo: "Exportação e arquivos", titulo: "Exportar para a folha de pagamento",
    tela: ["calculos"], veja: ["eventos", "colunas"],
    blocos: [
      "A exportação gera um arquivo texto com os totais de cada funcionário no período, no formato que o seu sistema de folha de pagamento lê.",
      { t: "Preparação (uma vez)" },
      { l: [
        "Em **Manutenção › Exportação de dados › Layouts de Exportação de cálculos**, escolha ou monte o layout do arquivo exigido pela folha (posição e tamanho de cada campo: matrícula, código do evento, quantidade de horas...).",
        "Anote, com o responsável pela folha, o **código do evento** de cada verba (horas extras 50%, faltas, DSR, adicional noturno...).",
      ] },
      { t: "Gerar o arquivo" },
      { l: [
        "Na tela de **Cálculos**, informe o período e use **Exportar**.",
        "Passe para **Selecionadas** as colunas que devem ir para a folha e informe o **Código do Evento** de cada uma. A seleção fica gravada para os próximos meses.",
        "Escolha o **Layout**, marque **Incluir eventos** se quiser levar também os lançamentos de eventos, informe o **Nome do arquivo** e clique em **Gerar**.",
      ] },
      "Dica: arquive os cálculos do mês (Manutenção › Arquivar Cálculos) depois de exportar, para que os números enviados à folha não mudem mais.",
    ],
  },
  {
    id: "eventos", capitulo: "Exportação e arquivos", titulo: "Eventos e lançamentos de eventos",
    tela: ["mnu2LANC_EVE"], veja: ["exportar-folha"],
    blocos: [
      "**Eventos** são verbas que não vêm do relógio, como vales, adiantamentos e descontos. Cadastre-os em **Cadastros › Eventos** e lance os valores de cada funcionário em **Movimentações › Lançamento de Eventos** (data, quantidade e valor unitário).",
      "A tela mostra os lançamentos do período e o total por evento. **Copiar evento** repete as linhas selecionadas várias vezes, a cada tantos dias ou no mesmo dia dos meses seguintes (útil para parcelas). Na exportação para a folha, marque **Incluir eventos** para que eles entrem no arquivo.",
    ],
  },
  {
    id: "outros-arquivos", capitulo: "Exportação e arquivos", titulo: "Outros arquivos: batidas, funcionários e fiscais",
    tela: ["mnu2AR_FISCAIS"], veja: ["exportar-folha", "receber-afd"],
    blocos: [
      { l: [
        "**Manutenção › Exportação de dados › Exportar Batidas**: gera um texto com as marcações do período, num layout que você define.",
        "**Manutenção › Exportação de dados › Exportar funcionários** e **Manutenção › Importação de Funcionários**: trocam o cadastro de funcionários com outros sistemas por arquivo texto posicional.",
        "**Relatórios › Geração de Arquivos Fiscais**: gera o **AFDT** (marcações tratadas, com as inclusões e alterações manuais) e o **ACJEF** (jornadas e totais) previstos na Portaria 1510, quando a fiscalização pedir. Informe o período, a empresa, o tipo de arquivo e o caminho completo do arquivo de destino.",
      ] },
    ],
  },

  // ---------------------------------------------------------------- Relatórios
  {
    id: "rel-cartao", capitulo: "Relatórios", titulo: "Imprimir o Cartão Ponto",
    tela: ["rel-cartao-ponto"], veja: ["relatorios"],
    blocos: [
      "Em **Relatórios › Cartão Ponto** escolha o período, a empresa, o departamento e marque os funcionários. Em **Tipo de relatório**:",
      { l: [
        "**Cartão Ponto**: uma folha por funcionário com as batidas e as colunas de cálculo escolhidas na lista de campos.",
        "**Extrato de totais**: só os totais do período, um funcionário por linha (pode ser agrupado por departamento).",
        "**Espelho de Ponto (Portaria 1510)**: o modelo com as marcações originais e as tratadas, exigido pela legislação.",
      ] },
      "Opções como **Termos do MTB**, **Miniatura do horário**, **Modo paisagem** e **Totais no rodapé** ficam gravadas para a próxima vez. O texto do rodapé é configurado em **Manutenção › Rodapé do Cartão Ponto**, e as observações do dia lançadas no Cartão Ponto também saem impressas.",
    ],
  },
  {
    id: "relatorios", capitulo: "Relatórios", titulo: "Visualizar e imprimir relatórios",
    veja: ["rel-cartao", "rejeitadas"],
    blocos: [
      "Todos os relatórios seguem o mesmo caminho: preencha os filtros no diálogo, clique em **OK** e o relatório abre numa janela de visualização, com botões para ir à primeira, anterior, próxima e última página. **Imprimir** envia para a impressora do Windows — ou para “Microsoft Print to PDF”, se quiser um arquivo PDF.",
      { t: "Relatórios disponíveis" },
      { l: [
        "Cartão Ponto, Extrato de totais e Espelho de Ponto.",
        "Funcionários: listagem completa e listas por situação, departamento, função e centro de custo; etiquetas; números provisórios.",
        "Horários: listagem, quadro e distribuição de horários, escalas cíclicas, históricos de horário e de centro de custo.",
        "Ocorrências, Absenteísmo, Inconsistências, Afastamentos e Banco de Horas.",
        "Batidas Rejeitadas e Geração de Arquivos Fiscais.",
      ] },
    ],
  },

  // ---------------------------------------------------------------- Banco de dados e manutenção
  {
    id: "backup", capitulo: "Banco de dados e manutenção", titulo: "Cópia de segurança",
    tela: ["mnu3BACKUP"], veja: ["restaurar", "compactar"],
    blocos: [
      "Todos os dados ficam num único arquivo de banco de dados neste computador. Se o disco falhar, só a cópia de segurança salva o seu trabalho — faça-a com frequência e guarde cópias fora deste computador (pen drive, outro disco, nuvem).",
      { l: [
        "Abra **Manutenção › Banco de Dados › Cópia de Segurança** e clique em **Fazer backup agora...**: abre a janela do Windows para escolher a pasta (pen drive, outro disco...). A cópia é gravada nela com a data no nome (Ponto_AAAA-MM-DD.bak). O botão **...** ao lado do Arquivo também escolhe a pasta.",
        "O **período** é opcional: preenchido, a cópia leva todos os cadastros mas só as movimentações (batidas, cálculos, eventos, logs...) daquele intervalo. Para uma cópia completa, deixe as datas em branco.",
        "**Configurar** define com que frequência o sistema pergunta, ao sair, se você quer fazer a cópia.",
      ] },
      { t: "Backup automático" },
      { l: [
        "Clique em **Agendar**, marque **Fazer backup automaticamente**, escolha a **Pasta** e o intervalo (**A cada** 1 hora até 7 dias).",
        "As cópias automáticas se chamam Ponto_auto_AAAA-MM-DD_HHMM.bak. **Manter as últimas** define quantas ficam na pasta: as mais antigas são apagadas sozinhas (só as automáticas — outros arquivos da pasta nunca são tocados).",
        "O backup automático roda enquanto o programa está aberto. Se o horário passar com o programa fechado, a cópia atrasada é feita logo depois de abrir.",
        "Se uma cópia automática falhar (pasta sem acesso, disco cheio...), o aviso aparece nesta tela e na janela de agendamento.",
      ] },
      { nota: "A cópia inclui apenas o banco de dados. Fotos e a pasta de arquivos recebidos não entram: para um backup completo, copie a pasta de dados inteira (o caminho aparece na própria tela)." },
    ],
  },
  {
    id: "restaurar", capitulo: "Banco de dados e manutenção", titulo: "Restaurar uma cópia de segurança",
    tela: ["mnu3IMPORT"], veja: ["backup", "importar-antigo"],
    blocos: [
      { l: [
        "Abra **Manutenção › Banco de Dados › Importar** e escolha **Restaurar cópia de segurança deste sistema (.bak)**.",
        "Informe o caminho do arquivo .bak e clique em **Importar**. O sistema avisa que todos os dados atuais serão substituídos.",
        "Antes de substituir, uma cópia dos dados atuais é salva automaticamente; o caminho dela aparece na mensagem.",
        "Feche o programa e abra-o novamente para concluir a restauração.",
      ] },
    ],
  },
  {
    id: "compactar", capitulo: "Banco de dados e manutenção", titulo: "Compactar o banco de dados",
    tela: ["mnu3COMPAC"], veja: ["backup"],
    blocos: [
      "Com o tempo, registros apagados deixam espaço vazio dentro do arquivo do banco. **Manutenção › Banco de Dados › Compactar** verifica o banco e libera esse espaço, mostrando o tamanho antes e depois. Feche as outras telas antes de compactar.",
    ],
  },
  {
    id: "massa", capitulo: "Banco de dados e manutenção", titulo: "Alterações em massa",
    tela: ["mnu2ABONO"], veja: ["justificativas", "banco-horas"],
    blocos: [
      "**Manutenção › Alterações em massa** aplica a mesma mudança a vários funcionários e dias de uma vez. Escolha a rotina, o período e os funcionários (pode filtrar por empresa, departamento, função e horário) e siga com **Próximo** até **Concluir**.",
      { l: [
        "**Recalcular horários**: refaz o horário previsto e as tolerâncias guardados em cada dia, a partir do horário vigente — use depois de mudar um horário ou uma escala.",
        "**Alterar dados de batidas**: marca ou desmarca Comp, Alm Liv, Neutro, Folga, N Banco e Ref., ou preenche Ajuste e Abonos.",
        "**Alterar horários**: faz os dias do período usarem outro horário.",
        "**Zerar saldo do banco de horas**, **Lançar ajustes parciais**, **Realocar batidas**, **Apagar memória de cálculo**, **Alterar configurações de extras** e **Apagar afastamentos**.",
      ] },
      { nota: "Essas rotinas mexem em muitos registros. Faça uma cópia de segurança antes." },
    ],
  },
  {
    id: "usuarios", capitulo: "Banco de dados e manutenção", titulo: "Usuários, permissões e registro de ações",
    tela: ["mnu3USU_CADASTRO"], veja: ["backup"],
    blocos: [
      { l: [
        "**Manutenção › Usuários › Cadastro**: quem pode entrar no sistema, com senha.",
        "**Restrições aos menus**: quais menus cada usuário pode usar. Para quem só deve consultar, libere as versões **Somente leitura** do Cartão Ponto, Cálculos e Ponto Diário.",
        "**Logs de Informações**: registro de quem fez o quê e quando — inclusões e alterações de batidas, cadastros, comunicações com o relógio, mudanças de configuração.",
      ] },
      // shortcut: aviso vale enquanto o shell não pede login nem aplica a tabela `menus`; remover quando aplicar.
      { nota: "Nesta versão o sistema abre sem pedir usuário e senha, e as restrições aos menus ainda não são aplicadas. Usuários, senhas e restrições ficam cadastrados, mas não use esse recurso para proteger os dados." },
    ],
  },
  {
    id: "calculadora", capitulo: "Banco de dados e manutenção", titulo: "Calculadora de horas",
    tela: ["calculadora"],
    blocos: [
      "O atalho **Calculadora** abre uma calculadora que trabalha com horas (somar 08:45 com 01:30, multiplicar 02:00 por 22 dias...) e uma calculadora de **jornadas**, que informa normais e noturnas de uma entrada e saída, com hora noturna reduzida se configurada.",
    ],
  },

  // ---------------------------------------------------------------- Configurações especiais
  {
    id: "config-especiais", capitulo: "Configurações especiais", titulo: "Configurações especiais",
    tela: ["mnu2CONFIG"], veja: ["noturno", "dsr", "rejeitadas"],
    blocos: [
      "Em **Manutenção › Configurações Especiais** ficam as opções que valem para o sistema inteiro. Toda mudança fica registrada no log.",
      { t: "Gerais" },
      { l: [
        "**Habilitar ponto de 10 batidas**: passa de 6 para 10 posições por dia (até Saí. 5).",
        "**Receber somente de arquivo texto**, **Alocar batidas para horários com Compensado**, **Histórico avançado de batidas**.",
        "**Filtros avançados em funcionários**: dois filtros extras com nomes que você escolhe.",
        "**Tornar invisível funcionários com a opção MASTER**.",
      ] },
      { t: "Adicional Noturno" },
      "Período noturno, hora reduzida e forma de calcular as extras noturnas (veja o tópico Adicional noturno).",
      { t: "Nomes" },
      "Troque os nomes das colunas **Abono 2, 3 e 4**, dos cálculos de extra/folga/feriado e de campos do cadastro de funcionários e de endereço, para usar os termos da sua empresa.",
      { t: "Cálculos" },
      { l: [
        "**Preencher FOLGA quando dia estiver em branco** e **Preencher EXTRA quando dia estiver em branco e configurado como extra**.",
        "**Gerar DSR quando o dia estiver configurado como folga em escala mensal**.",
        "**Janelamento do fechamento**: hora usada para decidir a que dia pertence uma batida feita perto da virada do dia, em horários com fechamento.",
      ] },
      { t: "Legislação" },
      { l: [
        "**CLT Brasileira + Portaria 1510**: o modo normal, com todos os controles legais.",
        "**Outra orientação**: para empresas com acordo ou regimento próprio.",
        "**Ponto para equipamentos cartográficos**: sem importação de batidas; as marcações são digitadas para o cálculo.",
      ] },
    ],
  },
  {
    id: "colunas-mix", capitulo: "Configurações especiais", titulo: "Colunas Mix, perguntas e rodapé",
    tela: ["mnu2MIX"], veja: ["colunas"],
    blocos: [
      { l: [
        "**Manutenção › Colunas Mix**: cria colunas de cálculo que somam ou subtraem outras — por exemplo, Not.Tot. = Not. + ExNot. Elas aparecem em Cálculos, nos relatórios e na exportação.",
        "**Manutenção › Perguntas Adicionais**: campos extras no cadastro de funcionários para informações próprias da empresa.",
        "**Manutenção › Rodapé do Cartão Ponto**: o texto impresso no fim de cada cartão (por exemplo, a declaração assinada pelo funcionário).",
      ] },
    ],
  },
];

const semAcento = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Texto pesquisável de um tópico (título, capítulo e blocos, sem marcação). */
export function textoDoTopico(t: Topico): string {
  const partes = [t.titulo, t.capitulo];
  for (const b of t.blocos) {
    if (typeof b === "string") partes.push(b);
    else if ("t" in b) partes.push(b.t);
    else if ("l" in b) partes.push(...b.l);
    else if ("tab" in b) partes.push(...b.tab.flat());
    else partes.push(b.nota);
  }
  return partes.join(" ").replace(/\*\*/g, "");
}

const INDICE = TOPICOS.map((t) => ({ t, titulo: semAcento(t.titulo), texto: semAcento(textoDoTopico(t)) }));

/** Tópicos que contêm todas as palavras (sem diferenciar acentos/maiúsculas); título primeiro. */
export function buscar(termo: string): Topico[] {
  const palavras = semAcento(termo).split(/\s+/).filter(Boolean);
  if (!palavras.length) return [];
  return INDICE
    .filter((x) => palavras.every((p) => x.texto.includes(p)))
    .map((x) => ({ t: x.t, peso: palavras.filter((p) => x.titulo.includes(p)).length }))
    .sort((a, b) => b.peso - a.peso)
    .map((x) => x.t);
}

/** Quebra "a **b** c" em trechos [texto, negrito?]. */
export function trechos(s: string): [string, boolean][] {
  return s.split(/\*\*/).map((p, i): [string, boolean] => [p, i % 2 === 1]).filter(([p]) => p);
}
