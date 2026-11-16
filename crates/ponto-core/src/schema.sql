-- Schema do Ponto Livre (gerado por ponto-gerar-schema; não editar à mão)
CREATE TABLE "abonos_parciais" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "funcionario_id" INTEGER,
  "data" TEXT,
  "hora_inicio" TEXT,
  "hora_fim" TEXT,
  "justificativa_id" INTEGER,
  "alterar_batida" INTEGER NOT NULL DEFAULT 0,
  "nao_alterar_ajuste" INTEGER NOT NULL DEFAULT 0,
  "tipo" INTEGER NOT NULL DEFAULT 0,
  "centro_custo_id" INTEGER
);
CREATE INDEX "abonos_parciais__FuncionarioAbono_parcial" ON "abonos_parciais" ("funcionario_id");
CREATE INDEX "abonos_parciais__Justificativasabonos_parciais" ON "abonos_parciais" ("justificativa_id");

CREATE TABLE "acessos_negados" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "funcionario_id" INTEGER,
  "data" TEXT,
  "hora" TEXT,
  "descricao" TEXT,
  "equipamento_id" INTEGER,
  "tipo" INTEGER
);

CREATE TABLE "acionamentos" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "batida" TEXT,
  "duracao" INTEGER,
  "dom" INTEGER NOT NULL DEFAULT 0,
  "seg" INTEGER NOT NULL DEFAULT 0,
  "ter" INTEGER NOT NULL DEFAULT 0,
  "qua" INTEGER NOT NULL DEFAULT 0,
  "qui" INTEGER NOT NULL DEFAULT 0,
  "sex" INTEGER NOT NULL DEFAULT 0,
  "sab" INTEGER NOT NULL DEFAULT 0,
  "fer" INTEGER NOT NULL DEFAULT 0,
  "lista" INTEGER
);
CREATE UNIQUE INDEX "acionamentos__batida" ON "acionamentos" ("batida");

CREATE TABLE "agenda_comunicacao" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "tarefa" INTEGER,
  "data" TEXT,
  "hora" TEXT,
  "enviar_data" INTEGER NOT NULL DEFAULT 0,
  "enviar_funcionarios" INTEGER NOT NULL DEFAULT 0,
  "enviar_horarios" INTEGER NOT NULL DEFAULT 0,
  "enviar_acionamentos" INTEGER NOT NULL DEFAULT 0,
  "receber_registros" INTEGER NOT NULL DEFAULT 0,
  "ultima_execucao" TEXT,
  "resultado_execucao" TEXT,
  "lido" INTEGER NOT NULL DEFAULT 0,
  "descricao" TEXT,
  "repeticao_minutos" INTEGER,
  "interromper_recebimento" INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE "agenda_comunicacao_equips" (
  "agenda_id" INTEGER,
  "equipamento_id" INTEGER,
  PRIMARY KEY ("agenda_id", "equipamento_id")
);
CREATE INDEX "agenda_comunicacao_equips__agenda_comunicacaoagenda_comunicacao_equips" ON "agenda_comunicacao_equips" ("agenda_id");
CREATE INDEX "agenda_comunicacao_equips__agenda_id" ON "agenda_comunicacao_equips" ("agenda_id");
CREATE INDEX "agenda_comunicacao_equips__equipamento_id" ON "agenda_comunicacao_equips" ("equipamento_id");
CREATE INDEX "agenda_comunicacao_equips__Equipamentosagenda_comunicacao_equips" ON "agenda_comunicacao_equips" ("equipamento_id");

CREATE TABLE "agenda_tarefas" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "tipo_tarefa" INTEGER,
  "tipo_momento" INTEGER,
  "data" TEXT,
  "hora" TEXT,
  "obs" TEXT,
  "ultima_execucao" TEXT,
  "configs" TEXT,
  "backup_remoto" INTEGER NOT NULL DEFAULT 0,
  "resultado_execucao" TEXT,
  "lido" INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX "agenda_tarefas__id" ON "agenda_tarefas" ("id");

CREATE TABLE "alterar_dados_cadastrais" (
  "funcionario_id" INTEGER,
  "data_solicitacao" TEXT,
  "endereco" TEXT,
  "bairro" TEXT,
  "cidade" TEXT,
  "uf" TEXT,
  "cep" TEXT,
  "telefone" TEXT,
  "celular" TEXT,
  "email" TEXT,
  "rg" TEXT,
  "expedicao" TEXT,
  "ssp" TEXT,
  "cpf" TEXT,
  "mae" TEXT,
  "pai" TEXT,
  "nascimento" TEXT,
  "nacionalidade" TEXT,
  "naturalidade" TEXT,
  "web_senha" TEXT,
  PRIMARY KEY ("funcionario_id")
);

CREATE TABLE "arq_calculos_colunas" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "ac_func_id" INTEGER,
  "coluna_seq" INTEGER,
  "texto" TEXT,
  "invisivel" INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX "arq_calculos_colunas__idx_ac_func_id" ON "arq_calculos_colunas" ("ac_func_id");

CREATE TABLE "arq_calculos_func" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "periodo_id" INTEGER,
  "funcionario_id" INTEGER,
  "departamento" TEXT,
  "funcao" TEXT,
  "res_calculo" INTEGER
);
CREATE INDEX "arq_calculos_func__idx_funcionario_id" ON "arq_calculos_func" ("funcionario_id");
CREATE INDEX "arq_calculos_func__idx_periodo_id" ON "arq_calculos_func" ("periodo_id");

CREATE TABLE "arq_calculos_linhas" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "ac_func_id" INTEGER,
  "data" TEXT,
  "coluna_seq" INTEGER,
  "texto" TEXT
);
CREATE INDEX "arq_calculos_linhas__idx_ac_func_id" ON "arq_calculos_linhas" ("ac_func_id");
CREATE INDEX "arq_calculos_linhas__idx_data" ON "arq_calculos_linhas" ("data");

CREATE TABLE "arq_calculos_periodos" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "data_inicio" TEXT,
  "data_fim" TEXT,
  "alt_data" TEXT,
  "alt_usuario_id" INTEGER
);
CREATE INDEX "arq_calculos_periodos__idx_data_fim" ON "arq_calculos_periodos" ("data_fim");
CREATE INDEX "arq_calculos_periodos__idx_data_inicio" ON "arq_calculos_periodos" ("data_inicio");

