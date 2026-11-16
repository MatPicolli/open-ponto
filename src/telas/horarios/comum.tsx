// Componentes e acesso a dados privados das telas de horários/escalas/configurações.
// (Painel-diálogo embutido, lista de seções, grade editável, lista padrão, pesquisa de funcionário, configs.)
import { CheckCheck, X } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { dbListar, dbLote, type Operacao, type Registro } from "../../api";
import { Botao, CampoTexto } from "../../componentes/Campos";
import { mascarar } from "../../componentes/formato";
import { CabecalhoTela, Grid, type ColunaGrid } from "../../componentes/Grid";
import { mostrarErro } from "../../shell/dialogos";
import { registrarLog } from "../../sessao";
import "./horarios.css";

/**
 * Painel-diálogo embutido (spec 05 §1.4): sem barra de título, centralizado sobre a janela, modal em relação a ela.
 * `livre` = não bloqueia a janela (painel do "Tipo", que pinta as células do grid de trás).
 */
export function Painel(p: {
  titulo?: string; largura: number; altura?: number; aoFechar: () => void; children: ReactNode;
  rodape?: ReactNode; livre?: boolean; estilo?: CSSProperties;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("input:not([disabled]),select:not([disabled]),textarea")?.focus();
  }, []);
  const painel = (
    <div ref={ref} className="hz-painel" style={{ width: p.largura, height: p.altura, ...p.estilo }}
      onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); p.aoFechar(); } }}>
      {p.titulo && <div className="hz-painel-titulo">{p.titulo}</div>}
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>{p.children}</div>
      {p.rodape && <div className="hz-rodape">{p.rodape}</div>}
    </div>
  );
  return p.livre ? painel : <div className="hz-fundo">{painel}</div>;
}

/** Lista lateral de seções (Opções do horário, Extras, Configurações Especiais). */
export function ListaSecoes(p: { itens: string[]; sel: number; aoSelecionar: (i: number) => void; largura?: number }) {
  return (
    <div className="hz-secoes" style={{ width: p.largura ?? 150 }} tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "ArrowDown") { e.preventDefault(); p.aoSelecionar(Math.min(p.itens.length - 1, p.sel + 1)); }
        if (e.key === "ArrowUp") { e.preventDefault(); p.aoSelecionar(Math.max(0, p.sel - 1)); }
      }}>
      {p.itens.map((t, i) => <div key={t} className={i === p.sel ? "sel" : undefined} onMouseDown={() => p.aoSelecionar(i)}>{t}</div>)}
    </div>
  );
}

/** Botão-link do cabeçalho: ícone + texto (Opções, Descanso, Extras, Tipo, Filtros, Salvar...). */
export function BotaoIcone(p: { icone: ReactNode; texto: string; aoClicar: () => void; desabilitado?: boolean }) {
  return (
    <button className="hz-botao-icone" disabled={p.desabilitado} onClick={p.aoClicar}>
      {p.icone}<span>{p.texto}</span>
    </button>
  );
}

/** Campo numérico com setas (spin). */
export function Spin(p: { valor: number; min: number; max: number; aoMudar: (v: number) => void; desabilitado?: boolean; largura?: number }) {
  const ajustar = (v: number) => p.aoMudar(Math.max(p.min, Math.min(p.max, v)));
  return (
    <span className="hz-spin">
      <input className="campo" style={{ width: p.largura ?? 50 }} value={p.valor} disabled={p.desabilitado}
        onChange={(e) => /^\d*$/.test(e.target.value) && ajustar(Number(e.target.value || p.min))} />
      <span className="seta">
        <button disabled={p.desabilitado} onClick={() => ajustar(p.valor + 1)}>▲</button>
        <button disabled={p.desabilitado} onClick={() => ajustar(p.valor - 1)}>▼</button>
      </span>
    </span>
  );
}

/** Checkbox com rótulo que pode quebrar linha (alinhado ao topo). */
export function Marca(p: { marcado: boolean; aoMudar: (v: boolean) => void; children: ReactNode; desabilitado?: boolean; estilo?: CSSProperties }) {
  return (
    <div className="hz-ck" style={p.estilo}>
      <label style={{ display: "inline-flex", color: p.desabilitado ? "#a0a0a0" : undefined }}>
        <input type="checkbox" checked={p.marcado} disabled={p.desabilitado} onChange={(e) => p.aoMudar(e.target.checked)} />
        <span>{p.children}</span>
      </label>
    </div>
  );
}

export function Radio(p: { marcado: boolean; aoMarcar: () => void; children: ReactNode; desabilitado?: boolean; nome: string }) {
  return (
    <div className="hz-ck">
      <label style={{ display: "inline-flex", color: p.desabilitado ? "#a0a0a0" : undefined }}>
        <input type="radio" name={p.nome} checked={p.marcado} disabled={p.desabilitado} onChange={(e) => e.target.checked && p.aoMarcar()} />
        <span>{p.children}</span>
      </label>
    </div>
  );
}

