// Visualização e impressão de relatórios (spec 08 §1.3–§1.5): páginas A4 brancas com cabeçalho e
// rodapé, navegação, zoom, Imprimir (window.print só do relatório) e Fechar.
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, Clock } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { version } from "../../../../package.json";
import { Botao } from "../../../componentes/Campos";
import { avisar, mostrarErro } from "../../../shell/dialogos";
import { useJanela } from "../../../shell/mdi";
import { NOME_APP } from "../../../shell/menus";
import { paginar, type BlocoBase } from "./regras";
import "./relatorio.css";

export type Bloco = Omit<BlocoBase, "continuacao"> & { render: () => ReactNode; continuacao?: Bloco[] };

export type Modelo = {
  titulo: string;
  subtitulo?: string;
  orientacao?: "retrato" | "paisagem";
  blocos: Bloco[];
  /** Etiquetas: página sem cabeçalho/rodapé e sem margem. */
  semCabecalho?: boolean;
};

export const MSG_VAZIO = "Nenhum registro encontrado para os filtros informados.";

/** Largura útil (mm) da página. */
export const larguraUtil = (o?: Modelo["orientacao"]) => (o === "paisagem" ? 277 : 190);

/** Texto posicionado em mm dentro de um bloco. */
export function Cel(p: { x: number; w: number; y?: number; h?: number; children?: ReactNode; alinhar?: "direita" | "centro"; classe?: string; estilo?: CSSProperties }) {
  return (
    <span
      className={"rel-cel" + (p.alinhar ? " " + p.alinhar : "") + (p.classe ? " " + p.classe : "")}
      style={{ left: `${p.x}mm`, width: `${p.w}mm`, top: `${p.y ?? 0}mm`, height: p.h === undefined ? "100%" : `${p.h}mm`, ...p.estilo }}
    >
      {p.children}
    </span>
  );
}

/** Linha horizontal fina de x1 a x2 na altura y (mm). */
export const LinhaH = (p: { x1: number; x2: number; y: number; cor?: string }) => (
  <span className="rel-hline" style={{ left: `${p.x1}mm`, width: `${p.x2 - p.x1}mm`, top: `${p.y}mm`, borderColor: p.cor }} />
);

/** Bloco de altura fixa em mm. */
export function Caixa(p: { altura: number; classe?: string; estilo?: CSSProperties; children?: ReactNode }) {
  return <div className={"rel-bloco" + (p.classe ? " " + p.classe : "")} style={{ height: `${p.altura}mm`, ...p.estilo }}>{p.children}</div>;
}

function agora(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} às ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function Cabecalho(p: { modelo: Modelo; n: number; total: number; emitido: string }) {
  return (
    <div className="rel-cab">
      <span className="icone"><Clock size={26} color="#fff" /></span>
      <span className="sistema">{NOME_APP}</span>
      <span className="divisor" />
      <span className="titulo">{p.modelo.titulo}</span>
      {p.modelo.subtitulo && <span className="subtitulo">{p.modelo.subtitulo}</span>}
      <span className="direita">
        <b>{NOME_APP} {version}</b><br />Página {p.n} de {p.total}<br />Emitido em {p.emitido}
      </span>
    </div>
  );
}

function Paginas(p: { modelo: Modelo; paginas: Bloco[][]; emitido: string; zoom?: number; refs?: (HTMLDivElement | null)[] }) {
  const o = p.modelo.orientacao ?? "retrato";
  return (
    <>
      {p.paginas.map((blocos, i) => (
        <div key={i} ref={(el) => { if (p.refs) p.refs[i] = el; }} className={`rel rel-pagina ${o}`}
          style={{ zoom: p.zoom, padding: p.modelo.semCabecalho ? 0 : undefined }}>
          <div className="rel-area">
            {!p.modelo.semCabecalho && <Cabecalho modelo={p.modelo} n={i + 1} total={p.paginas.length} emitido={p.emitido} />}
            <div className="rel-corpo">{blocos.map((b, j) => <div key={j}>{b.render()}</div>)}</div>
            {!p.modelo.semCabecalho && <div className="rel-rodape-pagina" />}
          </div>
        </div>
      ))}
    </>
  );
}

export function paginasDoModelo(m: Modelo): Bloco[][] {
  const alt = m.orientacao === "paisagem" ? 190 : 277;
  return paginar(m.blocos, m.semCabecalho ? alt + 20 : alt - 20);
}

const ZOOMS: [number, string][] = [[0.5, "50%"], [0.75, "75%"], [1, "100%"], [1.5, "150%"]];

