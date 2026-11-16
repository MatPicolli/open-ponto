// Perguntas Adicionais (spec 05 §6.9): perguntas extras do cadastro de funcionários, agrupadas e ordenadas.
import { ArrowDown, ArrowUp, Box } from "lucide-react";
import { useEffect, useState } from "react";
import { dbListar, dbLote, dbSalvar, type Operacao, type Registro } from "../../api";
import { Botao, CampoNumero, CampoTexto, Linha as LinhaCampo } from "../../componentes/Campos";
import { normalizar } from "../../componentes/formato";
import { CabecalhoTela } from "../../componentes/Grid";
import { avisar, mostrarErro, perguntar, useOcupado } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { registrarLog } from "../../sessao";
import type { DefTela } from "../registro";
import { ListaPadrao, tentar } from "./comum";
import { PERGUNTAS_PADRAO, ordenarPerguntas, proximaOrdem, vizinhoNoGrupo } from "./util";

const ID = "mnu2PERG_CONFIG";
const icone = <Box size={30} color="#4a4d5c" fill="#c9d6e7" />;

function Lista() {
  const janela = useJanela();
  const [linhas, setLinhas] = useState<Registro[]>([]);
  const [sel, setSel] = useState(0);
  async function recarregar(id?: unknown) {
    const ps = ordenarPerguntas(await dbListar("perguntas_adicionais"));
    setLinhas(ps);
    setSel(Math.max(0, id === undefined ? 0 : ps.findIndex((p) => p.id === id)));
  }
  useEffect(() => { recarregar().catch(mostrarErro); }, []);
  async function editar(p?: Registro) {
    const r = await janela.abrirModal<Registro>(ID + ":form", { registro: p });
    if (r) await recarregar(r.id);
  }
  async function excluir() {
    const p = linhas[sel];
    if (!p) return;
    const respostas = await dbListar("funcionarios_respostas", { pergunta_id: p.id });
    const msg = respostas.length
      ? `Existem ${respostas.length} respostas de funcionários para esta pergunta, que também serão excluídas. Deseja realmente excluir o registro selecionado?`
      : "Deseja realmente excluir o registro selecionado?";
    if (!(await perguntar(msg, true))) return;
    await dbLote([
      ...respostas.map((r): Operacao => ({ op: "excluir", tabela: "funcionarios_respostas", chave: { id: r.id } })),
      { op: "excluir", tabela: "perguntas_adicionais", chave: { id: p.id } },
    ]);
    await registrarLog(66, `ID ${p.id}`);
    await recarregar();
  }
  async function padroes() {
    if (!(await perguntar("Deseja incluir as perguntas padrões do sistema?"))) return;
    const todas = await dbListar("perguntas_adicionais");
    const ops: Operacao[] = [];
    for (const [grupo, descricao, tamanho] of PERGUNTAS_PADRAO) {
      if (todas.some((p) => normalizar(p.grupo) === normalizar(grupo) && normalizar(p.descricao) === normalizar(descricao))) continue;
      const registro = { grupo, descricao, tamanho, ordem: proximaOrdem(todas, grupo) };
      todas.push(registro);
      ops.push({ op: "salvar", tabela: "perguntas_adicionais", registro });
    }
    for (const salvo of (await dbLote(ops)) as Registro[]) await registrarLog(64, `ID ${salvo.id}`);
    await recarregar();
  }
  async function mover(dir: -1 | 1) {
    const p = linhas[sel];
    if (!p || !vizinhoNoGrupo(linhas, sel, dir)) return;
    // Renumera o grupo 1..n já com a troca (corrige ordens repetidas de dados antigos).
    const grupo = linhas.filter((x) => x.grupo === p.grupo);
    const i = grupo.indexOf(p);
    [grupo[i], grupo[i + dir]] = [grupo[i + dir], grupo[i]];
    await dbLote(grupo.flatMap((x, k): Operacao[] => (Number(x.ordem) === k + 1 ? [] : [{ op: "salvar", tabela: "perguntas_adicionais", registro: { id: x.id, ordem: k + 1 } }])));
    await registrarLog(65, `ID ${p.id}`);
    await recarregar(p.id);
  }
  return (
    <ListaPadrao icone={icone} titulo="Perguntas Adicionais" linhas={linhas} sel={sel} aoSelecionar={setSel}
      colunas={[{ titulo: "Grupo", largura: 200, valor: (p) => String(p.grupo ?? "") }, { titulo: "Descrição", valor: (p) => String(p.descricao ?? "") }]}
      aoIncluir={() => void tentar(() => editar())} aoAlterar={() => void tentar(() => editar(linhas[sel]))}
      aoExcluir={() => void tentar(excluir)} aoFechar={() => janela.fechar()}
      extras={<Botao aoClicar={() => void tentar(padroes)}>Padrões</Botao>}
      abaixo={
        <div className="painel" style={{ marginTop: 6, padding: "4px 6px", display: "flex", justifyContent: "space-between" }}>
          <b>Ordem</b>
          <span style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <button className="hz-icone" title="Mover para cima" onClick={() => void tentar(() => mover(-1))}><ArrowUp size={14} color="#2e9b2e" strokeWidth={3} /></button>
            <button className="hz-icone" title="Mover para baixo" onClick={() => void tentar(() => mover(1))}><ArrowDown size={14} color="#2e9b2e" strokeWidth={3} /></button>
          </span>
        </div>
      } />
  );
}

