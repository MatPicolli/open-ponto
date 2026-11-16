// Componentes dos diálogos de filtro dos relatórios (spec 08 §2): moldura "Relatórios | Nome",
// período, funcionário (binóculo/borracha), combos de cadastro, listas de marcar e listas duplas.
import { ArrowLeft, ArrowRight, Check, ChevronsLeft, ChevronsRight, Eraser, FolderOpen, Search, X } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Botao, CampoData, CampoHora, CampoTexto, Linha, Selecao } from "../../../componentes/Campos";
import { normalizar } from "../../../componentes/formato";
import { CabecalhoTela, Grid } from "../../../componentes/Grid";
import { mostrarErro, useOcupado } from "../../../shell/dialogos";
import { useJanela } from "../../../shell/mdi";
import { carregarCadastros, listaHorarios, nomeEmpresa, type Cadastros } from "./dados";
import { NOME_DIA, type Comparador } from "./regras";

export const ICONE_REL = <FolderOpen size={30} color="#d9a227" fill="#f6d36b" />;

/** Moldura padrão: cabeçalho, painel com os campos, OK/Fechar no rodapé à esquerda. Enter = OK. */
export function JanelaRelatorio(p: { titulo: string; aoOk: () => Promise<unknown> | void; children: ReactNode; textoOk?: string; extraRodape?: ReactNode }) {
  const { fechar } = useJanela();
  const { ocupado, executar } = useOcupado();
  const ok = () => { if (!ocupado) void executar(async () => { await p.aoOk(); }); };
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}
      onKeyDown={(e) => { if (e.key === "Enter" && (e.target as HTMLElement).tagName !== "TEXTAREA" && (e.target as HTMLElement).tagName !== "BUTTON") { e.preventDefault(); ok(); } }}>
      <CabecalhoTela icone={ICONE_REL} titulo="Relatórios" sub={p.titulo} />
      <div className="painel" style={{ flex: 1, margin: "0 12px", padding: "12px 16px", overflow: "auto" }}>{p.children}</div>
      <div className="rodape-botoes">
        <Botao padrao desabilitado={ocupado} aoClicar={ok}>{p.textoOk ?? "OK"}</Botao>
        <Botao aoClicar={() => fechar()}>Fechar</Botao>
        {p.extraRodape}
      </div>
    </div>
  );
}

/** Cadastros carregados uma vez ao abrir o diálogo. */
export function useCadastros(): Cadastros | null {
  const [c, setC] = useState<Cadastros | null>(null);
  useEffect(() => { carregarCadastros().then(setC, mostrarErro); }, []);
  return c;
}

export function Periodo(p: { rotulo?: string; de: string; ate: string; aoMudar: (de: string, ate: string) => void; desabilitado?: boolean; antes?: ReactNode }) {
  return (
    <Linha rotulo={p.rotulo ?? "Período"} largura={110}>
      {p.antes}
      <CampoData valor={p.de} desabilitado={p.desabilitado} aoMudar={(v) => p.aoMudar(v, p.ate)} />
      <span style={{ margin: "0 14px" }}>até</span>
      <CampoData valor={p.ate} desabilitado={p.desabilitado} aoMudar={(v) => p.aoMudar(p.de, v)} />
    </Linha>
  );
}

/** Caixa somente leitura + binóculo (pesquisa) + borracha (limpa). */
export function CampoFuncionario(p: { cad: Cadastros | null; valor: number | null; aoMudar: (id: number | null) => void; largura?: number }) {
  const { abrirModal } = useJanela();
  const nome = p.cad?.funcionarios.find((f) => f.id === p.valor)?.nome ?? "";
  async function pesquisar() {
    const id = await abrirModal<number>(ID_PESQUISA);
    if (id) p.aoMudar(id);
  }
  return (
    <Linha rotulo="Funcionário" largura={110}>
      <input className="campo" readOnly value={nome} style={{ width: p.largura ?? 240, background: "var(--input-desab)" }} />
      <button className="botao" style={{ minWidth: 0, width: 24, padding: 0 }} title="Pesquisar funcionário" onClick={() => void pesquisar()}><Search size={14} /></button>
      <button className="botao" style={{ minWidth: 0, width: 24, padding: 0 }} title="Limpar" onClick={() => p.aoMudar(null)}><Eraser size={14} color="#c0392b" /></button>
    </Linha>
  );
}

export type TipoCombo = "empresa" | "departamento" | "funcao" | "horario";

