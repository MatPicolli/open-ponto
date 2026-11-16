// Diálogo "Configuração de DSR" do horário (botão Descanso, spec 05 §5.2.4).
// Edita uma cópia da linha de `descansos`; o OK devolve ao formulário do horário, que grava no Concluir (log 87).
import { useState } from "react";
import { dbListar } from "../../api";
import { Botao, CampoHora, CampoNumero, Selecao } from "../../componentes/Campos";
import { avisar, mostrarErro } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { GradeEdit, Marca, Radio, Spin, opcoesHorarios, type HorarioResumo } from "./comum";
import { COLS_DESCANSOS, pick } from "./dados";
import { CampoMin } from "./opcoes";
import { sim, type Linha } from "./util";

const TIPOS_DSR: [number, string][] = [[1, "Automático"], [2, "Variável"]]; // 2 = PROPOSTA (INCERTO)
const FERIADOS = ["Como descanso no domingo", "Como descanso no dia", "Como Hora Normal no dia", "Como Hora Normal no descanso"];
const dd = (i: number) => String(i).padStart(2, "0");
const horaQtd = (s: unknown) => s == null || s === "" || /^\d{2,3}:[0-5]\d$/.test(String(s));

export function DialogoDescanso() {
  const janela = useJanela();
  const horarios = (janela.params.horarios as HorarioResumo[]) ?? [];
  const numero = janela.params.numero as number;
  const faltaInteira = !!janela.params.faltaInteira;
  const [l, setL] = useState<Linha>({ ...(janela.params.descansos as Linha) });
  const set = (m: Linha) => setL((x) => ({ ...x, ...m }));
  const ck = (col: string, texto: string, desab = false, filho = false) => (
    <Marca marcado={sim(l[col])} desabilitado={desab} estilo={filho ? { marginLeft: 20 } : undefined} aoMudar={(v) => set({ [col]: v ? 1 : 0 })}>{texto}</Marca>
  );
  const variavel = Number(l.tipo ?? 1) === 2;
  const n = Math.max(1, Math.min(20, Number(l.n_faixas ?? 1)));
  const extras = sim(l.incluir_extras);
  const feriados = l.config_feriado != null;

  async function copiar(h: number | "") {
    if (h === "") return set({ copia_horario_num: null });
    try {
      const [o] = await dbListar("descansos", { horario_num: h });
      if (o) setL({ ...l, ...pick(o, COLS_DESCANSOS), copia_horario_num: h });
      else set({ copia_horario_num: h });
    } catch (e) { await mostrarErro(e); }
  }

  async function ok() {
    const horas = [l.limite_faltas, ...Array.from({ length: n }, (_, i) => [l["f" + dd(i)], l["d" + dd(i)]]).flat()];
    if (!horas.every(horaQtd)) return void (await avisar("Hora inválida."));
    janela.fechar(l);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0, padding: "8px 10px" }}>
      <div className="linha-campo" style={{ marginBottom: 6 }}>
        <span style={{ minWidth: 70 }}>Descanso</span>
        <Selecao largura={185} valor={Number(l.tipo ?? 1)} opcoes={TIPOS_DSR} aoMudar={(v) => v !== "" && set({ tipo: v })} />
      </div>
      <div className="painel" style={{ flex: 1, padding: "12px 10px", overflow: "auto" }}>
        {!variavel ? <>
          <div className="linha-campo">
            <span style={{ width: 170 }}>Limite de horas falta</span>
            <CampoHora valor={String(l.limite_faltas ?? "")} aoMudar={(v) => set({ limite_faltas: v || null })} />
          </div>
          <div style={{ margin: "2px 0 8px" }}>Caso a soma das horas de falta na semana for superior a este limite, o descanso será descontado</div>
          <div className="linha-campo" style={{ marginBottom: 6 }}>
            <span style={{ width: 170 }}>Valor do DSR</span>
            <CampoMin valor={l.valor_dsr} aoMudar={(m) => set({ valor_dsr: m })} />
          </div>
          {ck("incluir_extras", "Incluir Horas Extras no cálculo")}
          <div style={{ marginLeft: 20 }}>
            <Radio nome="dsr-ex" desabilitado={!extras} marcado={!sim(l.incluir_extras_separadas)} aoMarcar={() => set({ incluir_extras_separadas: 0 })}>Na coluna de DSR</Radio>
            <Radio nome="dsr-ex" desabilitado={!extras} marcado={sim(l.incluir_extras_separadas)} aoMarcar={() => set({ incluir_extras_separadas: 1 })}>Em uma coluna separada</Radio>
            <div className="hz-ck" style={{ alignItems: "center", gap: 6 }}>
              <label style={{ display: "inline-flex", color: extras ? undefined : "#a0a0a0" }}>
                <input type="checkbox" disabled={!extras} checked={l.incluir_extras_uteis != null}
                  onChange={(e) => set({ incluir_extras_uteis: e.target.checked ? 5 : null })} /><span>Dias úteis por semana</span>
              </label>
              <CampoNumero largura={45} desabilitado={!extras || l.incluir_extras_uteis == null} valor={l.incluir_extras_uteis == null ? "" : String(l.incluir_extras_uteis)}
                aoMudar={(v) => set({ incluir_extras_uteis: v === "" ? 0 : Number(v) })} />
            </div>
          </div>
          {ck("semana_seguinte", "Descontar também da semana seguinte")}
          <Marca marcado={feriados} aoMudar={(v) => set({ config_feriado: v ? 0 : null })}>Incluir feriados</Marca>
          <div style={{ marginLeft: 20 }}>
            {FERIADOS.map((t, i) => (
              <Radio key={t} nome="dsr-fer" desabilitado={!feriados} marcado={feriados && Number(l.config_feriado) === i} aoMarcar={() => set({ config_feriado: i })}>{t}</Radio>
            ))}
            {ck("nao_descontar_feriado_domingo", "Caso feriado ocorra em domingo, descontar apenas um DSR", !feriados)}
          </div>
          {ck("separar_dsr_cc", "Separar o cálculo DSR para o Centro de Custo trabalhado")}
        </> : <>
          <div className="linha-campo" style={{ marginBottom: 6 }}>
            <span style={{ width: 130 }}>Número de faixas</span>
            <Spin valor={n} min={1} max={20} aoMudar={(v) => set({ n_faixas: v })} />
          </div>
          <div style={{ height: 160, overflow: "auto", border: "1px solid var(--borda-painel)", marginBottom: 12 }}>
            <GradeEdit largRotulo={70} colunas={[{ titulo: "até", largura: 66 }, { titulo: "Desconto", largura: 66 }]}
              linhas={Array.from({ length: n }, (_, i) => ({
                rotulo: i === n - 1 ? "Acima de" : "até",
                celulas: ["f", "d"].map((p) => ({ tipo: "hora" as const, valor: String(l[p + dd(i)] ?? ""), aoMudar: (v: string) => set({ [p + dd(i)]: v || null }) })),
              }))} />
          </div>
          {ck("dsr_especial", "Indicar os dias de DSR em cálculos")}
          {ck("descontar_feriados", "Descontar feriados em caso de faltas")}
          {ck("calculo_diario", "Usar como Cálculo Diário")}
          {ck("nao_descontar_admissao", "Não descontar DSR antes de admissão")}
          {ck("nao_descontar_afastamento", "Não descontar DSR durante afastamento")}
          {ck("incluir_atrasos_desconto", "Usar Atrasos e Faltas para descontar DSR", !faltaInteira)}
        </>}
      </div>
      <div style={{ marginTop: 8 }}>Copiar configurações do horário</div>
      <Selecao largura={185} vazio="<Nenhum>" valor={l.copia_horario_num == null ? "" : Number(l.copia_horario_num)}
        opcoes={opcoesHorarios(horarios.filter((h) => h.numero !== numero))} aoMudar={(v) => void copiar(v)} />
      <div className="hz-rodape" style={{ marginTop: 4 }}>
        <Botao padrao aoClicar={() => void ok()}>OK</Botao>
        <Botao aoClicar={() => janela.fechar()}>Cancelar</Botao>
      </div>
    </div>
  );
}