CREATE TABLE "batidas" (
  "id" INTEGER NOT NULL,
  "data" TEXT,
  "funcionario_id" INTEGER,
  "entrada1" TEXT,
  "saida1" TEXT,
  "entrada2" TEXT,
  "saida2" TEXT,
  "entrada3" TEXT,
  "saida3" TEXT,
  "entrada4" TEXT,
  "saida4" TEXT,
  "entrada5" TEXT,
  "saida5" TEXT,
  "ajuste" TEXT,
  "abono2" TEXT,
  "abono3" TEXT,
  "abono4" TEXT,
  "reserva_refeicao" INTEGER NOT NULL DEFAULT 0,
  "obs" TEXT,
  "mem_entrada1" TEXT,
  "mem_saida1" TEXT,
  "mem_entrada2" TEXT,
  "mem_saida2" TEXT,
  "mem_entrada3" TEXT,
  "mem_saida3" TEXT,
  "mem_entrada4" TEXT,
  "mem_saida4" TEXT,
  "mem_entrada5" TEXT,
  "mem_saida5" TEXT,
  "auto_entrada1" INTEGER NOT NULL DEFAULT 0,
  "auto_saida1" INTEGER NOT NULL DEFAULT 0,
  "auto_entrada2" INTEGER NOT NULL DEFAULT 0,
  "auto_saida2" INTEGER NOT NULL DEFAULT 0,
  "auto_entrada3" INTEGER NOT NULL DEFAULT 0,
  "auto_saida3" INTEGER NOT NULL DEFAULT 0,
  "auto_entrada4" INTEGER NOT NULL DEFAULT 0,
  "auto_saida4" INTEGER NOT NULL DEFAULT 0,
  "auto_entrada5" INTEGER NOT NULL DEFAULT 0,
  "auto_saida5" INTEGER NOT NULL DEFAULT 0,
  "compensado" INTEGER NOT NULL DEFAULT 0,
  "almoco_livre" INTEGER NOT NULL DEFAULT 0,
  "neutro" INTEGER NOT NULL DEFAULT 0,
  "nbanco" INTEGER NOT NULL DEFAULT 0,
  "t_extra" INTEGER,
  "t_falta" INTEGER,
  "bac_entrada1" TEXT,
  "bac_saida1" TEXT,
  "bac_entrada2" TEXT,
  "bac_saida2" TEXT,
  "bac_entrada3" TEXT,
  "bac_saida3" TEXT,
  "bac_entrada4" TEXT,
  "bac_saida4" TEXT,
  "bac_entrada5" TEXT,
  "bac_saida5" TEXT,
  "acrescimo" TEXT,
  "somar_t" INTEGER NOT NULL DEFAULT 0,
  "horario_num" INTEGER,
  "equip_entrada1" INTEGER,
  "equip_saida1" INTEGER,
  "equip_entrada2" INTEGER,
  "equip_saida2" INTEGER,
  "equip_entrada3" INTEGER,
  "equip_saida3" INTEGER,
  "equip_entrada4" INTEGER,
  "equip_saida4" INTEGER,
  "equip_entrada5" INTEGER,
  "equip_saida5" INTEGER,
  "extra_especial_id" INTEGER,
  "folga" INTEGER NOT NULL DEFAULT 0,
  "fdados_entrada1" INTEGER,
  "fdados_saida1" INTEGER,
  "fdados_entrada2" INTEGER,
  "fdados_saida2" INTEGER,
  "fdados_entrada3" INTEGER,
  "fdados_saida3" INTEGER,
  "fdados_entrada4" INTEGER,
  "fdados_saida4" INTEGER,
  "fdados_entrada5" INTEGER,
  "fdados_saida5" INTEGER,
  "dsr_especial" INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY ("funcionario_id", "data")
);
CREATE INDEX "batidas___id" ON "batidas" ("extra_especial_id");
CREATE INDEX "batidas__BatidaID" ON "batidas" ("id");
CREATE INDEX "batidas__Data" ON "batidas" ("data");
CREATE INDEX "batidas__Equipamentosbatidas" ON "batidas" ("equip_entrada1");
CREATE INDEX "batidas__Equipamentosbatidas1" ON "batidas" ("equip_saida1");
CREATE INDEX "batidas__Equipamentosbatidas2" ON "batidas" ("equip_saida2");
CREATE INDEX "batidas__Equipamentosbatidas3" ON "batidas" ("equip_entrada2");
CREATE INDEX "batidas__Equipamentosbatidas4" ON "batidas" ("equip_entrada3");
CREATE INDEX "batidas__Equipamentosbatidas5" ON "batidas" ("equip_saida3");
CREATE INDEX "batidas__Equipamentosbatidas6" ON "batidas" ("equip_entrada4");
CREATE INDEX "batidas__Equipamentosbatidas7" ON "batidas" ("equip_saida4");
CREATE INDEX "batidas__Equipamentosbatidas8" ON "batidas" ("equip_entrada5");
CREATE INDEX "batidas__Equipamentosbatidas9" ON "batidas" ("equip_saida5");
CREATE INDEX "batidas__extras_especiaisbatidas" ON "batidas" ("extra_especial_id");
CREATE INDEX "batidas__FuncionarioBatida" ON "batidas" ("funcionario_id");
CREATE INDEX "batidas__ix_batida_id" ON "batidas" ("id");
CREATE INDEX "batidas__ix_fdados_entrada1" ON "batidas" ("fdados_entrada1");
CREATE INDEX "batidas__ix_fdados_entrada2" ON "batidas" ("fdados_entrada2");
CREATE INDEX "batidas__ix_fdados_entrada3" ON "batidas" ("fdados_entrada3");
CREATE INDEX "batidas__ix_fdados_entrada4" ON "batidas" ("fdados_entrada4");
CREATE INDEX "batidas__ix_fdados_entrada5" ON "batidas" ("fdados_entrada5");
CREATE INDEX "batidas__ix_fdados_saida1" ON "batidas" ("fdados_saida1");
CREATE INDEX "batidas__ix_fdados_saida2" ON "batidas" ("fdados_saida2");
CREATE INDEX "batidas__ix_fdados_saida3" ON "batidas" ("fdados_saida3");
CREATE INDEX "batidas__ix_fdados_saida4" ON "batidas" ("fdados_saida4");
CREATE INDEX "batidas__ix_fdados_saida5" ON "batidas" ("fdados_saida5");
CREATE INDEX "batidas__Matricula" ON "batidas" ("funcionario_id");

CREATE TABLE "calculos" (
  "id" INTEGER NOT NULL,
  "data" TEXT,
  "funcionario_id" INTEGER,
  "btotal" INTEGER,
  "bajuste" INTEGER,
  "bajuste_obs" TEXT,
  "extras_autorizadas" INTEGER,
  "extras_ajuste" INTEGER,
  "extras_ajuste2" INTEGER,
  "extras_ajuste3" INTEGER,
  "extras_banco" INTEGER,
  PRIMARY KEY ("data", "funcionario_id")
);
CREATE INDEX "calculos__data" ON "calculos" ("data");
CREATE INDEX "calculos__funcionario_id" ON "calculos" ("funcionario_id");
CREATE INDEX "calculos__id" ON "calculos" ("id");

CREATE TABLE "calculos_dias" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "horario_num" INTEGER,
  "coluna" TEXT,
  "nome" TEXT,
  "casas" INTEGER,
  "arredondamento" INTEGER,
  "razao_minimo" INTEGER,
  "razao_tolerancia" INTEGER
);

CREATE TABLE "centro_custos" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "codigo" TEXT,
  "descricao" TEXT,
  "cod_reduzido" TEXT,
  "nivel" INTEGER
);
CREATE UNIQUE INDEX "centro_custos__UI_centro_custos_desc" ON "centro_custos" ("descricao");

CREATE TABLE "centros_custos_historicos" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "funcionario_id" INTEGER,
  "centro_custo_id" INTEGER,
  "data_inicio" TEXT,
  "data_fim" TEXT
);
CREATE INDEX "centros_custos_historicos__fk_cch_centro_custo" ON "centros_custos_historicos" ("centro_custo_id");

CREATE TABLE "cidades" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "descricao" TEXT
);
CREATE UNIQUE INDEX "cidades__descricao" ON "cidades" ("descricao");
CREATE INDEX "cidades__id" ON "cidades" ("id");

CREATE TABLE "colunas_mix" (
  "numero" INTEGER,
  "coluna" TEXT,
  "nome" TEXT,
  "tipo_formato" INTEGER NOT NULL DEFAULT 0,
  "operacao" INTEGER,
  PRIMARY KEY ("numero", "coluna")
);

CREATE TABLE "colunas_sequencia" (
  "ordem" INTEGER PRIMARY KEY AUTOINCREMENT,
  "nome" TEXT
);

CREATE TABLE "configs" (
  "nome" TEXT,
  "valor" TEXT,
  PRIMARY KEY ("nome")
);

CREATE TABLE "departamentos" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "descricao" TEXT,
  "dep_n_folha" TEXT
);
CREATE UNIQUE INDEX "departamentos__departamento" ON "departamentos" ("descricao");
CREATE INDEX "departamentos__ID" ON "departamentos" ("id");

CREATE TABLE "descansos" (
  "horario_num" INTEGER,
  "f00" TEXT,
  "f01" TEXT,
  "f02" TEXT,
  "f03" TEXT,
  "f04" TEXT,
  "f05" TEXT,
  "f06" TEXT,
  "f07" TEXT,
  "f08" TEXT,
  "f09" TEXT,
  "f10" TEXT,
  "f11" TEXT,
  "f12" TEXT,
  "f13" TEXT,
  "f14" TEXT,
  "f15" TEXT,
  "f16" TEXT,
  "f17" TEXT,
  "f18" TEXT,
  "f19" TEXT,
  "d00" TEXT,
  "d01" TEXT,
  "d02" TEXT,
  "d03" TEXT,
  "d04" TEXT,
  "d05" TEXT,
  "d06" TEXT,
  "d07" TEXT,
  "d08" TEXT,
  "d09" TEXT,
  "d10" TEXT,
  "d11" TEXT,
  "d12" TEXT,
  "d13" TEXT,
  "d14" TEXT,
  "d15" TEXT,
  "d16" TEXT,
  "d17" TEXT,
  "d18" TEXT,
  "d19" TEXT,
  "tipo" INTEGER,
  "copia_horario_num" INTEGER,
  "n_faixas" INTEGER,
  "descontar_feriados" INTEGER NOT NULL DEFAULT 0,
  "calculo_diario" INTEGER NOT NULL DEFAULT 0,
  "limite_faltas" TEXT,
  "valor_dsr" INTEGER,
  "config_feriado" INTEGER,
  "incluir_extras" INTEGER NOT NULL DEFAULT 0,
  "semana_seguinte" INTEGER NOT NULL DEFAULT 0,
  "nao_descontar_feriado_domingo" INTEGER NOT NULL DEFAULT 0,
  "nao_descontar_admissao" INTEGER NOT NULL DEFAULT 0,
  "incluir_extras_separadas" INTEGER NOT NULL DEFAULT 0,
  "incluir_extras_uteis" INTEGER,
  "dsr_especial" INTEGER NOT NULL DEFAULT 0,
  "separar_dsr_cc" INTEGER NOT NULL DEFAULT 0,
  "nao_descontar_afastamento" INTEGER NOT NULL DEFAULT 0,
  "incluir_atrasos_desconto" INTEGER NOT NULL DEFAULT 0,
  "incluir_extras_base" INTEGER,
  PRIMARY KEY ("horario_num")
);
CREATE INDEX "descansos__falta" ON "descansos" ("horario_num");

