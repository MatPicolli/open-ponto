// Diálogo "Opções Avançadas" do horário (spec 05 §5.2.3): painel embutido; os valores ficam no
// formulário do horário e só são gravados no Concluir dele.
import { useEffect, useState, type ReactNode } from "react";
import { Botao, CampoHora, CampoNumero, CampoTexto, Selecao } from "../../componentes/Campos";
import { Grid } from "../../componentes/Grid";
import { avisar, mostrarErro } from "../../shell/dialogos";
import { ListaSecoes, Marca, Painel, Spin, GradeEdit, opcoesHorarios, type HorarioResumo } from "./comum";
import { opcoesDe, type DadosHorario } from "./dados";
import { COLUNAS_MIXAVEIS, DIAS, horaParaMin, horaRelogio, minParaHora, sim, type Linha } from "./util";

const SECOES = ["Tolerâncias", "Importação de batidas", "Tela de Cálculos", "Modo de Cálculo", "Colunas em Dias", "Noturno", "Horas In Itinere", "Horas Sobre Aviso"];
export const ARREDONDAMENTOS: [number, string][] = [[0, "Não arredondar"], [1, "Para cima"], [2, "Para baixo"], [3, "Matemático"]];
const REFEICOES: [number, string][] = [[0, "Saída1 Entrada2"], [1, "Saída2 Entrada3"], [2, "Saída3 Entrada4"], [3, "Saída4 Entrada5"]];
const COMPENSACAO: [number, string][] = [[0, "Diária"], [1, "Semanal"], [2, "Mensal"]];
const COLS_COMP = ["carga_diaria", "carga_semanal", "carga_mensal"];

/** Campo hh:mm ligado a um valor em minutos (texto local enquanto digita). */
export function CampoMin(p: { valor: unknown; aoMudar: (min: number | null) => void; desabilitado?: boolean }) {
  const fmt = (v: unknown) => (v == null || v === "" ? "" : minParaHora(Number(v)));
  const [t, setT] = useState(fmt(p.valor));
  useEffect(() => { if ((horaParaMin(t) ?? null) !== (p.valor ?? null)) setT(fmt(p.valor)); }, [p.valor]); // eslint-disable-line react-hooks/exhaustive-deps
  return <CampoHora valor={t} desabilitado={p.desabilitado} aoMudar={(v) => { setT(v); p.aoMudar(v === "" ? null : horaParaMin(v)); }} />;
}

