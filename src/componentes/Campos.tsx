// Controles de formulário no estilo clássico (spec de telas §1.4, §4.4).
// Todos são controlados: `valor` + `aoMudar`.
import { CalendarDays } from "lucide-react";
import { forwardRef, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { mascarar } from "./formato";

type Base = { largura?: number; desabilitado?: boolean; somenteLeitura?: boolean; estilo?: CSSProperties; autoFocus?: boolean };

export const CampoTexto = forwardRef<HTMLInputElement, Base & { valor: string; aoMudar: (v: string) => void; tamanho?: number; maiusculas?: boolean }>(
  function CampoTexto(p, ref) {
    return (
      <input
        ref={ref}
        className="campo"
        style={{ width: p.largura ?? 200, ...p.estilo }}
        value={p.valor}
        maxLength={p.tamanho}
        disabled={p.desabilitado}
        readOnly={p.somenteLeitura}
        autoFocus={p.autoFocus}
        onFocus={(e) => e.target.select()}
        onChange={(e) => p.aoMudar(p.maiusculas ? e.target.value.toUpperCase() : e.target.value)}
      />
    );
  },
);

/** Campo com máscara de dígitos ("99/99/9999", "99:99", "99.999.999/9999-99"...). */
export function CampoMascara(p: Base & { valor: string; aoMudar: (v: string) => void; mascara: string }) {
  return (
    <input
      className="campo"
      style={{ width: p.largura ?? (p.mascara.length * 8 + 12), ...p.estilo }}
      value={p.valor}
      placeholder={p.mascara.replace(/9/g, "_")}
      disabled={p.desabilitado}
      readOnly={p.somenteLeitura}
      autoFocus={p.autoFocus}
      onFocus={(e) => e.target.select()}
      onChange={(e) => p.aoMudar(mascarar(e.target.value, p.mascara))}
    />
  );
}

/** Data "dd/mm/aaaa" + botão de calendário mensal (spec 05 §1.4, §8.1). `semCalendario` oculta o botão. */
export function CampoData(p: Base & { valor: string; aoMudar: (v: string) => void; semCalendario?: boolean }) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const campo = <CampoMascara {...p} mascara="99/99/9999" largura={p.largura ?? 90} />;
  if (p.semCalendario) return campo;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
      {campo}
      <button type="button" title="Calendário" tabIndex={-1} onMouseDown={(e) => e.stopPropagation()} disabled={p.desabilitado || p.somenteLeitura}
        style={{ border: "none", background: "transparent", padding: 1, display: "inline-flex", cursor: "default", opacity: p.desabilitado || p.somenteLeitura ? 0.4 : 1 }}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setPos(pos ? null : { x: Math.max(0, Math.min(r.right - 200, window.innerWidth - 202)), y: r.bottom + 182 > window.innerHeight ? r.top - 182 : r.bottom + 2 });
        }}>
        <CalendarDays size={16} color="#1f6fc5" />
      </button>
      {pos && createPortal(<Calendario valor={p.valor} x={pos.x} y={pos.y} aoFechar={() => setPos(null)} aoEscolher={(d) => { setPos(null); p.aoMudar(d); }} />, document.body)}
    </span>
  );
}

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const dd = (n: number) => String(n).padStart(2, "0");

/** Dias exibidos na grade do mês (semanas de domingo a sábado; dias de fora são null). */
function gradeMes(ano: number, mes: number): (number | null)[] {
  const vazios = new Date(ano, mes, 1).getDay();
  const dias = new Date(ano, mes + 1, 0).getDate();
  const g: (number | null)[] = [...Array(vazios).fill(null), ...Array.from({ length: dias }, (_, i) => i + 1)];
  while (g.length % 7) g.push(null);
  return g;
}