CREATE TABLE "empresas" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "nome" TEXT,
  "inscricao" TEXT,
  "cnpj" TEXT,
  "endereco" TEXT,
  "bairro" TEXT,
  "cidade" TEXT,
  "cep" TEXT,
  "estado" TEXT,
  "telefone" TEXT,
  "fax" TEXT,
  "obs" TEXT,
  "cnae" TEXT,
  "cartao_responsavel" TEXT,
  "cartao_cargo" TEXT,
  "usa_cpf" INTEGER NOT NULL DEFAULT 0,
  "config_etiqueta" TEXT,
  "n_folha" TEXT,
  "pais" TEXT,
  "responsavel_email" TEXT,
  "ajuste_rel_modweb" TEXT,
  "validade_registro" TEXT
);
CREATE UNIQUE INDEX "empresas__Empresa" ON "empresas" ("nome");

CREATE TABLE "equipamentos" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "codigo" TEXT,
  "descricao" TEXT,
  "tipo" INTEGER,
  "tipo_com" INTEGER,
  "ip" TEXT,
  "porta_com" INTEGER,
  "caminho_ip_dinamico" TEXT,
  "versao_epron" INTEGER,
  "on_line" INTEGER NOT NULL DEFAULT 0,
  "catraca" INTEGER NOT NULL DEFAULT 0,
  "controlar_giro" INTEGER NOT NULL DEFAULT 0,
  "centro_custo_id" INTEGER,
  "empresa_id" INTEGER,
  "enviar_somente_cc" INTEGER NOT NULL DEFAULT 0,
  "serial_rep" TEXT,
  "comunicar_pelo_servico_online" INTEGER NOT NULL DEFAULT 0,
  "config" TEXT,
  "salvar_afd_arquivo" TEXT,
  "salvar_afd_cabecalho" INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX "equipamentos__FK_Equipamentos_Centro_Custos" ON "equipamentos" ("centro_custo_id");
CREATE INDEX "equipamentos__ID" ON "equipamentos" ("id");
CREATE INDEX "equipamentos__idx_serial_rep" ON "equipamentos" ("serial_rep");

CREATE TABLE "equipamentos_funcoes" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "codigo" INTEGER,
  "descricao" TEXT,
  "marcar_ponto" INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE "equipamentos_horarios" (
  "equipamento_id" INTEGER,
  "horario_num" INTEGER,
  PRIMARY KEY ("equipamento_id", "horario_num")
);
CREATE INDEX "equipamentos_horarios__EquipamentosEquipsXhorarios" ON "equipamentos_horarios" ("equipamento_id");

CREATE TABLE "equipamentos_modelos" (
  "id" INTEGER,
  "marca" TEXT,
  "modelo" TEXT,
  "prg_configuracao" TEXT,
  "prg_man_digitais" TEXT,
  "prg_env_dados" TEXT,
  "prg_rec_dados" TEXT,
  "prg_nome_janela_rec_dados" TEXT,
  "buscar_diretorio_sistema" INTEGER NOT NULL DEFAULT 0,
  "rec_nome_arquivo" TEXT,
  "rec_cracha_ini" INTEGER,
  "rec_cracha_tam" INTEGER,
  "rec_data_ini" INTEGER,
  "rec_data_tam" INTEGER,
  "rec_hora_ini" INTEGER,
  "rec_hora_tam" INTEGER,
  "rec_equip_ini" INTEGER,
  "rec_equip_tam" INTEGER,
  "rec_sentido_ini" INTEGER,
  "rec_sentido_tam" INTEGER,
  "rec_sentido_palavra_sai" TEXT,
  "rec_funcao_ini" INTEGER,
  "rec_funcao_tam" INTEGER,
  "formato_data" TEXT,
  "usa_digitais" INTEGER NOT NULL DEFAULT 0,
  "prg_online" TEXT,
  "tipo_numero" INTEGER,
  "rec_nsr_ini" INTEGER,
  "rec_nsr_tam" INTEGER,
  "prg_nome_janela_env_dados" TEXT,
  "usa_senha" INTEGER NOT NULL DEFAULT 0,
  "usa_periferico_pessoa" INTEGER NOT NULL DEFAULT 0,
  "tamanho_senha" INTEGER,
  "enviar_lista_completa" INTEGER NOT NULL DEFAULT 0,
  "prg_cad_digitais" TEXT,
  "prg_bobina" TEXT,
  "prg_nome_janela_bobina" TEXT,
  "permite_filtro_lista" INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY ("id")
);

CREATE TABLE "equips_empresas" (
  "empresa_id" INTEGER,
  "equipamento_id" INTEGER
);
CREATE INDEX "equips_empresas__idx_equips_empresas" ON "equips_empresas" ("empresa_id", "equipamento_id");

CREATE TABLE "escalas" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "descricao" TEXT,
  "tamanho" INTEGER,
  "data_base" TEXT,
  "controlar_dsr" INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE "escalas_itens" (
  "escala_id" INTEGER,
  "ciclo" INTEGER,
  "horario_num" INTEGER,
  "duracao" INTEGER,
  "dsr" INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY ("escala_id", "ciclo")
);
CREATE INDEX "escalas_itens__EscalasItens_Escala" ON "escalas_itens" ("escala_id");

CREATE TABLE "estados_civis" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "descricao" TEXT
);
CREATE UNIQUE INDEX "estados_civis__descricao" ON "estados_civis" ("descricao");
CREATE INDEX "estados_civis__ID" ON "estados_civis" ("id");

CREATE TABLE "estruturas" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "codigo" TEXT,
  "descricao" TEXT,
  "cod_estrutura" TEXT,
  "pessoa_responsavel_id" INTEGER,
  "nivel" INTEGER
);
CREATE UNIQUE INDEX "estruturas__id" ON "estruturas" ("id");
CREATE INDEX "estruturas__funcionariosestruturas" ON "estruturas" ("pessoa_responsavel_id");
CREATE INDEX "estruturas__pessoa_responsavel_id" ON "estruturas" ("pessoa_responsavel_id");

CREATE TABLE "estruturas_responsaveis" (
  "estrutura_id" INTEGER,
  "responsavel_id" INTEGER,
  PRIMARY KEY ("estrutura_id", "responsavel_id")
);

CREATE TABLE "etiquetas_layouts" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "nome" TEXT,
  "orientacao" INTEGER,
  "margem_esquerda" REAL,
  "margem_superior" REAL,
  "altura" REAL,
  "largura" REAL,
  "n_horizontal" INTEGER,
  "n_vertical" INTEGER,
  "controles" TEXT
);

CREATE TABLE "eventos" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "codigo" TEXT,
  "descricao" TEXT,
  "auto_incluir" INTEGER NOT NULL DEFAULT 0,
  "padrao_dia" INTEGER,
  "padrao_unitario" REAL,
  "quant_dias_uteis" INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX "eventos__ID" ON "eventos" ("id");

CREATE TABLE "eventos_registros" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "evento_id" INTEGER,
  "funcionario_id" INTEGER,
  "data" TEXT,
  "obs" TEXT,
  "quantidade" REAL,
  "unidade" REAL,
  "total" REAL
);
CREATE INDEX "eventos_registros__EventosLanc_Eventos" ON "eventos_registros" ("evento_id");
CREATE INDEX "eventos_registros__FuncionarioLanc_Eventos" ON "eventos_registros" ("funcionario_id");

CREATE TABLE "extra_limite_autoriza" (
  "funcionario_id" INTEGER,
  "data_inicio" TEXT,
  "data_fim" TEXT,
  "horas" INTEGER,
  PRIMARY KEY ("funcionario_id", "data_inicio")
);
CREATE INDEX "extra_limite_autoriza__FuncionarioExtra_Limite_Autoriza" ON "extra_limite_autoriza" ("funcionario_id");

