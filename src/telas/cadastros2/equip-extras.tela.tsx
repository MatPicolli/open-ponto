// Funções do Equipamento (§6.6), Mensagens Específicas (§6.7) e Agendar Comunicação (§6.8).
import { useEffect, useState } from "react";
import { dbExcluir, dbListar, dbLote, dbSalvar, type Registro } from "../../api";
import { definirCadastro } from "../../componentes/CadastroSimples";
import { Botao, Caixa, CampoData, CampoHora, CampoNumero, CampoTexto, Linha, Selecao } from "../../componentes/Campos";
import { horaValida } from "../../componentes/formato";
import { avisar, mostrarErro } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { registrarLog } from "../../sessao";
import type { DefTela } from "../registro";
import {
  apagarOnde, bit, CampoVinculo, Checklist, coluna, dataBanco, dataTela, FormCadastro, lerConfigs, ligada, ListaCadastro, nulo, Painel, podeExcluir,
  opExcluir, regravarLigacao, salvarComLog, Secao, txt,
} from "./comum";
import { IconeAgenda, IconeFuncoesEquip, IconeMensagens } from "./icones";
import { juntarMensagem, LARGURA_VISOR, resumoAgenda, separarMensagem, TAREFAS_AGENDA } from "./regras";

// ---------------------------------------------------------------- Funções do Equipamento
function ExtrasFuncoes() {
  const [aberto, setAberto] = useState(false);
  const [marca, setMarca] = useState(false);
  async function abrir() {
    try {
      setMarca(ligada(await lerConfigs(), "FuncaoZeroMarcaPonto"));
      setAberto(true);
    } catch (e) {
      await mostrarErro(e);
    }
  }
  async function alterar(b: boolean) {
    setMarca(b);
    try {
      await dbSalvar("configs", { nome: "FuncaoZeroMarcaPonto", valor: b ? "True" : "False" });
      await registrarLog(63, "FuncaoZeroMarcaPonto");
    } catch (e) {
      await mostrarErro(e);
    }
  }
  return (
    <>
      <div style={{ height: 8 }} />
      <Botao aoClicar={() => void abrir()}>Opções</Botao>
      <div style={{ height: 8 }} />
      <Botao aoClicar={() => void avisar("O equipamento cadastrado (REP Portaria 1510) não suporta funções.")}>Enviar</Botao>
      {aberto && (
        <Painel titulo="Opções" largura={370} altura={155} aoFechar={() => setAberto(false)}>
          <div style={{ fontWeight: "bold", marginBottom: 10 }}>Função de código 0 é usada internamente pelo sistema para reserva de refeições</div>
          <Caixa marcado={marca} aoMudar={(b) => void alterar(b)}>Gerar marcação de ponto ao usar função 0</Caixa>
        </Painel>
      )}
    </>
  );
}

const telasFuncoes = definirCadastro({
  id: "funcoes-equipamento", tabela: "equipamentos_funcoes", titulo: "Funções do Equipamento", icone: <IconeFuncoesEquip />, ordem: "codigo",
  form: { largura: 725, altura: 250 },
  colunasLista: [{ titulo: "Código", coluna: "codigo", largura: 65 }, { titulo: "Descrição", coluna: "descricao" }],
  campos: [
    { coluna: "codigo", rotulo: "Código", tipo: "inteiro", largura: 90, obrigatorio: true, unico: true, min: 1, max: 999999 },
    { coluna: "descricao", rotulo: "Descrição", tipo: "texto", tamanho: 50, largura: 315, obrigatorio: true },
    { coluna: "marcar_ponto", rotulo: "Gerar marcação de ponto", tipo: "bool" },
  ],
  logAcoes: [51, 52, 53],
  botoesExtras: () => <ExtrasFuncoes />,
});

// ---------------------------------------------------------------- Mensagens Específicas
const ICONE_MSG = <IconeMensagens />;

function ListaMensagens() {
  const [nomes, setNomes] = useState(new Map<number, string>());
  async function carregar() {
    const [ms, fs] = await Promise.all([dbListar("mensagens"), dbListar("funcionarios")]);
    const m = new Map(fs.map((f) => [Number(f.id), txt(f.nome)]));
    setNomes(m);
    return ms.sort((a, b) => (m.get(Number(a.funcionario_id)) ?? "").localeCompare(m.get(Number(b.funcionario_id)) ?? "") || txt(a.data).localeCompare(txt(b.data)));
  }
  async function excluir(r: Registro) {
    if (!(await podeExcluir(r.id, []))) return false;
    await dbExcluir("mensagens", { id: r.id });
    await registrarLog(69, `ID ${r.id}`);
    return true;
  }
  return (
    <ListaCadastro icone={ICONE_MSG} titulo="Mensagens Específicas" form="mensagens-especificas:form" carregar={carregar} excluir={excluir}
      colunas={[coluna("Funcionário", "funcionario_id", 240, (v) => nomes.get(Number(v)) ?? ""), coluna("Data", "data", 80, dataTela), coluna("Mensagem", "texto", undefined, (v) => <pre style={{ margin: 0, font: "inherit" }}>{txt(v)}</pre>)]}
      extras={() => <><div style={{ height: 8 }} /><Botao aoClicar={() => void avisar("O equipamento cadastrado (REP Portaria 1510) não suporta mensagens.")}>Enviar</Botao></>} />
  );
}

