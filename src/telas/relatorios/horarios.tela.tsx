// Relatórios de horários (spec 08 §5.5, §5.8, §6.1): Listagem de Horários, Histórico de Horários,
// Histórico de Centro de Custos, Funções e Escalas Cíclicas.
import { useEffect, useState } from "react";
import { dbListar, type Registro } from "../../api";
import { Caixa as CaixaMarcar, CampoTexto, Linha, Opcao, Selecao } from "../../componentes/Campos";
import { avisar } from "../../shell/dialogos";
import type { DefTela } from "../registro";
import { termosMtb } from "./impressao/CartaoPontoImpressao";
import { carregarCadastros, descricao, diasDoHorario, listaHorarios, nomeHorario, selecionar, type Cadastros, type Func, type LinhaHorario } from "./impressao/dados";
import { CampoFuncionario, CheckList, ComboCadastro, ICONE_REL, JanelaRelatorio, Periodo, useCadastros } from "./impressao/Dialogo";
import { montarListagem, type ColunaRel, type GrupoRel } from "./impressao/Listagem";
import { brParaDia, compararNatural, dataBr, diaSemana, diasEntre, fmtDocumento, horarioDaEscala, SIGLA_DIA, somarDias, validarPeriodo } from "./impressao/regras";
import { Caixa, Cel, LinhaH, RelatorioDireto, useAbrirRelatorio, type Bloco, type Modelo } from "./impressao/Relatorio";

// ---------- Listagem de Horários (§5.5) ----------

/** Sigla do tipo da marcação no horário (`tipo_entradaN`). shortcut: só "LIV" está confirmado; demais códigos propostos. */
const SIGLA_TIPO: Record<number, string> = { 0: "TOL", 1: "LIV", 2: "PRE", 3: "EXA", 4: "EXP" };
const PARES = ["entrada1", "saida1", "entrada2", "saida2", "entrada3", "saida3"];

export function celulasListagemHorario(h: LinhaHorario | undefined): string[] {
  if (!h) return PARES.map(() => "");
  if (h.folga) return PARES.map(() => "Folga");
  if (h.extra) return PARES.map(() => "Extra");
  return PARES.map((c) => (h[c] ? `${h[c]} - ${SIGLA_TIPO[Number(h["tipo_" + c] ?? 1)] ?? "LIV"}` : ""));
}

const semZero = (v: unknown) => { const s = String(v ?? "").replace(/^\+/, ""); return /^-?0+:00$/.test(s) ? "" : s; };

async function listagemHorarios(): Promise<Modelo> {
  const c = await carregarCadastros();
  const cols: ColunaRel[] = [
    { titulo: "DIA", x: 2, w: 11 }, { titulo: "ENTRADA 1", x: 13, w: 18 }, { titulo: "SAÍDA 1", x: 31, w: 19 }, { titulo: "ENTRADA 2", x: 50, w: 18 },
    { titulo: "SAÍDA 2", x: 68, w: 18 }, { titulo: "ENTRADA 3", x: 86, w: 18 }, { titulo: "SAÍDA 3", x: 104, w: 17 }, { titulo: "T +/-", x: 121, w: 14 },
    { titulo: "T EXTRA", x: 135, w: 11, alinhar: "centro" }, { titulo: "T FALTA", x: 146, w: 11, alinhar: "centro" },
    { titulo: "ALM. L.", x: 157, w: 10, alinhar: "centro" }, { titulo: "COMP.", x: 167, w: 10, alinhar: "centro" },
  ];
  const grupos: GrupoRel[] = listaHorarios(c).map(([n, nome]) => {
    const dias = diasDoHorario(c, n);
    return {
      alturaTitulo: 13,
      titulo: (
        <>
          <Cel x={4} w={20} y={2} h={5}>Número</Cel><Cel x={25} w={40} y={1.5} h={5} classe="rel-negrito" estilo={{ fontSize: "9.75pt" }}>{n}</Cel>
          <Cel x={4} w={20} y={7.5} h={5}>Nome</Cel><Cel x={25} w={150} y={7} h={5} classe="rel-negrito" estilo={{ fontSize: "9.75pt" }}>{nome}</Cel>
        </>
      ),
      linhas: [1, 2, 3, 4, 5, 6, 7].map((d) => {
        const h = dias[d];
        return [SIGLA_DIA[d], ...celulasListagemHorario(h), semZero(h?.Acrescimo), String(h?.t_extra ?? ""), String(h?.t_falta ?? ""), h?.almoco_livre ? "X" : "", h?.compensado ? "X" : ""];
      }),
    };
  });
  return { titulo: "LISTAGEM DE HORÁRIOS", blocos: montarListagem(cols, grupos) };
}

