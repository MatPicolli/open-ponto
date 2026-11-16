// Grid de lista (somente leitura): seleção de linha inteira, teclado, duplo clique,
// busca incremental pela primeira coluna de texto (spec de telas §1.4, §3.3).
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { normalizar } from "./formato";

export type ColunaGrid<T> = {
  titulo: string;
  largura?: number;
  valor: (linha: T) => ReactNode;
  alinhar?: "left" | "right" | "center";
  estilo?: (linha: T) => CSSProperties | undefined;
};

export function Grid<T>(p: {
  linhas: T[];
  colunas: ColunaGrid<T>[];
  selecionada: number;
  aoSelecionar: (i: number) => void;
  aoAbrir?: (i: number) => void; // Enter / duplo clique
  aoExcluir?: (i: number) => void; // Delete
  estilo?: CSSProperties;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const busca = useRef({ texto: "", ate: 0 });

  useEffect(() => {
    ref.current?.querySelector("tr.sel")?.scrollIntoView({ block: "nearest" });
  }, [p.selecionada]);

  function tecla(e: React.KeyboardEvent) {
    const n = p.linhas.length;
    if (!n) return;
    const pagina = Math.max(1, Math.floor((ref.current?.clientHeight ?? 210) / 21) - 1);
    const ir = (i: number) => { e.preventDefault(); p.aoSelecionar(Math.max(0, Math.min(n - 1, i))); };
    switch (e.key) {
      case "ArrowDown": return ir(p.selecionada + 1);
      case "ArrowUp": return ir(p.selecionada - 1);
      case "PageDown": return ir(p.selecionada + pagina);
      case "PageUp": return ir(p.selecionada - pagina);
      case "Home": return ir(0);
      case "End": return ir(n - 1);
      case "Enter": e.preventDefault(); return p.aoAbrir?.(p.selecionada);
      case "Delete": e.preventDefault(); return p.aoExcluir?.(p.selecionada);
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.altKey) {
      const agora = performance.now();
      busca.current.texto = (agora < busca.current.ate ? busca.current.texto : "") + normalizar(e.key);
      busca.current.ate = agora + 1000;
      const col = p.colunas[0];
      const i = p.linhas.findIndex((l) => normalizar(col.valor(l)).startsWith(busca.current.texto));
      if (i >= 0) p.aoSelecionar(i);
    }
  }

  return (
    <div className="grid" ref={ref} tabIndex={0} style={p.estilo} onKeyDown={tecla}>
      <table>
        <colgroup>{p.colunas.map((c, i) => <col key={i} style={c.largura ? { width: c.largura } : undefined} />)}</colgroup>
        <thead><tr>{p.colunas.map((c, i) => <th key={i} style={{ textAlign: c.alinhar }}>{c.titulo}</th>)}</tr></thead>
        <tbody>
          {p.linhas.map((l, i) => (
            <tr key={i} className={i === p.selecionada ? "sel" : undefined} onMouseDown={() => p.aoSelecionar(i)} onDoubleClick={() => p.aoAbrir?.(i)}>
              {p.colunas.map((c, j) => <td key={j} style={{ textAlign: c.alinhar, ...c.estilo?.(l) }}>{c.valor(l)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Cabeçalho interno da janela: ícone 32, "Título | Subtítulo" (spec §1.5). */
export function CabecalhoTela(p: { icone?: ReactNode; titulo: string; sub?: string; direita?: ReactNode }) {
  return (
    <div className="cabecalho-tela">
      {p.icone}
      <span className="titulo">{p.titulo}</span>
      {p.sub && <span className="sub">| {p.sub}</span>}
      <span style={{ flex: 1 }} />
      {p.direita}
    </div>
  );
}