function FormMensagem() {
  const janela = useJanela();
  const o = janela.params.registro as Registro | undefined;
  const [func, setFunc] = useState<number | null>((o?.funcionario_id as number) ?? null);
  const [nome, setNome] = useState("");
  const [data, setData] = useState(dataTela(o?.data));
  const [[l1, l2], setLinhas] = useState(() => separarMensagem(o?.texto));

  useEffect(() => {
    if (func !== null) dbListar("funcionarios", { id: func }).then((r) => setNome(txt(r[0]?.nome)), mostrarErro);
  }, [func]);

  async function concluir() {
    if (func === null) return void (await avisar('O campo "Funcionário" é obrigatório.'));
    const d = dataBanco(data);
    if (d === undefined) return void (await avisar("Data inválida."));
    if (!l1.trim() && !l2.trim()) return void (await avisar('O campo "Mensagem" é obrigatório.'));
    return salvarComLog("mensagens", { funcionario_id: func, data: d, texto: juntarMensagem(l1, l2) }, o, [67, 68]);
  }

  const linha = (v: string, i: 0 | 1) => (
    <CampoTexto largura={120} tamanho={LARGURA_VISOR} maiusculas valor={v} aoMudar={(x) => setLinhas(i === 0 ? [x, l2] : [l1, x])} estilo={{ fontFamily: "monospace" }} />
  );
  return (
    <FormCadastro icone={ICONE_MSG} titulo="Mensagens Específicas" concluir={concluir}>
      <Secao>Dados de Identificação</Secao>
      <Linha rotulo="Funcionário"><CampoVinculo texto={nome} largura={315} aoProcurar={() => void janela.abrirModal<number>("pesquisa-funcionario").then((id) => id !== undefined && setFunc(id))} /></Linha>
      <Linha rotulo="Data"><CampoData valor={data} aoMudar={setData} /><span>Se a data estiver em branco, a mensagem será fixa</span></Linha>
      <Linha rotulo="Mensagem">{linha(l1, 0)}</Linha>
      <Linha rotulo="">{linha(l2, 1)}</Linha>
    </FormCadastro>
  );
}

// ---------------------------------------------------------------- Agendar Comunicação
const ICONE_AG = <IconeAgenda />;
const ACOES_AG: [string, string][] = [
  ["enviar_data", "Enviar Data e Hora"], ["enviar_funcionarios", "Enviar Lista de Acesso"], ["enviar_horarios", "Enviar Horários"],
  ["enviar_acionamentos", "Enviar Acionamentos"], ["receber_registros", "Receber Batidas"],
];

function ListaAgenda() {
  async function excluir(r: Registro) {
    if (!(await podeExcluir(r.id, []))) return false;
    await dbLote([...(await apagarOnde("agenda_comunicacao_equips", "agenda_id", r.id, ["agenda_id", "equipamento_id"])), opExcluir("agenda_comunicacao", { id: r.id })]);
    await registrarLog(78, `ID ${r.id}`);
    return true;
  }
  return (
    <ListaCadastro icone={ICONE_AG} titulo="Agendamento de Comunicação" form="mnu3AG_COM:form" excluir={excluir} carregar={() => dbListar("agenda_comunicacao", undefined, "descricao")}
      colunas={[coluna("Descrição", "descricao", 250), coluna("Tarefas", "id", 465, (_, r) => resumoAgenda(r)), coluna("Última Execução", "ultima_execucao", 120, dataTela)]} />
  );
}

