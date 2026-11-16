// Movimentações > Lançamento de Eventos (spec 06 §8): lançamentos de `eventos_registros` por funcionário e período.
import { ArrowLeft, ArrowRight, Copy, Filter, FolderOpen, Pencil, Plus, Printer, Search, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { dbExcluir, dbListar, dbSalvar, type Registro } from "../../api";
import { Botao, Caixa, CampoNumero, CampoTexto, Linha, Selecao } from "../../componentes/Campos";
import { normalizar } from "../../componentes/formato";
import { CabecalhoTela } from "../../componentes/Grid";
import { avisar, mostrarErro, perguntar } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { registrarLog } from "../../sessao";
import type { DefTela } from "../registro";
import { FILTRO_VAZIO, type FiltroFunc, type Funcionario, type Opcao, gravarConfig, lerConfig, listarFuncionarios } from "./dados";
import { bancoParaDia, copiasEvento, diaParaBanco, fmtNumero, mesCorrente, numeroBr, periodoValido } from "./regras";
import { BotaoLink, CampoDia, CamposFiltroFunc, Popover } from "./ui";

type Filtros = { func: FiltroFunc; evento: number | ""; obs: string; qualquerParte: boolean; ordem: "nome" | "data" | "evento" };
const FILTROS: Filtros = { func: FILTRO_VAZIO, evento: "", obs: "", qualquerParte: false, ordem: "nome" };
const ddmmaa = (v: unknown) => { const d = bancoParaDia(v); return d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}` : ""; };

function LancamentoEventos() {
  const janela = useJanela();
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([]);
  const [eventos, setEventos] = useState<Registro[]>([]);
  const [funcId, setFuncId] = useState<number | "">("");
  const [ini, setIni] = useState("");
  const [fim, setFim] = useState("");
  const [filtros, setFiltros] = useState(FILTROS);
  const [linhas, setLinhas] = useState<Registro[]>([]);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [ultimo, setUltimo] = useState(-1);
  const [pop, setPop] = useState(false);
  const estado = useRef({ funcId, ini, fim, filtros });
  estado.current = { funcId, ini, fim, filtros };

  useEffect(() => {
    void (async () => {
      try {
        const [a, b, ev] = await Promise.all([lerConfig("Lanc_Eventos_DataINI"), lerConfig("Lanc_Eventos_DataFIM"), dbListar("eventos")]);
        const [mi, mf] = mesCorrente(new Date().toISOString().slice(0, 10));
        setEventos(ev);
        await carregar({ ini: a ? bancoParaDia(a) : mi, fim: b ? bancoParaDia(b) : mf });
      } catch (e) { await mostrarErro(e); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function carregar(mud: Partial<typeof estado.current> = {}) {
    const s = { ...estado.current, ...mud };
    estado.current = s;
    setFuncId(s.funcId); setIni(s.ini); setFim(s.fim); setFiltros(s.filtros);
    if (!periodoValido(s.ini, s.fim)) return void (await avisar("Período inválido"));
    try {
      const fs = await listarFuncionarios(s.filtros.func);
      setFuncionarios(fs);
      const ids = new Set(fs.filter((f) => s.funcId === "" || f.id === s.funcId).map((f) => f.id));
      const nomes = new Map(fs.map((f) => [f.id, f.nome]));
      const evs = new Map(eventosAtuais().map((e) => [e.id, String(e.descricao ?? "")]));
      const t = normalizar(s.filtros.obs);
      const rs = (await dbListar("eventos_registros")).filter((r) => {
        const d = bancoParaDia(r.data), o = normalizar(r.obs);
        return ids.has(Number(r.funcionario_id)) && d >= s.ini && d <= s.fim && (s.filtros.evento === "" || r.evento_id === s.filtros.evento) &&
          (!t || (s.filtros.qualquerParte ? o.includes(t) : o.startsWith(t)));
      }).map((r): Registro => ({ ...r, _nome: nomes.get(Number(r.funcionario_id)) ?? "", _evento: evs.get(r.evento_id) ?? "" }));
      const chave = (r: Registro) => s.filtros.ordem === "data" ? String(r.data) : s.filtros.ordem === "evento" ? String(r._evento) : String(r._nome);
      setLinhas(rs.sort((a, b) => chave(a).localeCompare(chave(b), "pt-BR") || String(a.data).localeCompare(String(b.data))));
      setSel(new Set()); setUltimo(-1);
      await Promise.all([gravarConfig("Lanc_Eventos_DataINI", diaParaBanco(s.ini)), gravarConfig("Lanc_Eventos_DataFIM", diaParaBanco(s.fim))]);
    } catch (e) { await mostrarErro(e); }
  }
  const eventosRef = useRef(eventos);
  eventosRef.current = eventos;
  const eventosAtuais = () => eventosRef.current;

  const resumo = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of linhas) m.set(String(r._evento), (m.get(String(r._evento)) ?? 0) + (Number(r.total) || 0));
    return [...m];
  }, [linhas]);
  const totalGeral = resumo.reduce((s, [, v]) => s + v, 0);
  const selecionados = linhas.filter((_, i) => sel.has(i));

  function clicar(e: React.MouseEvent, i: number) {
    if (e.shiftKey && ultimo >= 0) {
      const n = new Set<number>();
      for (let k = Math.min(ultimo, i); k <= Math.max(ultimo, i); k++) n.add(k);
      setSel(n);
    } else if (e.ctrlKey) {
      const n = new Set(sel);
      if (n.has(i)) n.delete(i); else n.add(i);
      setSel(n); setUltimo(i);
    } else { setSel(new Set([i])); setUltimo(i); }
  }

  async function editar(registro?: Registro) {
    const ok = await janela.abrirModal("mnu2LANC_EVE:form", { registro, funcionario_id: funcId === "" ? funcionarios[0]?.id : funcId, funcionarios, dia: ini });
    if (ok) await carregar();
  }
  async function excluir() {
    if (!selecionados.length || !(await perguntar("Confirma a exclusão do registro selecionado?", true))) return;
    try {
      for (const r of selecionados) {
        await dbExcluir("eventos_registros", { id: r.id });
        await registrarLog(47, `ID ${r.id}`);
      }
      await carregar();
    } catch (e) { await mostrarErro(e); }
  }
  async function copiar() {
    if (!selecionados.length) return void (await avisar("Selecione os lançamentos a copiar."));
    if (await janela.abrirModal("mnu2LANC_EVE:copiar", { registros: selecionados })) await carregar();
  }
  async function pesquisar() {
    const id = await janela.abrirModal<number>("mov:pesquisar", { funcionarios });
    if (id) await carregar({ funcId: id });
  }

  const i = funcionarios.findIndex((f) => f.id === funcId);
  const td = (v: unknown, direita = false) => <td style={direita ? { textAlign: "right" } : undefined}>{String(v ?? "")}</td>;
  return (
    <div className="mov">
      <CabecalhoTela icone={<FolderOpen size={30} color="#3a7bd5" />} titulo="Lançamento de Eventos" direita={<>
        <BotaoLink icone={<Filter size={18} color="#2e9b2e" />} texto="Filtros" aoClicar={() => setPop(!pop)} />
        <BotaoLink icone={<Printer size={18} color="#555" />} texto="Imprimir" desabilitado titulo="A impressão fica no módulo de relatórios." aoClicar={() => {}} />
      </>} />
      <div className="mov-painel">
        <label className="topo" style={{ flex: 1 }}>Nome
          <Selecao valor={funcId} vazio="Todos" estilo={{ width: "100%" }} opcoes={funcionarios.map((f) => [f.id, f.nome] as Opcao)} aoMudar={(v) => void carregar({ funcId: v })} />
        </label>
        <span style={{ display: "inline-flex", gap: 4, height: 20, alignItems: "center" }}>
          <button className="mov-seta" disabled={i <= 0} onClick={() => void carregar({ funcId: funcionarios[i - 1].id })}><ArrowLeft size={14} /></button>
          <button className="mov-seta" disabled={i >= funcionarios.length - 1} onClick={() => void carregar({ funcId: funcionarios[i + 1].id })}><ArrowRight size={14} /></button>
          <button className="mov-seta" style={{ color: "#555" }} title="Pesquisar funcionário" onClick={() => void pesquisar()}><Search size={16} /></button>
        </span>
        <label className="topo">Período
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><CampoDia dia={ini} aoMudar={setIni} /> até <CampoDia dia={fim} aoMudar={setFim} /></span>
        </label>
        <Botao aoClicar={() => void carregar({ ini, fim })}>Atualizar</Botao>
      </div>
      <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
        <div className="mov-grade" style={{ marginRight: 4 }} tabIndex={0} onKeyDown={(e) => e.key === "Delete" && void excluir()}>
          <table style={{ width: "100%" }}>
            <colgroup><col /><col style={{ width: 70 }} /><col style={{ width: 130 }} /><col style={{ width: 160 }} /><col style={{ width: 65 }} /><col style={{ width: 70 }} /><col style={{ width: 75 }} /></colgroup>
            <thead><tr><th>Funcionário</th><th>Data</th><th>Evento</th><th>Observação</th><th style={{ textAlign: "right" }}>Quant.</th><th style={{ textAlign: "right" }}>Unitário</th><th style={{ textAlign: "right" }}>Total</th></tr></thead>
            <tbody>
              {linhas.map((r, k) => (
                <tr key={String(r.id)} style={sel.has(k) ? { background: "#c5d6ec" } : undefined}
                  onMouseDown={(e) => clicar(e, k)} onDoubleClick={() => void editar(r)}>
                  {td(r._nome)}{td(ddmmaa(r.data))}{td(r._evento)}{td(r.obs)}{td(fmtNumero(r.quantidade), true)}{td(fmtNumero(r.unidade), true)}{td(fmtNumero(r.total), true)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div style={{ width: 185, display: "flex", flexDirection: "column", marginRight: 8, marginBottom: 8 }}>
          <div className="mov-grade" style={{ margin: 0 }}>
            <table style={{ width: "100%" }}>
              <colgroup><col /><col style={{ width: 70 }} /></colgroup>
              <thead><tr><th>Evento</th><th style={{ textAlign: "right" }}>Total</th></tr></thead>
              <tbody>{resumo.map(([e, v]) => <tr key={e}>{td(e)}{td(fmtNumero(v), true)}</tr>)}</tbody>
            </table>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontWeight: "bold", fontSize: 12, margin: "8px 0" }}><span>Total geral</span><span>{fmtNumero(totalGeral)}</span></div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
            <BotaoLink icone={<Plus size={16} color="#2e9b2e" />} texto="Incluir" aoClicar={() => void editar()} desabilitado={!funcionarios.length} />
            <BotaoLink icone={<Pencil size={16} color="#c9a227" />} texto="Alterar" aoClicar={() => void editar(selecionados[0])} desabilitado={selecionados.length !== 1} />
            <BotaoLink icone={<Trash2 size={16} color="#c33" />} texto="Excluir" aoClicar={() => void excluir()} desabilitado={!selecionados.length} />
            <BotaoLink icone={<Copy size={16} color="#2e9b2e" />} texto="Copiar evento" aoClicar={() => void copiar()} desabilitado={!selecionados.length} />
          </div>
        </div>
      </div>
      <Popover titulo="Filtros" aberto={pop} aoFechar={() => setPop(false)} largura={380}
        rodape={<Botao aoClicar={() => { setPop(false); void carregar({ filtros }); }}>OK</Botao>}>
        <CamposFiltroFunc filtro={filtros.func} aoMudar={(f) => setFiltros({ ...filtros, func: f })} />
        <Linha rotulo="Evento"><Selecao valor={filtros.evento} vazio="Todos" opcoes={eventos.map((e) => [Number(e.id), String(e.descricao ?? "")] as Opcao)} aoMudar={(v) => setFiltros({ ...filtros, evento: v })} /></Linha>
        <Linha rotulo="Observação"><CampoTexto valor={filtros.obs} aoMudar={(v) => setFiltros({ ...filtros, obs: v })} /></Linha>
        <Linha rotulo="Pesquisar"><Selecao valor={filtros.qualquerParte ? "q" : "i"} opcoes={[["i", "Início do campo"], ["q", "Qualquer parte do campo"]]} aoMudar={(v) => setFiltros({ ...filtros, qualquerParte: v === "q" })} /></Linha>
        <Linha rotulo="Ordenação"><Selecao valor={filtros.ordem} largura={110} opcoes={[["nome", "Nome"], ["data", "Data"], ["evento", "Evento"]]} aoMudar={(v) => v && setFiltros({ ...filtros, ordem: v })} /></Linha>
      </Popover>
    </div>
  );
}

const numTela = (v: unknown) => (typeof v === "number" ? fmtNumero(v) : "");

function FormEvento() {
  const janela = useJanela();
  const { registro, funcionario_id, funcionarios, dia } = janela.params as { registro?: Registro; funcionario_id?: number; funcionarios: Funcionario[]; dia: string };
  const [func, setFunc] = useState<number | undefined>(registro ? Number(registro.funcionario_id) : funcionario_id);
  const [todos, setTodos] = useState(false);
  const [data, setData] = useState(registro ? bancoParaDia(registro.data) : dia);
  const [eventos, setEventos] = useState<Registro[]>([]);
  const [evento, setEvento] = useState<number | "">(registro ? Number(registro.evento_id) : "");
  const [obs, setObs] = useState(String(registro?.obs ?? ""));
  const [qtd, setQtd] = useState(numTela(registro?.quantidade));
  const [unit, setUnit] = useState(numTela(registro?.unidade));
  const [total, setTotal] = useState(numTela(registro?.total));
  const [totalEditado, setTotalEditado] = useState(false);
  useEffect(() => { void dbListar("eventos").then(setEventos).catch(mostrarErro); }, []);

  const recalcular = (q = qtd, u = unit) => {
    const a = numeroBr(q), b = numeroBr(u);
    if (!totalEditado && a !== null && b !== null) setTotal(fmtNumero(a * b));
  };
  function escolherEvento(v: number | "") {
    setEvento(v);
    const e = eventos.find((x) => x.id === v);
    if (!e) return;
    if (!obs.trim()) setObs(String(e.descricao ?? "").slice(0, 50));
    if (!unit && typeof e.padrao_unitario === "number") { const u = fmtNumero(e.padrao_unitario); setUnit(u); recalcular(qtd, u); }
  }
  async function pesquisar() {
    const id = await janela.abrirModal<number>("mov:pesquisar", { funcionarios });
    if (id) setFunc(id);
  }
  async function ok() {
    if (!todos && !func) return void (await avisar("Informe o funcionário."));
    if (!data) return void (await avisar("Informe a data."));
    if (evento === "") return void (await avisar("Informe o evento."));
    const [q, u, t] = [numeroBr(qtd), numeroBr(unit), numeroBr(total)];
    if ([qtd, unit, total].some((s, k) => s.trim() && [q, u, t][k] === null)) return void (await avisar("Valor numérico inválido."));
    try {
      const alvos = todos ? funcionarios.map((f) => f.id) : [func!];
      for (const f of alvos) {
        const r = await dbSalvar("eventos_registros", { ...(registro && !todos ? { id: registro.id } : {}), evento_id: evento, funcionario_id: f, data: diaParaBanco(data), obs: obs || null, quantidade: q, unidade: u, total: t });
        await registrarLog(registro && !todos ? 46 : 45, `ID ${r.id}`);
      }
      janela.fechar(true);
    } catch (e) { await mostrarErro(e); }
  }
  const nome = funcionarios.find((f) => f.id === func)?.nome ?? "";
  return (
    <div className="mov-dialogo">
      <div className="titulo-dlg">{registro ? "Alterar" : "Incluir"}</div>
      <Linha rotulo="Funcionário">
        <CampoTexto valor={nome} somenteLeitura desabilitado={todos} largura={260} aoMudar={() => {}} />
        <button className="mov-seta" style={{ color: "#555" }} disabled={todos} onClick={() => void pesquisar()}><Search size={16} /></button>
      </Linha>
      {!registro && <Linha><Caixa marcado={todos} aoMudar={setTodos}>Incluir para todos da lista de nomes</Caixa></Linha>}
      <Linha rotulo="Data"><CampoDia dia={data} aoMudar={setData} /></Linha>
      <Linha rotulo="Evento"><Selecao valor={evento} vazio="" largura={260} opcoes={eventos.map((e) => [Number(e.id), String(e.descricao ?? "")] as Opcao)} aoMudar={escolherEvento} /></Linha>
      <Linha rotulo="Observação"><CampoTexto valor={obs} tamanho={50} largura={260} aoMudar={setObs} /></Linha>
      <Linha rotulo="Quantidade"><span onBlur={() => recalcular()}><CampoNumero decimal valor={qtd} largura={90} aoMudar={setQtd} /></span></Linha>
      <Linha rotulo="Valor Unitário"><span onBlur={() => recalcular()}><CampoNumero decimal valor={unit} largura={90} aoMudar={setUnit} /></span></Linha>
      <Linha rotulo="Valor Total"><CampoNumero decimal valor={total} largura={90} aoMudar={(v) => { setTotal(v); setTotalEditado(true); }} /></Linha>
      <div className="rodape-botoes direita" style={{ padding: "8px 0 0", marginTop: "auto" }}>
        <Botao padrao aoClicar={() => void ok()}>OK</Botao>
        <Botao aoClicar={() => janela.fechar()}>Cancelar</Botao>
      </div>
    </div>
  );
}

function CopiarEvento() {
  const janela = useJanela();
  const registros = janela.params.registros as Registro[];
  const [vezes, setVezes] = useState("1");
  const [intervalo, setIntervalo] = useState("30");
  const [numerar, setNumerar] = useState(false);
  const [mesmoDia, setMesmoDia] = useState(false);
  async function ok() {
    const n = Number(vezes), d = Number(intervalo);
    if (!(n >= 1) || (!mesmoDia && !(d >= 1))) return void (await avisar("Informe a quantidade de cópias e o intervalo."));
    try {
      for (const r of registros) {
        for (const c of copiasEvento(bancoParaDia(r.data), String(r.obs ?? ""), n, d, mesmoDia, numerar)) {
          const novo = await dbSalvar("eventos_registros", { evento_id: r.evento_id, funcionario_id: r.funcionario_id, data: diaParaBanco(c.data), obs: c.obs.slice(0, 50) || null, quantidade: r.quantidade, unidade: r.unidade, total: r.total });
          await registrarLog(45, `ID ${novo.id}`);
        }
      }
      janela.fechar(true);
    } catch (e) { await mostrarErro(e); }
  }
  return (
    <div className="mov-dialogo">
      <div className="titulo-dlg">Copiar linhas selecionadas</div>
      <Linha rotulo="Copiar evento"><CampoNumero valor={vezes} largura={50} aoMudar={setVezes} /> vezes</Linha>
      <Linha rotulo="Intervalo"><CampoNumero valor={intervalo} largura={50} desabilitado={mesmoDia} aoMudar={setIntervalo} /> dias</Linha>
      <Linha><Caixa marcado={numerar} aoMudar={setNumerar}>Incluir numeração na observação</Caixa></Linha>
      <Linha><Caixa marcado={mesmoDia} aoMudar={setMesmoDia}>Forçar vencimento para o mesmo dia</Caixa></Linha>
      <div className="rodape-botoes direita" style={{ padding: "8px 0 0", marginTop: "auto" }}>
        <Botao padrao aoClicar={() => void ok()}>OK</Botao>
        <Botao aoClicar={() => janela.fechar()}>Cancelar</Botao>
      </div>
    </div>
  );
}

export const telas: DefTela[] = [
  { id: "mnu2LANC_EVE", titulo: "Lançamento de Eventos", icone: <FolderOpen size={16} />, largura: 1010, altura: 610, redimensionavel: true, componente: LancamentoEventos },
  { id: "mnu2LANC_EVE:form", titulo: "Lançamento de Eventos", icone: <FolderOpen size={16} />, largura: 440, altura: 340, componente: FormEvento },
  { id: "mnu2LANC_EVE:copiar", titulo: "Copiar evento", icone: <Copy size={16} />, largura: 360, altura: 230, componente: CopiarEvento },
];