/** Pré-visualização com barra de navegação/zoom/Imprimir/Fechar. */
export function Visualizador(p: { modelo: Modelo; aoFechar: () => void }) {
  const paginas = useMemo(() => paginasDoModelo(p.modelo), [p.modelo]);
  const emitido = useMemo(agora, [p.modelo]);
  const [atual, setAtual] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [imprimindo, setImprimindo] = useState(false);
  const refs = useRef<(HTMLDivElement | null)[]>([]);
  const raiz = useRef<HTMLDivElement | null>(null);
  const total = paginas.length;

  useEffect(() => raiz.current?.focus(), []);
  useEffect(() => {
    if (!imprimindo) return;
    const fim = () => setImprimindo(false);
    window.addEventListener("afterprint", fim);
    const t = setTimeout(() => window.print(), 50);
    return () => { clearTimeout(t); window.removeEventListener("afterprint", fim); };
  }, [imprimindo]);

  function ir(i: number) {
    const n = Math.max(0, Math.min(total - 1, i));
    setAtual(n);
    refs.current[n]?.scrollIntoView({ block: "start" });
  }

  function tecla(e: React.KeyboardEvent) {
    if (e.ctrlKey && e.key.toLowerCase() === "p") { e.preventDefault(); setImprimindo(true); return; }
    const mapa: Record<string, number> = { PageDown: atual + 1, PageUp: atual - 1, Home: 0, End: total - 1 };
    if (e.key in mapa) { e.preventDefault(); ir(mapa[e.key]); }
  }

  function rolou(e: React.UIEvent<HTMLDivElement>) {
    const topo = e.currentTarget.scrollTop + 40;
    const i = refs.current.findIndex((el) => el && el.offsetTop + el.offsetHeight > topo);
    if (i >= 0 && i !== atual) setAtual(i);
  }

  const o = p.modelo.orientacao ?? "retrato";
  return (
    <div className="rel-visualizador" ref={raiz} tabIndex={-1} onKeyDown={tecla} style={{ outline: "none" }}>
      <div className="rel-barra-ferramentas">
        <button className="botao icone" title="Primeira página" onClick={() => ir(0)}><ChevronFirst size={14} /></button>
        <button className="botao icone" title="Página anterior" onClick={() => ir(atual - 1)}><ChevronLeft size={14} /></button>
        <input className="campo" readOnly style={{ width: 60, textAlign: "center" }} value={`${atual + 1}/${total}`} />
        <button className="botao icone" title="Próxima página" onClick={() => ir(atual + 1)}><ChevronRight size={14} /></button>
        <button className="botao icone" title="Última página" onClick={() => ir(total - 1)}><ChevronLast size={14} /></button>
        <span style={{ marginLeft: 8 }}>Zoom</span>
        <select className="campo" value={zoom} onChange={(e) => setZoom(Number(e.target.value))}>
          {ZOOMS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
        <span style={{ flex: 1 }} />
        <Botao padrao aoClicar={() => setImprimindo(true)}>Imprimir</Botao>
        <Botao aoClicar={p.aoFechar}>Fechar</Botao>
      </div>
      <div className="rel-rolagem" onScroll={rolou}>
        <Paginas modelo={p.modelo} paginas={paginas} emitido={emitido} zoom={zoom} refs={refs.current} />
      </div>
      {imprimindo && createPortal(
        <div className="rel-portal">
          <style>{`@page { size: A4 ${o === "paisagem" ? "landscape" : "portrait"}; margin: 0; }`}</style>
          <Paginas modelo={p.modelo} paginas={paginas} emitido={emitido} />
        </div>,
        document.body,
      )}
    </div>
  );
}

/** Tela de visualização: params.modelo (Modelo). Uma por vez; gerar de novo substitui o conteúdo. */
function TelaVisualizar() {
  const { params, fechar, definirTitulo } = useJanela();
  const modelo = params.modelo as Modelo | undefined;
  useEffect(() => { if (modelo) definirTitulo(modelo.titulo); }, [modelo]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!modelo) return null;
  return <Visualizador modelo={modelo} aoFechar={() => fechar()} />;
}


export const ID_VISUALIZAR = "rel-visualizar";
export const telaVisualizar = { id: ID_VISUALIZAR, titulo: "Visualizar relatório", largura: 940, altura: 680, redimensionavel: true, componente: TelaVisualizar };

/** Abre a visualização; sem blocos mostra a mensagem de vazio e devolve false (§1.2). */
export function useAbrirRelatorio() {
  const { abrir } = useJanela();
  return async (modelo: Modelo | null | undefined): Promise<boolean> => {
    if (!modelo || !modelo.blocos.length) { await avisar(MSG_VAZIO); return false; }
    abrir(ID_VISUALIZAR, { modelo });
    return true;
  };
}

/** Tela de relatório sem diálogo de filtros: gera ao abrir e mostra a visualização (vazio → mensagem e fecha). */
export function RelatorioDireto({ gerar }: { gerar: () => Promise<Modelo> }) {
  const { fechar } = useJanela();
  const [modelo, setModelo] = useState<Modelo | null>(null);
  useEffect(() => {
    gerar().then(
      async (m) => { if (m.blocos.length) setModelo(m); else { await avisar(MSG_VAZIO); fechar(); } },
      async (e) => { await mostrarErro(e); fechar(); },
    );
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return modelo ? <Visualizador modelo={modelo} aoFechar={() => fechar()} /> : <div style={{ padding: 16 }}>Gerando relatório...</div>;
}
