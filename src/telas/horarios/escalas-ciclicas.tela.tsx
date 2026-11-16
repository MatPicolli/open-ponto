// Escalas Cíclicas (spec 05 §5.4): ciclos de N dias com um horário cada, a partir de uma data base.
import { CalendarSync, FileMinus, FilePlus } from "lucide-react";
import { useEffect, useState } from "react";
import { dbListar, dbLote, dbProximo, type Operacao, type Registro } from "../../api";
import { Botao, Caixa, CampoData, CampoNumero, CampoTexto, Linha as LinhaCampo, Selecao } from "../../componentes/Campos";
import { dataParaIso, isoParaData, normalizar } from "../../componentes/formato";
import { CabecalhoTela } from "../../componentes/Grid";
import { avisar, mostrarErro, perguntar, useOcupado } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { registrarLog } from "../../sessao";
import type { DefTela } from "../registro";
import { GradeEdit, ListaPadrao, opcoesHorarios, pesquisarFuncionario, tentar, type FuncResumo } from "./comum";
import { BATIDAS, sim, tamanhoEscala, type Linha } from "./util";

const ID = "mnu3CICLICA";
const icone = <CalendarSync size={30} color="#e07020" />;
type Escala = { id: number; descricao: string | null; data_base: string | null; controlar_dsr: number; tamanho: number | null };

function Lista() {
  const janela = useJanela();
  const [linhas, setLinhas] = useState<Escala[]>([]);
  const [sel, setSel] = useState(0);
  async function recarregar(id?: number) {
    const es = (await dbListar<Escala>("escalas")).sort((a, b) => normalizar(a.descricao).localeCompare(normalizar(b.descricao)));
    setLinhas(es);
    setSel(Math.max(0, id === undefined ? 0 : es.findIndex((e) => e.id === id)));
  }
  useEffect(() => { recarregar().catch(mostrarErro); }, []);
  async function editar(e?: Escala) {
    const r = await janela.abrirModal<{ id: number }>(ID + ":form", { escala: e });
    if (r) await recarregar(r.id);
  }
  async function excluir() {
    const e = linhas[sel];
    if (!e || !(await perguntar("Deseja realmente excluir o registro selecionado?", true))) return;
    const membros = await dbListar("funcionarios", { escala_id: e.id });
    if (membros.length && !(await perguntar(`Existem ${membros.length} funcionários nesta escala. Eles ficarão sem escala. Deseja continuar?`, true))) return;
    await dbLote([
      ...membros.map((f): Operacao => ({ op: "salvar", tabela: "funcionarios", registro: { id: f.id, escala_id: null } })),
      ...(await excluirItens(e.id)),
      { op: "excluir", tabela: "escalas", chave: { id: e.id } },
    ]);
    await registrarLog(14, `ID ${e.id}`);
    await recarregar();
  }
  return (
    <ListaPadrao icone={icone} titulo="Escalas Cíclicas" linhas={linhas} sel={sel} aoSelecionar={setSel}
      colunas={[{ titulo: "Descrição", valor: (e) => e.descricao ?? "" }]}
      aoIncluir={() => void tentar(() => editar())} aoAlterar={() => void tentar(() => editar(linhas[sel]))}
      aoExcluir={() => void tentar(excluir)} aoFechar={() => janela.fechar()} />
  );
}

const excluirItens = async (id: number) =>
  (await dbListar("escalas_itens", { escala_id: id })).map((it): Operacao => ({ op: "excluir", tabela: "escalas_itens", chave: { escala_id: id, ciclo: it.ciclo } }));

type Ciclo = { horario_num: number | null; duracao: string; dsr: boolean };

