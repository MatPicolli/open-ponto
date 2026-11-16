// Ajuda › Conteúdo de Ajuda: índice por capítulos (ou resultados da pesquisa) à esquerda e o tópico à direita.
import { BookOpen, ExternalLink, FileText, Search } from "lucide-react";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Botao, CampoTexto } from "../../componentes/Campos";
import { CabecalhoTela } from "../../componentes/Grid";
import { useJanela } from "../../shell/mdi";
import type { DefTela } from "../registro";
import { CAPITULOS, TOPICOS, buscar, trechos, type Bloco, type Topico } from "./conteudo";

const porId = new Map(TOPICOS.map((t) => [t.id, t]));

const Texto = ({ s }: { s: string }) => <>{trechos(s).map(([p, b], i) => (b ? <b key={i}>{p}</b> : p))}</>;

function bloco(b: Bloco, i: number): ReactNode {
  if (typeof b === "string") return <p key={i}><Texto s={b} /></p>;
  if ("t" in b) return <div key={i} className="secao-titulo" style={{ fontSize: 13, marginTop: 12 }}>{b.t}</div>;
  if ("l" in b) return <ul key={i} style={{ paddingLeft: 20 }}>{b.l.map((x, k) => <li key={k} style={{ marginBottom: 3 }}><Texto s={x} /></li>)}</ul>;
  if ("nota" in b) return <div key={i} className="aviso" style={{ margin: "8px 0" }}><Texto s={b.nota} /></div>;
  const [cab, ...linhas] = b.tab;
  const celula = { border: "1px solid var(--grid-linha)", padding: "3px 6px", verticalAlign: "top" } as const;
  return (
    <table key={i} style={{ borderCollapse: "collapse", margin: "6px 0 10px", width: "100%" }}>
      <thead><tr>{cab.map((c, k) => <th key={k} style={{ ...celula, background: "var(--bg-janela)", textAlign: "left" }}>{c}</th>)}</tr></thead>
      <tbody>{linhas.map((l, k) => <tr key={k}>{l.map((c, j) => <td key={j} style={celula}><Texto s={c} /></td>)}</tr>)}</tbody>
    </table>
  );
}

function Item(p: { t: Topico; ativo: boolean; aoAbrir: () => void }) {
  return (
    <div role="treeitem" aria-selected={p.ativo} tabIndex={0} onClick={p.aoAbrir} onKeyDown={(e) => e.key === "Enter" && p.aoAbrir()}
      style={{ display: "flex", gap: 4, alignItems: "center", padding: "2px 4px 2px 14px", cursor: "default", background: p.ativo ? "var(--sel-bg)" : undefined }}>
      <FileText size={13} color="#5a7394" style={{ flex: "none" }} />{p.t.titulo}
    </div>
  );
}

function ConteudoAjuda() {
  const janela = useJanela();
  const [atual, setAtual] = useState(TOPICOS[0].id);
  const [termo, setTermo] = useState("");
  const direita = useRef<HTMLDivElement | null>(null);
  const resultados = useMemo(() => buscar(termo), [termo]);
  const t = porId.get(atual) ?? TOPICOS[0];

  function abrir(id: string) {
    setAtual(id);
    direita.current?.scrollTo(0, 0);
  }

  return (
    <>
      <CabecalhoTela icone={<BookOpen size={30} color="#2a6fb5" />} titulo="Conteúdo de Ajuda" />
      <div style={{ display: "flex", gap: 8, flex: 1, minHeight: 0, margin: "0 12px" }}>
        <div className="painel" style={{ width: 250, flex: "none", display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", gap: 4, alignItems: "center", padding: 6 }}>
            <Search size={14} color="#555" />
            <CampoTexto valor={termo} aoMudar={setTermo} estilo={{ flex: 1 }} autoFocus />
          </div>
          <div role="tree" style={{ overflow: "auto", flex: 1, paddingBottom: 6 }}>
            {termo.trim() ? (
              resultados.length
                ? resultados.map((x) => <Item key={x.id} t={x} ativo={x.id === atual} aoAbrir={() => abrir(x.id)} />)
                : <div style={{ padding: "4px 8px", color: "var(--texto-subtitulo)" }}>Nenhum tópico encontrado.</div>
            ) : CAPITULOS.map((c) => (
              <div key={c} role="group">
                <div style={{ fontWeight: "bold", padding: "6px 6px 2px", color: "var(--texto-titulo)" }}>{c}</div>
                {TOPICOS.filter((x) => x.capitulo === c).map((x) => <Item key={x.id} t={x} ativo={x.id === atual} aoAbrir={() => abrir(x.id)} />)}
              </div>
            ))}
          </div>
        </div>
        <div ref={direita} className="painel" style={{ flex: 1, overflow: "auto", padding: "8px 16px", lineHeight: 1.5, userSelect: "text" }}>
          <div style={{ color: "var(--texto-subtitulo)" }}>{t.capitulo}</div>
          <div className="secao-titulo" style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {t.titulo}
            {t.tela && (
              <button className="botao" style={{ display: "inline-flex", alignItems: "center", gap: 4, fontWeight: "normal" }}
                onClick={() => janela.abrir(t.tela![0], t.tela![1])}><ExternalLink size={13} />Abrir a tela</button>
            )}
          </div>
          {t.blocos.map(bloco)}
          {!!t.veja?.length && (
            <div style={{ marginTop: 14, borderTop: "1px solid var(--grid-linha)", paddingTop: 6 }}>
              <b>Veja também: </b>
              {t.veja.map((id, i) => porId.has(id) && (
                <span key={id}>{i > 0 && " · "}<span className="link" role="link" tabIndex={0} onClick={() => abrir(id)} onKeyDown={(e) => e.key === "Enter" && abrir(id)}>{porId.get(id)!.titulo}</span></span>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="rodape-botoes direita"><Botao padrao aoClicar={() => janela.fechar()}>Fechar</Botao></div>
    </>
  );
}

export const telas: DefTela[] = [
  { id: "mnu2CONT", titulo: "Conteúdo de Ajuda", largura: 900, altura: 600, redimensionavel: true, icone: <BookOpen size={16} />, componente: ConteudoAjuda },
];
