// Tela Principal > Calculadora (spec 06 §11): escolha, Calculadora de horas, Jornadas e Configurações.
import { Calculator } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { chamar, dbListar, dbSalvar } from "../../api";
import { Botao, Caixa, CampoHora, CampoNumero, Linha, Opcao } from "../../componentes/Campos";
import { mascarar } from "../../componentes/formato";
import { CabecalhoTela } from "../../componentes/Grid";
import { mostrarErro, useOcupado } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import type { DefTela } from "../registro";
import { avaliar, exprHistorico, fmtJornada, fmtValor, jornada, lerHora, type Modo, operar, type Valor } from "./calculadora";
import "./manutencao.css";

const ic16 = <Calculator size={16} />;
const windows = navigator.userAgent.includes("Windows");

/** Configurações da calculadora (chaves novas em `configs`). */
async function lerConfig(): Promise<{ reduzida: string; decimais: boolean }> {
  const cs = await dbListar<{ nome: string; valor: string | null }>("configs");
  const v = (n: string) => cs.find((c) => c.nome === n)?.valor ?? null;
  return { reduzida: v("CalcHoraReduzida") ?? "52,5", decimais: v("CalcDecimais") === "True" };
}

function Escolha() {
  const j = useJanela();
  const [horas, setHoras] = useState(true);
  const { executar } = useOcupado();
  async function ok() {
    if (horas) j.abrir("calculadora:horas");
    else await executar(() => chamar("manutencao", "calculadora_sistema"));
    j.fechar();
  }
  return (
    <div style={{ padding: "10px 14px", display: "flex", flexDirection: "column", gap: 8, height: "100%" }}
      onKeyDown={(e) => { if (e.key === "Enter") void ok(); }}>
      <div className="secao-titulo">O que deseja usar?</div>
      <div style={{ paddingLeft: 12, display: "flex", flexDirection: "column", gap: 6 }}>
        <Opcao nome="calc" marcado={horas} aoMarcar={() => setHoras(true)}>Calculadora de horas</Opcao>
        {windows && <Opcao nome="calc" marcado={!horas} aoMarcar={() => setHoras(false)}>Calculadora do sistema</Opcao>}
      </div>
      <div className="rodape-botoes direita" style={{ padding: 0, marginTop: "auto" }}>
        <Botao padrao aoClicar={() => void ok()}>OK</Botao>
        <Botao aoClicar={() => j.fechar()}>Cancelar</Botao>
      </div>
    </div>
  );
}

const TECLAS: (string | null)[] = ["MC", "MR", "MS", "M+", "C", "7", "8", "9", "+", "BS", "4", "5", "6", "-", null, "1", "2", "3", "*", "=", "0", ":", null, "/"];