function FormAgenda() {
  const o = useJanela().params.registro as Registro | undefined;
  const [descricao, setDescricao] = useState(txt(o?.descricao));
  const [tarefa, setTarefa] = useState<number | "">((o?.tarefa as number) ?? 0);
  const [data, setData] = useState(dataTela(o?.data));
  const [hora, setHora] = useState(txt(o?.hora));
  const [repetir, setRepetir] = useState(txt(o?.repeticao_minutos));
  const [acoes, setAcoes] = useState(() => Object.fromEntries([...ACOES_AG.map(([c]) => c), "interromper_recebimento"].map((c) => [c, bit(o?.[c])])));
  const [equips, setEquips] = useState<[number, string][]>([]);
  const [marcados, setMarcados] = useState<number[]>([]);

  useEffect(() => {
    (async () => {
      setEquips((await dbListar("equipamentos")).map((e) => [Number(e.id), `${txt(e.codigo)} - ${txt(e.descricao)}`]));
      if (o) setMarcados((await dbListar("agenda_comunicacao_equips", { agenda_id: o.id })).map((r) => Number(r.equipamento_id)));
    })().catch(mostrarErro);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const repete = tarefa === 3;
  async function concluir() {
    const d = dataBanco(data);
    if (!descricao.trim()) return void (await avisar('O campo "Descrição" é obrigatório.'));
    if (!d) return void (await avisar(d === null ? 'O campo "Data de Início" é obrigatório.' : "Data inválida."));
    if (!horaValida(hora)) return void (await avisar(hora ? "Hora inválida." : 'O campo "Hora de Início" é obrigatório.'));
    if (repete && !(Number(repetir) > 0)) return void (await avisar('Informe o intervalo em "Repetir a cada".'));
    if (!ACOES_AG.some(([c]) => acoes[c])) return void (await avisar("Marque pelo menos uma tarefa."));
    if (!marcados.length) return void (await avisar("Selecione pelo menos um equipamento."));
    const r: Registro = { descricao: nulo(descricao), tarefa, data: d, hora, repeticao_minutos: repete ? Number(repetir) : null };
    for (const [c, b] of Object.entries(acoes)) r[c] = b ? 1 : 0;
    if (!acoes.receber_registros) r.interromper_recebimento = 0;
    return salvarComLog("agenda_comunicacao", r, o, [76, 77], (id) => regravarLigacao("agenda_comunicacao_equips", "agenda_id", id, "equipamento_id", marcados));
  }

  const L = 135;
  return (
    <FormCadastro icone={ICONE_AG} titulo="Agendamento de Comunicação" concluir={concluir}>
      <Secao>Dados de Identificação</Secao>
      <Linha rotulo="Descrição" largura={L}><CampoTexto largura={515} tamanho={50} valor={descricao} aoMudar={setDescricao} autoFocus /></Linha>
      <div style={{ display: "flex", gap: 20 }}>
        <div>
          <Linha rotulo="Tarefa" largura={L}><Selecao largura={180} valor={tarefa} opcoes={TAREFAS_AGENDA.map((t, i) => [i, t])} aoMudar={setTarefa} /></Linha>
          <Linha rotulo="Data de Início" largura={L}><CampoData valor={data} aoMudar={setData} /></Linha>
          <Linha rotulo="Hora de Início" largura={L}><CampoHora valor={hora} aoMudar={setHora} /></Linha>
          <Linha rotulo="Repetir a cada" largura={L}><CampoNumero largura={50} tamanho={4} valor={repetir} desabilitado={!repete} aoMudar={setRepetir} /><span>minuto(s)</span></Linha>
          <div style={{ paddingLeft: L + 6, display: "flex", flexDirection: "column", gap: 4, marginTop: 4 }}>
            {ACOES_AG.map(([c, rot]) => <Caixa key={c} marcado={acoes[c]} aoMudar={(b) => setAcoes({ ...acoes, [c]: b })}>{rot}</Caixa>)}
            <span style={{ paddingLeft: 18 }}>
              <Caixa marcado={acoes.interromper_recebimento} desabilitado={!acoes.receber_registros} aoMudar={(b) => setAcoes({ ...acoes, interromper_recebimento: b })}>Interromper recebimento em caso de falha</Caixa>
            </span>
          </div>
        </div>
        <div>
          <div style={{ margin: "4px 0 2px" }}>Equipamentos incluídos no agendamento</div>
          <Checklist itens={equips} marcados={marcados} aoMudar={setMarcados} largura={265} altura={185} />
        </div>
      </div>
      <Linha rotulo="Última Execução" largura={L}><CampoTexto largura={130} somenteLeitura valor={dataTela(o?.ultima_execucao)} aoMudar={() => undefined} /></Linha>
      <Linha rotulo="Resultado" largura={L}><CampoTexto largura={515} somenteLeitura valor={txt(o?.resultado_execucao)} aoMudar={() => undefined} /></Linha>
    </FormCadastro>
  );
}

export const telas: DefTela[] = [
  ...telasFuncoes,
  { id: "mensagens-especificas", titulo: "Mensagens Específicas", largura: 728, altura: 480, icone: ICONE_MSG, redimensionavel: true, componente: ListaMensagens },
  { id: "mensagens-especificas:form", titulo: "Mensagens Específicas", largura: 725, altura: 310, icone: ICONE_MSG, componente: FormMensagem },
  { id: "mnu3AG_COM", titulo: "Agendamento de Comunicação", largura: 980, altura: 480, icone: ICONE_AG, redimensionavel: true, componente: ListaAgenda },
  { id: "mnu3AG_COM:form", titulo: "Agendamento de Comunicação", largura: 725, altura: 510, icone: ICONE_AG, componente: FormAgenda },
];