/** Combo de cadastro com "Todas"/"Todos" no topo (§1.7.2). Valor "" = sem filtro. */
export function ComboCadastro(p: { tipo: TipoCombo; cad: Cadastros | null; valor: number | ""; aoMudar: (v: number | "") => void; rotulo?: string; largura?: number; semTodos?: boolean }) {
  const c = p.cad;
  const opcoes: [number, string][] = !c ? [] :
    p.tipo === "empresa" ? c.empresas.map((e) => [e.id, e.nome]) :
    p.tipo === "departamento" ? c.departamentos.map((d) => [d.id, d.descricao]) :
    p.tipo === "funcao" ? c.funcoes.map((d) => [d.id, d.descricao]) :
    listaHorarios(c).map(([n, nome]) => [n, `${n} - ${nome}`]);
  const rotulos = { empresa: "Empresa", departamento: "Departamento", funcao: "Função", horario: "Horário" };
  const todos = p.tipo === "empresa" || p.tipo === "funcao" ? "Todas" : "Todos";
  return (
    <Linha rotulo={p.rotulo ?? rotulos[p.tipo]} largura={110}>
      <Selecao largura={p.largura ?? 240} valor={p.valor} aoMudar={p.aoMudar} opcoes={opcoes} vazio={p.semTodos ? undefined : todos} />
    </Linha>
  );
}

/** Lista com caixas de seleção e botões marcar/desmarcar todas. */
export function CheckList<V extends string | number>(p: { itens: [V, string][]; marcados: V[]; aoMudar: (m: V[]) => void; largura?: number; altura?: number; desabilitado?: boolean }) {
  const set = new Set(p.marcados);
  return (
    <div style={{ display: "flex", gap: 6 }}>
      <div className="grid" style={{ width: p.largura ?? 240, height: p.altura ?? 120, padding: 2, opacity: p.desabilitado ? 0.6 : 1 }}>
        {p.itens.map(([v, t]) => (
          <label key={String(v)} style={{ display: "flex", alignItems: "center", gap: 4, whiteSpace: "nowrap" }}>
            <input type="checkbox" disabled={p.desabilitado} checked={set.has(v)}
              onChange={(e) => p.aoMudar(e.target.checked ? [...p.marcados, v] : p.marcados.filter((x) => x !== v))} />
            {t}
          </label>
        ))}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <button className="botao" disabled={p.desabilitado} style={{ minWidth: 0, width: 24, padding: 0 }} title="Marcar todas" onClick={() => p.aoMudar(p.itens.map(([v]) => v))}><Check size={14} color="#2e9b2e" /></button>
        <button className="botao" disabled={p.desabilitado} style={{ minWidth: 0, width: 24, padding: 0 }} title="Desmarcar todas" onClick={() => p.aoMudar([])}><X size={14} color="#d32f2f" /></button>
      </div>
    </div>
  );
}

/** domingo … sábado + feriados; valores 1..7 (1 = segunda, como `horarios.dia_semana`) e 8 = feriados. */
export const ITENS_DIAS: [number, string][] = [[7, NOME_DIA[7]], [1, NOME_DIA[1]], [2, NOME_DIA[2]], [3, NOME_DIA[3]], [4, NOME_DIA[4]], [5, NOME_DIA[5]], [6, NOME_DIA[6]], [8, "feriados"]];

/** Disponíveis | → ⇉ ← ⇇ | Selecionadas. Duplo clique move. */
export function ListaDupla<V extends string | number>(p: { itens: [V, string][]; selecionados: V[]; aoMudar: (s: V[]) => void; altura?: number; largura?: number }) {
  const [marcaD, setMarcaD] = useState<V | null>(null);
  const [marcaS, setMarcaS] = useState<V | null>(null);
  const sel = new Set(p.selecionados);
  const disp = p.itens.filter(([v]) => !sel.has(v));
  const escolhidos = p.selecionados.map((v) => p.itens.find(([x]) => x === v)).filter((x): x is [V, string] => !!x);
  const add = (v: V | null) => v !== null && !sel.has(v) && p.aoMudar([...p.selecionados, v]);
  const tirar = (v: V | null) => v !== null && p.aoMudar(p.selecionados.filter((x) => x !== v));
  const lista = (itens: [V, string][], marca: V | null, setMarca: (v: V) => void, duplo: (v: V) => void) => (
    <div className="grid" style={{ width: p.largura ?? 130, height: p.altura ?? 160 }}>
      {itens.map(([v, t]) => (
        <div key={String(v)} onMouseDown={() => setMarca(v)} onDoubleClick={() => duplo(v)}
          style={{ padding: "1px 3px", whiteSpace: "nowrap", background: marca === v ? "var(--sel-lista-foco)" : undefined, color: marca === v ? "#fff" : undefined }}>{t}</div>
      ))}
    </div>
  );
  const b = (titulo: string, icone: ReactNode, f: () => void) => <button className="botao" style={{ minWidth: 0, width: 26, padding: 0 }} title={titulo} onClick={f}>{icone}</button>;
  return (
    <div style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
      <div><div>Disponíveis</div>{lista(disp, marcaD, setMarcaD, (v) => add(v))}</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 50 }}>
        {b("Adicionar", <ArrowRight size={14} color="#2e9b2e" />, () => add(marcaD))}
        {b("Adicionar todas", <ChevronsRight size={14} color="#2e9b2e" />, () => p.aoMudar(p.itens.map(([v]) => v)))}
        {b("Remover", <ArrowLeft size={14} color="#2e9b2e" />, () => tirar(marcaS))}
        {b("Remover todas", <ChevronsLeft size={14} color="#2e9b2e" />, () => p.aoMudar([]))}
      </div>
      <div><div>Selecionadas</div>{lista(escolhidos, marcaS, setMarcaS, (v) => tirar(v))}</div>
    </div>
  );
}