function Formulario() {
  const janela = useJanela();
  const original = janela.params.escala as Escala | undefined;
  const [descricao, setDescricao] = useState(original?.descricao ?? "");
  const [dataBase, setDataBase] = useState(isoParaData(original?.data_base));
  const [dsr, setDsr] = useState(sim(original?.controlar_dsr));
  const [ciclos, setCiclos] = useState<Ciclo[]>([{ horario_num: null, duracao: "1", dsr: false }]);
  const [selCiclo, setSelCiclo] = useState(0);
  const [membros, setMembros] = useState<FuncResumo[]>([]);
  const [membrosIni, setMembrosIni] = useState<number[]>([]);
  const [selMembro, setSelMembro] = useState(0);
  const [horarios, setHorarios] = useState<Linha[]>([]); // linha de segunda-feira de cada horário
  const { ocupado, executar } = useOcupado();

  useEffect(() => {
    (async () => {
      setHorarios(await dbListar("horarios", { dia_semana: 1 }, "numero"));
      if (!original) return;
      const itens = await dbListar("escalas_itens", { escala_id: original.id }, "ciclo");
      if (itens.length) setCiclos(itens.map((i) => ({ horario_num: i.horario_num as number | null, duracao: String(i.duracao ?? 1), dsr: sim(i.dsr) })));
      const fs = await dbListar<FuncResumo>("funcionarios", { escala_id: original.id }, "nome");
      setMembros(fs);
      setMembrosIni(fs.map((f) => f.id));
    })().catch(mostrarErro);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const ciclo = ciclos[selCiclo] ?? ciclos[0];
  const setCiclo = (m: Partial<Ciclo>) => setCiclos(ciclos.map((c, i) => (i === selCiclo ? { ...c, ...m } : c)));
  const hor = horarios.find((h) => h.numero === ciclo.horario_num);

  async function adicionar() {
    const f = await pesquisarFuncionario(janela.abrirModal);
    if (!f) return;
    if (membros.some((m) => m.id === f.id)) return;
    if (f.escala_id != null && f.escala_id !== original?.id &&
      !(await perguntar(`O funcionário ${f.nome ?? ""} já pertence a outra escala. Deseja movê-lo para esta?`))) return;
    setMembros([...membros, f]);
    setSelMembro(membros.length);
  }

  async function concluir() {
    await executar(async () => {
      if (!descricao.trim()) return void (await avisar('O campo "Descrição" é obrigatório.'));
      const iso = dataParaIso(dataBase);
      if (!iso) return void (await avisar("Data base: data inválida."));
      const i = ciclos.findIndex((c) => !(Number(c.duracao) >= 1) || c.horario_num == null);
      if (i >= 0) { setSelCiclo(i); return void (await avisar(`${i + 1}º Ciclo: informe a duração (mínimo 1 dia) e o horário.`)); }
      // o id é decidido antes para os itens e funcionários irem na mesma transação
      const id = original?.id ?? (await dbProximo("escalas", "id"));
      const salvar = (tabela: string, registro: Registro): Operacao => ({ op: "salvar", tabela, registro });
      await dbLote([
        salvar("escalas", { id, descricao: descricao.trim(), data_base: iso, controlar_dsr: dsr ? 1 : 0, tamanho: tamanhoEscala(ciclos) }),
        ...(original ? await excluirItens(id) : []),
        ...ciclos.map((c, k) => salvar("escalas_itens", { escala_id: id, ciclo: k + 1, horario_num: c.horario_num, duracao: Number(c.duracao), dsr: dsr && c.dsr ? 1 : 0 })),
        ...membros.map((f) => salvar("funcionarios", { id: f.id, escala_id: id })),
        ...membrosIni.filter((m) => !membros.some((f) => f.id === m)).map((m) => salvar("funcionarios", { id: m, escala_id: null })),
      ]);
      await registrarLog(original ? 13 : 12, `ID ${id}`);
      janela.fechar({ id });
    });
  }

  const iconeBtn = (add: boolean, aoClicar: () => void, desab = false) => (
    <button className="hz-icone" disabled={desab} title={add ? "Adicionar" : "Remover"} onClick={aoClicar}>
      {add ? <FilePlus size={16} color="#2e9b2e" /> : <FileMinus size={16} color="#d32f2f" />}
    </button>
  );

  return (
    <>
      <CabecalhoTela icone={icone} titulo="Escalas Cíclicas" sub="Incluir - Editar" />
      <div className="painel" style={{ flex: 1, margin: "0 12px", padding: "8px 16px", overflow: "auto" }}>
        <div className="secao-titulo">Dados de Identificação</div>
        <LinhaCampo rotulo="Descrição" largura={110}><CampoTexto autoFocus largura={315} tamanho={50} valor={descricao} aoMudar={setDescricao} /></LinhaCampo>
        <LinhaCampo rotulo="Data base" largura={110}><CampoData valor={dataBase} aoMudar={setDataBase} /></LinhaCampo>
        <LinhaCampo rotulo="" largura={110}><Caixa marcado={dsr} aoMudar={setDsr}>Controlar DSR pela escala</Caixa></LinhaCampo>
        <div className="secao-titulo" style={{ marginTop: 16 }}>Configuração da Escala</div>
        <div style={{ display: "flex", gap: 10 }}>
          <div>
            <div>Ciclos</div>
            <div style={{ display: "flex", gap: 4 }}>
              <div className="hz-lista" style={{ width: 75, height: 195 }}>
                {ciclos.map((_, i) => <div key={i} className={i === selCiclo ? "sel" : undefined} onMouseDown={() => setSelCiclo(i)}>{i + 1}º Ciclo</div>)}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, paddingTop: 6 }}>
                {iconeBtn(true, () => { setCiclos([...ciclos, { horario_num: null, duracao: "1", dsr: false }]); setSelCiclo(ciclos.length); })}
                {iconeBtn(false, () => { setCiclos(ciclos.filter((_, i) => i !== selCiclo)); setSelCiclo(Math.max(0, selCiclo - 1)); }, ciclos.length <= 1)}
              </div>
            </div>
          </div>
          <div style={{ width: 320 }}>
            <div>Duração</div>
            <CampoNumero largura={70} valor={ciclo.duracao} aoMudar={(v) => setCiclo({ duracao: v })} />
            <div style={{ marginTop: 6 }}>Horário</div>
            <Selecao largura={315} vazio="" valor={ciclo.horario_num ?? ""} aoMudar={(v) => setCiclo({ horario_num: v === "" ? null : v })}
              opcoes={opcoesHorarios(horarios.map((h) => ({ numero: Number(h.numero), nome: String(h.nome ?? "") })))} />
            <div style={{ marginTop: 6 }}>Visualização</div>
            <div className="hz-lista" style={{ width: 315, height: 60, padding: 2 }}>
              <GradeEdit largRotulo={28} colunas={["Ent. 1", "Sai. 1", "Ent. 2", "Sai. 2", "Ent. 3", "Sai. 3"].map((t) => ({ titulo: t, largura: 42 }))}
                linhas={[{
                  rotulo: "Dia",
                  celulas: BATIDAS.slice(0, 6).map((b) => ({
                    tipo: "fixo" as const, estilo: { color: "#1A8A1A" },
                    valor: !hor ? "" : sim(hor.extra) ? "Extra" : sim(hor.folga) ? "Folga" : String(hor[b] ?? ""),
                  })),
                }]} />
            </div>
            <div style={{ marginTop: 10 }}><Caixa marcado={ciclo.dsr} desabilitado={!dsr} aoMudar={(v) => setCiclo({ dsr: v })}>Ciclo de DSR</Caixa></div>
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ display: "flex", alignItems: "flex-end" }}>
              <span style={{ flex: 1 }}>Funcionários da Escala</span>
              {iconeBtn(true, () => void tentar(adicionar))}
              {iconeBtn(false, () => { setMembros(membros.filter((_, i) => i !== selMembro)); setSelMembro(Math.max(0, selMembro - 1)); }, !membros.length)}
            </div>
            <div className="hz-lista" style={{ height: 195 }}>
              {membros.map((f, i) => <div key={f.id} className={i === selMembro ? "sel" : undefined} onMouseDown={() => setSelMembro(i)}>{f.nome}</div>)}
            </div>
          </div>
        </div>
      </div>
      <div className="rodape-botoes">
        <Botao padrao desabilitado={ocupado} aoClicar={() => void concluir()}>Concluir</Botao>
        <Botao aoClicar={() => janela.fechar()}>Cancelar</Botao>
      </div>
    </>
  );
}

export const telas: DefTela[] = [
  { id: ID, titulo: "Escalas Cíclicas", icone, largura: 730, altura: 480, redimensionavel: true, componente: Lista },
  { id: ID + ":form", titulo: "Escalas Cíclicas", icone, largura: 725, altura: 495, componente: Formulario },
];