// ---------- Históricos (§5.8) ----------

/** Período opcional: ambos vazios = sem filtro; senão os dois válidos e de ≤ até. */
function periodoOpcional(de: string, ate: string): { erro: string } | { de: string; ate: string } | null {
  if (!de.trim() && !ate.trim()) return null;
  const a = brParaDia(de), b = brParaDia(ate);
  return a && b && a <= b ? { de: a, ate: b } : { erro: "Informe um período válido." };
}

const COMBO_DATA: [string, string][] = [["inicio", "Data Inicial"], ["fim", "Data Final"]];

function DialogoHistorico(p: { centros?: boolean }) {
  const cad = useCadastros();
  const abrir = useAbrirRelatorio();
  const [campo, setCampo] = useState<string>("inicio");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [func, setFunc] = useState<number | null>(null);
  const [horario, setHorario] = useState<number | "">("");
  const [empresa, setEmpresa] = useState<number | "">("");
  const [centro, setCentro] = useState<number | "">("");
  const [centros, setCentros] = useState<{ id: number; descricao: string }[]>([]);
  useEffect(() => { if (p.centros) void dbListar<{ id: number; descricao: string }>("centro_custos", undefined, "descricao").then(setCentros); }, [p.centros]);

  async function ok() {
    if (!cad) return;
    const per = periodoOpcional(de, ate);
    if (per && "erro" in per) return avisar(per.erro);
    const regs = await dbListar<Registro>(p.centros ? "centros_custos_historicos" : "horarios_historicos", undefined, "data_inicio");
    const funcs = new Map(selecionar(cad, { empresa, funcionario: func }).map((f) => [f.id, f]));
    const filtrados = regs.filter((r) => {
      if (!funcs.has(Number(r.funcionario_id))) return false;
      if (!p.centros && horario !== "" && r.horario_numero !== horario) return false;
      if (p.centros && centro !== "" && r.centro_custo_id !== centro) return false;
      const d = String((campo === "inicio" ? r.data_inicio : r.data_fim) ?? "").slice(0, 10);
      return !per || (!!d && d >= per.de && d <= per.ate);
    });
    const porFunc = new Map<number, Registro[]>();
    for (const r of filtrados) porFunc.set(Number(r.funcionario_id), [...(porFunc.get(Number(r.funcionario_id)) ?? []), r]);
    const ordem = [...porFunc.keys()].sort((a, b) => compararNatural(funcs.get(a)!.nome, funcs.get(b)!.nome));
    const cols: ColunaRel[] = [{ titulo: p.centros ? "CENTRO DE CUSTO" : "HORÁRIO", x: 2, w: 100 }, { titulo: "DATA INICIAL", x: 102, w: 30 }, { titulo: "DATA FINAL", x: 132, w: 30 }];
    const grupos: GrupoRel[] = ordem.map((id) => ({
      titulo: funcs.get(id)!.nome,
      linhas: porFunc.get(id)!.map((r) => [p.centros ? descricao(centros, r.centro_custo_id) : nomeHorario(cad, r.horario_numero), dataBr(r.data_inicio), dataBr(r.data_fim)]),
    }));
    await abrir({ titulo: p.centros ? "HISTÓRICO DE CENTRO DE CUSTOS" : "HISTÓRICO DE HORÁRIOS", subtitulo: per ? `De ${dataBr(per.de)} até ${dataBr(per.ate)}` : undefined, blocos: montarListagem(cols, grupos) });
  }
  return (
    <JanelaRelatorio titulo={p.centros ? "Histórico de Centro de Custos" : "Histórico de Horários"} aoOk={ok}>
      <Periodo rotulo="" de={de} ate={ate} aoMudar={(a, b) => { setDe(a); setAte(b); }}
        antes={<Selecao largura={100} valor={campo} aoMudar={(v) => setCampo(v || "inicio")} opcoes={COMBO_DATA} />} />
      <CampoFuncionario cad={cad} valor={func} aoMudar={setFunc} />
      {p.centros
        ? <>
          <ComboCadastro tipo="empresa" cad={cad} valor={empresa} aoMudar={setEmpresa} />
          <Linha rotulo="Centro de Custo" largura={110}><Selecao largura={240} valor={centro} aoMudar={setCentro} opcoes={centros.map((x) => [x.id, x.descricao])} vazio="Todos" /></Linha>
        </>
        : <ComboCadastro tipo="horario" cad={cad} valor={horario} aoMudar={setHorario} />}
    </JanelaRelatorio>
  );
}