/** Popup 200×180: ‹ mês/ano ›, grade Dom..Sáb, hoje destacado; clique escolhe, Esc ou clique fora fecha. */
function Calendario(p: { valor: string; x: number; y: number; aoEscolher: (d: string) => void; aoFechar: () => void }) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(p.valor);
  const hoje = new Date();
  const [ref, setRef] = useState<HTMLDivElement | null>(null);
  const [mes, setMes] = useState(() => (m && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? { a: Number(m[3]), m: Number(m[2]) - 1 } : { a: hoje.getFullYear(), m: hoje.getMonth() }));
  const ir = (d: number) => setMes(({ a, m: x }) => ({ a: a + Math.floor((x + d) / 12), m: (x + d + 12) % 12 }));
  useEffect(() => {
    ref?.focus();
    const fora = (e: MouseEvent) => ref && !ref.contains(e.target as Node) && p.aoFechar();
    window.addEventListener("mousedown", fora);
    return () => window.removeEventListener("mousedown", fora);
  }, [ref]); // eslint-disable-line react-hooks/exhaustive-deps
  const ehHoje = (d: number) => d === hoje.getDate() && mes.m === hoje.getMonth() && mes.a === hoje.getFullYear();
  const escolhido = (d: number) => !!m && d === Number(m[1]) && mes.m === Number(m[2]) - 1 && mes.a === Number(m[3]);
  const seta = { border: "none", background: "transparent", cursor: "default", fontWeight: "bold", padding: "0 6px" } as const;
  return (
    <div ref={setRef} tabIndex={-1} role="dialog" aria-label="Calendário"
      style={{ position: "fixed", left: p.x, top: p.y, width: 200, height: 180, // zIndex: acima das janelas MDI (z cresce a cada ativação), abaixo das MessageBox (20000)
        zIndex: 15000, outline: "none", background: "#fff",
        border: "1px solid var(--borda-painel)", boxShadow: "2px 3px 8px rgba(0,0,0,.3)", padding: 4, boxSizing: "border-box", display: "flex", flexDirection: "column" }}
      onKeyDown={(e) => {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); p.aoFechar(); }
        else if (e.key === "PageUp" || e.key === "PageDown") { e.preventDefault(); ir(e.key === "PageUp" ? -1 : 1); }
      }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: "var(--bg-janela)", height: 20 }}>
        <button type="button" title="Mês anterior" style={seta} onClick={() => ir(-1)}>‹</button>
        <span style={{ fontWeight: "bold" }}>{MESES[mes.m]} {mes.a}</span>
        <button type="button" title="Próximo mês" style={seta} onClick={() => ir(1)}>›</button>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", textAlign: "center", flex: 1, alignContent: "start", rowGap: 1, marginTop: 2 }}>
        {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((d) => <span key={d} style={{ color: "#7a7a7a", fontSize: 10, borderBottom: "1px solid var(--grid-linha)" }}>{d}</span>)}
        {gradeMes(mes.a, mes.m).map((d, i) => (
          <span key={i} onClick={() => d && p.aoEscolher(`${dd(d)}/${dd(mes.m + 1)}/${mes.a}`)}
            style={{ lineHeight: "18px", background: d && escolhido(d) ? "var(--sel-lista-foco)" : undefined, color: d && escolhido(d) ? "#fff" : undefined,
              border: d && ehHoje(d) ? "1px solid #d32f2f" : "1px solid transparent" }}>
            {d ?? ""}
          </span>
        ))}
      </div>
    </div>
  );
}
export const CampoHora = (p: Base & { valor: string; aoMudar: (v: string) => void }) => <CampoMascara {...p} mascara="99:99" largura={p.largura ?? 50} />;

/** Número inteiro (bloqueia outras teclas) ou decimal com vírgula. */
export function CampoNumero(p: Base & { valor: string; aoMudar: (v: string) => void; decimal?: boolean; tamanho?: number }) {
  const re = p.decimal ? /^-?\d*(,\d*)?$/ : /^-?\d*$/;
  return (
    <input
      className="campo"
      style={{ width: p.largura ?? 70, textAlign: "right", ...p.estilo }}
      value={p.valor}
      maxLength={p.tamanho}
      disabled={p.desabilitado}
      readOnly={p.somenteLeitura}
      onFocus={(e) => e.target.select()}
      onChange={(e) => re.test(e.target.value) && p.aoMudar(e.target.value)}
    />
  );
}

export function Caixa(p: { marcado: boolean; aoMudar: (v: boolean) => void; children?: ReactNode; desabilitado?: boolean }) {
  return (
    <label style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
      <input type="checkbox" checked={p.marcado} disabled={p.desabilitado} onChange={(e) => p.aoMudar(e.target.checked)} />
      {p.children}
    </label>
  );
}

export function Opcao(p: { marcado: boolean; aoMarcar: () => void; children?: ReactNode; desabilitado?: boolean; nome?: string }) {
  return (
    <label style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
      <input type="radio" name={p.nome} checked={p.marcado} disabled={p.desabilitado} onChange={(e) => e.target.checked && p.aoMarcar()} />
      {p.children}
    </label>
  );
}

/** Combobox de lista fixa. `opcoes`: [valor, texto]. Valor vazio "" = nenhum. */
export function Selecao<V extends string | number>(p: Base & { valor: V | ""; aoMudar: (v: V | "") => void; opcoes: [V, string][]; vazio?: string }) {
  return (
    <select
      className="campo"
      style={{ width: p.largura ?? 200, ...p.estilo }}
      value={String(p.valor)}
      disabled={p.desabilitado}
      onChange={(e) => {
        const o = p.opcoes.find(([v]) => String(v) === e.target.value);
        p.aoMudar(o ? o[0] : "");
      }}
    >
      {p.vazio !== undefined && <option value="">{p.vazio}</option>}
      {p.opcoes.map(([v, t]) => <option key={String(v)} value={String(v)}>{t}</option>)}
    </select>
  );
}

/** Linha "Rótulo  [controle]". `portaria` pinta o rótulo de azul (campos exigidos pela Portaria 1510). */
export function Linha(p: { rotulo?: ReactNode; portaria?: boolean; largura?: number; children: ReactNode }) {
  return (
    <div className="linha-campo">
      {p.rotulo !== undefined && <span className={"rotulo" + (p.portaria ? " portaria" : "")} style={{ minWidth: p.largura ?? 95 }}>{p.rotulo}</span>}
      {p.children}
    </div>
  );
}

export function Botao(p: { children: ReactNode; aoClicar: () => void; padrao?: boolean; desabilitado?: boolean; largura?: number; titulo?: string }) {
  return (
    <button className={"botao" + (p.padrao ? " padrao" : "")} style={p.largura ? { width: p.largura } : undefined} disabled={p.desabilitado} title={p.titulo} onClick={p.aoClicar}>
      {p.children}
    </button>
  );
}