function CalculadoraHoras() {
  const j = useJanela();
  const [visor, setVisor] = useState("");
  const [novo, setNovo] = useState(false); // visor mostra um resultado: digitar começa outra conta
  const [memoria, setMemoria] = useState<Valor | null>(null);
  const [hist, setHist] = useState<{ texto: string; resultado: string }[]>([]);
  const [sel, setSel] = useState(-1);
  const raiz = useRef<HTMLDivElement | null>(null);
  useEffect(() => raiz.current?.focus(), []);

  function tecla(t: string) {
    const ultimo = visor.slice(-1);
    const ehOp = (c: string) => "+-*/".includes(c) && c !== "";
    if (/^[0-9:,]$/.test(t)) {
      setVisor((novo || visor === "Erro" ? "" : visor) + t);
      setNovo(false);
    } else if (ehOp(t)) {
      if (visor === "Erro") return;
      if (visor === "") { if (t === "-") setVisor("-"); return; }
      setVisor((ehOp(ultimo) ? visor.slice(0, -1) : visor) + t);
      setNovo(false);
    } else if (t === "=") {
      if (!visor || novo) return;
      const r = avaliar(visor);
      const res = r ? fmtValor(r) : "Erro";
      if (r) setHist((h) => [...h, { texto: `${exprHistorico(visor)} = ${res}`, resultado: res }]);
      setSel(-1);
      setVisor(res);
      setNovo(true);
    } else if (t === "BS") {
      setVisor(novo ? "" : visor.slice(0, -1));
      setNovo(false);
    } else if (t === "C") {
      setVisor("");
      setNovo(false);
    } else if (t === "MC") setMemoria(null);
    else if (t === "MS") setMemoria(avaliar(visor));
    else if (t === "M+") {
      const v = avaliar(visor);
      if (v) setMemoria(memoria ? operar(memoria, "+", v) : v);
    } else if (t === "MR" && memoria) {
      setVisor(novo || visor === "" || visor === "Erro" ? fmtValor(memoria) : ehOp(ultimo) ? visor + fmtValor(memoria) : visor);
      setNovo(false);
    }
  }

  function teclado(e: React.KeyboardEvent) {
    const mapa: Record<string, string> = { Enter: "=", Backspace: "BS", Escape: "C", Delete: "C", ".": "," };
    const t = mapa[e.key] ?? e.key;
    if (/^[0-9:,+\-*/=]$/.test(t) || t === "BS" || t === "C") {
      e.preventDefault();
      tecla(t);
    }
  }

  return (
    <div className="calc" ref={raiz} tabIndex={0} onKeyDown={teclado} style={{ outline: "none" }}>
      <div className="campo calc-visor" style={{ display: "flex", alignItems: "center" }}>
        <span style={{ fontSize: 10, color: "#888" }}>{memoria ? "M" : ""}</span>
        <span style={{ flex: 1, textAlign: "right" }}>{visor}</span>
      </div>
      <div className="calc-teclas">
        {TECLAS.map((t, i) =>
          t === null ? <span key={i} /> : (
            <button key={i} style={t === "=" ? { gridRow: "span 2" } : undefined} onClick={() => { tecla(t); raiz.current?.focus(); }}>{t}</button>
          ),
        )}
      </div>
      <div>Histórico</div>
      <div className="calc-hist">
        {hist.map((h, i) => (
          <div key={i} className={i === sel ? "sel" : undefined} onClick={() => { setSel(i); setVisor(h.resultado); setNovo(true); raiz.current?.focus(); }}>{h.texto}</div>
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <Botao aoClicar={() => j.abrir("calculadora:jornadas")}>Jornadas</Botao>
        <Botao aoClicar={() => void j.abrirModal("calculadora:config")}>Configurações</Botao>
      </div>
    </div>
  );
}

const COLS = ["Normais", "Not", "NotRed", "Norm + Not", "Norm + NotRed"];

function Jornadas() {
  const j = useJanela();
  const [linhas, setLinhas] = useState<[string, string][]>(Array.from({ length: 5 }, () => ["", ""]));
  const [reduzida, setReduzida] = useState("52,5");
  const [noite, setNoite] = useState<[string, string]>(["22:00", "05:00"]);
  const [modo, setModo] = useState<Modo>("horas");
  useEffect(() => {
    lerConfig().then((c) => { setReduzida(c.reduzida); if (c.decimais) setModo("decimais"); }).catch(console.error);
  }, []);

  const red = Number(reduzida.replace(",", "."));
  const [ni, nf] = noite.map(lerHora);
  const calc = linhas.map(([e, s]) => {
    const [a, b] = [lerHora(e), lerHora(s)];
    if (a === null || b === null || ni === null || nf === null || a >= 1440 || b >= 1440) return null;
    const r = jornada(a, b, ni, nf, red);
    return [r.normais, r.not, r.notRed, r.normNot, r.normNotRed];
  });
  const totais = COLS.map((_, k) => calc.reduce((s, c) => s + (c ? c[k] : 0), 0));
  const editar = (i: number, k: 0 | 1, v: string) => setLinhas((ls) => ls.map((l, x) => (x === i ? (k === 0 ? [mascarar(v, "99:99"), l[1]] : [l[0], mascarar(v, "99:99")]) : l)));

  return (
    <>
      <CabecalhoTela titulo="Cálculo de Jornadas" />
      <div className="jor" style={{ margin: "0 12px", padding: 10, background: "#fff", border: "1px solid var(--borda-painel)" }}>
        <table>
          <thead>
            <tr><th className="rot" />{["Entrada", "Saída", ...COLS].map((c) => <th key={c}>{c}</th>)}</tr>
          </thead>
          <tbody>
            {linhas.map((l, i) => (
              <tr key={i}>
                <td className="rot">Grupo {i + 1}</td>
                <td><input value={l[0]} placeholder="__:__" onChange={(e) => editar(i, 0, e.target.value)} /></td>
                <td><input value={l[1]} placeholder="__:__" onChange={(e) => editar(i, 1, e.target.value)} /></td>
                {COLS.map((_, k) => <td key={k} className="jcalc">{calc[i] ? fmtJornada(calc[i]![k], modo) : ""}</td>)}
              </tr>
            ))}
            <tr>
              <td className="rot">Totais</td><td className="jcalc" /><td className="jcalc" />
              {totais.map((t, k) => <td key={k} className="jcalc">{fmtJornada(t, modo)}</td>)}
            </tr>
          </tbody>
        </table>
      </div>
      <div style={{ display: "flex", gap: 24, padding: "8px 12px" }}>
        <div>
          <Linha rotulo="Valor da hora reduzida (minutos)" largura={200}><CampoNumero decimal valor={reduzida} aoMudar={setReduzida} largura={50} /></Linha>
          <Linha rotulo="Período Noturno" largura={200}>
            <CampoHora valor={noite[0]} aoMudar={(v) => setNoite([v, noite[1]])} /> as <CampoHora valor={noite[1]} aoMudar={(v) => setNoite([noite[0], v])} />
          </Linha>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <Opcao nome="jor-modo" marcado={modo === "horas"} aoMarcar={() => setModo("horas")}>Horas</Opcao>
          <Opcao nome="jor-modo" marcado={modo === "minutos"} aoMarcar={() => setModo("minutos")}>Minutos</Opcao>
          <Opcao nome="jor-modo" marcado={modo === "decimais"} aoMarcar={() => setModo("decimais")}>Decimais</Opcao>
        </div>
        <div style={{ marginLeft: "auto", alignSelf: "flex-end" }}><Botao aoClicar={() => j.fechar()}>Fechar</Botao></div>
      </div>
    </>
  );
}

function Configuracoes() {
  const j = useJanela();
  const [reduzida, setReduzida] = useState("52,5");
  const [decimais, setDecimais] = useState(false);
  useEffect(() => { lerConfig().then((c) => { setReduzida(c.reduzida); setDecimais(c.decimais); }).catch(console.error); }, []);
  async function ok() {
    try {
      await dbSalvar("configs", { nome: "CalcHoraReduzida", valor: reduzida || "52,5" });
      await dbSalvar("configs", { nome: "CalcDecimais", valor: decimais ? "True" : "False" });
      j.fechar(true);
    } catch (e) { await mostrarErro(e); }
  }
  return (
    <div style={{ padding: "10px 14px", display: "flex", flexDirection: "column", gap: 6, height: "100%" }}>
      <div className="secao-titulo">Configurações</div>
      <div>Valor da hora reduzida (minutos)</div>
      <CampoNumero decimal valor={reduzida} aoMudar={setReduzida} largura={50} />
      <Caixa marcado={decimais} aoMudar={setDecimais}>Mostrar resultados em decimais</Caixa>
      <div className="rodape-botoes direita" style={{ padding: 0, marginTop: "auto" }}>
        <Botao padrao aoClicar={() => void ok()}>OK</Botao>
        <Botao aoClicar={() => j.fechar()}>Cancelar</Botao>
      </div>
    </div>
  );
}

export const telas: DefTela[] = [
  { id: "calculadora", titulo: "Calculadora", icone: ic16, largura: 300, altura: 175, componente: Escolha },
  { id: "calculadora:horas", titulo: "Calculadora", icone: ic16, largura: 240, altura: 470, escFecha: false, componente: CalculadoraHoras },
  { id: "calculadora:jornadas", titulo: "Cálculo de Jornadas", icone: ic16, largura: 560, altura: 340, componente: Jornadas },
  { id: "calculadora:config", titulo: "Configurações", icone: ic16, largura: 230, altura: 200, componente: Configuracoes },
];
