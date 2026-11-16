// Registro automático de telas: todo arquivo `src/telas/**/*.tela.tsx` exporta
//   export const telas: DefTela[] = [ { id, titulo, largura, altura, componente } ]
// e passa a poder ser aberto pelos menus (o `id` é o mesmo de `tela` em shell/menus.ts).
// Não é preciso editar nenhum arquivo central para adicionar uma tela.
import type { ComponentType, ReactNode } from "react";

export type DefTela = {
  id: string;
  titulo: string;
  largura: number;
  altura: number;
  icone?: ReactNode;
  redimensionavel?: boolean;
  /** false: Esc não fecha (telas com grid editável que usam Esc). */
  escFecha?: boolean;
  /** Use `useJanela()` (shell/mdi) dentro do componente para params, fechar, abrirModal... */
  componente: ComponentType;
};

const modulos = import.meta.glob<{ telas: DefTela[] }>("./**/*.tela.tsx", { eager: true });

const TELAS = new Map<string, DefTela>();
for (const [arquivo, m] of Object.entries(modulos)) {
  for (const t of m.telas ?? []) {
    if (TELAS.has(t.id)) console.error(`tela duplicada: ${t.id} (${arquivo})`);
    TELAS.set(t.id, t);
  }
}

export const buscarTela = (id: string) => TELAS.get(id);
export const telaExiste = (id: string) => TELAS.has(id);
