// Diálogo "Tipo" (pincel de tipos de marcação) e "Tolerância Específica" do horário (spec 05 §5.2.6).
import { ArrowDownToLine } from "lucide-react";
import { Botao } from "../../componentes/Campos";
import { Marca, Painel } from "./comum";
import { COLS_TOLESP, type DadosHorario } from "./dados";
import { COR_TIPO, DIAS_CURTOS, TIPOS, sim, type Linha } from "./util";

type Opcao = { tipo: number; texto: string; cor: string; ajuda: string };
const CLT: Opcao[] = [
  { tipo: TIPOS.preAssinalado, texto: "Pré-Assinalado", cor: COR_TIPO[3], ajuda: "Registra batida automaticamente, caso haja batida no dia" },
  { tipo: TIPOS.normal, texto: "Normal", cor: "#000", ajuda: "Aceita a batida a qualquer hora" },
];
const OUTRA: Opcao[] = [
  { tipo: TIPOS.normal, texto: "Tolerância", cor: "#E0201C", ajuda: "Consulta T.Falta e T.Extra nas entradas e saídas" },
  { tipo: TIPOS.livre, texto: "Livre", cor: COR_TIPO[2], ajuda: "Aceita a batida a qualquer hora" },
  { tipo: TIPOS.preAssinalado, texto: "Pré-Assinalado", cor: COR_TIPO[3], ajuda: "Registra batida automaticamente, caso haja batida no dia" },
  { tipo: TIPOS.extraAnterior, texto: "Extra Anterior", cor: COR_TIPO[4], ajuda: "Permite hora extra anterior a tolerância" },
  { tipo: TIPOS.extraPosterior, texto: "Extra Posterior", cor: COR_TIPO[5], ajuda: "Permite hora extra posterior a tolerância" },
];

/** Painel não modal: escolhe o "pincel"; o clique nas células do grid do horário aplica o tipo. */
export function PainelTipo(p: { legislacao: number; pincel: number | null; aoEscolher: (t: number) => void; aoTolerancia: () => void; aoFechar: () => void }) {
  const opcoes = p.legislacao === 1 ? OUTRA : CLT;
  return (
    <Painel livre largura={320} titulo={p.legislacao === 1 ? "Tipo controle de acesso" : "Tipo de marcação"} aoFechar={p.aoFechar}
      estilo={{ position: "absolute", right: 12, top: 48, zIndex: 41 }}
      rodape={<><Botao largura={135} aoClicar={p.aoTolerancia}>Tolerância Específica</Botao><span style={{ flex: 1 }} /><Botao aoClicar={p.aoFechar}>Fechar</Botao></>}>
      {opcoes.map((o) => (
        <div key={o.texto} style={{ display: "flex", gap: 8, alignItems: "flex-start", marginBottom: 8 }}>
          <button className="botao" style={{ width: 110, color: o.cor, flex: "none", background: p.pincel === o.tipo ? "var(--sel-bg)" : undefined, outline: p.pincel === o.tipo ? "1px solid var(--btn-foco)" : undefined }}
            onClick={() => p.aoEscolher(o.tipo)}>{o.texto}</button>
          <span>{o.ajuda}</span>
        </div>
      ))}
      <div>Para desabilitar tipo escolhido, clique botão direito do mouse.</div>
    </Painel>
  );
}

const PARES = ["Ent1", "Saí1", "Ent2", "Saí2", "Ent3", "Saí3", "Ent4", "Saí4", "Ent5", "Saí5"];

/** Grade de tolerâncias específicas (minutos "De"/"Até" por batida e dia). */
export function PainelTolerancia(p: { d: DadosHorario; mudar: (f: (d: DadosHorario) => DadosHorario) => void; aoFechar: () => void }) {
  const usar = sim(p.d.opc.tolerancia_especifica);
  const setOpc = (m: Linha) => p.mudar((d) => ({ ...d, opc: { ...d.opc, ...m } }));
  const setCel = (dia: number, col: string, v: string) =>
    p.mudar((d) => ({ ...d, tolEsp: d.tolEsp.map((t, i) => (i === dia ? { ...t, [col]: v || null } : t)) }));
  const copiar = () => p.mudar((d) => ({
    ...d, tolEsp: d.tolEsp.map((t, i) => (i >= 1 && i <= 4 ? { ...t, ...Object.fromEntries(COLS_TOLESP.map((c) => [c, d.tolEsp[0][c] ?? null])) } : t)),
  }));
  return (
    <Painel titulo="Tolerância Específica" largura={840} altura={262} aoFechar={p.aoFechar}
      rodape={<>
        <span className="link" style={{ display: "inline-flex", alignItems: "center", gap: 3, textDecoration: "none", color: "var(--texto)" }} onClick={() => usar && copiar()}>
          <ArrowDownToLine size={14} color="#2e9b2e" />Copiar
        </span>
        <span style={{ width: 16 }} />
        <Marca estilo={{ margin: 0 }} marcado={usar} aoMudar={(v) => setOpc({ tolerancia_especifica: v ? 1 : 0, ...(v ? {} : { calcular_tol_esp: 0 }) })}>Usar tolerância especial</Marca>
        <span style={{ width: 16 }} />
        <Marca estilo={{ margin: 0 }} marcado={sim(p.d.opc.calcular_tol_esp)} desabilitado={!usar} aoMudar={(v) => setOpc({ calcular_tol_esp: v ? 1 : 0 })}>Aplicar em Cálculos</Marca>
        <span style={{ flex: 1 }} />
        <Botao aoClicar={p.aoFechar}>Fechar</Botao>
      </>}>
      <div style={{ overflow: "auto", border: "1px solid var(--borda-painel)", background: "#fff", flex: 1 }}>
        <table className="hz-grade" style={{ width: "100%" }}>
          <thead>
            <tr><th style={{ width: 30 }} />{PARES.map((t) => <th key={t} colSpan={2}>{t}</th>)}</tr>
            <tr><th />{PARES.flatMap((t) => [<th key={t + "d"}>De</th>, <th key={t + "a"}>Até</th>])}</tr>
          </thead>
          <tbody>
            {DIAS_CURTOS.map((dia, i) => (
              <tr key={dia}>
                <td className="rot">{dia}</td>
                {COLS_TOLESP.map((c) => (
                  <td key={c}>
                    <input disabled={!usar} value={String(p.d.tolEsp[i]?.[c] ?? "")} maxLength={3}
                      onChange={(e) => /^\d*$/.test(e.target.value) && setCel(i, c, e.target.value)} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Painel>
  );
}