// ---------- Funções (§5.8 R21) ----------

function DialogoFuncoes() {
  const cad = useCadastros();
  const abrir = useAbrirRelatorio();
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [func, setFunc] = useState<number | null>(null);
  const [empresa, setEmpresa] = useState<number | "">("");
  const [departamento, setDepartamento] = useState<number | "">("");
  const [funcao, setFuncao] = useState<number | "">("");
  const [tabela, setTabela] = useState(false);
  const [obs, setObs] = useState("");
  async function ok() {
    if (!cad) return;
    const p = validarPeriodo(de, ate);
    if ("erro" in p) return avisar(p.erro);
    const funcs = new Map(selecionar(cad, { empresa, departamento, funcionario: func }).map((f) => [f.id, f]));
    const [regs, equips] = await Promise.all([dbListar<Registro>("registros_funcoes"), dbListar<Registro>("equipamentos")]);
    const lista = regs.filter((r) => funcs.has(Number(r.funcionario_id)) && (funcao === "" || r.funcao_id === funcao) &&
      String(r.data ?? "").slice(0, 10) >= p.de && String(r.data ?? "").slice(0, 10) <= p.ate)
      .sort((a, b) => String(a.data).localeCompare(String(b.data)) || String(a.hora).localeCompare(String(b.hora)));
    const porFuncao = new Map<string, Registro[]>();
    for (const r of lista) { const k = descricao(cad.funcoes, r.funcao_id) || "(Sem função)"; porFuncao.set(k, [...(porFuncao.get(k) ?? []), r]); }
    const cols: ColunaRel[] = [{ titulo: "DATA", x: 2, w: 22 }, { titulo: "HORA INICIAL", x: 24, w: 20 }, { titulo: "NOME", x: 44, w: 90 }, { titulo: "EQUIPAMENTO", x: 134, w: 54 }];
    const blocos: Bloco[] = [];
    for (const [k, rs] of [...porFuncao].sort(([a], [b]) => compararNatural(a, b))) {
      blocos.push(...montarListagem(cols, [{
        titulo: k, quebra: tabela, subtotal: rs.length,
        linhas: rs.map((r) => [dataBr(r.data), String(r.hora ?? ""), funcs.get(Number(r.funcionario_id))!.nome, String(equips.find((e) => e.id === r.equipamento_id)?.descricao ?? "")]),
      }]));
      if (tabela && obs.trim()) blocos.push({ altura: 12, render: () => <Caixa altura={12}><Cel x={2} w={186} y={2} h={10} classe="quebra">{obs}</Cel></Caixa> });
    }
    await abrir({ titulo: "FUNÇÕES", subtitulo: `De ${dataBr(p.de)} até ${dataBr(p.ate)}`, blocos });
  }
  return (
    <JanelaRelatorio titulo="Funções" aoOk={ok}>
      <Periodo rotulo="Data" de={de} ate={ate} aoMudar={(a, b) => { setDe(a); setAte(b); }} />
      <CampoFuncionario cad={cad} valor={func} aoMudar={setFunc} />
      <ComboCadastro tipo="empresa" cad={cad} valor={empresa} aoMudar={setEmpresa} />
      <ComboCadastro tipo="departamento" cad={cad} valor={departamento} aoMudar={setDepartamento} />
      <ComboCadastro tipo="funcao" cad={cad} valor={funcao} aoMudar={setFuncao} />
      <Linha rotulo="Tipo de Relatório" largura={110}>
        <Opcao marcado={!tabela} aoMarcar={() => setTabela(false)}>Listagem simples</Opcao>
        <Opcao marcado={tabela} aoMarcar={() => setTabela(true)}>Tabela individual</Opcao>
      </Linha>
      <Linha rotulo="Observação" largura={110}><CampoTexto largura={280} desabilitado={!tabela} valor={obs} aoMudar={setObs} /></Linha>
    </JanelaRelatorio>
  );
}