export type ComparadorTela = { ativo: boolean; op: "superior" | "inferior"; hora: string };
export const comparadorVazio = (): ComparadorTela => ({ ativo: false, op: "superior", hora: "" });

/** [ ] rótulo · superior/inferior · a [HH:MM] horas no dia (§2). */
export function CampoComparador(p: { rotulo: string; valor: ComparadorTela; aoMudar: (v: ComparadorTela) => void }) {
  const v = p.valor;
  return (
    <div className="linha-campo">
      <label style={{ display: "inline-flex", alignItems: "center", gap: 4, width: 230 }}>
        <input type="checkbox" checked={v.ativo} onChange={(e) => p.aoMudar({ ...v, ativo: e.target.checked })} />{p.rotulo}
      </label>
      <Selecao largura={85} desabilitado={!v.ativo} valor={v.op} aoMudar={(op) => p.aoMudar({ ...v, op: op || "superior" })} opcoes={[["superior", "superior"], ["inferior", "inferior"]]} />
      <span>a</span>
      <CampoHora desabilitado={!v.ativo} valor={v.hora} aoMudar={(hora) => p.aoMudar({ ...v, hora })} />
      <span>horas no dia</span>
    </div>
  );
}

export function paraComparador(v: ComparadorTela): Comparador | string {
  if (!v.ativo) return { ativo: false, op: v.op, limite: 0 };
  const m = /^(\d{2}):(\d{2})$/.exec(v.hora);
  if (!m || +m[2] > 59) return "Informe a quantidade de horas no formato HH:MM.";
  return { ativo: true, op: v.op, limite: +m[1] * 60 + +m[2] };
}

// ---------- Pesquisa de funcionários (modal) ----------

const ID_PESQUISA = "relatorios:pesquisa-funcionario";

function PesquisaFuncionario() {
  const { fechar } = useJanela();
  const cad = useCadastros();
  const [texto, setTexto] = useState("");
  const [sel, setSel] = useState(0);
  const linhas = useMemo(() => (cad?.funcionarios ?? []).filter((f) => !f.invisivel &&
    (normalizar(f.nome).includes(normalizar(texto)) || String(f.n_folha ?? "").includes(texto.trim()))), [cad, texto]);
  const escolher = (i: number) => linhas[i] && fechar(linhas[i].id);
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0, padding: "8px 12px", gap: 6 }}>
      <Linha rotulo="Pesquisar" largura={70}>
        <CampoTexto autoFocus largura={300} valor={texto} aoMudar={(v) => { setTexto(v); setSel(0); }} />
      </Linha>
      <Grid estilo={{ flex: 1 }} linhas={linhas} selecionada={sel} aoSelecionar={setSel} aoAbrir={escolher}
        colunas={[
          { titulo: "Nº Folha", largura: 80, valor: (f) => f.n_folha ?? "" },
          { titulo: "Nome", largura: 260, valor: (f) => f.nome },
          { titulo: "Empresa", valor: (f) => (cad ? nomeEmpresa(cad, f.empresa_id) : "") },
        ]} />
      <div className="rodape-botoes" style={{ padding: 0 }}>
        <Botao padrao aoClicar={() => escolher(sel)}>OK</Botao>
        <Botao aoClicar={() => fechar()}>Fechar</Botao>
      </div>
    </div>
  );
}

export const telaPesquisa = { id: ID_PESQUISA, titulo: "Pesquisar Funcionário", largura: 560, altura: 420, componente: PesquisaFuncionario };