export function PainelOpcoes(p: {
  d: DadosHorario; mudar: (f: (d: DadosHorario) => DadosHorario) => void; numero: number; legislacao: number;
  horarios: HorarioResumo[]; avancado: boolean; alternarModo: () => void; aoFechar: () => void;
}) {
  const [secao, setSecao] = useState(0);
  const o = p.d.opc;
  const setO = (m: Linha) => p.mudar((d) => ({ ...d, opc: { ...d.opc, ...m } }));
  const ck = (col: string, texto: ReactNode, desab = false, filho = false) => (
    <Marca marcado={sim(o[col])} desabilitado={desab} aoMudar={(v) => setO({ [col]: v ? 1 : 0 })} estilo={filho ? { marginLeft: 20 } : undefined}>{texto}</Marca>
  );
  // Checkbox + número: desmarcado grava `vazio` (NULL ou 0, conforme a coluna).
  const [ligados, setLigados] = useState<Record<string, boolean>>({});
  const ligado = (col: string) => ligados[col] ?? (o[col] != null && Number(o[col]) !== 0);
  const ckNum = (col: string, antes: string, depois: string, vazio: null | 0 = null, decimal = false, largura = 50) => (
    <div className="hz-ck" style={{ alignItems: "center", gap: 6 }}>
      <label style={{ display: "inline-flex" }}>
        <input type="checkbox" checked={ligado(col)} onChange={(e) => { setLigados({ ...ligados, [col]: e.target.checked }); if (!e.target.checked) setO({ [col]: vazio }); }} />
        <span>{antes}</span>
      </label>
      <CampoNumero decimal={decimal} largura={largura} desabilitado={!ligado(col)} valor={o[col] == null || (vazio === 0 && Number(o[col]) === 0) ? "" : String(o[col]).replace(".", ",")}
        aoMudar={(v) => setO({ [col]: v === "" ? vazio : Number(v.replace(",", ".")) })} />
      <span>{depois}</span>
    </div>
  );
  const num = (col: string, rotulo: string, depois = "minutos") => (
    <div className="hz-ck" style={{ alignItems: "center", gap: 6, marginLeft: 20 }}>
      <span style={{ width: 230 }}>{rotulo}</span>
      <CampoNumero largura={50} valor={o[col] == null ? "" : String(o[col])} aoMudar={(v) => setO({ [col]: v === "" ? null : Number(v) })} />
      <span>{depois}</span>
    </div>
  );

  // Modo de compensação
  const modoComp = COLS_COMP.findIndex((c) => sim(o[c]));
  const [carga, setCarga] = useState(false);
  // Listas (Colunas em Dias / Sobre Aviso)
  const [selCd, setSelCd] = useState(0);
  const [selSa, setSelSa] = useState(0);
  const [editCd, setEditCd] = useState<{ i: number; l: Linha } | null>(null);
  const [editSa, setEditSa] = useState<{ i: number; l: Linha } | null>(null);
  const salvarLista = (campo: "calcDias" | "sobreAviso", i: number, l: Linha) =>
    p.mudar((d) => { const lst = [...d[campo]]; if (i < 0) lst.push(l); else lst[i] = l; return { ...d, [campo]: lst }; });
  const excluirLista = (campo: "calcDias" | "sobreAviso", i: number) => p.mudar((d) => ({ ...d, [campo]: d[campo].filter((_, j) => j !== i) }));

  async function copiarDe(n: number | "") {
    if (n === "") return setO({ copiar_de: null });
    try {
      const c = await opcoesDe(n);
      const { tolerancia_especifica: _t, calcular_tol_esp: _c, ...resto } = c.opc;
      p.mudar((d) => ({ ...d, opc: { ...d.opc, ...resto, copiar_de: n }, initinere: c.initinere, sobreAviso: c.sobreAviso, calcDias: c.calcDias }));
      setLigados({});
    } catch (e) { await mostrarErro(e); }
  }

  // In itinere: texto hh:mm nas células; dados.ts converte para minutos ao gravar.
  const iti = p.d.initinere;
  const nIti = Math.max(1, iti.length);
  const setIti = (n: number, i?: number, m?: Linha) => p.mudar((d) => {
    const lst = Array.from({ length: n }, (_, k) => ({ ordem: k + 1, normais: "00:00", initinere: "00:00", ...d.initinere[k] }));
    if (i !== undefined && m) lst[i] = { ...lst[i], ...m };
    return { ...d, initinere: lst };
  });
  const hm = (v: unknown) => (typeof v === "number" ? minParaHora(v) : String(v ?? ""));

  const conteudo: ReactNode[] = [
    <>
      {p.legislacao === 0 && ck("fixar_tol_extras_faltas", "Fixar tolerância de extras/faltas em 5 minutos e 10 minutos diários (CLT - Art 58)")}
      {ck("somar_adiantado", "Marcar qualquer minuto adiantado como extra")}
      {ck("ex_superior_limite", "Ignorar limite mínimo caso batida gerar extras superior a tolerância", !sim(o.somar_adiantado), true)}
      {ck("descontar_atrasado", "Marcar qualquer minuto atrasado como falta")}
      {ck("ft_superior_limite", "Ignorar limite mínimo caso batida gerar faltas superior a tolerância", !sim(o.descontar_atrasado), true)}
      {ck("descontar_t_extra", "Descontar tolerância das horas extras")}
      {ck("descontar_t_falta", "Descontar tolerância das horas faltas")}
      {ckNum("tolerancia_almoco", "Usar tolerância para refeições", "minutos", null)}
      {num("minimo_extras", "Limite mínimo de extras no dia")}
      {num("minimo_faltas", "Limite mínimo de faltas no dia")}
      {p.legislacao === 1 && ck("substituir_tol", "Substituir batidas abaixo das tolerâncias")}
    </>,
    <>
      {ck("alocar_sentido", "Usar sentido do crachá para alocar batidas")}
      {ck("alocar_horario_24", "Alocar horário 24 horas")}
    </>,
    <>
      {ck("avisar_almoco_curto", "Sinalizar em vermelho almoços curtos")}
      {ck("sem_hora_noturna", "Não calcular nenhuma hora noturna (Not. e ExNot)")}
      {ck("falta_inteira", "Calcular faltas somente para dia inteiro")}
      {ck("nao_desc_faltas", "Não descontar Faltas de Normais")}
      {ck("preencher_faltas", "Preencher Falta quando dia estiver em branco")}
      {ck("separar_banco_horas", "Separar horas calculadas para banco de horas")}
      {ck("separar_normais_not", "Separar horas noturnas de horas normais")}
      {ck("normais_reduzido", "Usar cálculo de horas reduzidas para horas normais")}
      {ckNum("folgas_automaticas", "Permitir", "folgas na semana", 0)}
      {ckNum("horas_espera_percentual", "Multiplicar horas em espera", "%", null, true)}
    </>,
    <>
      <div className="hz-ck" style={{ alignItems: "center", gap: 6 }}>
        <span style={{ width: 150 }}>Colunas de refeição</span>
        <Selecao largura={130} valor={Number(o.grupo_almoco_livre ?? 0)} opcoes={REFEICOES} aoMudar={(v) => setO({ grupo_almoco_livre: v === "" ? 0 : v })} />
      </div>
      <Marca marcado={modoComp >= 0} aoMudar={(v) => setO(Object.fromEntries(COLS_COMP.map((c, i) => [c, v && i === 0 ? 1 : 0])))}>Horário em modo de compensação</Marca>
      <div className="hz-ck" style={{ marginLeft: 20, gap: 6 }}>
        <Selecao largura={140} desabilitado={modoComp < 0} valor={modoComp < 0 ? "" : modoComp} vazio="" opcoes={COMPENSACAO}
          aoMudar={(v) => v !== "" && setO(Object.fromEntries(COLS_COMP.map((c, i) => [c, i === v ? 1 : 0])))} />
        <Botao desabilitado={modoComp < 0} aoClicar={() => setCarga(true)}>Opções</Botao>
      </div>
      {ck("mensalista", "Horário para mensalistas")}
      {ck("considerar_feriados", "Considerar feriados como hora extra")}
      {ck("not_somar_intervalo", "Incluir intervalo no adicional noturno")}
      {ckNum("t_carga_superior", "Usar tempo +/- se carga superior a", "%", null, true)}
      {ck("not_sem_comp", "Calcular horas noturnas independente de compensado")}
      {ck("intermediarias", "Calcular batidas intermediárias automaticamente")}
      {ck("intermediarias_nfalta", "Não calcular horas falta para batidas intermediárias", !sim(o.intermediarias), true)}
      {ck("desconsiderar_neutro", "Desconsiderar Neutro quando houver batidas no dia")}
    </>,
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <Grid linhas={p.d.calcDias} selecionada={selCd} aoSelecionar={setSelCd} estilo={{ flex: 1 }}
        aoAbrir={(i) => setEditCd({ i, l: p.d.calcDias[i] })} aoExcluir={(i) => excluirLista("calcDias", i)}
        colunas={[
          { titulo: "Coluna", largura: 70, valor: (l) => String(l.coluna ?? "") },
          { titulo: "Nome", largura: 70, valor: (l) => String(l.nome ?? "") },
          { titulo: "Casas", largura: 50, valor: (l) => String(l.casas ?? "") },
          { titulo: "Arredondamento", valor: (l) => ARREDONDAMENTOS.find(([v]) => v === Number(l.arredondamento ?? 0))?.[1] ?? "" },
        ]} />
      <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
        <Botao aoClicar={() => setEditCd({ i: -1, l: { coluna: "Normais", arredondamento: 0, casas: 0 } })}>Incluir</Botao>
        <Botao desabilitado={!p.d.calcDias.length} aoClicar={() => setEditCd({ i: selCd, l: p.d.calcDias[selCd] })}>Alterar</Botao>
        <Botao desabilitado={!p.d.calcDias.length} aoClicar={() => excluirLista("calcDias", selCd)}>Excluir</Botao>
      </div>
    </div>,
    <>
      <Marca marcado={o.ad_noturno_ini != null} aoMudar={(v) => setO(v ? { ad_noturno_ini: 22 * 60, ad_noturno_fim: 5 * 60 } : { ad_noturno_ini: null, ad_noturno_fim: null })}>
        Período especial de Adicional Noturno
      </Marca>
      <div className="hz-ck" style={{ marginLeft: 20, alignItems: "center", gap: 6 }}>
        <span style={{ width: 40 }}>Início</span><CampoMin valor={o.ad_noturno_ini} desabilitado={o.ad_noturno_ini == null} aoMudar={(m) => m !== null && setO({ ad_noturno_ini: m })} />
      </div>
      <div className="hz-ck" style={{ marginLeft: 20, alignItems: "center", gap: 6 }}>
        <span style={{ width: 40 }}>Fim</span><CampoMin valor={o.ad_noturno_fim} desabilitado={o.ad_noturno_ini == null} aoMudar={(m) => m !== null && setO({ ad_noturno_fim: m })} />
      </div>
      <div style={{ height: 12 }} />
      {ck("separa_not_dom_fer", "Separar horas noturnas de Domingos e Feriados")}
    </>,
    <>
      {ck("initinere", "Calcular horas In Itinere")}
      <div className="hz-ck" style={{ alignItems: "center", gap: 10 }}>
        <span>Número de faixas</span>
        <Spin valor={nIti} min={1} max={10} desabilitado={!sim(o.initinere)} aoMudar={(n) => setIti(n)} />
      </div>
      <div style={{ height: 130, overflow: "auto", border: "1px solid var(--borda-painel)", marginBottom: 8 }}>
        <GradeEdit largRotulo={60} colunas={[{ titulo: "Horas Dia", largura: 65 }, { titulo: "In Itinere", largura: 65 }]}
          linhas={Array.from({ length: nIti }, (_, i) => ({
            rotulo: i === nIti - 1 ? "Acima de" : "até",
            celulas: (["normais", "initinere"] as const).map((c) => ({
              tipo: "hora" as const, desab: !sim(o.initinere), valor: hm(iti[i]?.[c] ?? "00:00"),
              aoMudar: (v: string) => setIti(nIti, i, { [c]: v }),
            })),
          }))} />
      </div>
      {ck("somar_initinere", "Somar horas in itinere junto ao horário normal", !sim(o.initinere))}
      {ck("itinere_ininterrupta", "Calcular horas in itinere somente para horas trabalhadas ininterruptas", !sim(o.initinere))}
    </>,
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <Grid linhas={p.d.sobreAviso} selecionada={selSa} aoSelecionar={setSelSa} estilo={{ flex: 1 }}
        aoAbrir={(i) => setEditSa({ i, l: p.d.sobreAviso[i] })} aoExcluir={(i) => excluirLista("sobreAviso", i)}
        colunas={[
          { titulo: "Dia semana", largura: 130, valor: (l) => DIAS[Number(l.dia_semana) - 1] ?? "" },
          { titulo: "Início", largura: 65, valor: (l) => String(l.inicio ?? "") },
          { titulo: "Fim", valor: (l) => String(l.fim ?? "") },
        ]} />
      <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
        <Botao aoClicar={() => setEditSa({ i: -1, l: { dia_semana: 1 } })}>Incluir</Botao>
        <Botao desabilitado={!p.d.sobreAviso.length} aoClicar={() => setEditSa({ i: selSa, l: p.d.sobreAviso[selSa] })}>Alterar</Botao>
        <Botao desabilitado={!p.d.sobreAviso.length} aoClicar={() => excluirLista("sobreAviso", selSa)}>Excluir</Botao>
      </div>
    </div>,
  ];

  return (
    <Painel titulo="Opções Avançadas" largura={550} altura={375} aoFechar={p.aoFechar}
      rodape={<>
        <span>Copiar do horário</span>
        <Selecao largura={150} vazio="<Nenhum>" valor={o.copiar_de == null ? "" : Number(o.copiar_de)}
          opcoes={opcoesHorarios(p.horarios.filter((h) => h.numero !== p.numero))} aoMudar={(v) => void copiarDe(v)} />
        <Botao largura={160} aoClicar={p.alternarModo}>{p.avancado ? "Mostrar tabela simples" : "Mostrar tabela avançada"}</Botao>
        <Botao aoClicar={p.aoFechar}>Fechar</Botao>
      </>}>
      <div style={{ display: "flex", gap: 6, flex: 1, minHeight: 0 }}>
        <ListaSecoes itens={SECOES} sel={secao} aoSelecionar={setSecao} />
        <div className="hz-conteudo">{conteudo[secao]}</div>
      </div>
      {carga && <PainelCarga o={o} setO={setO} aoFechar={() => setCarga(false)} />}
      {editCd && <PainelColunaDias inicial={editCd.l} aoFechar={() => setEditCd(null)} aoOk={(l) => { salvarLista("calcDias", editCd.i, l); setEditCd(null); }} />}
      {editSa && <PainelSobreAviso inicial={editSa.l} aoFechar={() => setEditSa(null)} aoOk={(l) => { salvarLista("sobreAviso", editSa.i, l); setEditSa(null); }} />}
    </Painel>
  );
}