CREATE TABLE "extras_especiais" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "n_faixa" INTEGER,
  "v0" REAL,
  "v1" REAL,
  "v2" REAL,
  "v3" REAL,
  "v4" REAL,
  "v5" REAL,
  "v6" REAL,
  "v7" REAL,
  "v8" REAL,
  "v9" REAL,
  "per0" REAL,
  "per1" REAL,
  "per2" REAL,
  "per3" REAL,
  "per4" REAL,
  "per5" REAL,
  "per6" REAL,
  "per7" REAL,
  "per8" REAL,
  "per9" REAL,
  "descricao" TEXT
);
CREATE INDEX "extras_especiais__id" ON "extras_especiais" ("id");

CREATE TABLE "faixas" (
  "horario_num" INTEGER,
  "dia_semana" INTEGER,
  "controle" INTEGER,
  "n_faixa" INTEGER,
  "v0" REAL,
  "v1" REAL,
  "v2" REAL,
  "v3" REAL,
  "v4" REAL,
  "v5" REAL,
  "v6" REAL,
  "v7" REAL,
  "v8" REAL,
  "v9" REAL,
  "per0" REAL,
  "per1" REAL,
  "per2" REAL,
  "per3" REAL,
  "per4" REAL,
  "per5" REAL,
  "per6" REAL,
  "per7" REAL,
  "per8" REAL,
  "per9" REAL,
  "limite_extras" INTEGER,
  "limite_tipo" INTEGER,
  "dia_especial" INTEGER,
  "ignorar_faixa_banco_horas" INTEGER NOT NULL DEFAULT 0,
  "ignorar_mult" INTEGER NOT NULL DEFAULT 0,
  "bco0" INTEGER,
  "bco1" INTEGER,
  "bco2" INTEGER,
  "bco3" INTEGER,
  "bco4" INTEGER,
  "bco5" INTEGER,
  "bco6" INTEGER,
  "bco7" INTEGER,
  "bco8" INTEGER,
  "bco9" INTEGER,
  PRIMARY KEY ("horario_num", "dia_semana")
);

CREATE TABLE "feriados" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "data" TEXT,
  "descricao" TEXT
);
CREATE UNIQUE INDEX "feriados__data" ON "feriados" ("data");

CREATE TABLE "feriados_cidades" (
  "feriado_id" INTEGER,
  "cidade_id" INTEGER,
  PRIMARY KEY ("feriado_id", "cidade_id")
);
CREATE INDEX "feriados_cidades__cidade_id" ON "feriados_cidades" ("cidade_id");
CREATE INDEX "feriados_cidades__cidadesferiados_cidades" ON "feriados_cidades" ("cidade_id");
CREATE INDEX "feriados_cidades__feriado_id" ON "feriados_cidades" ("feriado_id");
CREATE INDEX "feriados_cidades__feriadosferiados_cidades" ON "feriados_cidades" ("feriado_id");

CREATE TABLE "feriados_departamentos" (
  "feriado_id" INTEGER,
  "departamento_id" INTEGER
);
CREATE INDEX "feriados_departamentos__idx_feriados_departamentos" ON "feriados_departamentos" ("feriado_id", "departamento_id");

CREATE TABLE "feriados_empresas" (
  "feriado_id" INTEGER,
  "empresa_id" INTEGER,
  PRIMARY KEY ("empresa_id", "feriado_id")
);
CREATE INDEX "feriados_empresas__Empresaferiadoxempresa" ON "feriados_empresas" ("empresa_id");
CREATE INDEX "feriados_empresas__Feriadoferiadoxempresa" ON "feriados_empresas" ("feriado_id");

CREATE TABLE "filtro1" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "descricao" TEXT,
  "codigo" TEXT
);
CREATE INDEX "filtro1__id" ON "filtro1" ("id");

CREATE TABLE "filtro2" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "descricao" TEXT,
  "codigo" TEXT
);
CREATE INDEX "filtro2__id" ON "filtro2" ("id");

CREATE TABLE "fonte_dados" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "nsr" TEXT,
  "data" TEXT,
  "hora" TEXT,
  "equipamento_id" INTEGER,
  "funcionario_id" INTEGER,
  "funcionario_pis" TEXT,
  "tipo_registro" INTEGER,
  "motivo" TEXT,
  "data_inclusao" TEXT
);
CREATE INDEX "fonte_dados__data" ON "fonte_dados" ("data");
CREATE INDEX "fonte_dados__FK_fonte_dados_equipamentos" ON "fonte_dados" ("equipamento_id");
CREATE INDEX "fonte_dados__IX_fd_data_funcionario" ON "fonte_dados" ("data", "funcionario_id");

CREATE TABLE "funcionarios" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "n_folha" TEXT,
  "nome" TEXT,
  "n_identificador" TEXT,
  "carteira" TEXT,
  "empresa_id" INTEGER,
  "horario_num" INTEGER,
  "estado" INTEGER,
  "funcao_id" INTEGER,
  "departamento_id" INTEGER,
  "admissao" TEXT,
  "demissao" TEXT,
  "nao_digital" INTEGER NOT NULL DEFAULT 0,
  "afast_data_ini" TEXT,
  "afast_data_fim" TEXT,
  "afast_motivo" TEXT,
  "afast_justificativa_id" INTEGER,
  "invisivel" INTEGER NOT NULL DEFAULT 0,
  "escala_id" INTEGER,
  "escala_mensal" INTEGER NOT NULL DEFAULT 0,
  "t_horario" TEXT,
  "senha_equipamento" INTEGER,
  "filtro1_id" INTEGER,
  "filtro2_id" INTEGER,
  "obs" TEXT,
  "xcampo1" TEXT,
  "alt2_horario_num" INTEGER,
  "alt3_horario_num" INTEGER,
  "alt4_horario_num" INTEGER,
  "endereco" TEXT,
  "bairro" TEXT,
  "cidade" TEXT,
  "uf" TEXT,
  "cep" TEXT,
  "telefone" TEXT,
  "celular" TEXT,
  "email" TEXT,
  "rg" TEXT,
  "expedicao" TEXT,
  "ssp" TEXT,
  "cpf" TEXT,
  "mae" TEXT,
  "pai" TEXT,
  "nascimento" TEXT,
  "sexo_masculino" INTEGER NOT NULL DEFAULT 0,
  "estado_civil_id" INTEGER,
  "nacionalidade" TEXT,
  "naturalidade" TEXT,
  "web_senha" TEXT,
  "web_nao_altera" INTEGER NOT NULL DEFAULT 0,
  "web_bloqueado" INTEGER NOT NULL DEFAULT 0,
  "alt_usuario_id" INTEGER,
  "alt_data" TEXT,
  "master" INTEGER NOT NULL DEFAULT 0,
  "n_provisorio" TEXT,
  "provisorio_data_ini" TEXT,
  "provisorio_data_fim" TEXT,
  "cidade_empresa_id" INTEGER,
  "estrutura_id" INTEGER,
  "assinatura_eletronica" TEXT,
  "integracao_id" INTEGER,
  "bh_inicio" TEXT,
  "centro_custos" TEXT,
  "nivel_id" INTEGER,
  "web_auto_aceitar" INTEGER NOT NULL DEFAULT 0,
  "n_pis" TEXT,
  "web_solicitacoes" INTEGER NOT NULL DEFAULT 0,
  "data_alteracao_portaria" TEXT,
  "web_data_fechamento" TEXT,
  "especial_insight_sinha" INTEGER,
  "motivo_demissao_id" INTEGER,
  "web_somente_visto" INTEGER NOT NULL DEFAULT 0,
  "web_nao_incluir_manual" INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX "funcionarios__cracha" ON "funcionarios" ("n_identificador");