// ---------- Grade editável ----------
export type Celula = {
  valor: string;
  aoMudar?: (v: string) => void;
  /** hora = máscara 99:99; num = só dígitos; x = clique alterna "X"; texto = livre; fixo = só mostra. */
  tipo?: "hora" | "num" | "x" | "texto" | "fixo";
  desab?: boolean;
  classe?: string;
  estilo?: CSSProperties;
  aoClicar?: (e: React.MouseEvent) => boolean | void; // true = consumiu o clique (pincel do Tipo)
  aoBotaoDireito?: () => void;
};

/** Grade com rótulo por linha e células editáveis; Enter avança para a próxima célula. */
export function GradeEdit(p: { colunas: { titulo: ReactNode; largura: number }[]; linhas: { rotulo: ReactNode; aoClicarRotulo?: () => void; celulas: Celula[] }[]; largRotulo?: number; estilo?: CSSProperties }) {
  const tab = useRef<HTMLTableElement | null>(null);
  function avancar(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const todos = [...(tab.current?.querySelectorAll<HTMLInputElement>("input:not([disabled])") ?? [])];
    todos[todos.indexOf(e.currentTarget) + 1]?.focus();
  }
  return (
    <table ref={tab} className="hz-grade" style={{ width: p.colunas.reduce((t, c) => t + c.largura, p.largRotulo ?? 100), ...p.estilo }}>
      <colgroup>
        {p.largRotulo !== 0 && <col style={{ width: p.largRotulo ?? 100 }} />}
        {p.colunas.map((c, i) => <col key={i} style={{ width: c.largura }} />)}
      </colgroup>
      <thead><tr>{p.largRotulo !== 0 && <th />}{p.colunas.map((c, i) => <th key={i}>{c.titulo}</th>)}</tr></thead>
      <tbody>
        {p.linhas.map((l, i) => (
          <tr key={i}>
            {p.largRotulo !== 0 && <td className="rot" onClick={l.aoClicarRotulo}>{l.rotulo}</td>}
            {l.celulas.map((c, j) => {
              const tipo = c.tipo ?? "texto";
              const props = {
                className: [c.classe, c.desab && "desab", tipo === "x" && "x", tipo === "fixo" && "txt"].filter(Boolean).join(" ") || undefined,
                style: c.estilo,
                onMouseDown: (e: React.MouseEvent) => { if (e.button === 0 && c.aoClicar?.(e)) e.preventDefault(); },
                onContextMenu: c.aoBotaoDireito ? (e: React.MouseEvent) => { e.preventDefault(); c.aoBotaoDireito!(); } : undefined,
              };
              if (tipo === "fixo") return <td key={j} {...props}>{c.valor}</td>;
              if (tipo === "x") return <td key={j} {...props} onClick={() => !c.desab && c.aoMudar?.(c.valor ? "" : "X")}>{c.valor}</td>;
              return (
                <td key={j} {...props}>
                  <input value={c.valor} disabled={c.desab || !c.aoMudar} onKeyDown={avancar} onFocus={(e) => e.target.select()}
                    style={c.estilo}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (tipo === "hora") c.aoMudar?.(mascarar(v, "99:99"));
                      else if (tipo === "num") { if (/^\d*$/.test(v)) c.aoMudar?.(v); }
                      else c.aoMudar?.(v);
                    }} />
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ---------- Lista padrão (Dados Gerais) ----------
export function ListaPadrao<T>(p: {
  icone: ReactNode; titulo: string; linhas: T[]; colunas: ColunaGrid<T>[]; sel: number; aoSelecionar: (i: number) => void;
  aoIncluir: () => void; aoAlterar: () => void; aoExcluir: () => void; aoFechar: () => void; extras?: ReactNode; abaixo?: ReactNode;
}) {
  const vazio = p.linhas.length === 0;
  return (
    <>
      <CabecalhoTela icone={p.icone} titulo={p.titulo} sub="Dados Gerais" />
      <div style={{ display: "flex", flex: 1, minHeight: 0, paddingBottom: 8 }}>
        <div className="coluna-botoes">
          <Botao padrao aoClicar={p.aoIncluir}>Incluir</Botao>
          <Botao desabilitado={vazio} aoClicar={p.aoAlterar}>Alterar</Botao>
          <Botao desabilitado={vazio} aoClicar={p.aoExcluir}>Excluir</Botao>
          {p.extras}
          <Botao aoClicar={p.aoFechar}>Fechar</Botao>
          {p.abaixo}
        </div>
        <div style={{ flex: 1, display: "flex", marginRight: 8 }}>
          <Grid linhas={p.linhas} colunas={p.colunas} selecionada={p.sel} aoSelecionar={p.aoSelecionar}
            aoAbrir={() => !vazio && p.aoAlterar()} aoExcluir={() => !vazio && p.aoExcluir()} estilo={{ flex: 1 }} />
        </div>
      </div>
    </>
  );
}

// ---------- Listas de apoio ----------
export type HorarioResumo = { numero: number; nome: string };

/** Horários cadastrados (um por número), ordenados por número. */
export async function listarHorarios(): Promise<HorarioResumo[]> {
  const rs = await dbListar<{ numero: number; nome: string | null }>("horarios", { dia_semana: 1 }, "numero");
  return rs.map((r) => ({ numero: r.numero, nome: r.nome ?? "" }));
}
export const rotuloHorario = (h: HorarioResumo) => `${h.numero} - ${h.nome}`;
export const opcoesHorarios = (hs: HorarioResumo[]): [number, string][] => hs.map((h) => [h.numero, rotuloHorario(h)]);

export function useHorarios(): HorarioResumo[] {
  const [hs, setHs] = useState<HorarioResumo[]>([]);
  useEffect(() => { listarHorarios().then(setHs).catch(mostrarErro); }, []);
  return hs;
}

// ---------- Configs (tabela `configs`, valores texto; booleanos "True"/"False") ----------
export async function lerConfigs(): Promise<Record<string, string | null>> {
  const rs = await dbListar<{ nome: string; valor: string | null }>("configs");
  return Object.fromEntries(rs.map((r) => [r.nome, r.valor]));
}

/** Grava só as chaves que mudaram, cada uma com log 63 (obs = nome da chave). Devolve quantas gravou. */
export async function gravarConfigs(novos: Record<string, string | null>, originais: Record<string, string | null>): Promise<number> {
  const ops: Operacao[] = [];
  for (const [nome, valor] of Object.entries(novos)) {
    const v = valor === "" ? null : valor;
    if ((originais[nome] ?? null) !== v) ops.push({ op: "salvar", tabela: "configs", registro: { nome, valor: v } });
  }
  if (!ops.length) return 0;
  await dbLote(ops);
  for (const o of ops) if (o.op === "salvar") await registrarLog(63, String(o.registro.nome));
  return ops.length;
}

// ---------- Checklist (marcar/desmarcar todos) ----------
export function Checklist(p: { itens: { chave: string | number; texto: string }[]; marcados: Set<string | number>; aoMudar: (m: Set<string | number>) => void; altura?: number; largura?: number }) {
  const [sel, setSel] = useState(0);
  const alternar = (k: string | number) => {
    const m = new Set(p.marcados);
    if (m.has(k)) m.delete(k); else m.add(k);
    p.aoMudar(m);
  };
  return (
    <div style={{ display: "flex", gap: 4 }}>
      <div className="hz-lista" style={{ width: p.largura ?? 250, height: p.altura ?? 140 }}>
        {p.itens.map((it, i) => (
          <div key={it.chave} className={i === sel ? "sel" : undefined} onMouseDown={() => setSel(i)}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
              <input type="checkbox" checked={p.marcados.has(it.chave)} onChange={() => alternar(it.chave)} />{it.texto}
            </label>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <button className="hz-icone" title="Marcar todos" onClick={() => p.aoMudar(new Set(p.itens.map((i) => i.chave)))}><CheckCheck size={16} color="#2e9b2e" /></button>
        <button className="hz-icone" title="Desmarcar todos" onClick={() => p.aoMudar(new Set())}><X size={16} color="#d32f2f" /></button>
      </div>
    </div>
  );
}

// ---------- Funcionário (pesquisa compartilhada "pesquisa-funcionario", spec 05 §4.8) ----------
export type FuncResumo = { id: number; n_folha: string | null; nome: string | null } & Registro;

/** Abre a pesquisa rápida de funcionários e devolve o registro escolhido (undefined = cancelado). */
export async function pesquisarFuncionario(abrirModal: <T>(tela: string, params?: Record<string, unknown>) => Promise<T | undefined>): Promise<FuncResumo | undefined> {
  const id = await abrirModal<number>("pesquisa-funcionario");
  if (id === undefined) return undefined;
  return (await dbListar<FuncResumo>("funcionarios", { id }))[0];
}

/** Pergunta por um texto (substitui o InputBox do original). */
export function PedirTexto(p: { pergunta: string; tamanho?: number; aoConfirmar: (t: string) => void; aoFechar: () => void }) {
  const [t, setT] = useState("");
  return (
    <Painel largura={360} aoFechar={p.aoFechar}
      rodape={<><Botao padrao aoClicar={() => p.aoConfirmar(t.trim())}>OK</Botao><Botao aoClicar={p.aoFechar}>Cancelar</Botao></>}>
      <div style={{ marginBottom: 14 }}>{p.pergunta}</div>
      <CampoTexto valor={t} tamanho={p.tamanho} largura={330} aoMudar={setT} />
    </Painel>
  );
}

/** Executa e mostra erro; para handlers de botão. */
export async function tentar(f: () => Promise<unknown>) {
  try { await f(); } catch (e) { await mostrarErro(e); }
}