// ---------- Escalas Cíclicas (§6.1) ----------

type Escala = { id: number; descricao: string; data_base: string | null };
type ItemEscala = { escala_id: number; ciclo: number; horario_num: number; duracao: number };

function DialogoEscalas() {
  const cad = useCadastros();
  const abrir = useAbrirRelatorio();
  const [tabela, setTabela] = useState(false);
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [func, setFunc] = useState<number | null>(null);
  const [empresa, setEmpresa] = useState<number | "">("");
  const [departamento, setDepartamento] = useState<number | "">("");
  const [horario, setHorario] = useState<number | "">("");
  const [especificar, setEspecificar] = useState(false);
  const [marcadas, setMarcadas] = useState<number[]>([]);
  const [escalas, setEscalas] = useState<Escala[]>([]);
  useEffect(() => { void dbListar<Escala>("escalas", undefined, "descricao").then(setEscalas); }, []);

  async function ok() {
    if (!cad) return;
    const p = validarPeriodo(de, ate);
    if ("erro" in p) return avisar(p.erro);
    if (especificar && !marcadas.length) return avisar("Selecione ao menos uma escala.");
    const itens = await dbListar<ItemEscala>("escalas_itens");
    const fs = selecionar(cad, { empresa, departamento, horario, funcionario: func })
      .filter((f) => f.escala_id && (!especificar || marcadas.includes(Number(f.escala_id))));
    /** Horário do dia pela escala do funcionário; null = fora da escala. */
    const horarioDia = (f: Func, d: string) => {
      const e = escalas.find((x) => x.id === f.escala_id);
      return e?.data_base ? horarioDaEscala(itens.filter((i) => i.escala_id === e.id), String(e.data_base).slice(0, 10), d) : null;
    };
    const modelo = tabela ? tabelaEscalas(cad, fs, p.de, p.ate, horarioDia) : listagemEscalas(cad, fs, p.de, p.ate, horarioDia);
    await abrir(modelo);
  }
  return (
    <JanelaRelatorio titulo="Escalas Cíclicas" aoOk={ok}>
      <div className="secao-titulo">Tipo de Relatório</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 4, marginLeft: 8 }}>
        <Opcao marcado={!tabela} aoMarcar={() => setTabela(false)}>Listagem</Opcao>
        <Opcao marcado={tabela} aoMarcar={() => setTabela(true)}>Tabela</Opcao>
      </div>
      <div className="secao-titulo" style={{ marginTop: 10 }}>Filtros</div>
      <Periodo rotulo="Data" de={de} ate={ate} aoMudar={(a, b) => { setDe(a); setAte(b); }} />
      <CampoFuncionario cad={cad} valor={func} aoMudar={setFunc} />
      <ComboCadastro tipo="empresa" cad={cad} valor={empresa} aoMudar={setEmpresa} />
      <ComboCadastro tipo="departamento" cad={cad} valor={departamento} aoMudar={setDepartamento} />
      <ComboCadastro tipo="horario" cad={cad} valor={horario} aoMudar={setHorario} />
      <div style={{ margin: "8px 0 4px" }}><CaixaMarcar marcado={especificar} aoMudar={setEspecificar}>Especificar escalas para o relatório</CaixaMarcar></div>
      <CheckList itens={escalas.map((e) => [e.id, e.descricao])} marcados={marcadas} aoMudar={setMarcadas} largura={330} altura={110} desabilitado={!especificar} />
    </JanelaRelatorio>
  );
}

