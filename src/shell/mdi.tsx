// Gerenciador de janelas filhas (MDI) dentro da área cliente da janela principal.
// Spec de telas §3: uma instância por tela, janelas móveis/redimensionáveis,
// minimizar/maximizar, formulários modais em relação à janela que os abriu.
import { Minus, Square, X, Copy } from "lucide-react";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { avisar } from "./dialogos";
import type { DefTela } from "../telas/registro"; // só o tipo: evita ciclo registro -> telas -> mdi

type Janela = {
  chave: number;
  def: DefTela;
  params: Record<string, unknown>;
  titulo: string;
  x: number; y: number; w: number; h: number;
  z: number;
  min: boolean; max: boolean;
  pai?: number; // janela bloqueada enquanto esta estiver aberta
  resolver?: (r: unknown) => void;
  antesDeFechar?: () => Promise<boolean> | boolean;
};

type Mdi = {
  janelas: Janela[];
  ativa?: number;
  abrir: (tela: string, params?: Record<string, unknown>) => void;
  ativar: (chave: number) => void;
  fecharTodas: () => Promise<void>;
};

const CtxMdi = createContext<Mdi | null>(null);
export const useMdi = () => useContext(CtxMdi)!;

/** Contexto disponível para o conteúdo de cada janela. */
export type CtxJanela = {
  params: Record<string, unknown>;
  /** Fecha esta janela; `resultado` vai para quem a abriu com `abrirModal`. */
  fechar: (resultado?: unknown) => void;
  /** Abre outra tela como modal desta (bloqueia esta até fechar) e espera o resultado. */
  abrirModal: <T = unknown>(tela: string, params?: Record<string, unknown>) => Promise<T | undefined>;
  /** Abre outra tela normal (não modal). */
  abrir: (tela: string, params?: Record<string, unknown>) => void;
  definirTitulo: (titulo: string) => void;
  /** Registra uma verificação antes de fechar pelo X (ex.: alterações não salvas). */
  aoFechar: (f: () => Promise<boolean> | boolean) => void;
};
const CtxDaJanela = createContext<CtxJanela | null>(null);
export const useJanela = () => useContext(CtxDaJanela)!;

let proximoZ = 1;

export function ProvedorMdi({ children, buscarTela }: { children: ReactNode; buscarTela: (id: string) => DefTela | undefined }) {
  const [janelas, setJanelas] = useState<Janela[]>([]);
  const area = useRef<HTMLDivElement | null>(null);
  const ref = useRef(janelas);
  ref.current = janelas;

  const ativar = useCallback((chave: number) => {
    setJanelas((js) => {
      // Uma janela com filha modal aberta passa a vez para a filha.
      let alvo = chave;
      for (let f = js.find((j) => j.pai === alvo); f; f = js.find((j) => j.pai === alvo)) alvo = f.chave;
      const z = ++proximoZ;
      return js.map((j) => (j.chave === alvo ? { ...j, z, min: false } : j));
    });
  }, []);

  const criar = useCallback((tela: string, params: Record<string, unknown>, pai?: number, resolver?: (r: unknown) => void) => {
    const def = buscarTela(tela);
    if (!def) {
      void avisar("Esta tela ainda não foi implementada nesta versão.");
      resolver?.(undefined);
      return;
    }
    const existente = ref.current.find((j) => j.def.id === def.id && pai === undefined && j.pai === undefined);
    if (existente) {
      setJanelas((js) => js.map((j) => (j.chave === existente.chave ? { ...j, params } : j)));
      ativar(existente.chave);
      return;
    }
    const r = area.current?.getBoundingClientRect();
    // +10: a moldura de vidro do tema (padding e bordas do corpo, título 28px) come 10px em cada eixo;
    // largura/altura das telas foram medidas com a moldura antiga.
    const w = Math.min(def.largura + 10, (r?.width ?? 1200) - 16);
    const h = Math.min(def.altura + 10, (r?.height ?? 700) - 16);
    const janela: Janela = {
      // Derivado das janelas existentes: um contador de módulo pode repetir chaves após recarga a quente.
      chave: Math.max(0, ...ref.current.map((x) => x.chave)) + 1, def, params, titulo: def.titulo,
      x: Math.max(8, ((r?.width ?? w) - w) / 2), y: Math.max(8, ((r?.height ?? h) - h) / 2), w, h,
      z: ++proximoZ, min: false, max: false, pai, resolver,
    };
    setJanelas((js) => [...js, janela]);
  }, [ativar, buscarTela]);

  const fechar = useCallback((chave: number, resultado?: unknown) => {
    const j = ref.current.find((x) => x.chave === chave);
    // Filhas modais desta janela fecham junto (sem resultado).
    ref.current.filter((x) => x.pai === chave).forEach((f) => f.resolver?.(undefined));
    setJanelas((js) => js.filter((x) => x.chave !== chave && x.pai !== chave));
    j?.resolver?.(resultado);
    if (j?.pai) ativar(j.pai);
  }, [ativar]);

  const fecharTodas = useCallback(async () => {
    for (const j of [...ref.current].reverse()) {
      if (j.antesDeFechar && !(await j.antesDeFechar())) return;
      fechar(j.chave);
    }
  }, [fechar]);

  const mdi = useMemo<Mdi>(() => {
    const ativa = janelas.length ? janelas.reduce((a, b) => (b.z > a.z ? b : a)).chave : undefined;
    return { janelas, ativa, abrir: (tela, params = {}) => criar(tela, params), ativar, fecharTodas };
  }, [janelas, criar, ativar, fecharTodas]);

  const minimizadas = janelas.filter((j) => j.min);

  return (
    <CtxMdi.Provider value={mdi}>
      {children}
      <div className="area-mdi" ref={area}>
        {janelas.map((j) => (
          <MolduraJanela
            key={j.chave}
            janela={j}
            ativa={mdi.ativa === j.chave}
            bloqueada={janelas.some((f) => f.pai === j.chave)}
            posMin={minimizadas.indexOf(j)}
            alterar={(m) => setJanelas((js) => js.map((x) => (x.chave === j.chave ? { ...x, ...m } : x)))}
            ativar={() => ativar(j.chave)}
            fechar={fechar}
            criar={criar}
          />
        ))}
      </div>
    </CtxMdi.Provider>
  );
}

