// Peças comuns das telas de Manutenção.
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState, type ReactNode } from "react";
import { chamar } from "../../api";
import "./manutencao.css";

export type InfoBanco = { caminho_db: string; pasta_dados: string; pasta_backups: string; tamanho_bytes: number };

/** Caminhos do banco e da pasta de dados (ação `info` do módulo). */
export function useInfoBanco(): InfoBanco | null {
  const [info, setInfo] = useState<InfoBanco | null>(null);
  useEffect(() => { chamar<InfoBanco>("manutencao", "info").then(setInfo).catch(console.error); }, []);
  return info;
}

/** Painel branco com borda que ocupa o meio da janela (entre cabeçalho e botões). */
export function Painel(p: { children: ReactNode; titulo?: string }) {
  return (
    <div className="painel man-painel">
      {p.titulo && <div className="man-passo">{p.titulo}</div>}
      {p.children}
    </div>
  );
}

export const mb = (bytes: number) => (bytes / 1048576).toFixed(1).replace(".", ",") + " MB";

/** Junta pasta e arquivo com a barra do Windows. */
export const juntar = (pasta: string, nome: string) => pasta.replace(/[\\/]+$/, "") + "\\" + nome;

/** Diálogo nativo "escolher pasta", começando em `atual`; null se cancelado. */
export async function escolherPasta(atual?: string): Promise<string | null> {
  const r = await open({ directory: true, defaultPath: atual || undefined, title: "Escolha a pasta" });
  return typeof r === "string" ? r : null;
}

/** "C:\x\y.bak" → ["C:\x", "y.bak"]. */
export function separarCaminho(c: string): [string, string] {
  const i = Math.max(c.lastIndexOf("\\"), c.lastIndexOf("/"));
  return i < 0 ? ["", c] : [c.slice(0, i), c.slice(i + 1)];
}
