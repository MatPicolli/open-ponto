// Justificativas (spec 05 §6.1). As células de `batidas` guardam o NOME da justificativa: renomear
// atualiza essas células (spec 03, decisão v1) e excluir é bloqueado se o nome estiver em uso.
import { CircleCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { dbContar, dbExcluir, dbListar, dbLote, type Operacao, type Registro } from "../../api";
import { Botao, CampoHora, CampoTexto, Linha as LinhaCampo, Selecao } from "../../componentes/Campos";
import { normalizar } from "../../componentes/formato";
import { CabecalhoTela } from "../../componentes/Grid";
import { avisar, mostrarErro, perguntar, useOcupado } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { registrarLog } from "../../sessao";
import type { DefTela } from "../registro";
import { ListaPadrao, Marca, lerConfigs, tentar } from "./comum";
import { BATIDAS, horaRelogio, sim } from "./util";

const ID = "mnu2JUST";
const icone = <CircleCheck size={30} color="#fff" fill="#2e9b2e" />;
const ABONOS = ["ajuste", "abono2", "abono3", "abono4"] as const;
const OPCOES: [string, string][] = [
  ["lancar_falta", "Lançar como horas falta"], ["descontar_dsr", "Descontar DSR"], ["nao_abonar_not", "Não abonar horas noturnas"],
  ["nao_dsr", "Não calcular DSR"], ["descontar_banco_horas", "Descontar horas do banco de horas"], ["desc_provisao", "Descontar horas em período de provisão"],
];
// shortcut: só o código 0 é conhecido; 1 é PROPOSTA da spec (INCERTO).
const COMPORTAMENTO_T: [number, string][] = [[0, "Atuar em abonos"], [1, "Não atuar em abonos"]];

/** Rótulos de Ajuste/Abono 2..4 com os nomes das Configurações Especiais (vazio = padrão). */
async function nomesAbonos(): Promise<string[]> {
  const c = await lerConfigs();
  return ["Ajuste", c.Nome_Abono2 || "Abono 2", c.Nome_Abono3 || "Abono 3", c.Nome_Abono4 || "Abono 4"];
}

function Lista() {
  const janela = useJanela();
  const [linhas, setLinhas] = useState<Registro[]>([]);
  const [sel, setSel] = useState(0);
  const [nomes, setNomes] = useState(["Ajuste", "Abono 2", "Abono 3", "Abono 4"]);
  async function recarregar(id?: unknown) {
    const js = (await dbListar("justificativas")).sort((a, b) => normalizar(a.nome).localeCompare(normalizar(b.nome)));
    setLinhas(js);
    setSel(Math.max(0, id === undefined ? 0 : js.findIndex((j) => j.id === id)));
  }
  useEffect(() => { Promise.all([recarregar(), nomesAbonos().then(setNomes)]).catch(mostrarErro); }, []);
  async function editar(j?: Registro) {
    const r = await janela.abrirModal<Registro>(ID + ":form", { registro: j, nomes });
    if (r) await recarregar(r.id);
  }
  async function excluir() {
    const j = linhas[sel];
    if (!j || !(await perguntar("Deseja realmente excluir o registro selecionado?", true))) return;
    let usos = 0;
    for (const b of BATIDAS) usos += await dbContar("batidas", { [b]: j.nome });
    usos += await dbContar("justificativas_lancadas", { justificativa_id: j.id });
    usos += await dbContar("abonos_parciais", { justificativa_id: j.id });
    usos += await dbContar("funcionarios", { afast_justificativa_id: j.id });
    usos += await dbContar("usuarios_justificativas", { justificativa_id: j.id });
    if (usos) return void (await avisar(`Não é possível excluir. Existem ${usos} lançamentos vinculados a este registro.`));
    await dbExcluir("justificativas", { id: j.id });
    await registrarLog(59, `ID ${j.id}`);
    await recarregar();
  }
  const x = (c: string) => ({ titulo: nomes[ABONOS.indexOf(c as (typeof ABONOS)[number])], largura: 67, alinhar: "center" as const, valor: (r: Registro) => (sim(r[c]) ? "X" : "") });
  return (
    <ListaPadrao icone={icone} titulo="Justificativas" linhas={linhas} sel={sel} aoSelecionar={setSel}
      colunas={[{ titulo: "Nome", valor: (r) => String(r.nome ?? "") }, ...ABONOS.map(x)]}
      aoIncluir={() => void tentar(() => editar())} aoAlterar={() => void tentar(() => editar(linhas[sel]))}
      aoExcluir={() => void tentar(excluir)} aoFechar={() => janela.fechar()} />
  );
}

function Formulario() {
  const janela = useJanela();
  const original = janela.params.registro as Registro | undefined;
  const nomes = (janela.params.nomes as string[]) ?? ["Ajuste", "Abono 2", "Abono 3", "Abono 4"];
  const [r, setR] = useState<Registro>(() => ({ ...(original ?? { comportamento_t: 0 }) }));
  const [automatico, setAutomatico] = useState(original?.valor_dia == null);
  const [eventos, setEventos] = useState<[number, string][]>([]);
  const { ocupado, executar } = useOcupado();
  const set = (m: Registro) => setR({ ...r, ...m });
  useEffect(() => {
    dbListar("eventos", undefined, "codigo")
      .then((es) => setEventos(es.map((e): [number, string] => [Number(e.id), `${e.codigo ?? ""} - ${e.descricao ?? ""}`])))
      .catch(mostrarErro);
  }, []);
  const ck = (col: string, texto: string) => <Marca marcado={sim(r[col])} aoMudar={(v) => set({ [col]: v ? 1 : 0 })}>{texto}</Marca>;

  async function concluir() {
    await executar(async () => {
      const nome = String(r.nome ?? "").trim();
      if (!nome) return void (await avisar('O campo "Nome" é obrigatório.'));
      if (nome.length > 7) return void (await avisar("O nome deve ter no máximo 7 caracteres."));
      if ((await dbListar("justificativas")).some((j) => normalizar(j.nome) === normalizar(nome) && j.id !== original?.id)) {
        return void (await avisar("Já existe um registro com este Nome."));
      }
      const valorDia = automatico ? null : String(r.valor_dia ?? "");
      if (valorDia !== null && !horaRelogio(valorDia)) return void (await avisar("Valor Dia: hora inválida."));
      const reg: Registro = {
        nome, descricao: String(r.descricao ?? "").trim() || null, evento_id: r.evento_id ?? null, valor_dia: valorDia,
        comportamento_t: r.comportamento_t ?? 0,
        ...Object.fromEntries([...ABONOS, ...OPCOES.map(([c]) => c)].map((c) => [c, sim(r[c]) ? 1 : 0])),
      };
      if (original) reg.id = original.id;
      const ops: Operacao[] = [{ op: "salvar", tabela: "justificativas", registro: reg }];
      // Renomear: as batidas guardam o nome nas células (mesma transação).
      if (original && original.nome && original.nome !== nome) {
        for (const b of BATIDAS) {
          for (const l of await dbListar("batidas", { [b]: original.nome })) ops.push({ op: "salvar", tabela: "batidas", registro: { funcionario_id: l.funcionario_id, data: l.data, [b]: nome } });
        }
      }
      const salvo = (await dbLote(ops))[0] as Registro;
      await registrarLog(original ? 58 : 57, `ID ${salvo.id}`);
      janela.fechar(salvo);
    });
  }

  return (
    <>
      <CabecalhoTela icone={icone} titulo="Justificativas" sub="Incluir - Editar" />
      <div className="painel" style={{ flex: 1, margin: "0 12px", padding: "8px 14px", display: "flex", gap: 20, overflow: "auto" }}>
        <div style={{ width: 330 }}>
          <div className="secao-titulo">Dados de Identificação</div>
          <LinhaCampo rotulo="Nome" largura={80}><CampoTexto autoFocus largura={110} tamanho={7} valor={String(r.nome ?? "")} aoMudar={(v) => set({ nome: v })} /></LinhaCampo>
          <LinhaCampo rotulo="Descrição" largura={80}><CampoTexto largura={230} tamanho={50} valor={String(r.descricao ?? "")} aoMudar={(v) => set({ descricao: v })} /></LinhaCampo>
          <LinhaCampo rotulo="Evento" largura={80}><Selecao largura={230} vazio="" valor={r.evento_id == null ? "" : Number(r.evento_id)} opcoes={eventos} aoMudar={(v) => set({ evento_id: v === "" ? null : v })} /></LinhaCampo>
          <LinhaCampo rotulo="Valor Dia" largura={80}>
            <CampoHora desabilitado={automatico} valor={automatico ? "" : String(r.valor_dia ?? "")} aoMudar={(v) => set({ valor_dia: v })} />
            <label style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
              <input type="checkbox" checked={automatico} onChange={(e) => setAutomatico(e.target.checked)} />Automático
            </label>
          </LinhaCampo>
          <div className="hz-subtitulo">Abonar automaticamente</div>
          <div style={{ marginLeft: 86 }}>{ABONOS.map((c, i) => <div key={c}>{ck(c, nomes[i])}</div>)}</div>
        </div>
        <div style={{ flex: 1, paddingTop: 34 }}>
          <div className="hz-subtitulo">Outras opções</div>
          {OPCOES.map(([c, t]) => <div key={c}>{ck(c, t)}</div>)}
          <div style={{ marginTop: 8 }}>Comportamento de Abonos com T+</div>
          <Selecao largura={230} valor={Number(r.comportamento_t ?? 0)} opcoes={COMPORTAMENTO_T} aoMudar={(v) => set({ comportamento_t: v === "" ? 0 : v })} />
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
  { id: ID, titulo: "Justificativas", icone, largura: 728, altura: 480, redimensionavel: true, componente: Lista },
  { id: ID + ":form", titulo: "Justificativas", icone, largura: 720, altura: 415, componente: Formulario },
];