function MolduraJanela(props: {
  janela: Janela; ativa: boolean; bloqueada: boolean; posMin: number;
  alterar: (m: Partial<Janela>) => void; ativar: () => void;
  fechar: (chave: number, r?: unknown) => void;
  criar: (tela: string, params: Record<string, unknown>, pai?: number, resolver?: (r: unknown) => void) => void;
}) {
  const { janela: j, alterar } = props;
  const antesDeFechar = useRef<(() => Promise<boolean> | boolean) | undefined>(undefined);
  const ctx = useMemo<CtxJanela>(() => ({
    params: j.params,
    fechar: (r) => props.fechar(j.chave, r),
    abrirModal: (tela, params = {}) => new Promise((res) => props.criar(tela, params, j.chave, res as (r: unknown) => void)),
    abrir: (tela, params = {}) => props.criar(tela, params),
    definirTitulo: (titulo) => alterar({ titulo }),
    aoFechar: (f) => { antesDeFechar.current = f; alterar({ antesDeFechar: f }); },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [j.chave, j.params]);

  async function fecharX() {
    if (antesDeFechar.current && !(await antesDeFechar.current())) return;
    props.fechar(j.chave);
  }

  function arrastar(e: React.PointerEvent, modo: "mover" | "redim") {
    if (j.max || e.button !== 0) return;
    e.preventDefault();
    props.ativar();
    const ini = { mx: e.clientX, my: e.clientY, x: j.x, y: j.y, w: j.w, h: j.h };
    const mover = (ev: PointerEvent) => {
      const dx = ev.clientX - ini.mx, dy = ev.clientY - ini.my;
      if (modo === "mover") alterar({ x: ini.x + dx, y: Math.max(0, ini.y + dy) });
      else alterar({ w: Math.max(240, ini.w + dx), h: Math.max(120, ini.h + dy) });
    };
    const soltar = () => { window.removeEventListener("pointermove", mover); window.removeEventListener("pointerup", soltar); };
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", soltar);
  }

  if (j.min) {
    return (
      <div className="janela-min" style={{ left: 4 + props.posMin * 164, bottom: 4 }} onDoubleClick={props.ativar}>
        <span className="texto" style={{ flex: 1 }}>{j.titulo}</span>
        <button className="botao" style={{ minWidth: 0, height: 18 }} onClick={props.ativar}><Copy size={10} /></button>
      </div>
    );
  }

  const modal = j.pai !== undefined;
  const Componente = j.def.componente;
  return (
    <div
      className={"janela" + (props.ativa ? "" : " inativa") + (j.max ? " maximizada" : "")}
      style={{ left: j.x, top: j.y, width: j.w, height: j.h, zIndex: j.z }}
      onPointerDownCapture={props.ativar}
      onKeyDown={(e) => { if (e.key === "Escape" && !e.defaultPrevented && j.def.escFecha !== false) { e.preventDefault(); void fecharX(); } }}
    >
      <div className="janela-titulo" onPointerDown={(e) => arrastar(e, "mover")} onDoubleClick={() => j.def.redimensionavel && alterar({ max: !j.max })}>
        <span className="icone-titulo">{j.def.icone}</span>
        <span className="texto">{j.titulo}</span>
        {!modal && <button title="Minimizar" onClick={() => alterar({ min: true })}><Minus size={12} /></button>}
        {!modal && j.def.redimensionavel && <button title="Maximizar" onClick={() => alterar({ max: !j.max })}><Square size={10} /></button>}
        <button className="fechar" title="Fechar" onClick={() => void fecharX()}><X size={14} /></button>
      </div>
      <div className="janela-corpo">
        <CtxDaJanela.Provider value={ctx}>
          <Componente />
        </CtxDaJanela.Provider>
        {props.bloqueada && <div className="bloqueio" />}
      </div>
      {j.def.redimensionavel && !j.max && <div className="janela-redim" onPointerDown={(e) => arrastar(e, "redim")} />}
    </div>
  );
}