function identificacaoEscala(cad: Cadastros, f: Func): Bloco {
  const emp = cad.empresas.find((e) => e.id === f.empresa_id);
  const linhas: [string, unknown, boolean?, string?, unknown?][] = [
    ["Empresa", emp?.nome, true], ["Cnpj", fmtDocumento(emp?.cnpj, !!emp?.usa_cpf)], ["Inscrição Est.", emp?.inscricao], ["Nome", f.nome, true],
    ["Nº Folha", f.n_folha, false, "Nº Identificador", f.n_identificador], ["C.T.P.S.", f.carteira, false, "Admissão", dataBr(f.admissao)],
    ["Função", descricao(cad.funcoes, f.funcao_id)], ["Departamento", descricao(cad.departamentos, f.departamento_id)], ["OBS", f.obs],
  ];
  return {
    altura: 48, quebra: true, manter: true,
    render: () => (
      <Caixa altura={48} classe="rel-faixa">
        {linhas.map(([r, v, neg, r2, v2], i) => (
          <span key={i}>
            <Cel x={2} w={30} y={1 + i * 5.2} h={5}>{r}</Cel>
            <Cel x={32} w={r2 ? 28 : 84} y={1 + i * 5.2} h={5} classe={neg ? "rel-negrito" : undefined}>{String(v ?? "")}</Cel>
            {r2 && <><Cel x={60} w={24} y={1 + i * 5.2} h={5}>{r2}</Cel><Cel x={86} w={30} y={1 + i * 5.2} h={5}>{String(v2 ?? "")}</Cel></>}
            {i < 8 && <LinhaH x1={2} x2={116} y={6 + i * 5.2} />}
          </span>
        ))}
      </Caixa>
    ),
  };
}

function listagemEscalas(cad: Cadastros, fs: Func[], de: string, ate: string, horarioDia: (f: Func, d: string) => number | null): Modelo {
  const cols: ColunaRel[] = [
    { titulo: "DATA", x: 2, w: 26, classe: "rel-mono" }, { titulo: "HORÁRIO", x: 28, w: 12, classe: "rel-mono" },
    ...["ENTRADA 1", "SAÍDA 1", "ENTRADA 2", "SAÍDA 2", "ENTRADA 3", "SAÍDA 3"].map((t, i): ColunaRel => ({ titulo: t, x: 40 + i * 14, w: 14, classe: "rel-mono" })),
  ];
  const termos = termosMtb(de, ate);
  const blocos = fs.flatMap((f): Bloco[] => [
    identificacaoEscala(cad, f),
    ...montarListagem(cols, [{
      linhas: diasEntre(de, ate).map((d) => {
        const n = horarioDia(f, d);
        const h = n === null ? undefined : diasDoHorario(cad, n)[diaSemana(d)];
        return [`${dataBr(d)} - ${SIGLA_DIA[diaSemana(d)]}`, n ?? "", ...PARES.map((c) => (h && !h.folga ? String(h[c] ?? "") : ""))];
      }),
    }]),
    {
      altura: 40,
      render: () => (
        <Caixa altura={40}>
          <Cel x={2} w={186} y={3} h={18} classe="quebra rel-mono" estilo={{ fontSize: "9pt" }}>{termos}</Cel>
          <span style={{ position: "absolute", left: "2mm", width: "88mm", top: "28mm", borderTop: "0.5pt solid #000" }} />
          <span style={{ position: "absolute", left: "100mm", width: "88mm", top: "28mm", borderTop: "0.5pt solid #000" }} />
          <Cel x={2} w={88} y={29} h={4} alinhar="centro" classe="rel-mono">{f.nome}</Cel>
        </Caixa>
      ),
    },
  ]);
  return { titulo: "ESCALAS DE TRABALHO", subtitulo: `De ${dataBr(de)} até ${dataBr(ate)}.`, blocos };
}

