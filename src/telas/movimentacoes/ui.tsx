// Peças de interface comuns às telas de movimentação: botões-link, popover, data com calendário,
// barra de funcionário + período (spec 06 §0.9) e filtros de funcionários (§1.14).
import { ArrowLeft, ArrowRight, CalendarDays, Search, UserCog } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Botao, CampoData, CampoTexto, Linha, Selecao } from "../../componentes/Campos";
import { dbListar, type Registro } from "../../api";
import { avisar, mostrarErro } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { type FiltroFunc, type Funcionario, type Opcao, mesmoNumero, opcoes } from "./dados";
import { POSICOES, TITULOS_POSICAO, brParaDia, diaParaBr, horarioVigente } from "./regras";
import "./movimentacoes.css";

export function BotaoLink(p: { icone: ReactNode; texto: string; aoClicar: () => void; desabilitado?: boolean; titulo?: string }) {
  return (
    <button className="mov-link" disabled={p.desabilitado} title={p.titulo} onClick={p.aoClicar}>
      {p.icone}<span>{p.texto}</span>
    </button>
  );
}

/** Painel flutuante ancorado no canto superior direito da área da tela (abaixo do cabeçalho). */
export function Popover(p: { titulo: string; aberto: boolean; aoFechar: () => void; children: ReactNode; largura?: number; rodape?: ReactNode }) {
  if (!p.aberto) return null;
  return (
    <div className="mov-pop" style={{ right: 12, top: 46, width: p.largura }} onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); p.aoFechar(); } }}>
      <div className="titulo-pop">{p.titulo}</div>
      {p.children}
      <div className="rodape">{p.rodape}<Botao aoClicar={p.aoFechar}>Fechar</Botao></div>
    </div>
  );
}

/** Campo de data (dia "AAAA-MM-DD") com máscara e botão de calendário (seletor nativo do WebView). */
export function CampoDia(p: { dia: string; aoMudar: (dia: string) => void; desabilitado?: boolean }) {
  const [texto, setTexto] = useState(diaParaBr(p.dia));
  const cal = useRef<HTMLInputElement | null>(null);
  useEffect(() => setTexto(diaParaBr(p.dia)), [p.dia]);
  const confirmar = () => {
    const d = brParaDia(texto);
    if (d) p.aoMudar(d);
    else if (texto.replace(/\D/g, "") === "") p.aoMudar("");
    else setTexto(diaParaBr(p.dia));
  };
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 2, position: "relative" }} onBlur={confirmar} onKeyDown={(e) => e.key === "Enter" && confirmar()}>
      <CampoData valor={texto} aoMudar={setTexto} desabilitado={p.desabilitado} semCalendario />
      <button className="mov-seta" style={{ color: "#3a6ea5" }} disabled={p.desabilitado} title="Calendário" onClick={() => cal.current?.showPicker?.()}>
        <CalendarDays size={16} />
      </button>
      <input ref={cal} type="date" tabIndex={-1} value={p.dia} onChange={(e) => e.target.value && p.aoMudar(e.target.value)}
        style={{ position: "absolute", left: 0, bottom: 0, width: 1, height: 1, opacity: 0, pointerEvents: "none" }} />
    </span>
  );
}

/**
 * Barra "Período | Nº Folha | Nome | ← → | pesquisa | cadastro | Atualizar" (spec 06 §0.9).
 * `trocarFuncionario` deve fazer a checagem de pendências e recarregar.
 */
