// Diálogo "Configuração de Horas Extras" do horário (botão Extras, spec 05 §5.2.5).
// Edita cópias de `valores`, `faixas` e das colunas de banco de horas por dia; o OK devolve ao formulário
// do horário, que grava no Concluir (log 88).
import { useState, type ReactNode } from "react";
import { dbListar } from "../../api";
import { Botao, CampoHora, CampoNumero, Selecao } from "../../componentes/Campos";
import { avisar, mostrarErro } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { Checklist, GradeEdit, ListaSecoes, Marca, Painel, Spin, opcoesHorarios, type HorarioResumo } from "./comum";
import { COLS_FAIXAS, COLS_VALORES, pick } from "./dados";
import { CampoMin } from "./opcoes";
import { ACUMULOS, DIAS, faixaPadrao, horaParaMin, minParaHora, rotulosFaixas, secoesExtras, sim, type Linha } from "./util";

export type ResultadoExtras = { valores: Linha; faixas: Record<number, Linha>; bhDias: Linha[] };

const CONTROLES: [number, string][] = [[0, "Diário"], [1, "Semanal"], [2, "Mensal"]];
// shortcut: códigos de tipo_arredondamento / desc_faltas_extras / bh_faltas seguem a spec 01 (INCERTO no original).
const ARRED: [number, string][] = [[0, "Mais próximo"], [1, "Para cima"], [2, "Para baixo"]];
const PRIORIDADE: [number, string][] = [[0, "Mais significativas"], [1, "Menos significativas"]];
const BH_EXTRAS: [number, string][] = [[0, "Todas as horas extras"], [1, "Somente a 1º faixa de extra"], [2, "Somente a última faixa de extra"], [3, "Usar configuração especial"]];
const BH_FALTAS: [number, string][] = [[0, "Todas as horas faltas"], [1, "Nenhuma hora falta"], [2, "Diário"], [3, "Semanal"], [4, "Mensal"]];
const BH_ATRASOS: [number, string][] = [[0, "Nenhuma hora atraso"], [1, "Todas as horas atraso"]];
const IGNORAR = [{ chave: 0, texto: "Úteis" }, { chave: 1, texto: "Sábados" }, { chave: 2, texto: "Domingos" }, { chave: 3, texto: "Feriados" }, { chave: 4, texto: "Dia especial" }, { chave: 5, texto: "Folga" }];
const LINHAS_BH = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo", "Feriados", "Folgas"];

/** Valor de BH por dia: minutos, ou percentual inteiro quando "Em Perc." (exibido como "pp:00"). */
const bhTexto = (v: unknown, perc: boolean) => (v == null ? "" : perc ? `${String(v).padStart(2, "0")}:00` : minParaHora(Number(v)));
const bhValor = (t: string, perc: boolean) => { const m = horaParaMin(t); return m == null ? null : perc ? Math.floor(m / 60) : m; };

