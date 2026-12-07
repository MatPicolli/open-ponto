// Janela principal: barra de menus, faixa com barra de atalhos e área MDI (spec de telas §2).
import { ArrowLeftRight, Calculator, CalendarClock, CalendarDays, Clock, Contact, FileSearch, Power, Users, Check, ChevronRight } from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ATALHOS, MENUS, NOME_APP, type ItemMenu } from "./menus";
import { ProvedorMdi, useMdi } from "./mdi";
import { perguntar } from "./dialogos";
import { chamar } from "../api";
import { agoraIso } from "../componentes/formato";
import { registrarLog } from "../sessao";
import { buscarTela } from "../telas/registro";

// Atalhos como orbes do Orvalho; a cor do orbe segue a categoria (prata = ferramenta, ícone escuro).
const orbe = (icone: ReactNode, cor: string) => <span className={`orbe${cor === "silver" ? " prata" : ""}`} style={{ ["--orb" as string]: `var(--orb-${cor})` }}>{icone}</span>;
const ICONES_ATALHO: Record<string, ReactNode> = {
  "Funcionários": orbe(<Users size={18} />, "orange"),
  "Horários": orbe(<CalendarClock size={18} />, "blue"),
  "Enviar e Receber": orbe(<ArrowLeftRight size={18} />, "aqua"),
  "Cartão Ponto": orbe(<Contact size={18} />, "blue"),
  "Ponto Diário": orbe(<CalendarDays size={18} />, "green"),
  "Cálculos": orbe(<FileSearch size={18} />, "blue"),
  "Calculadora": orbe(<Calculator size={18} />, "silver"),
  "Sair": orbe(<Power size={18} />, "red"),
};

/** "&Cadastros" → C sublinhado. */
function Mnemonico({ texto }: { texto: string }) {
  const i = texto.indexOf("&");
  if (i < 0) return <>{texto}</>;
  return <>{texto.slice(0, i)}<u className="mnemonico">{texto[i + 1]}</u>{texto.slice(i + 2)}</>;
}

let saindo = false;
let sessaoIniciada = false; // o modo estrito do React roda efeitos duas vezes em desenvolvimento

/** Sair do sistema (menu, atalho ou X da janela): confirma, faz a cópia de segurança
 *  automática do dia da semana (Ponto_<dia>.bak, como o sistema antigo) e registra o log. */
async function sair() {
  if (saindo) return;
  saindo = true;
  try {
    if (!(await perguntar(`Deseja sair do ${NOME_APP}?`))) return;
    try {
      await chamar("manutencao", "backup", { automatico: true, agora: agoraIso() });
    } catch (e) {
      if (!(await perguntar(`Não foi possível fazer a cópia de segurança automática:\n${e}\n\nSair mesmo assim?`, true))) return;
    }
    await registrarLog(2, "SISTEMA: Sistema principal");
    await getCurrentWindow().destroy();
  } finally {
    saindo = false;
  }
}

function Submenu({ itens, executar }: { itens: ItemMenu[]; executar: (i: ItemMenu) => void }) {
  const [aberto, setAberto] = useState<number | null>(null);
  return (
    <div className="menu-sub">
      {itens.map((it, n) =>
        "sep" in it ? <div key={n} className="menu-sep" /> : (
          <div key={n} className="menu-item" onMouseEnter={() => setAberto(n)} onClick={(e) => { e.stopPropagation(); if (!it.filhos) executar(it); }}>
            {it.texto.startsWith("✓") && <Check size={12} className="marca" />}
            <span><Mnemonico texto={it.texto.replace(/^✓/, "")} /></span>
            {it.atalho && <span className="atalho">{it.atalho}</span>}
            {it.filhos && <ChevronRight size={12} className="seta" />}
            {it.filhos && aberto === n && <Submenu itens={it.filhos} executar={executar} />}
          </div>
        ),
      )}
    </div>
  );
}

function BarraMenus() {
  const mdi = useMdi();
  const [aberto, setAberto] = useState<number | null>(null);
  const barra = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const fechar = (e: MouseEvent) => { if (!barra.current?.contains(e.target as Node)) setAberto(null); };
    const teclas = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === "t") { e.preventDefault(); void mdi.fecharTodas(); }
      if (e.altKey && !e.ctrlKey) {
        const i = MENUS.findIndex((m) => m.texto[m.texto.indexOf("&") + 1]?.toLowerCase() === e.key.toLowerCase());
        if (i >= 0) { e.preventDefault(); setAberto(i); }
      }
      if (e.key === "Escape") setAberto(null);
    };
    window.addEventListener("mousedown", fechar);
    window.addEventListener("keydown", teclas);
    return () => { window.removeEventListener("mousedown", fechar); window.removeEventListener("keydown", teclas); };
  }, [mdi]);

  function executar(it: ItemMenu) {
    setAberto(null);
    if ("sep" in it) return;
    if (it.acao === "sair") void sair();
    else if (it.acao === "fechar-todas") void mdi.fecharTodas();
    else if (it.tela) mdi.abrir(it.tela, it.params);
  }

  const itensJanela: ItemMenu[] = [
    { texto: "Fechar todas", atalho: "Ctrl+T", acao: "fechar-todas" },
    ...(mdi.janelas.filter((j) => j.pai === undefined).length ? [{ sep: true } as ItemMenu] : []),
    ...mdi.janelas.filter((j) => j.pai === undefined).map((j, i): ItemMenu => ({
      texto: `${mdi.ativa === j.chave ? "✓" : ""}&${i + 1} ${j.titulo}`,
      tela: j.def.id,
    })),
  ];

  return (
    <div className="barra-menus" ref={barra}>
      {MENUS.map((m, i) => (
        <div
          key={m.id}
          className={"menu-topo" + (aberto === i ? " aberto" : "")}
          onMouseDown={(e) => {
            e.preventDefault();
            // Cliques dentro do submenu são tratados pelo item (onClick); não fechar aqui.
            if (!(e.target as HTMLElement).closest(".menu-sub")) setAberto(aberto === i ? null : i);
          }}
          onMouseEnter={() => aberto !== null && setAberto(i)}
        >
          <Mnemonico texto={m.texto} />
          {aberto === i && <Submenu itens={m.id === "mnu1JANELA" ? itensJanela : m.filhos} executar={executar} />}
        </div>
      ))}
    </div>
  );
}

function FaixaCabecalho() {
  const mdi = useMdi();
  return (
    <div className="faixa-cabecalho">
      <div className="marca-app"><Clock size={38} color="var(--aqua-strong)" strokeWidth={2.25} />{NOME_APP}</div>
      <div className="barra-atalhos">
        {ATALHOS.map((a) => (
          <div key={a.texto} className="atalho-btn" onClick={() => (a.acao === "sair" ? void sair() : a.tela && mdi.abrir(a.tela))}>
            {ICONES_ATALHO[a.texto]}
            <span>{a.texto}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Principal() {
  useEffect(() => {
    if (!sessaoIniciada) {
      sessaoIniciada = true;
      void registrarLog(1, "SISTEMA: Sistema principal");
    }
    // O X da janela passa pelo mesmo fluxo de saída (backup automático).
    const desligar = getCurrentWindow().onCloseRequested((e) => {
      e.preventDefault();
      void sair();
    });
    return () => { void desligar.then((f) => f()); };
  }, []);
  return (
    <div className="principal">
      <ProvedorMdi buscarTela={buscarTela}>
        <BarraMenus />
        <FaixaCabecalho />
      </ProvedorMdi>
    </div>
  );
}
