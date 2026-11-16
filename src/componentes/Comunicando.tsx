// Painel "Comunicando" (spec 06 §4): mostra o andamento de uma operação longa com o relógio — texto,
// contador que sobe a cada pacote, barra quando o total é conhecido — e o botão Cancelar.
import { useRef, useState } from "react";
import { cancelarOperacao, ouvirProgresso, type Progresso } from "../api";

/** Executa uma operação acompanhando o andamento que o backend envia. */
export function useComunicacao() {
  const [ativo, setAtivo] = useState(false);
  const [prog, setProg] = useState<Progresso | null>(null);
  const [cancelando, setCancelando] = useState(false);
  const inicio = useRef<number | null>(null);

  async function executar<T>(f: () => Promise<T>): Promise<T> {
    setProg(null);
    setCancelando(false);
    inicio.current = null;
    setAtivo(true);
    const parar = await ouvirProgresso((p) => {
      if (p.nsr !== undefined && inicio.current === null) inicio.current = p.nsr;
      setProg(p);
    });
    try {
      return await f();
    } finally {
      parar();
      setAtivo(false);
    }
  }

  async function cancelar() {
    setCancelando(true);
    await cancelarOperacao();
  }

  return { ativo, prog, cancelando, executar, cancelar, nsrInicial: inicio.current };
}

/** Fração concluída (0..1) quando dá para saber; senão null (barra indeterminada). */
export function fracao(p: Progresso | null, nsrInicial: number | null): number | null {
  if (!p) return null;
  if (p.total) return Math.min(1, (p.atual ?? 0) / p.total);
  if (p.nsr !== undefined && p.ultimo_nsr_relogio && nsrInicial !== null && p.ultimo_nsr_relogio >= nsrInicial) {
    const tot = p.ultimo_nsr_relogio - nsrInicial + 1;
    return Math.min(1, (p.nsr - nsrInicial) / tot);
  }
  return null;
}

export function PainelComunicando(p: {
  comunicacao: ReturnType<typeof useComunicacao>;
  /** texto ao lado do contador, ex.: "batidas recebidas" */
  rotulo: string;
}) {
  const { ativo, prog, cancelando, cancelar, nsrInicial } = p.comunicacao;
  if (!ativo) return null;
  const f = fracao(prog, nsrInicial);
  return (
    <div style={{ position: "absolute", inset: 0, zIndex: 20, display: "grid", placeItems: "center", background: "rgba(235,240,246,.6)" }}>
      <div className="painel" role="status" aria-live="polite" style={{ width: 340, padding: "10px 14px", boxShadow: "2px 4px 10px rgba(0,0,0,.25)" }}>
        <div className="secao-titulo" style={{ margin: "0 0 8px" }}>Comunicando</div>
        <div style={{ minHeight: 16 }}>{cancelando ? "Cancelando..." : prog?.texto ?? "Aguarde..."}</div>
        <div style={{ display: "flex", alignItems: "baseline", gap: 8, margin: "10px 0 8px" }}>
          <span style={{ font: "bold 26px var(--fonte)", color: "var(--texto-titulo)", minWidth: 40, textAlign: "right" }}>{prog?.atual ?? 0}</span>
          <span>{p.rotulo}{prog?.total ? ` de ${prog.total}` : ""}</span>
        </div>
        <div style={{ height: 12, border: "1px solid var(--borda-painel)", background: "#fff", overflow: "hidden" }}>
          <div className={f === null ? "barra-indeterminada" : undefined}
            style={{ height: "100%", width: f === null ? "30%" : `${Math.round(f * 100)}%`, background: "linear-gradient(#7fc66b, #3f9d2b)", transition: "width .2s" }} />
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 10 }}>
          <button className="botao" disabled={cancelando} onClick={() => void cancelar()}>Cancelar</button>
        </div>
      </div>
    </div>
  );
}