CREATE UNIQUE INDEX "funcionarios__matricula" ON "funcionarios" ("n_folha");
CREATE INDEX "funcionarios__cidade_empresa_id" ON "funcionarios" ("cidade_empresa_id");
CREATE INDEX "funcionarios__cidadesfuncionarios" ON "funcionarios" ("cidade_empresa_id");
CREATE INDEX "funcionarios__DepartamentoFuncionario" ON "funcionarios" ("departamento_id");
CREATE INDEX "funcionarios__Empresa" ON "funcionarios" ("empresa_id");
CREATE INDEX "funcionarios__EmpresaFuncionario" ON "funcionarios" ("empresa_id");
CREATE INDEX "funcionarios__Escalasfuncionarios" ON "funcionarios" ("escala_id");
CREATE INDEX "funcionarios__estados_civisfuncionarios" ON "funcionarios" ("estado_civil_id");
CREATE INDEX "funcionarios__estrutura_id" ON "funcionarios" ("estrutura_id");
CREATE INDEX "funcionarios__estruturasfuncionarios" ON "funcionarios" ("estrutura_id");
CREATE INDEX "funcionarios__filtro1funcionarios" ON "funcionarios" ("filtro1_id");
CREATE INDEX "funcionarios__filtro2funcionarios" ON "funcionarios" ("filtro2_id");
CREATE INDEX "funcionarios__FK_Funcionarios_niveis" ON "funcionarios" ("nivel_id");
CREATE INDEX "funcionarios__FuncaoFuncionario" ON "funcionarios" ("funcao_id");
CREATE INDEX "funcionarios__IDX_n_pis" ON "funcionarios" ("n_pis");
CREATE INDEX "funcionarios__Invisivel" ON "funcionarios" ("invisivel");
CREATE INDEX "funcionarios__Justificativasfuncionarios" ON "funcionarios" ("afast_justificativa_id");
CREATE INDEX "funcionarios__UsuariosFuncionario" ON "funcionarios" ("alt_usuario_id");

CREATE TABLE "funcionarios_digitais" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "funcionario_id" INTEGER,
  "template_codigo" TEXT,
  "template" TEXT,
  "dedo" INTEGER,
  "master" INTEGER NOT NULL DEFAULT 0,
  "template_qualidade" INTEGER,
  "tipo_biometria" INTEGER,
  "inclusao_data" TEXT,
  "inclusao_usu_id" INTEGER,
  "alteracao_data" TEXT,
  "alteracao_usu_id" INTEGER,
  "template_memo" TEXT
);
CREATE INDEX "funcionarios_digitais__funcionario_id" ON "funcionarios_digitais" ("funcionario_id");
CREATE INDEX "funcionarios_digitais__funcionariosfuncionarios_digitais" ON "funcionarios_digitais" ("funcionario_id");
CREATE INDEX "funcionarios_digitais__id" ON "funcionarios_digitais" ("id");

CREATE TABLE "funcionarios_perifericos" (
  "funcionario_id" INTEGER,
  "teclado" INTEGER,
  "barras" INTEGER,
  "proximidade" INTEGER,
  PRIMARY KEY ("funcionario_id")
);

CREATE TABLE "funcionarios_respostas" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "funcionario_id" INTEGER,
  "pergunta_id" INTEGER,
  "resposta" TEXT
);
CREATE INDEX "funcionarios_respostas__funcionario_questaofuncionario_resposta" ON "funcionarios_respostas" ("pergunta_id");
CREATE INDEX "funcionarios_respostas__Funcionariofuncionario_resposta" ON "funcionarios_respostas" ("funcionario_id");

CREATE TABLE "funcoes" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "descricao" TEXT
);
CREATE UNIQUE INDEX "funcoes__Funcao" ON "funcoes" ("descricao");

CREATE TABLE "horarios" (
  "numero" INTEGER,
  "dia_semana" INTEGER,
  "nome" TEXT,
  "fechamento" INTEGER,
  "minimo_extras" INTEGER,
  "somar_adiantado" INTEGER NOT NULL DEFAULT 0,
  "descontar_atrasado" INTEGER NOT NULL DEFAULT 0,
  "considerar_feriados" INTEGER NOT NULL DEFAULT 0,
  "entrada1" TEXT,
  "saida1" TEXT,
  "entrada2" TEXT,
  "saida2" TEXT,
  "entrada3" TEXT,
  "saida3" TEXT,
  "entrada4" TEXT,
  "saida4" TEXT,
  "entrada5" TEXT,
  "saida5" TEXT,
  "tipo_entrada1" INTEGER,
  "tipo_saida1" INTEGER,
  "tipo_entrada2" INTEGER,
  "tipo_saida2" INTEGER,
  "tipo_entrada3" INTEGER,
  "tipo_saida3" INTEGER,
  "tipo_entrada4" INTEGER,
  "tipo_saida4" INTEGER,
  "tipo_entrada5" INTEGER,
  "tipo_saida5" INTEGER,
  "Acrescimo" TEXT,
  "t_extra" TEXT,
  "t_falta" TEXT,
  "extra" INTEGER NOT NULL DEFAULT 0,
  "almoco_livre" INTEGER NOT NULL DEFAULT 0,
  "compensado" INTEGER NOT NULL DEFAULT 0,
  "somar_t" INTEGER NOT NULL DEFAULT 0,
  "neutro" INTEGER NOT NULL DEFAULT 0,
  "grupo_extras" INTEGER,
  "bh_valor" INTEGER,
  "bh_percentual" INTEGER NOT NULL DEFAULT 0,
  "repetir_extras" INTEGER NOT NULL DEFAULT 0,
  "carga_diaria" INTEGER NOT NULL DEFAULT 0,
  "carga_mensal" INTEGER NOT NULL DEFAULT 0,
  "carga_mensal_dsr" INTEGER NOT NULL DEFAULT 0,
  "carga_semanal" INTEGER NOT NULL DEFAULT 0,
  "carga" INTEGER,
  "tolerancia_especifica" INTEGER NOT NULL DEFAULT 0,
  "nao_enviar" INTEGER NOT NULL DEFAULT 0,
  "avisar_almoco_curto" INTEGER NOT NULL DEFAULT 0,
  "fixar_automatico" INTEGER NOT NULL DEFAULT 0,
  "substituir_tol" INTEGER NOT NULL DEFAULT 0,
  "alocar_sentido" INTEGER NOT NULL DEFAULT 0,
  "descontar_t_extra" INTEGER NOT NULL DEFAULT 0,
  "calcular_tol_esp" INTEGER NOT NULL DEFAULT 0,
  "sem_hora_noturna" INTEGER NOT NULL DEFAULT 0,
  "mensalista" INTEGER NOT NULL DEFAULT 0,
  "falta_inteira" INTEGER NOT NULL DEFAULT 0,
  "nao_desc_faltas" INTEGER NOT NULL DEFAULT 0,
  "preencher_faltas" INTEGER NOT NULL DEFAULT 0,
  "separar_banco_horas" INTEGER NOT NULL DEFAULT 0,
  "variar_automatico" INTEGER,
  "variar_automatico_min" INTEGER,
  "bloquear_almoco_longo" INTEGER NOT NULL DEFAULT 0,
  "sequencia_batidas" INTEGER NOT NULL DEFAULT 0,
  "tolerancia_almoco" INTEGER,
  "ex_superior_limite" INTEGER NOT NULL DEFAULT 0,
  "minimo_faltas" INTEGER,
  "separar_normais_not" INTEGER NOT NULL DEFAULT 0,
  "t_carga_superior" REAL,
  "not_somar_intervalo" INTEGER NOT NULL DEFAULT 0,
  "cor" INTEGER,
  "ESP_puxar_domingo" INTEGER NOT NULL DEFAULT 0,
  "ESP_dia_puxar" INTEGER,
  "ESP_comres" INTEGER,
  "ESP_semres" INTEGER,
  "ad_noturno_ini" INTEGER,
  "ad_noturno_fim" INTEGER,
  "not_sem_comp" INTEGER NOT NULL DEFAULT 0,
  "folga" INTEGER NOT NULL DEFAULT 0,
  "alt_usuario_id" INTEGER,
  "alt_data" TEXT,
  "grupo_almoco_livre" INTEGER,
  "initinere" INTEGER NOT NULL DEFAULT 0,
  "somar_initinere" INTEGER NOT NULL DEFAULT 0,
  "intermediarias" INTEGER NOT NULL DEFAULT 0,
  "intermediarias_nfalta" INTEGER NOT NULL DEFAULT 0,
  "normais_reduzido" INTEGER NOT NULL DEFAULT 0,
  "descontar_t_falta" INTEGER NOT NULL DEFAULT 0,
  "comp_ignorar_semana" INTEGER NOT NULL DEFAULT 0,
  "folgas_automaticas" INTEGER,
  "itinere_ininterrupta" INTEGER NOT NULL DEFAULT 0,
  "copiar_de" INTEGER,
  "alocar_horario_24" INTEGER NOT NULL DEFAULT 0,
  "ft_superior_limite" INTEGER NOT NULL DEFAULT 0,
  "fixar_tol_extras_faltas" INTEGER NOT NULL DEFAULT 0,
  "desconsiderar_neutro" INTEGER NOT NULL DEFAULT 0,
  "separa_not_dom_fer" INTEGER NOT NULL DEFAULT 0,
  "horas_espera_percentual" REAL,
  "completar_batidas" INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY ("numero", "dia_semana")
);
CREATE INDEX "horarios__Numero" ON "horarios" ("numero");
CREATE INDEX "horarios__UsuariosHorario" ON "horarios" ("alt_usuario_id");

