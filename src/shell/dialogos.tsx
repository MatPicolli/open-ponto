// Caixas de mensagem no estilo MessageBox do Windows, com API de Promise:
//   if (await perguntar("Deseja realmente excluir o registro selecionado?")) ...
import { AlertTriangle, HelpCircle, Info, XCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { NOME_APP } from "./menus";

type Icone = "aviso" | "pergunta" | "info" | "erro";
type Botao = { texto: string; valor: string };

const ICONES = {
  aviso: <AlertTriangle size={32} color="#e0a800" />,
  pergunta: <HelpCircle size={32} color="#1f6fc5" />,
  info: <Info size={32} color="#1f6fc5" />,
  erro: <XCircle size={32} color="#d32f2f" />,
};

function Caixa(props: { texto: string; icone: Icone; botoes: Botao[]; padrao: number; aoFechar: (v: string) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => refs.current[props.padrao]?.focus(), [props.padrao]);
  const cancelar = props.botoes.find((b) => b.valor === "cancelar" || b.valor === "nao" || b.valor === "ok");
  return (
    <div className="msg-fundo" onKeyDown={(e) => e.key === "Escape" && cancelar && props.aoFechar(cancelar.valor)}>
      <div className="msg" role="alertdialog">
        <div className="janela-titulo"><span className="texto">{NOME_APP}</span></div>
        <div className="msg-corpo">{ICONES[props.icone]}<div style={{ paddingTop: 8 }}>{props.texto}</div></div>
        <div className="msg-rodape">
          {props.botoes.map((b, i) => (
            <button key={b.valor} ref={(el) => { refs.current[i] = el; }} className={"botao" + (i === props.padrao ? " padrao" : "")} onClick={() => props.aoFechar(b.valor)}>
              {b.texto}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function mostrar(texto: string, icone: Icone, botoes: Botao[], padrao = 0): Promise<string> {
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const raiz = createRoot(host);
    const anterior = document.activeElement as HTMLElement | null;
    raiz.render(
      <Caixa texto={texto} icone={icone} botoes={botoes} padrao={padrao} aoFechar={(v) => {
        raiz.unmount();
        host.remove();
        anterior?.focus();
        resolve(v);
      }} />,
    );
  });
}

export const avisar = (texto: string) => mostrar(texto, "aviso", [{ texto: "OK", valor: "ok" }]).then(() => {});
export const informar = (texto: string) => mostrar(texto, "info", [{ texto: "OK", valor: "ok" }]).then(() => {});
export const mostrarErro = (e: unknown) => mostrar(String(e), "erro", [{ texto: "OK", valor: "ok" }]).then(() => {});

/** Sim/Não. `padraoNao` deixa "Não" como botão padrão (exclusões). */
export const perguntar = (texto: string, padraoNao = false) =>
  mostrar(texto, "pergunta", [{ texto: "Sim", valor: "sim" }, { texto: "Não", valor: "nao" }], padraoNao ? 1 : 0).then((v) => v === "sim");

/** Sim/Não/Cancelar → "sim" | "nao" | "cancelar". */
export const perguntarCancelar = (texto: string) =>
  mostrar(texto, "pergunta", [{ texto: "Sim", valor: "sim" }, { texto: "Não", valor: "nao" }, { texto: "Cancelar", valor: "cancelar" }]) as Promise<"sim" | "nao" | "cancelar">;

/** Hook para o uso comum "tenta, e se der erro mostra". */
export function useOcupado() {
  const [ocupado, setOcupado] = useState(false);
  async function executar<T>(f: () => Promise<T>): Promise<T | undefined> {
    setOcupado(true);
    try {
      return await f();
    } catch (e) {
      await mostrarErro(e);
      return undefined;
    } finally {
      setOcupado(false);
    }
  }
  return { ocupado, executar };
}