function Formulario() {
  const janela = useJanela();
  const original = janela.params.registro as Registro | undefined;
  const [descricao, setDescricao] = useState(String(original?.descricao ?? ""));
  const [grupo, setGrupo] = useState(String(original?.grupo ?? ""));
  const [tamanho, setTamanho] = useState(original?.tamanho == null ? "50" : String(original.tamanho));
  const { ocupado, executar } = useOcupado();

  async function concluir() {
    await executar(async () => {
      if (!descricao.trim()) return void (await avisar('O campo "Descrição" é obrigatório.'));
      if (!grupo.trim()) return void (await avisar('O campo "Grupo" é obrigatório.'));
      const t = Number(tamanho);
      if (!Number.isInteger(t) || t < 1 || t > 255) return void (await avisar("Tamanho: valor fora do intervalo 1..255."));
      const reg: Registro = { descricao: descricao.trim(), grupo: grupo.trim(), tamanho: t };
      if (original) reg.id = original.id;
      if (!original || normalizar(original.grupo) !== normalizar(grupo)) reg.ordem = proximaOrdem(await dbListar("perguntas_adicionais"), grupo, original?.id);
      const salvo = await dbSalvar("perguntas_adicionais", reg);
      await registrarLog(original ? 65 : 64, `ID ${salvo.id}`);
      janela.fechar(salvo);
    });
  }

  return (
    <>
      <CabecalhoTela icone={icone} titulo="Perguntas Adicionais" sub="Editar" />
      <div className="painel" style={{ flex: 1, margin: "0 12px", padding: "8px 16px" }}>
        <div className="secao-titulo">Dados de Identificação</div>
        <LinhaCampo rotulo="Descrição" largura={110}><CampoTexto autoFocus largura={295} tamanho={100} valor={descricao} aoMudar={setDescricao} /></LinhaCampo>
        <LinhaCampo rotulo="Grupo" largura={110}><CampoTexto largura={295} tamanho={50} valor={grupo} aoMudar={setGrupo} /></LinhaCampo>
        <LinhaCampo rotulo="Tamanho" largura={110}><CampoNumero largura={50} tamanho={3} valor={tamanho} aoMudar={setTamanho} /></LinhaCampo>
        <LinhaCampo rotulo="Ordem" largura={110}><CampoTexto largura={50} somenteLeitura valor={original ? String(original.ordem ?? "") : ""} aoMudar={() => {}} /></LinhaCampo>
      </div>
      <div className="rodape-botoes">
        <Botao padrao desabilitado={ocupado} aoClicar={() => void concluir()}>Concluir</Botao>
        <Botao aoClicar={() => janela.fechar()}>Cancelar</Botao>
      </div>
    </>
  );
}

export const telas: DefTela[] = [
  { id: ID, titulo: "Cadastro de Perguntas Adicionais", icone, largura: 728, altura: 480, redimensionavel: true, componente: Lista },
  { id: ID + ":form", titulo: "Cadastro de Perguntas Adicionais", icone, largura: 725, altura: 305, componente: Formulario },
];