CREATE TABLE "horarios_historicos" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "funcionario_id" INTEGER,
  "horario_numero" INTEGER,
  "data_inicio" TEXT,
  "data_fim" TEXT
);

CREATE TABLE "horarios_initinere" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "horario_num" INTEGER,
  "ordem" INTEGER,
  "normais" INTEGER,
  "initinere" INTEGER
);
CREATE INDEX "horarios_initinere__ix_horario_num" ON "horarios_initinere" ("horario_num");

CREATE TABLE "horarios_liberacoes" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "hora_ini" TEXT,
  "hora_fim" TEXT,
  "dom" INTEGER NOT NULL DEFAULT 0,
  "seg" INTEGER NOT NULL DEFAULT 0,
  "ter" INTEGER NOT NULL DEFAULT 0,
  "qua" INTEGER NOT NULL DEFAULT 0,
  "qui" INTEGER NOT NULL DEFAULT 0,
  "sex" INTEGER NOT NULL DEFAULT 0,
  "sab" INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX "horarios_liberacoes__id" ON "horarios_liberacoes" ("id");

CREATE TABLE "horarios_sobre_aviso" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "horario_num" INTEGER,
  "dia_semana" INTEGER,
  "inicio" TEXT,
  "fim" TEXT
);
CREATE INDEX "horarios_sobre_aviso__idx_horario_num" ON "horarios_sobre_aviso" ("horario_num");

CREATE TABLE "horas_espera" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "funcionario_id" INTEGER,
  "data" TEXT,
  "inicio" TEXT,
  "fim" TEXT
);
CREATE INDEX "horas_espera__idx_data" ON "horas_espera" ("data");
CREATE INDEX "horas_espera__idx_funcionario_id" ON "horas_espera" ("funcionario_id");

CREATE TABLE "integracao_batidas" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "data" TEXT,
  "hora" TEXT,
  "equipamento_id" INTEGER,
  "saida" INTEGER NOT NULL DEFAULT 0,
  "funcao_codigo" TEXT,
  "integracao_id" INTEGER,
  "n_folha" TEXT,
  "n_identificador" TEXT
);

CREATE TABLE "integracao_config" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "sistema" INTEGER,
  "banco_tipo" INTEGER,
  "banco_servidor" TEXT,
  "banco_nome" TEXT,
  "banco_usuario" TEXT,
  "banco_senha" TEXT,
  "ativar" INTEGER NOT NULL DEFAULT 0,
  "windows_autent" INTEGER NOT NULL DEFAULT 0,
  "prov_microsoft" INTEGER NOT NULL DEFAULT 0,
  "campos_ignorados" TEXT
);

CREATE TABLE "integracao_externa" (
  "n_folha" TEXT,
  "nome" TEXT,
  "n_identificador" TEXT,
  "carteira" TEXT,
  "empresa_cnpj" TEXT,
  "estado" INTEGER,
  "funcao" TEXT,
  "departamento" TEXT,
  "admissao" TEXT,
  "demissao" TEXT,
  "obs" TEXT,
  "n_pis" TEXT,
  "endereco" TEXT,
  "bairro" TEXT,
  "cidade" TEXT,
  "uf" TEXT,
  "cep" TEXT,
  "rg" TEXT,
  "cpf" TEXT,
  "expedicao" TEXT,
  "ssp" TEXT,
  "nascimento" TEXT,
  "pai" TEXT,
  "mae" TEXT,
  "telefone" TEXT,
  "celular" TEXT,
  "email" TEXT,
  "naturalidade" TEXT,
  "nacionalidade" TEXT,
  "filtro1" TEXT,
  "filtro2" TEXT,
  "horario" TEXT,
  "nivel_acesso" TEXT,
  "assinatura_eletronica" TEXT,
  "n_provisorio" TEXT,
  "n_provisorio_ini" TEXT,
  "n_provisorio_fim" TEXT,
  "sexo_masculino" INTEGER NOT NULL DEFAULT 0,
  "excluir_funcionario" INTEGER NOT NULL DEFAULT 0,
  "leitura_status" INTEGER NOT NULL DEFAULT 0,
  "leitura_data" TEXT,
  "leitura_resposta" TEXT,
  "master" INTEGER NOT NULL DEFAULT 0,
  "nao_digital" INTEGER NOT NULL DEFAULT 0,
  "estado_civil" TEXT,
  "invisivel" INTEGER NOT NULL DEFAULT 0,
  "motivo_demissao" TEXT,
  "afast_data_ini" TEXT,
  "afast_data_fim" TEXT,
  "afast_justificativa" TEXT,
  "data_inclusao" TEXT
);

CREATE TABLE "integracao_horarios" (
  "numero" INTEGER,
  "descricao" TEXT,
  "dia_semana" INTEGER,
  "entrada1" TEXT,
  "saida1" TEXT,
  "entrada2" TEXT,
  "saida2" TEXT,
  "entrada3" TEXT,
  "saida3" TEXT,
  "entrada4" TEXT,
  "saida4" TEXT,
  "entrada5" TEXT,
  "saida5" TEXT,
  "fechamento" INTEGER,
  "tolerancia_extra" TEXT,
  "tolerancia_falta" TEXT,
  "excluir_horario" INTEGER NOT NULL DEFAULT 0,
  "leitura_status" INTEGER NOT NULL DEFAULT 0,
  "dia_folga" INTEGER NOT NULL DEFAULT 0,
  "dia_extra" INTEGER NOT NULL DEFAULT 0,
  "leitura_data" TEXT,
  "leitura_resposta" TEXT,
  PRIMARY KEY ("numero", "dia_semana")
);

CREATE TABLE "justificativas" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "nome" TEXT,
  "ajuste" INTEGER NOT NULL DEFAULT 0,
  "abono2" INTEGER NOT NULL DEFAULT 0,
  "abono3" INTEGER NOT NULL DEFAULT 0,
  "abono4" INTEGER NOT NULL DEFAULT 0,
  "evento_id" INTEGER,
  "lancar_falta" INTEGER NOT NULL DEFAULT 0,
  "descontar_dsr" INTEGER NOT NULL DEFAULT 0,
  "nao_abonar_not" INTEGER NOT NULL DEFAULT 0,
  "nao_dsr" INTEGER NOT NULL DEFAULT 0,
  "valor_dia" TEXT,
  "descontar_banco_horas" INTEGER NOT NULL DEFAULT 0,
  "desc_provisao" INTEGER NOT NULL DEFAULT 0,
  "BloquearModWeb" INTEGER NOT NULL DEFAULT 0,
  "descricao" TEXT,
  "marcar_neutro" INTEGER NOT NULL DEFAULT 0,
  "valor_dsr" INTEGER,
  "comportamento_t" INTEGER
);
CREATE INDEX "justificativas__EventosJustificativas" ON "justificativas" ("evento_id");
CREATE INDEX "justificativas__id" ON "justificativas" ("id");

CREATE TABLE "justificativas_lancadas" (
  "id" INTEGER NOT NULL,
  "funcionario_id" INTEGER,
  "data_inicio" TEXT,
  "data_fim" TEXT,
  "justificativa_id" INTEGER,
  "obs" TEXT,
  "alt_data" TEXT,
  PRIMARY KEY ("funcionario_id", "data_inicio", "data_fim", "justificativa_id")
);

CREATE TABLE "layout_exp_batidas" (
  "id" INTEGER NOT NULL,
  "campo" INTEGER,
  "formato" TEXT
);

CREATE TABLE "layout_exportacao_func" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "campo" INTEGER,
  "posicao" INTEGER,
  "tamanho" INTEGER,
  "formato" TEXT
);
CREATE INDEX "layout_exportacao_func__id" ON "layout_exportacao_func" ("id");

CREATE TABLE "layout_importacao_func" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "campo" INTEGER,
  "posicao" INTEGER,
  "tamanho" INTEGER
);

CREATE TABLE "layouts" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "nome" TEXT,
  "comando" INTEGER,
  "valor" TEXT,
  "ordem" INTEGER,
  "orientacao_layout" INTEGER
);
CREATE UNIQUE INDEX "layouts__id" ON "layouts" ("id");