function tabelaEscalas(cad: Cadastros, fs: Func[], de: string, ate: string, horarioDia: (f: Func, d: string) => number | null): Modelo {
  if (!fs.length) return { titulo: "ESCALAS DE TRABALHO", blocos: [] };
  // Semanas de segunda a domingo que intersectam o período; até 5 por página.
  const semanas: string[] = [];
  for (let s = somarDias(de, 1 - diaSemana(de)); s <= ate; s = somarDias(s, 7)) semanas.push(s);
  const emp = cad.empresas.find((e) => e.id === fs[0].empresa_id);
  const W = 31.5, X0 = 42;
  const blocos: Bloco[] = [];
  for (let i = 0; i < semanas.length; i += 5) {
    const sem = semanas.slice(i, i + 5);
    const cab: Bloco = {
      altura: 12,
      render: () => (
        <Caixa altura={12}>
          <span style={{ position: "absolute", left: 0, right: 0, top: "1mm", height: "11mm", background: "var(--rel-barra)", color: "#fff", font: "bold 6.5pt Arial, sans-serif" }}>
            <Cel x={1} w={40} y={0} h={11}>NOME</Cel>
            {sem.map((s, k) => (
              <span key={k}>
                <Cel x={X0 + k * W} w={W} y={0} h={3.5} alinhar="centro">SEMANA DE</Cel>
                <Cel x={X0 + k * W} w={W} y={3.5} h={3.5} alinhar="centro">{`${dataBr(s)} A ${dataBr(somarDias(s, 6))}`}</Cel>
                {["S", "T", "Q", "Q", "S", "S", "D"].map((l, j) => <Cel key={j} x={X0 + k * W + j * 4.5} w={4.5} y={7} h={4} alinhar="centro">{l}</Cel>)}
              </span>
            ))}
          </span>
        </Caixa>
      ),
    };
    blocos.push({
      altura: 22, quebra: true, manter: true,
      render: () => (
        <Caixa altura={22}>
          {[["Empresa", emp?.nome], ["Cnpj", fmtDocumento(emp?.cnpj, !!emp?.usa_cpf)], ["Inscrição Est.", emp?.inscricao]].map(([r, v], k) => (
            <span key={k}><Cel x={2} w={24} y={2 + k * 5} h={5}>{String(r)}</Cel><Cel x={26} w={130} y={2 + k * 5} h={5} classe={k ? undefined : "rel-negrito"}>{String(v ?? "")}</Cel></span>
          ))}
          <span style={{ position: "absolute", left: "170mm", width: "105mm", top: "1mm", height: "18mm", border: "0.5pt solid #000" }} />
          <Cel x={172} w={100} y={2} h={4}>Visto da fiscalização</Cel>
        </Caixa>
      ),
    }, { ...cab, manter: true });
    for (const f of fs) {
      blocos.push({
        altura: 5, continuacao: [cab],
        render: () => (
          <Caixa altura={5}>
            <LinhaH x1={0} x2={X0 + sem.length * W} y={5} cor="var(--rel-linha)" />
            <Cel x={1} w={40}>{f.nome}</Cel>
            {sem.flatMap((s, k) => [0, 1, 2, 3, 4, 5, 6].map((j) => {
              const d = somarDias(s, j);
              const n = d < de || d > ate ? null : horarioDia(f, d);
              const h = n === null ? undefined : diasDoHorario(cad, n)[diaSemana(d)];
              const v = n === null ? "-" : !h || h.folga || !h.entrada1 ? "X" : "";
              return <Cel key={`${k}-${j}`} x={X0 + k * W + j * 4.5} w={4.5} alinhar="centro">{v}</Cel>;
            }))}
          </Caixa>
        ),
      });
    }
    blocos.push({
      altura: 30,
      render: () => (
        <Caixa altura={30}>
          <Cel x={2} w={270} y={2} h={4}>NOTA: X = dia de folga do empregado; - = dia não utilizado na escala</Cel>
          <Cel x={2} w={60} y={8} h={4} classe="rel-negrito">OBSERVAÇÕES</Cel>
          {[15, 20, 25].map((y) => <LinhaH key={y} x1={2} x2={150} y={y} cor="#000" />)}
          <span style={{ position: "absolute", left: "180mm", width: "90mm", top: "24mm", borderTop: "0.5pt solid #000" }} />
        </Caixa>
      ),
    });
  }
  return { titulo: "ESCALAS DE TRABALHO", orientacao: "paisagem", blocos };
}

export const telas: DefTela[] = [
  { id: "mnu2LST_HORA", titulo: "Listagem de Horários", icone: ICONE_REL, largura: 940, altura: 680, redimensionavel: true, componente: () => <RelatorioDireto gerar={listagemHorarios} /> },
  { id: "mnu2REL_HIST_HORARIOS", titulo: "Histórico de Horários", icone: ICONE_REL, largura: 430, altura: 280, componente: () => <DialogoHistorico /> },
  { id: "mnu2REL_HIST_CENTRO_CUSTO", titulo: "Histórico de Centro de Custos", icone: ICONE_REL, largura: 430, altura: 300, componente: () => <DialogoHistorico centros /> },
  { id: "mnu2REL_FUNCOES", titulo: "Funções", icone: ICONE_REL, largura: 440, altura: 400, componente: DialogoFuncoes },
  { id: "mnu2ESC", titulo: "Escalas Cíclicas", icone: ICONE_REL, largura: 450, altura: 580, componente: DialogoEscalas },
];