export function DialogoExtras() {
  const janela = useJanela();
  const horarios = (janela.params.horarios as HorarioResumo[]) ?? [];
  const numero = janela.params.numero as number;
  const vi = janela.params.valores as Linha;
  const [v, setV] = useState<Linha>({ ...vi });
  const [faixas, setFaixas] = useState<Record<number, Linha>>({ ...(janela.params.faixas as Record<number, Linha>) });
  const bhIni = janela.params.bhDias as Linha[];
  // 9 linhas da grade especial do banco: [texto hh:mm, em percentual]
  const [bh, setBh] = useState<[string, boolean][]>(() => [
    ...bhIni.map((d): [string, boolean] => [bhTexto(d.bh_valor, sim(d.bh_percentual)), sim(d.bh_percentual)]),
    [bhTexto(vi.bh_feriado_valor, sim(vi.bh_feriado_perc)), sim(vi.bh_feriado_perc)],
    [bhTexto(vi.bh_folga_valor, sim(vi.bh_folga_perc)), sim(vi.bh_folga_perc)],
  ]);
  const percFaltas = sim(v.bh_faltas_percentual);
  const [limFaltas, setLimFaltas] = useState(v.bh_faltas_limite == null ? "" : percFaltas ? String(v.bh_faltas_limite) : minParaHora(Number(v.bh_faltas_limite)));
  const [secao, setSecao] = useState(0);
  const [tipoBh, setTipoBh] = useState(0);
  const [ignorar, setIgnorar] = useState(false);
  const set = (m: Linha) => setV((x) => ({ ...x, ...m }));
  const secoes = secoesExtras(Number(v.acumulo ?? 0));
  const atual = secoes[Math.min(secao, secoes.length - 1)];

  const ck = (col: string, texto: ReactNode, desab = false, filho = false) => (
    <Marca marcado={sim(v[col])} desabilitado={desab} estilo={filho ? { marginLeft: 20 } : undefined} aoMudar={(x) => set({ [col]: x ? 1 : 0 })}>{texto}</Marca>
  );
  const faixa = (c: number) => faixas[c] ?? faixaPadrao(0, c);
  const setFaixa = (c: number, m: Linha) => setFaixas((f) => ({ ...f, [c]: { ...(f[c] ?? faixaPadrao(0, c)), ...m } }));

  async function copiar(h: number | "") {
    if (h === "") return set({ copia_horario_num: null });
    try {
      const [[o], fs, dias] = await Promise.all([dbListar("valores", { horario_num: h }), dbListar("faixas", { horario_num: h }), dbListar("horarios", { numero: h }, "dia_semana")]);
      if (o) setV({ ...v, ...pick(o, COLS_VALORES), copia_horario_num: h });
      else set({ copia_horario_num: h });
      setFaixas((atuais) => ({ ...atuais, ...Object.fromEntries(fs.map((f) => [Number(f.dia_semana), { ...(atuais[Number(f.dia_semana)] ?? faixaPadrao(0, Number(f.dia_semana))), ...pick(f, COLS_FAIXAS) }])) }));
      const o2 = o ?? {};
      setBh([
        ...Array.from({ length: 7 }, (_, i): [string, boolean] => { const d = dias.find((x) => Number(x.dia_semana) === i + 1) ?? {}; return [bhTexto(d.bh_valor, sim(d.bh_percentual)), sim(d.bh_percentual)]; }),
        [bhTexto(o2.bh_feriado_valor, sim(o2.bh_feriado_perc)), sim(o2.bh_feriado_perc)],
        [bhTexto(o2.bh_folga_valor, sim(o2.bh_folga_perc)), sim(o2.bh_folga_perc)],
      ]);
    } catch (e) { await mostrarErro(e); }
  }

  async function ok() {
    if (bh.some(([t]) => t !== "" && horaParaMin(t) == null)) return void (await avisar("Banco de Horas: hora inválida."));
    const lim = limFaltas.trim() === "" ? null : percFaltas ? Number(limFaltas) : horaParaMin(limFaltas);
    if (limFaltas.trim() !== "" && (lim == null || Number.isNaN(lim))) return void (await avisar("Banco de Horas: quantidade de faltas inválida."));
    const valores: Linha = {
      ...v, bh_faltas_limite: lim,
      bh_feriado_valor: bhValor(bh[7][0], bh[7][1]), bh_feriado_perc: bh[7][1] ? 1 : 0,
      bh_folga_valor: bhValor(bh[8][0], bh[8][1]), bh_folga_perc: bh[8][1] ? 1 : 0,
    };
    const bhDias = bh.slice(0, 7).map(([t, p]) => ({ bh_valor: bhValor(t, p), bh_percentual: p ? 1 : 0 }));
    janela.fechar({ valores, faixas, bhDias } satisfies ResultadoExtras);
  }

  const modoBh = sim(v.bh_variavel) ? 3 : sim(v.bh_ultima_faixa) ? 2 : sim(v.bh_primeira_faixa) ? 1 : 0;
  const bhLig = sim(v.bh_habilitado);

  function conteudo(): ReactNode {
    if (atual.codigo !== undefined) {
      const c = atual.codigo;
      const f = faixa(c);
      const n = Math.max(1, Math.min(10, Number(f.n_faixa ?? 1)));
      const horas = Array.from({ length: 10 }, (_, i) => (f["v" + i] == null ? null : Number(f["v" + i])));
      const txt = (x: unknown) => (x == null ? "" : String(x).replace(".", ","));
      return <>
        <div className="linha-campo" style={{ marginBottom: 10 }}>
          <span style={{ width: 120 }}>Controle de horas</span>
          <Selecao largura={190} valor={Number(f.controle ?? 0)} opcoes={CONTROLES} aoMudar={(x) => x !== "" && setFaixa(c, { controle: x })} />
        </div>
        <div className="linha-campo" style={{ marginBottom: 6 }}>
          <span style={{ width: 120 }}>Número de faixas</span>
          <Spin valor={n} min={1} max={10} aoMudar={(x) => setFaixa(c, { n_faixa: x })} />
        </div>
        <div style={{ marginLeft: 44, width: 202, height: 112, overflow: "auto", border: "1px solid var(--borda-painel)" }}>
          <GradeEdit largRotulo={66} colunas={[{ titulo: "Horas", largura: 64 }, { titulo: "Coluna", largura: 64 }]}
            linhas={rotulosFaixas(n, horas).map((rot, i) => ({
              rotulo: rot,
              celulas: [
                { valor: txt(f["v" + i]), aoMudar: (x: string) => /^\d*(,\d*)?$/.test(x) && setFaixa(c, { ["v" + i]: x === "" ? null : Number(x.replace(",", ".")) }) },
                { valor: txt(f["per" + i]), aoMudar: (x: string) => /^\d*(,\d*)?$/.test(x) && setFaixa(c, { ["per" + i]: x === "" ? null : Number(x.replace(",", ".")) }) },
              ],
            }))} />
        </div>
        {c === 4 && (
          <div className="linha-campo" style={{ marginTop: 24 }}>
            <span style={{ width: 120 }}>Usar especial para</span>
            <Selecao largura={190} vazio="<Não Usar>" valor={f.dia_especial == null ? "" : Number(f.dia_especial)}
              opcoes={DIAS.map((d, i): [number, string] => [i + 1, d])} aoMudar={(x) => setFaixa(c, { dia_especial: x === "" ? null : x })} />
          </div>
        )}
      </>;
    }
    switch (atual.nome) {
      case "Gerais": {
        const arred = sim(v.arredondar_extras);
        const desc = v.desc_faltas_extras != null;
        const inter = v.interjornada != null;
        return <>
          <div className="linha-campo" style={{ marginBottom: 10 }}>
            <span style={{ width: 70 }}>Acumular</span>
            <Selecao largura={270} valor={Number(v.acumulo ?? 0)} opcoes={ACUMULOS.map((t, i): [number, string] => [i, t])} aoMudar={(x) => x !== "" && set({ acumulo: x })} />
          </div>
          {ck("multiplicar_percentual", "Multiplicar extras pelo percentual")}
          <div className="hz-ck" style={{ alignItems: "center", gap: 6 }}>
            <label style={{ display: "inline-flex", width: 200 }}>
              <input type="checkbox" checked={arred} onChange={(e) => set({ arredondar_extras: e.target.checked ? 1 : 0 })} /><span>Arredondar horas extras</span>
            </label>
            <span>Razão</span>
            <CampoNumero largura={40} desabilitado={!arred} valor={v.valor_arredondar == null ? "" : String(v.valor_arredondar)} aoMudar={(x) => set({ valor_arredondar: x === "" ? null : Number(x) })} />
            <span>minutos</span>
          </div>
          <div className="hz-filho" style={{ marginBottom: 4 }}>
            <Selecao largura={170} desabilitado={!arred} vazio="" valor={v.tipo_arredondamento == null ? "" : Number(v.tipo_arredondamento)} opcoes={ARRED}
              aoMudar={(x) => set({ tipo_arredondamento: x === "" ? null : x })} />
          </div>
          {ck("nao_arredondar_noturnas", "Não arredondar horas noturnas", !arred, true)}
          <div className="hz-ck" style={{ alignItems: "center", gap: 6 }}>
            <label style={{ display: "inline-flex", width: 200 }}>
              <input type="checkbox" checked={desc} onChange={(e) => set({ desc_faltas_extras: e.target.checked ? 0 : null })} /><span>Descontar FALTAS das EXTRAS</span>
            </label>
            <Selecao largura={170} desabilitado={!desc} valor={desc ? Number(v.desc_faltas_extras) : ""} vazio="" opcoes={PRIORIDADE}
              aoMudar={(x) => x !== "" && set({ desc_faltas_extras: x })} />
          </div>
          <div className="hz-ck" style={{ alignItems: "center", gap: 6 }}>
            <label style={{ display: "inline-flex", width: 200 }}>
              <input type="checkbox" checked={inter} onChange={(e) => set({ interjornada: e.target.checked ? 11 * 60 : null, ...(e.target.checked ? {} : { interjornada_separada: 0 }) })} /><span>Interjornadas menor que</span>
            </label>
            <CampoMin valor={v.interjornada} desabilitado={!inter} aoMudar={(m) => m !== null && set({ interjornada: m })} />
            <span>horas</span>
          </div>
          {ck("interjornada_separada", "Calcular em coluna separada", !inter, true)}
          {ck("separar_ex_noturnas", "Separar Extras Noturnas de Extras Normais")}
          {ck("separar_ex_intervalo", "Separar Extras Intervalos de Extras Normais")}
          {ck("agrupar_extras", "Agrupar extras de mesma porcentagem")}
          {ck("grupo_extra", "Usar horas somente do Grupo de Extras")}
        </>;
      }
      case "Banco de Horas": {
        const especial = modoBh === 3;
        const faltasQtd = Number(v.bh_faltas ?? 0) >= 2;
        return <>
          {ck("bh_habilitado", "Habilitar banco de horas")}
          <div className="linha-campo" style={{ marginBottom: 10 }}>
            <span style={{ width: 100 }}>Tipo de horas</span>
            <Selecao largura={125} desabilitado={!bhLig} valor={tipoBh} opcoes={[[0, "Extras"], [1, "Faltas"], [2, "Atrasos"]]} aoMudar={(x) => x !== "" && setTipoBh(x)} />
          </div>
          {tipoBh === 0 && <>
            <div className="linha-campo" style={{ marginBottom: 6 }}>
              <Selecao largura={240} desabilitado={!bhLig} valor={modoBh} opcoes={BH_EXTRAS}
                aoMudar={(x) => x !== "" && set({ bh_primeira_faixa: x === 1 ? 1 : 0, bh_ultima_faixa: x === 2 ? 1 : 0, bh_variavel: x === 3 ? 1 : 0 })} />
              <span className="link" onClick={() => bhLig && setIgnorar(true)}>Ignorar faixas de extras</span>
            </div>
            <GradeEdit largRotulo={0} estilo={{ marginBottom: 8 }} colunas={[{ titulo: "Dia da Semana", largura: 95 }, { titulo: "Horas", largura: 58 }, { titulo: "Em Perc.", largura: 58 }]}
              linhas={LINHAS_BH.map((rot, i) => ({
                rotulo: rot,
                celulas: [
                  { tipo: "fixo" as const, valor: rot, classe: "rot" },
                  { tipo: "hora" as const, desab: !bhLig || !especial, valor: bh[i][0], aoMudar: (x: string) => setBh(bh.map((b, j) => (j === i ? [x, b[1]] : b))) },
                  { tipo: "x" as const, desab: !bhLig || !especial, valor: bh[i][1] ? "X" : "", aoMudar: (x: string) => setBh(bh.map((b, j) => (j === i ? [b[0], !!x] : b))) },
                ],
              }))} />
            {ck("bh_usar_multiplicador", "Habilitar multiplicador de faixas em banco de horas", !bhLig)}
            {ck("bh_usar_multi_somen_saldo_posi", "Multiplicar somente se saldo for positivo", !bhLig || !sim(v.bh_usar_multiplicador), true)}
          </>}
          {tipoBh === 1 && <>
            <div className="linha-campo" style={{ marginBottom: 6 }}>
              <span style={{ width: 100 }}>Controle</span>
              <Selecao largura={190} desabilitado={!bhLig} valor={Number(v.bh_faltas ?? 0)} opcoes={BH_FALTAS} aoMudar={(x) => x !== "" && set({ bh_faltas: x })} />
            </div>
            {faltasQtd && (
              <div className="linha-campo" style={{ marginBottom: 6, marginLeft: 100 }}>
                {percFaltas
                  ? <CampoNumero largura={50} desabilitado={!bhLig} valor={limFaltas} aoMudar={setLimFaltas} />
                  : <CampoHora largura={55} desabilitado={!bhLig} valor={limFaltas} aoMudar={setLimFaltas} />}
                <label style={{ display: "inline-flex", gap: 3, alignItems: "center" }}>
                  <input type="checkbox" disabled={!bhLig} checked={percFaltas} onChange={(e) => { set({ bh_faltas_percentual: e.target.checked ? 1 : 0 }); setLimFaltas(""); }} />em percentual
                </label>
              </div>
            )}
            {ck("bh_n_desc_dsr_faltas", "Não descontar DSR para faltas utilizadas no banco de horas", !bhLig)}
          </>}
          {tipoBh === 2 && (
            <div className="linha-campo">
              <span style={{ width: 100 }}>Controle</span>
              <Selecao largura={190} desabilitado={!bhLig} valor={Number(v.bh_atrasos ?? 0)} opcoes={BH_ATRASOS} aoMudar={(x) => x !== "" && set({ bh_atrasos: x })} />
            </div>
          )}
        </>;
      }
      default: // Divisões Noturnas
        return <>
          {ck("dividir_extras_noite", "Separar somatória de horas extras após a meia noite")}
          {ck("nao_dividir_feriado", "Não dividir extras em feriados", !sim(v.dividir_extras_noite), true)}
          {ck("nao_dividir_domingo", "Não dividir extras em domingos", !sim(v.dividir_extras_noite), true)}
          <div style={{ height: 10 }} />
          {ck("dividir_jornada_extra", "Dividir jornadas quando houver folga antes ou após a meia noite")}
          {ck("d_jornada_nao_feriado", "Não dividir em feriados", !sim(v.dividir_jornada_extra), true)}
          {ck("d_jornada_nao_folga", "Não dividir em folgas", !sim(v.dividir_jornada_extra), true)}
          <div style={{ height: 10 }} />
          {ck("nao_reiniciar_divisao", "Não reiniciar divisões de extras entre diurnas e noturnas")}
        </>;
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0, padding: "8px 10px", position: "relative" }}>
      <div style={{ display: "flex", gap: 14, flex: 1, minHeight: 0 }}>
        <ListaSecoes itens={secoes.map((s) => s.nome)} sel={Math.min(secao, secoes.length - 1)} aoSelecionar={setSecao} largura={168} />
        <div className="hz-conteudo" style={{ padding: "10px 16px" }}>{conteudo()}</div>
      </div>
      <div style={{ display: "flex", alignItems: "flex-end", marginTop: 4 }}>
        <div>
          <div>Copiar configurações do horário</div>
          <Selecao largura={192} vazio="<Nenhum>" valor={v.copia_horario_num == null ? "" : Number(v.copia_horario_num)}
            opcoes={opcoesHorarios(horarios.filter((h) => h.numero !== numero))} aoMudar={(x) => void copiar(x)} />
        </div>
        <span style={{ flex: 1 }} />
        <div className="hz-rodape">
          <Botao padrao aoClicar={() => void ok()}>OK</Botao>
          <Botao aoClicar={() => janela.fechar()}>Cancelar</Botao>
        </div>
      </div>
      {ignorar && (
        <Painel largura={290} aoFechar={() => setIgnorar(false)} rodape={<Botao aoClicar={() => setIgnorar(false)}>Fechar</Botao>}>
          <div style={{ marginBottom: 6 }}>Selecione as faixas que serão ignoradas para o banco de horas</div>
          <Checklist itens={IGNORAR} largura={230} altura={130}
            marcados={new Set(IGNORAR.filter((i) => sim(faixas[i.chave]?.ignorar_faixa_banco_horas)).map((i) => i.chave))}
            aoMudar={(m) => IGNORAR.forEach((i) => {
              const marcado = m.has(i.chave);
              if (marcado !== sim(faixas[i.chave]?.ignorar_faixa_banco_horas)) setFaixa(i.chave, { ignorar_faixa_banco_horas: marcado ? 1 : 0 });
            })} />
        </Painel>
      )}
    </div>
  );
}