CREATE TABLE "liberacoes_extras" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "funcionario_id" INTEGER,
  "data_inicio" TEXT,
  "data_fim" TEXT,
  "hora_inicio" TEXT,
  "hora_fim" TEXT
);
CREATE UNIQUE INDEX "liberacoes_extras__id" ON "liberacoes_extras" ("id");
CREATE INDEX "liberacoes_extras__FuncionarioLib_Extra" ON "liberacoes_extras" ("funcionario_id");

CREATE TABLE "localizacao_batida" (
  "fonte_dados_id" INTEGER,
  "localizacao" TEXT,
  "precisao" TEXT
);
CREATE INDEX "localizacao_batida__fk_localizacao_batida_fonte_dados" ON "localizacao_batida" ("fonte_dados_id");

CREATE TABLE "logs" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "usuario_id" INTEGER,
  "acao_id" INTEGER,
  "obs" TEXT,
  "data_hora" TEXT
);
CREATE INDEX "logs__{AC232395-FF77-401D-8F75-D95D231B3B85}" ON "logs" ("acao_id");
CREATE INDEX "logs__acao_id" ON "logs" ("acao_id");
CREATE INDEX "logs__id" ON "logs" ("id");
CREATE INDEX "logs__IX_logs_data_hora" ON "logs" ("data_hora");
CREATE INDEX "logs__usuario_id" ON "logs" ("usuario_id");
CREATE INDEX "logs__Usuarioslogs" ON "logs" ("usuario_id");

CREATE TABLE "logs_acoes" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "descricao" TEXT
);
CREATE INDEX "logs_acoes__id" ON "logs_acoes" ("id");

CREATE TABLE "mensagens" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "funcionario_id" INTEGER,
  "data" TEXT,
  "texto" TEXT,
  "tabela" INTEGER
);
CREATE INDEX "mensagens__FuncionarioMensagem" ON "mensagens" ("funcionario_id");

CREATE TABLE "menus" (
  "usuario_id" INTEGER,
  "nome_menu" TEXT,
  PRIMARY KEY ("usuario_id", "nome_menu")
);
CREATE INDEX "menus__UsuariosMenus" ON "menus" ("usuario_id");

CREATE TABLE "motivos_demissao" (
  "id" INTEGER NOT NULL,
  "descricao" TEXT
);

CREATE TABLE "niveis" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "descricao" TEXT
);

CREATE TABLE "niveis_itens" (
  "nivel_id" INTEGER,
  "equipamento_id" INTEGER
);
CREATE INDEX "niveis_itens__FK_Niveis_Itens_equipamentos" ON "niveis_itens" ("equipamento_id");
CREATE INDEX "niveis_itens__FK_Niveis_Itens_niveis" ON "niveis_itens" ("nivel_id");

CREATE TABLE "nomes_colunas" (
  "tela" INTEGER,
  "nome_coluna" TEXT,
  "novo_nome" TEXT,
  PRIMARY KEY ("tela", "nome_coluna")
);

CREATE TABLE "observacoes" (
  "id" INTEGER NOT NULL,
  "funcionario_id" INTEGER,
  "data" TEXT,
  "obs" TEXT,
  PRIMARY KEY ("funcionario_id", "data")
);
CREATE INDEX "observacoes__FuncionarioObs" ON "observacoes" ("funcionario_id");
CREATE INDEX "observacoes__ID" ON "observacoes" ("id");

CREATE TABLE "perguntas_adicionais" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "descricao" TEXT,
  "grupo" TEXT,
  "ordem" INTEGER,
  "tamanho" INTEGER
);

CREATE TABLE "ponto4web_dias_enviados" (
  "funcionario_id" INTEGER,
  "data" TEXT,
  "hash_dia" TEXT,
  PRIMARY KEY ("funcionario_id", "data")
);

CREATE TABLE "ponto4web_periodos_enviar" (
  "funcionario_id" INTEGER,
  "ano_mes" TEXT,
  "data_atualizacao" TEXT,
  "via_carga_inicial" INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY ("funcionario_id", "ano_mes")
);

CREATE TABLE "ponto4web_tarefas_enviar" (
  "tipo_tarefa" INTEGER,
  "tarefa_id" INTEGER,
  "chave_anterior" TEXT,
  PRIMARY KEY ("tipo_tarefa", "tarefa_id")
);

CREATE TABLE "ponto4web_tarefas_realizadas" (
  "id" INTEGER NOT NULL,
  "data_hora" TEXT,
  "descricao" TEXT
);

CREATE TABLE "registro_sistema" (
  "codigo_produto" INTEGER,
  "empresa_id" INTEGER,
  "chave" TEXT,
  PRIMARY KEY ("codigo_produto", "empresa_id")
);
CREATE INDEX "registro_sistema__chave" ON "registro_sistema" ("chave");
CREATE INDEX "registro_sistema__empresa_id" ON "registro_sistema" ("empresa_id");

CREATE TABLE "registro_sistema_config" (
  "quantidade_pessoas" INTEGER,
  "n_equipamentos" INTEGER,
  "acessos" TEXT,
  "modweb_remoto" INTEGER NOT NULL DEFAULT 0,
  "data_base_controle_recursos" TEXT,
  PRIMARY KEY ("quantidade_pessoas")
);

CREATE TABLE "registros_funcoes" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "funcionario_id" INTEGER,
  "funcao_id" INTEGER,
  "data" TEXT,
  "hora" TEXT,
  "tipo" TEXT,
  "equipamento_id" INTEGER
);
CREATE INDEX "registros_funcoes__Data" ON "registros_funcoes" ("data");
CREATE INDEX "registros_funcoes__equipamento_id" ON "registros_funcoes" ("equipamento_id");
CREATE INDEX "registros_funcoes__equipamentos_funcoesregistros_funcoes" ON "registros_funcoes" ("funcao_id");
CREATE INDEX "registros_funcoes__Equipamentosregistros_funcoes" ON "registros_funcoes" ("equipamento_id");
CREATE INDEX "registros_funcoes__FuncionarioAcessos" ON "registros_funcoes" ("funcionario_id");
CREATE INDEX "registros_funcoes__Hora" ON "registros_funcoes" ("hora");
CREATE INDEX "registros_funcoes__Pessoa" ON "registros_funcoes" ("funcionario_id");

CREATE TABLE "selecao_arquivo" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "coluna" TEXT,
  "evento" TEXT,
  "lista" TEXT
);

CREATE TABLE "selecao_impressao" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "coluna" TEXT,
  "tipo" INTEGER,
  "lista" TEXT
);
CREATE INDEX "selecao_impressao__id" ON "selecao_impressao" ("coluna");

CREATE TABLE "servicos_logs" (
  "id" INTEGER NOT NULL,
  "tipo" INTEGER,
  "inicio" TEXT,
  "fim" TEXT,
  "OBS" TEXT
);

CREATE TABLE "sobre_aviso" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "funcionario_id" INTEGER,
  "data" TEXT,
  "inicio" TEXT,
  "fim" TEXT
);
CREATE INDEX "sobre_aviso__idx_data" ON "sobre_aviso" ("data");
CREATE INDEX "sobre_aviso__idx_funcionario_id" ON "sobre_aviso" ("funcionario_id");

CREATE TABLE "tolerancia_especifica" (
  "horario_num" INTEGER,
  "dia_semana" INTEGER,
  "e1_de" TEXT,
  "e1_ate" TEXT,
  "s1_de" TEXT,
  "s1_ate" TEXT,
  "e2_de" TEXT,
  "e2_ate" TEXT,
  "s2_de" TEXT,
  "s2_ate" TEXT,
  "e3_de" TEXT,
  "e3_ate" TEXT,
  "s3_de" TEXT,
  "s3_ate" TEXT,
  "e4_de" TEXT,
  "e4_ate" TEXT,
  "s4_de" TEXT,
  "s4_ate" TEXT,
  "e5_de" TEXT,
  "e5_ate" TEXT,
  "s5_de" TEXT,
  "s5_ate" TEXT,
  PRIMARY KEY ("horario_num", "dia_semana")
);