/** Mini-diálogo "Carga" do modo de compensação (sem captura no original: layout PROPOSTA). */
function PainelCarga(p: { o: Linha; setO: (m: Linha) => void; aoFechar: () => void }) {
  const fixa = p.o.carga != null;
  return (
    <Painel titulo="Carga" largura={265} aoFechar={p.aoFechar} rodape={<Botao aoClicar={p.aoFechar}>Fechar</Botao>}>
      <div className="hz-ck" style={{ alignItems: "center", gap: 6 }}>
        <label style={{ display: "inline-flex" }}>
          <input type="checkbox" checked={fixa} onChange={(e) => p.setO({ carga: e.target.checked ? 0 : null })} /><span>Fixar carga</span>
        </label>
        <CampoMin valor={p.o.carga} desabilitado={!fixa} aoMudar={(m) => m !== null && p.setO({ carga: m })} />
      </div>
      {sim(p.o.carga_mensal) && <Marca marcado={sim(p.o.carga_mensal_dsr)} aoMudar={(v) => p.setO({ carga_mensal_dsr: v ? 1 : 0 })}>Incluir DSR na carga</Marca>}
    </Painel>
  );
}

function PainelColunaDias(p: { inicial: Linha; aoOk: (l: Linha) => void; aoFechar: () => void }) {
  const [l, setL] = useState<Linha>(p.inicial);
  const set = (m: Linha) => setL({ ...l, ...m });
  const colunas = [...new Set([...COLUNAS_MIXAVEIS, String(l.coluna ?? "")])].filter(Boolean).map((c): [string, string] => [c, c]);
  const razao = l.razao_minimo != null;
  return (
    <Painel largura={265} aoFechar={p.aoFechar}
      rodape={<><Botao padrao aoClicar={() => p.aoOk(l)}>OK</Botao><Botao aoClicar={p.aoFechar}>Fechar</Botao></>}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "2px 8px" }}>
        <span>Coluna</span><span>Nome</span>
        <Selecao largura={115} valor={String(l.coluna ?? "")} opcoes={colunas} aoMudar={(v) => set({ coluna: v || null })} />
        <CampoTexto largura={115} tamanho={10} valor={String(l.nome ?? "")} aoMudar={(v) => set({ nome: v || null })} />
        <span style={{ marginTop: 6 }}>Arredondamento</span><span style={{ marginTop: 6 }}>Casas Decimais</span>
        <Selecao largura={115} valor={Number(l.arredondamento ?? 0)} opcoes={ARREDONDAMENTOS} aoMudar={(v) => set({ arredondamento: v === "" ? 0 : v })} />
        <Spin valor={Number(l.casas ?? 0)} min={0} max={4} aoMudar={(v) => set({ casas: v })} />
      </div>
      <div className="hz-ck" style={{ alignItems: "center", gap: 6, marginTop: 10 }}>
        <label style={{ display: "inline-flex" }}>
          <input type="checkbox" checked={razao} onChange={(e) => set({ razao_minimo: e.target.checked ? 60 : null })} /><span>Aplicar razão de</span>
        </label>
        <CampoNumero largura={50} desabilitado={!razao} valor={l.razao_minimo == null ? "" : String(l.razao_minimo)} aoMudar={(v) => set({ razao_minimo: v === "" ? 0 : Number(v) })} />
        <span>min/h</span>
      </div>
      <div className="hz-ck" style={{ alignItems: "center", gap: 6, marginLeft: 20 }}>
        <span>Tolerância</span>
        <CampoNumero largura={50} desabilitado={!razao} valor={l.razao_tolerancia == null ? "" : String(l.razao_tolerancia)} aoMudar={(v) => set({ razao_tolerancia: v === "" ? null : Number(v) })} />
        <span>minutos</span>
      </div>
    </Painel>
  );
}