export function BarraFuncionario(p: {
  funcionarios: Funcionario[];
  funcId: number | null;
  trocarFuncionario: (id: number) => void;
  ini: string; fim: string;
  setIni: (d: string) => void; setFim: (d: string) => void;
  aoAtualizar: () => void;
  aoCadastroFechado?: () => void;
}) {
  const janela = useJanela();
  const atual = p.funcionarios.find((f) => f.id === p.funcId);
  const [folha, setFolha] = useState("");
  const [mini, setMini] = useState(false);
  useEffect(() => setFolha(String(atual?.n_folha ?? "")), [atual]);
  const i = p.funcionarios.findIndex((f) => f.id === p.funcId);

  async function porFolha() {
    if (mesmoNumero(folha, atual?.n_folha)) return;
    const f = p.funcionarios.find((x) => mesmoNumero(x.n_folha, folha));
    if (f) p.trocarFuncionario(f.id);
    else { await avisar("Funcionário não encontrado"); setFolha(String(atual?.n_folha ?? "")); }
  }
  async function pesquisar() {
    const id = await janela.abrirModal<number>("mov:pesquisar", { funcionarios: p.funcionarios });
    if (id) p.trocarFuncionario(id);
  }
  async function cadastro() {
    if (!atual) return;
    await janela.abrirModal("mnu2FUNCIONARIOS:form", { registro: atual });
    p.aoCadastroFechado?.();
  }

  return (
    <div className="mov-painel">
      <label className="topo">Período
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <CampoDia dia={p.ini} aoMudar={p.setIni} /> até <CampoDia dia={p.fim} aoMudar={p.setFim} />
        </span>
      </label>
      <label className="topo">Nº Folha
        <span onKeyDown={(e) => (e.key === "Enter" || e.key === "Tab") && void porFolha()} onBlur={() => void porFolha()}>
          <CampoTexto valor={folha} aoMudar={setFolha} tamanho={22} largura={110} />
        </span>
      </label>
      <label className="topo" style={{ flex: 1, minWidth: 200 }}>Nome
        <Selecao valor={p.funcId ?? ""} estilo={{ width: "100%" }}
          opcoes={p.funcionarios.map((f) => [f.id, f.nome] as [number, string])} aoMudar={(v) => v !== "" && p.trocarFuncionario(v)} />
      </label>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 4, height: 20 }}>
        <button className="mov-seta" title="Anterior" disabled={i <= 0} onClick={() => p.trocarFuncionario(p.funcionarios[i - 1].id)}><ArrowLeft size={14} /></button>
        <button className="mov-seta" title="Próximo" disabled={i < 0 || i >= p.funcionarios.length - 1} onClick={() => p.trocarFuncionario(p.funcionarios[i + 1].id)}><ArrowRight size={14} /></button>
        <button className="mov-seta" style={{ color: "#3a6ea5", font: "bold 13px var(--fonte)" }} title="Horário do funcionário" disabled={!atual} onClick={() => setMini(!mini)}>H</button>
        <button className="mov-seta" style={{ color: "#555" }} title="Pesquisar funcionário" onClick={() => void pesquisar()}><Search size={16} /></button>
        <button className="mov-seta" style={{ color: "#b07020" }} title="Cadastro do funcionário" disabled={!atual} onClick={() => void cadastro()}><UserCog size={16} /></button>
      </span>
      <Botao aoClicar={p.aoAtualizar}>Atualizar</Botao>
      {mini && atual && p.ini && <MiniHorario func={atual} dia={p.ini} aoFechar={() => setMini(false)} />}
    </div>
  );
}

const DIAS_MINI = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