CREATE TABLE "ultimo_acesso" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "calculos_data_ini" TEXT,
  "calculos_data_fim" TEXT,
  "calculos_decimais" INTEGER NOT NULL DEFAULT 0,
  "diario_data" TEXT,
  "modo_apresentacao" INTEGER NOT NULL DEFAULT 0,
  "miniatura" INTEGER NOT NULL DEFAULT 0,
  "bh_descartar_faltas" INTEGER NOT NULL DEFAULT 0,
  "bh_incluir_feriados" INTEGER NOT NULL DEFAULT 0,
  "bh_usar_abono4" INTEGER NOT NULL DEFAULT 0,
  "bh_limite_minimo" TEXT,
  "bh_limite_maximo" TEXT,
  "incluir_mtb" INTEGER NOT NULL DEFAULT 0,
  "incluir_eventos" INTEGER NOT NULL DEFAULT 0,
  "relatorio_paisagem" INTEGER NOT NULL DEFAULT 0,
  "provisao_data_ini" TEXT,
  "provisao_data_fim" TEXT,
  "provisao_remover" INTEGER NOT NULL DEFAULT 0,
  "provisao_dsr" INTEGER NOT NULL DEFAULT 0,
  "cartao_rodape" TEXT,
  "legenda_justificativa" INTEGER NOT NULL DEFAULT 0,
  "justificativas_alteracoes" INTEGER NOT NULL DEFAULT 0,
  "just_preenchidas_usuario" INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX "ultimo_acesso__ID" ON "ultimo_acesso" ("id");

CREATE TABLE "ultimo_envio_rep" (
  "funcionario_pis" TEXT,
  "equipamento_id" INTEGER,
  "data_envio" TEXT,
  "exclusao" INTEGER NOT NULL DEFAULT 0,
  "n_identificador" TEXT,
  PRIMARY KEY ("funcionario_pis", "equipamento_id")
);

CREATE TABLE "usuarios" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "nome" TEXT,
  "administrador" INTEGER NOT NULL DEFAULT 0,
  "senha_entrada" TEXT,
  "senha_alterar_ponto" TEXT,
  "senha_comunicar" TEXT,
  "senha_ver_ponto" TEXT,
  "senha_cadastro" TEXT,
  "dica_senha_entrada" TEXT,
  "validade_entrada" TEXT,
  "bloqueado" INTEGER NOT NULL DEFAULT 0,
  "desativado" INTEGER NOT NULL DEFAULT 0,
  "ultimo_login" TEXT,
  "permitir_alterar" INTEGER NOT NULL DEFAULT 0,
  "email" TEXT,
  "senha_exclusao" TEXT,
  "estrutura_id" INTEGER
);
CREATE UNIQUE INDEX "usuarios__id" ON "usuarios" ("id");

CREATE TABLE "usuarios_departamentos" (
  "usuario_id" INTEGER,
  "departamento_id" INTEGER,
  PRIMARY KEY ("usuario_id", "departamento_id")
);
CREATE INDEX "usuarios_departamentos__DepartamentoUsuario_x_Depart" ON "usuarios_departamentos" ("departamento_id");
CREATE INDEX "usuarios_departamentos__UsuariosUsuario_x_Depart" ON "usuarios_departamentos" ("usuario_id");

CREATE TABLE "usuarios_empresas" (
  "usuario_id" INTEGER,
  "empresa_id" INTEGER,
  PRIMARY KEY ("usuario_id", "empresa_id")
);
CREATE INDEX "usuarios_empresas__empresasusuarios_empresas" ON "usuarios_empresas" ("empresa_id");
CREATE INDEX "usuarios_empresas__Usuariosusuarios_empresas" ON "usuarios_empresas" ("usuario_id");

CREATE TABLE "usuarios_justificativas" (
  "usuario_id" INTEGER,
  "justificativa_id" INTEGER,
  PRIMARY KEY ("usuario_id", "justificativa_id")
);
CREATE INDEX "usuarios_justificativas__Justificativasusuarios_justificativas" ON "usuarios_justificativas" ("justificativa_id");
CREATE INDEX "usuarios_justificativas__Usuariosusuarios_justificativas" ON "usuarios_justificativas" ("usuario_id");

CREATE TABLE "valores" (
  "horario_num" INTEGER,
  "copia_horario_num" INTEGER,
  "acumulo" INTEGER,
  "dividir_extras_noite" INTEGER NOT NULL DEFAULT 0,
  "nao_dividir_feriado" INTEGER NOT NULL DEFAULT 0,
  "nao_dividir_domingo" INTEGER NOT NULL DEFAULT 0,
  "arredondar_extras" INTEGER NOT NULL DEFAULT 0,
  "tipo_arredondamento" INTEGER,
  "valor_arredondar" INTEGER,
  "nao_arredondar_noturnas" INTEGER NOT NULL DEFAULT 0,
  "desc_faltas_extras" INTEGER,
  "interjornada" INTEGER,
  "agrupar_extras" INTEGER NOT NULL DEFAULT 0,
  "grupo_extra" INTEGER NOT NULL DEFAULT 0,
  "multiplicar_percentual" INTEGER NOT NULL DEFAULT 0,
  "separar_ex_noturnas" INTEGER NOT NULL DEFAULT 0,
  "bh_habilitado" INTEGER NOT NULL DEFAULT 0,
  "bh_ultima_faixa" INTEGER NOT NULL DEFAULT 0,
  "bh_primeira_faixa" INTEGER NOT NULL DEFAULT 0,
  "bh_variavel" INTEGER NOT NULL DEFAULT 0,
  "bh_faltas" INTEGER,
  "bh_faltas_limite" INTEGER,
  "bh_faltas_percentual" INTEGER NOT NULL DEFAULT 0,
  "dividir_jornada_extra" INTEGER NOT NULL DEFAULT 0,
  "bh_atrasos" INTEGER,
  "extras_autorizadas" INTEGER,
  "nao_reiniciar_divisao" INTEGER NOT NULL DEFAULT 0,
  "limite_marcar_ref" INTEGER,
  "d_jornada_nao_feriado" INTEGER NOT NULL DEFAULT 0,
  "d_jornada_nao_folga" INTEGER NOT NULL DEFAULT 0,
  "interjornada_separada" INTEGER NOT NULL DEFAULT 0,
  "bh_comp_mensal" INTEGER NOT NULL DEFAULT 0,
  "bh_feriado_valor" INTEGER,
  "bh_feriado_perc" INTEGER NOT NULL DEFAULT 0,
  "bh_folga_valor" INTEGER,
  "bh_folga_perc" INTEGER NOT NULL DEFAULT 0,
  "bh_usar_multiplicador" INTEGER NOT NULL DEFAULT 0,
  "separar_ex_intervalo" INTEGER NOT NULL DEFAULT 0,
  "bh_usar_multi_somen_saldo_posi" INTEGER NOT NULL DEFAULT 0,
  "bh_n_desc_dsr_faltas" INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY ("horario_num")
);

CREATE TABLE "web_acoes" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "funcionario_id" INTEGER,
  "data" TEXT,
  "entrada1" TEXT,
  "saida1" TEXT,
  "entrada2" TEXT,
  "saida2" TEXT,
  "entrada3" TEXT,
  "saida3" TEXT,
  "ajuste" TEXT,
  "abono2" TEXT,
  "abono3" TEXT,
  "abono4" TEXT,
  "obs_tela" TEXT,
  "tipo" INTEGER,
  "visto" INTEGER NOT NULL DEFAULT 0,
  "entrada4" TEXT,
  "saida4" TEXT,
  "entrada5" TEXT,
  "saida5" TEXT,
  "data_solicitacao" TEXT,
  "data_aceite" TEXT,
  "tipo_acao" INTEGER,
  "usuario_aceite_id" INTEGER,
  "pessoa_aceite_id" INTEGER,
  "referencia_id" INTEGER,
  "solicitante_id" INTEGER,
  "motivo_descarte" TEXT,
  "entrada1Original" TEXT,
  "entrada2Original" TEXT,
  "entrada3Original" TEXT,
  "entrada4Original" TEXT,
  "entrada5Original" TEXT,
  "saida1Original" TEXT,
  "saida2Original" TEXT,
  "saida3Original" TEXT,
  "saida4Original" TEXT,
  "saida5Original" TEXT,
  "obs_entrada1" TEXT,
  "obs_entrada2" TEXT,
  "obs_entrada3" TEXT,
  "obs_entrada4" TEXT,
  "obs_entrada5" TEXT,
  "obs_saida1" TEXT,
  "obs_saida2" TEXT,
  "obs_saida3" TEXT,
  "obs_saida4" TEXT,
  "obs_saida5" TEXT
);
CREATE INDEX "web_acoes__FK_web_acoes_usuarios" ON "web_acoes" ("usuario_aceite_id");
CREATE INDEX "web_acoes__FuncionarioWeb_Acoes" ON "web_acoes" ("funcionario_id");
CREATE INDEX "web_acoes__idx_data" ON "web_acoes" ("data");

CREATE TABLE "web_colunas" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "funcionario_id" INTEGER,
  "tela" INTEGER,
  "nome_coluna" TEXT
);

CREATE TABLE "web_colunas_ocultas" (
  "nome" TEXT,
  PRIMARY KEY ("nome")
);