function PainelSobreAviso(p: { inicial: Linha; aoOk: (l: Linha) => void; aoFechar: () => void }) {
  const [dia, setDia] = useState(Number(p.inicial.dia_semana ?? 1));
  const [ini, setIni] = useState(String(p.inicial.inicio ?? ""));
  const [fim, setFim] = useState(String(p.inicial.fim ?? ""));
  async function ok() {
    if (!horaRelogio(ini) || !horaRelogio(fim)) return void (await avisar("Hora inválida."));
    p.aoOk({ ...p.inicial, dia_semana: dia, inicio: ini, fim });
  }
  return (
    <Painel largura={265} aoFechar={p.aoFechar} rodape={<><Botao padrao aoClicar={() => void ok()}>OK</Botao><Botao aoClicar={p.aoFechar}>Fechar</Botao></>}>
      <div className="linha-campo"><span className="rotulo" style={{ minWidth: 80 }}>Dia semana</span>
        <Selecao largura={125} valor={dia} opcoes={DIAS.map((d, i): [number, string] => [i + 1, d])} aoMudar={(v) => v !== "" && setDia(v)} /></div>
      <div className="linha-campo"><span className="rotulo" style={{ minWidth: 80 }}>Início</span><CampoHora valor={ini} aoMudar={setIni} /></div>
      <div className="linha-campo"><span className="rotulo" style={{ minWidth: 80 }}>Fim</span><CampoHora valor={fim} aoMudar={setFim} /></div>
    </Painel>
  );
}
