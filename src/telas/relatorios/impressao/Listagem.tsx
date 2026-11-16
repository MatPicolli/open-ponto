// Padrão visual das listagens (spec 08 §5.0): faixa cinza por grupo com título, barra escura de
// colunas, linhas brancas, SUB-TOTAL por grupo e TOTAL GERAL.
import type { ReactNode } from "react";
import { Caixa, Cel, type Bloco } from "./Relatorio";

export type ColunaRel = { titulo: string; x: number; w: number; alinhar?: "direita" | "centro"; classe?: string };

export type GrupoRel = {
  /** Título do grupo (texto em negrito) ou conteúdo próprio; ausente = grupo sem título. */
  titulo?: ReactNode;
  alturaTitulo?: number;
  /** Uma entrada por coluna. */
  linhas: ReactNode[][];
  /** Valor do SUB-TOTAL (alinhado à direita); ausente = sem linha de subtotal. */
  subtotal?: ValorTotal;
  /** Colunas próprias deste grupo (senão as da listagem). */
  colunas?: ColunaRel[];
  quebra?: boolean;
  /** Estilo por célula (ex.: negrito). */
  classeCelula?: (linha: number, coluna: number) => string | undefined;
};

const ALT_LINHA = 3.8;

function Barra({ colunas }: { colunas: ColunaRel[] }) {
  return (
    <Caixa altura={5} classe="rel-faixa">
      <span className="rel-barra-col">
        {colunas.map((c, i) => <Cel key={i} x={c.x - 2} w={c.w} alinhar={c.alinhar}>{c.titulo}</Cel>)}
      </span>
    </Caixa>
  );
}

function TituloGrupo({ titulo, altura }: { titulo: ReactNode; altura: number }) {
  return (
    <Caixa altura={altura} classe="rel-faixa">
      {typeof titulo === "string"
        ? <Cel x={2} w={180} y={2} h={5} estilo={{ font: "bold 9.75pt Arial, sans-serif" }}>{titulo}</Cel>
        : titulo}
    </Caixa>
  );
}

/** Valor de SUB-TOTAL/TOTAL: um só (à direita) ou um por coluna (o da 1ª coluna é ignorado: lá vai o rótulo). */
export type ValorTotal = ReactNode | ReactNode[];

/** Linha com rótulo em negrito à esquerda e valor(es) (SUB-TOTAL / TOTAL GERAL). */
export function linhaTotal(rotulo: string, valor: ValorTotal, altura: number, largura: number, separar = true, colunas: ColunaRel[] = []): Bloco {
  return {
    altura,
    render: () => (
      <Caixa altura={altura} classe={"rel-faixa" + (separar ? " rel-sep" : "")}>
        <Cel x={2} w={60} classe="rel-negrito">{rotulo}</Cel>
        {Array.isArray(valor)
          ? colunas.map((c, i) => i > 0 && <Cel key={i} x={c.x} w={c.w} alinhar={c.alinhar} classe="rel-negrito">{valor[i]}</Cel>)
          : <Cel x={largura - 64} w={60} alinhar="direita" classe="rel-negrito">{valor}</Cel>}
      </Caixa>
    ),
  };
}

/** Converte grupos em blocos paginráveis. */
export function montarListagem(colunas: ColunaRel[], grupos: GrupoRel[], opc: { total?: ValorTotal; largura?: number; rotuloTotal?: string } = {}): Bloco[] {
  const largura = opc.largura ?? 190;
  const blocos: Bloco[] = [];
  for (const g of grupos) {
    const cols = g.colunas ?? colunas;
    const alt = g.alturaTitulo ?? 8;
    const barra: Bloco = { altura: 5, manter: true, render: () => <Barra colunas={cols} /> };
    const cont: Bloco[] = [];
    if (g.titulo !== undefined) {
      const t = g.titulo;
      blocos.push({ altura: alt, manter: true, quebra: g.quebra, render: () => <TituloGrupo titulo={t} altura={alt} /> });
      cont.push({ altura: alt, render: () => <TituloGrupo titulo={typeof t === "string" ? t + " (continuação)" : t} altura={alt} /> });
    }
    blocos.push({ ...barra, quebra: g.titulo === undefined ? g.quebra : undefined });
    cont.push(barra);
    g.linhas.forEach((l, li) => blocos.push({
      altura: ALT_LINHA,
      continuacao: cont,
      render: () => (
        <Caixa altura={ALT_LINHA} classe="rel-faixa">
          <span className="rel-linha-fundo" />
          {cols.map((c, i) => <Cel key={i} x={c.x} w={c.w} alinhar={c.alinhar} classe={g.classeCelula?.(li, i) ?? c.classe}>{l[i]}</Cel>)}
        </Caixa>
      ),
    }));
    if (g.subtotal !== undefined) blocos.push(linhaTotal("SUB-TOTAL", g.subtotal, 6, largura, true, cols));
    else blocos.push({ altura: 2, render: () => <Caixa altura={2} classe="rel-faixa rel-sep" /> });
  }
  if (opc.total !== undefined && blocos.length) blocos.push(linhaTotal(opc.rotuloTotal ?? "TOTAL GERAL", opc.total, 7, largura, false, colunas));
  return blocos;
}

/** Colunas padrão das listagens de funcionários (§5.0). */
export const COLUNAS_FUNC: ColunaRel[] = [
  { titulo: "Nº Folha", x: 2, w: 20 },
  { titulo: "NOME", x: 22, w: 50 },
  { titulo: "Nº IDENTIFICADOR", x: 72, w: 20 },
  { titulo: "EMPRESA", x: 92, w: 50 },
  { titulo: "HORÁRIO", x: 142, w: 46 },
];