/** Mini-horário "H" (spec 06 §0.9): grade do horário vigente do funcionário no dia, somente leitura. */
function MiniHorario(p: { func: Funcionario; dia: string; aoFechar: () => void }) {
  const [h, setH] = useState<{ numero: number | null; dias: Registro[] } | null>(null);
  useEffect(() => {
    void (async () => {
      const numero = horarioVigente(await dbListar("horarios_historicos", { funcionario_id: p.func.id }), p.dia, p.func.horario_num);
      setH({ numero, dias: numero ? await dbListar("horarios", { numero }, "dia_semana") : [] });
    })().catch(mostrarErro);
  }, [p.func, p.dia]);
  if (!h) return null;
  const n = h.dias.some((d) => POSICOES.slice(6).some((c) => d[c])) ? 10 : 6;
  const marcas = (d: Registro) => [d.compensado && "Comp", d.folga && "Folga", d.neutro && "Neutro"].filter(Boolean).join(", ");
  return (
    <div className="mov-pop mov-mini" style={{ right: 8, top: "100%" }} onKeyDown={(e) => e.key === "Escape" && p.aoFechar()}>
      <div className="titulo-pop">{h.numero ? `Horário ${h.numero} - ${String(h.dias[0]?.nome ?? "")}` : "Funcionário sem horário"}</div>
      {h.dias.length > 0 && (
        <table>
          <thead><tr><th />{TITULOS_POSICAO.slice(0, n).map((t) => <th key={t}>{t.replace("Entrada ", "Ent").replace("Saída ", "Sai")}</th>)}<th /></tr></thead>
          <tbody>
            {h.dias.map((d) => (
              <tr key={String(d.dia_semana)}>
                <th>{DIAS_MINI[Number(d.dia_semana) - 1]}</th>
                {POSICOES.slice(0, n).map((c) => <td key={c}>{String(d[c] ?? "")}</td>)}
                <td>{marcas(d)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="rodape"><Botao aoClicar={p.aoFechar}>Fechar</Botao></div>
    </div>
  );
}

/** Empresa, Departamento, Função e Tipo (spec 06 §1.14). */
export function CamposFiltroFunc(p: { filtro: FiltroFunc; aoMudar: (f: FiltroFunc) => void; semEmpresa?: boolean; ordenacao?: boolean }) {
  const [listas, setListas] = useState<{ emp: Opcao[]; dep: Opcao[]; fun: Opcao[] }>({ emp: [], dep: [], fun: [] });
  useEffect(() => {
    void Promise.all([opcoes("empresas", "nome"), opcoes("departamentos"), opcoes("funcoes")]).then(([emp, dep, fun]) => setListas({ emp, dep, fun })).catch(() => {});
  }, []);
  const set = <K extends keyof FiltroFunc>(k: K, v: FiltroFunc[K]) => p.aoMudar({ ...p.filtro, [k]: v });
  return (
    <>
      {!p.semEmpresa && <Linha rotulo="Empresa"><Selecao valor={p.filtro.empresa} vazio="Todas" opcoes={listas.emp} aoMudar={(v) => set("empresa", v)} /></Linha>}
      {!p.semEmpresa && <Linha rotulo="Departamento"><Selecao valor={p.filtro.departamento} vazio="Todos" opcoes={listas.dep} aoMudar={(v) => set("departamento", v)} /></Linha>}
      <Linha rotulo="Função"><Selecao valor={p.filtro.funcao} vazio="Todas" opcoes={listas.fun} aoMudar={(v) => set("funcao", v)} /></Linha>
      <Linha rotulo="Tipo"><Selecao valor={p.filtro.tipo} opcoes={[["todos", "Todos"], ["ativos", "Ativos"], ["demitidos", "Demitidos"]]} aoMudar={(v) => v && set("tipo", v)} /></Linha>
      {p.ordenacao && <Linha rotulo="Ordenação"><Selecao valor={p.filtro.ordem} opcoes={[["nome", "Nome"], ["n_folha", "Nº Folha"], ["departamento", "Departamento"]]} aoMudar={(v) => v && set("ordem", v)} /></Linha>}
    </>
  );
}

/** Lista simples com seleção (diálogos de colunas, listas de envio). */
export function ListaSimples(p: { itens: string[]; sel: number; aoSelecionar: (i: number) => void; altura?: number; marcados?: boolean[]; aoMarcar?: (i: number) => void }) {
  return (
    <div className="mov-lista" style={{ height: p.altura ?? 200 }}>
      {p.itens.map((t, i) => (
        <div key={i} className={i === p.sel ? "sel" : undefined} onMouseDown={() => p.aoSelecionar(i)}>
          {p.marcados && <input type="checkbox" checked={p.marcados[i]} onChange={() => p.aoMarcar?.(i)} style={{ margin: "0 4px 0 0", verticalAlign: "middle" }} />}
          {t}
        </div>
      ))}
    </div>
  );
}
