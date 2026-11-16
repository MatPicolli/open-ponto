// Relatórios de ocorrências e cálculos (spec 08 §3.4, §4.1–§4.4): Ocorrências, Absenteísmo,
// Inconsistências, Afastamentos e Extrato Individual do Banco de Horas.
import { useEffect, useState, type ReactNode } from "react";
import { dbListar, dbSalvar, type Registro, type ResultadoCalculo } from "../../api";
import { Caixa as CaixaMarcar, CampoNumero, Linha, Opcao, Selecao } from "../../componentes/Campos";
import { normalizar } from "../../componentes/formato";
import { avisar } from "../../shell/dialogos";
import type { DefTela } from "../registro";
import { useJanela } from "../../shell/mdi";
import { IdentificacaoFuncionario, termosMtb } from "./impressao/CartaoPontoImpressao";
import {
  BATIDAS, calcularVarios, COLUNAS_BATIDA, descricao, diasDoHorario, indiceColuna, nomeHorario, selecionar, type Cadastros, type Func,
} from "./impressao/dados";
import {
  CampoComparador, CampoFuncionario, CheckList, ComboCadastro, comparadorVazio, ICONE_REL, ITENS_DIAS, JanelaRelatorio, ListaDupla, paraComparador,
  Periodo, useCadastros, type ComparadorTela,
} from "./impressao/Dialogo";
import { montarListagem, type ColunaRel, type GrupoRel } from "./impressao/Listagem";
import {
  comparar, dataBr, diaSemana, diasEntre, dividirPeriodos, fmtHHMM, funcionariosDistintos, horasDasCelulas, horasJustificativa, interjornada,
  marcacaoIncompleta, minutos, NOME_DIA, percentual, somarDias, validarPeriodo, type Comparador,
} from "./impressao/regras";
import { Caixa, Cel, useAbrirRelatorio, type Bloco } from "./impressao/Relatorio";

const subtitulo = (de: string, ate: string) => `De ${dataBr(de)} até ${dataBr(ate)}`;
const dia10 = (v: unknown) => String(v ?? "").slice(0, 10);
const COLS_ENT_SAI = COLUNAS_BATIDA.slice(0, 6).map((t) => t.toUpperCase().replace(" ", ""));

/** Datas de feriado ("AAAA-MM-DD"). shortcut: feriados globais; restrições por empresa/cidade/departamento não aplicadas (vazias na empresa). */
async function feriados(): Promise<Set<string>> {
  return new Set((await dbListar<Registro>("feriados")).map((f) => dia10(f.data)));
}

// ---------- Ocorrências (§4.2) ----------

type Ocorrencia = { f: Func; data: string; nomes: string[]; batidas: string[] };

/** Ocorrências do período: células de batida com o nome da justificativa, afastamentos e justificativas lançadas. */
async function lerOcorrencias(cad: Cadastros, fs: Func[], de: string, ate: string, justIds: number[], dias: number[]): Promise<Ocorrencia[]> {
  const js = cad.justificativas.filter((j) => justIds.includes(j.id));
  const porNome = new Map(js.map((j) => [normalizar(j.nome), j.nome]));
  const [fer, lancadas] = await Promise.all([feriados(), dbListar<Registro>("justificativas_lancadas")]);
  const vale = (d: string) => (fer.has(d) ? dias.includes(8) : dias.includes(diaSemana(d)));
  const r: Ocorrencia[] = [];
  for (const f of fs) {
    const bats = new Map((await dbListar<Registro>("batidas", { funcionario_id: f.id })).map((b) => [dia10(b.data), b]));
    const intervalos = [
      ...lancadas.filter((l) => l.funcionario_id === f.id).map((l) => [dia10(l.data_inicio), dia10(l.data_fim), l.justificativa_id] as const),
      ...(f.afast_data_ini ? [[dia10(f.afast_data_ini), dia10(f.afast_data_fim) || "9999-12-31", f.afast_justificativa_id] as const] : []),
    ];
    for (const d of diasEntre(de, ate)) {
      if (!vale(d)) continue;
      const b = bats.get(d);
      const celulas = BATIDAS.map((c) => String(b?.[c] ?? ""));
      const nomes = new Set(celulas.map((c) => porNome.get(normalizar(c))).filter((n): n is string => !!n));
      for (const [ini, fim, jid] of intervalos) {
        const j = js.find((x) => x.id === jid);
        if (j && d >= ini && d <= fim) nomes.add(j.nome);
      }
      if (nomes.size) r.push({ f, data: d, nomes: [...nomes].sort(), batidas: celulas.slice(0, 6) });
    }
  }
  return r;
}

function DialogoOcorrencias() {
  const cad = useCadastros();
  const abrir = useAbrirRelatorio();
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [empresa, setEmpresa] = useState<number | "">("");
  const [departamento, setDepartamento] = useState<number | "">("");
  const [func, setFunc] = useState<number | null>(null);
  const [tipo, setTipo] = useState<"completo" | "resumido" | "justificativa">("completo");
  const [agrupar, setAgrupar] = useState(false);
  const [sel, setSel] = useState<number[]>([]);
  const [dias, setDias] = useState<number[]>(ITENS_DIAS.map(([v]) => v));
  const [negativo, setNegativo] = useState(false);

  async function ok() {
    if (!cad) return;
    const p = validarPeriodo(de, ate);
    if ("erro" in p) return avisar(p.erro);
    if (!sel.length) return avisar("Selecione ao menos uma ocorrência.");
    if (!dias.length) return avisar("Selecione ao menos um dia.");
    const fs = selecionar(cad, { empresa, departamento, funcionario: func });
    const ocs = await lerOcorrencias(cad, fs, p.de, p.ate, sel, dias);
    const sub = subtitulo(p.de, p.ate);
    const dep = (f: Func) => descricao(cad.departamentos, f.departamento_id);
    if (negativo && tipo !== "justificativa") {
      const com = new Set(ocs.map((o) => o.f.id));
      const sem = fs.filter((f) => !com.has(f.id));
      const cols: ColunaRel[] = [{ titulo: "Nº FOLHA", x: 2, w: 20 }, { titulo: "NOME", x: 22, w: 90 }, { titulo: "DEPARTAMENTO", x: 112, w: 76 }];
      return void abrir({ titulo: "OCORRÊNCIAS", subtitulo: sub, blocos: sem.length ? montarListagem(cols, [{ linhas: sem.map((f) => [f.n_folha ?? "", f.nome, dep(f)]) }], { total: sem.length }) : [] });
    }
    let blocos: Bloco[] = [];
    if (tipo === "completo" && !agrupar) {
      const cols: ColunaRel[] = [{ titulo: "DATA", x: 2, w: 18 }, { titulo: "NOME", x: 20, w: 56 }, ...COLS_ENT_SAI.map((t, i) => ({ titulo: t, x: 76 + i * 13, w: 13 })), { titulo: "OCORRÊNCIA", x: 154, w: 36 }];
      const ls = [...ocs].sort((a, b) => a.data.localeCompare(b.data) || normalizar(a.f.nome).localeCompare(normalizar(b.f.nome)));
      blocos = ls.length ? montarListagem(cols, [{ linhas: ls.map((o) => [dataBr(o.data), o.f.nome, ...o.batidas, o.nomes.join(", ")]) }], { total: ls.length }) : [];
    } else if (tipo === "completo") {
      const cols: ColunaRel[] = [{ titulo: "DATA", x: 2, w: 18 }, ...COLS_ENT_SAI.map((t, i) => ({ titulo: t, x: 20 + i * 13, w: 13 })), { titulo: "OCORRÊNCIA", x: 98, w: 90 }];
      const grupos = fs.map((f) => ({ f, os: ocs.filter((o) => o.f.id === f.id) })).filter((g) => g.os.length);
      blocos = montarListagem(cols, grupos.map((g) => ({ titulo: g.f.nome, linhas: g.os.map((o) => [dataBr(o.data), ...o.batidas, o.nomes.join(", ")]), subtotal: g.os.length })), { total: ocs.length });
      if (!grupos.length) blocos = [];
    } else if (tipo === "resumido") {
      const cols: ColunaRel[] = [{ titulo: "NOME", x: 2, w: 80 }, { titulo: "DATA", x: 82, w: 20 }, { titulo: "OCORRÊNCIA", x: 102, w: 40 }, { titulo: "DIA DA SEMANA", x: 142, w: 30 }];
      const ls = [...ocs].sort((a, b) => normalizar(a.f.nome).localeCompare(normalizar(b.f.nome)) || a.data.localeCompare(b.data));
      blocos = ls.length ? montarListagem(cols, [{ linhas: ls.map((o) => [o.f.nome, dataBr(o.data), o.nomes.join(", "), NOME_DIA[diaSemana(o.data)]]) }], { total: ls.length }) : [];
    } else {
      const cols: ColunaRel[] = [{ titulo: "NOME", x: 2, w: 90 }, { titulo: "DATA", x: 92, w: 22 }, { titulo: "DEPARTAMENTO", x: 114, w: 74 }];
      const grupos: GrupoRel[] = [];
      let total = 0;
      for (const j of cad.justificativas.filter((x) => sel.includes(x.id))) {
        const os = ocs.filter((o) => o.nomes.includes(j.nome)).sort((a, b) => normalizar(a.f.nome).localeCompare(normalizar(b.f.nome)) || a.data.localeCompare(b.data));
        if (!os.length) continue;
        const n = funcionariosDistintos(os.map((o) => ({ funcionario: o.f.id })));
        total += n;
        grupos.push({ titulo: j.descricao ? `${j.nome} - ${j.descricao}` : j.nome, linhas: os.map((o) => [o.f.nome, dataBr(o.data), dep(o.f)]), subtotal: n });
      }
      blocos = grupos.length ? montarListagem(cols, grupos, { total }) : [];
    }
    await abrir({ titulo: "OCORRÊNCIAS", subtitulo: sub, blocos });
  }

  return (
    <JanelaRelatorio titulo="Ocorrências" aoOk={ok}>
      <Periodo de={de} ate={ate} aoMudar={(a, b) => { setDe(a); setAte(b); }} />
      <ComboCadastro tipo="empresa" cad={cad} valor={empresa} aoMudar={setEmpresa} />
      <ComboCadastro tipo="departamento" cad={cad} valor={departamento} aoMudar={setDepartamento} />
      <CampoFuncionario cad={cad} valor={func} aoMudar={setFunc} />
      <Linha rotulo="Tipo de relatório" largura={110}>
        <Selecao largura={150} valor={tipo} aoMudar={(v) => setTipo(v || "completo")} opcoes={[["completo", "Completo"], ["resumido", "Resumido"], ["justificativa", "Agrupado por Justificativa"]]} />
      </Linha>
      <div style={{ marginLeft: 116 }}><CaixaMarcar marcado={agrupar} desabilitado={tipo !== "completo"} aoMudar={setAgrupar}>Agrupar por funcionários</CaixaMarcar></div>
      <div style={{ margin: "12px 0 4px" }}>Selecione as ocorrências para o relatório</div>
      <div style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
        <ListaDupla itens={(cad?.justificativas ?? []).map((j) => [j.id, j.nome])} selecionados={sel} aoMudar={setSel} largura={110} altura={170} />
        <div style={{ marginTop: 16 }}><CheckList itens={ITENS_DIAS} marcados={dias} aoMudar={setDias} largura={120} altura={170} /></div>
      </div>
      <div style={{ marginTop: 8 }}>
        <CaixaMarcar marcado={negativo} desabilitado={tipo === "justificativa"} aoMudar={setNegativo}>Somente listar pessoas que não possuem estas ocorrências neste período</CaixaMarcar>
      </div>
    </JanelaRelatorio>
  );
}

// ---------- Absenteísmo (§4.3) ----------

/** Minutos por justificativa (nome) e nº de dias, a partir das células de batida do cálculo. */
function ausencias(cad: Cadastros, f: Func, r: ResultadoCalculo, js: Cadastros["justificativas"]): Map<string, { dias: number; min: number }> {
  const m = new Map<string, { dias: number; min: number }>();
  const idx = COLUNAS_BATIDA.map((c) => indiceColuna(r, c));
  const horario = diasDoHorario(cad, f.horario_num);
  for (const d of r.dias.filter((x) => x.no_periodo)) {
    const celulas = idx.map((i) => (i >= 0 ? d.valores[i] : null));
    const h = horario[diaSemana(d.data)];
    const previsto = BATIDAS.map((c) => (h && !h.folga ? String(h[c] ?? "") : ""));
    for (const j of js) {
      if (!celulas.some((c) => normalizar(c) === normalizar(j.nome))) continue;
      const vd = minutos(j.valor_dia);
      const atual = m.get(j.nome) ?? { dias: 0, min: 0 };
      m.set(j.nome, { dias: atual.dias + 1, min: atual.min + horasJustificativa(celulas, j.nome, previsto, vd) });
    }
  }
  return m;
}

function DialogoAbsenteismo() {
  const cad = useCadastros();
  const abrir = useAbrirRelatorio();
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [func, setFunc] = useState<number | null>(null);
  const [empresa, setEmpresa] = useState<number | "">("");
  const [departamento, setDepartamento] = useState<number | "">("");
  const [horario, setHorario] = useState<number | "">("");
  const [marcadas, setMarcadas] = useState<number[]>([]);
  const [faltas, setFaltas] = useState(false);
  const [agrupar, setAgrupar] = useState<"departamento" | "funcionario" | "horario">("departamento");
  useEffect(() => {
    void dbListar<Registro>("configs", { nome: "Rel_Absenteismo_Just" }).then(([c]) =>
      setMarcadas(String(c?.valor ?? "").split(";").map(Number).filter((n) => n > 0)));
  }, []);

  async function ok() {
    if (!cad) return;
    const p = validarPeriodo(de, ate);
    if ("erro" in p) return avisar(p.erro);
    if (!marcadas.length && !faltas) return avisar("Selecione ao menos uma justificativa ou marque \"Incluir horas falta como ausência\".");
    await dbSalvar("configs", { nome: "Rel_Absenteismo_Just", valor: marcadas.join(";") });
    const fs = selecionar(cad, { empresa, departamento, horario, funcionario: func });
    const resultados = fs.length ? await calcularVarios(fs.map((f) => f.id), p.de, p.ate) : [];
    const js = cad.justificativas.filter((j) => marcadas.includes(j.id));
    type Linha = { f: Func; just: string; desc: string; dias: number; min: number };
    const porFunc = new Map<number, { previsto: number; linhas: Linha[] }>();
    for (const r of resultados) {
      const f = fs.find((x) => x.id === r.funcionario_id);
      if (!f) continue;
      const linhas: Linha[] = [...ausencias(cad, f, r, js)].map(([nome, v]) => ({ f, just: nome, desc: js.find((j) => j.nome === nome)?.descricao ?? "", ...v }));
      if (faltas) {
        const iF = indiceColuna(r, "Faltas");
        const ds = r.dias.filter((d) => d.no_periodo && (minutos(d.valores[iF]) ?? 0) > 0);
        const min = ds.reduce((s, d) => s + (minutos(d.valores[iF]) ?? 0), 0);
        if (min) linhas.push({ f, just: "Faltas", desc: "Horas falta", dias: ds.length, min });
      }
      porFunc.set(f.id, { previsto: minutos(r.totais[indiceColuna(r, "Carga")]) ?? 0, linhas: linhas.sort((a, b) => a.just.localeCompare(b.just)) });
    }
    const soma = (ls: Linha[]) => [ls.reduce((s, l) => s + l.dias, 0), ls.reduce((s, l) => s + l.min, 0)] as const;
    const chave = (f: Func) => (agrupar === "departamento" ? descricao(cad.departamentos, f.departamento_id) || "(Sem departamento)"
      : agrupar === "horario" ? nomeHorario(cad, f.horario_num) : `${f.nome} — Nº Folha ${f.n_folha ?? ""}`);
    const grupos = new Map<string, Func[]>();
    for (const f of fs) if (porFunc.get(f.id)?.linhas.length) grupos.set(chave(f), [...(grupos.get(chave(f)) ?? []), f]);
    const ordem = [...grupos].sort(([a], [b]) => a.localeCompare(b, "pt-BR"));
    const total = { dias: 0, min: 0, prev: 0 };
    const gs: GrupoRel[] = ordem.map(([titulo, membros]) => {
      const ls = membros.flatMap((f) => porFunc.get(f.id)!.linhas);
      const prev = membros.reduce((s, f) => s + porFunc.get(f.id)!.previsto, 0);
      const [dias, min] = soma(ls);
      total.dias += dias; total.min += min; total.prev += prev;
      const linhas: ReactNode[][] = agrupar === "funcionario"
        ? ls.map((l) => [l.just, l.desc, l.dias, fmtHHMM(l.min), ""])
        : membros.flatMap((f) => {
          const { linhas: lf, previsto } = porFunc.get(f.id)!;
          const pct = percentual(soma(lf)[1], previsto);
          return lf.map((l, i) => [f.n_folha ?? "", f.nome, l.just, l.dias, fmtHHMM(l.min), i === lf.length - 1 ? pct + "%" : ""]);
        });
      const sub = agrupar === "funcionario" ? ["", "", dias, fmtHHMM(min), percentual(min, prev) + "%"] : ["", "", "", dias, fmtHHMM(min), percentual(min, prev) + "%"];
      return { titulo, linhas, subtotal: sub };
    });
    const cols: ColunaRel[] = agrupar === "funcionario"
      ? [{ titulo: "JUSTIFICATIVA", x: 2, w: 40 }, { titulo: "DESCRIÇÃO", x: 42, w: 80 }, { titulo: "DIAS", x: 122, w: 20, alinhar: "direita" }, { titulo: "HORAS", x: 142, w: 20, alinhar: "direita" }, { titulo: "%", x: 162, w: 26, alinhar: "direita" }]
      : [{ titulo: "Nº FOLHA", x: 2, w: 16 }, { titulo: "NOME", x: 18, w: 70 }, { titulo: "JUSTIFICATIVA", x: 88, w: 40 }, { titulo: "DIAS", x: 128, w: 14, alinhar: "direita" }, { titulo: "HORAS", x: 142, w: 18, alinhar: "direita" }, { titulo: "%", x: 160, w: 28, alinhar: "direita" }];
    const tot = agrupar === "funcionario" ? ["", "", total.dias, fmtHHMM(total.min), percentual(total.min, total.prev) + "%"] : ["", "", "", total.dias, fmtHHMM(total.min), percentual(total.min, total.prev) + "%"];
    await abrir({ titulo: "ABSENTEÍSMO", subtitulo: subtitulo(p.de, p.ate), blocos: gs.length ? montarListagem(cols, gs, { total: tot }) : [] });
  }

  return (
    <JanelaRelatorio titulo="Absenteísmo" aoOk={ok}>
      <Periodo de={de} ate={ate} aoMudar={(a, b) => { setDe(a); setAte(b); }} />
      <CampoFuncionario cad={cad} valor={func} aoMudar={setFunc} />
      <ComboCadastro tipo="empresa" cad={cad} valor={empresa} aoMudar={setEmpresa} />
      <ComboCadastro tipo="departamento" cad={cad} valor={departamento} aoMudar={setDepartamento} />
      <ComboCadastro tipo="horario" cad={cad} valor={horario} aoMudar={setHorario} />
      <Linha rotulo="Justificativas" largura={110}>
        <CheckList itens={(cad?.justificativas ?? []).map((j) => [j.id, j.nome])} marcados={marcadas} aoMudar={setMarcadas} largura={240} altura={120} />
      </Linha>
      <div style={{ marginLeft: 116 }}><CaixaMarcar marcado={faltas} aoMudar={setFaltas}>Incluir horas falta como ausência</CaixaMarcar></div>
      <Linha rotulo="Agrupar por" largura={110}>
        <Selecao largura={240} valor={agrupar} aoMudar={(v) => setAgrupar(v || "departamento")} opcoes={[["departamento", "Departamento"], ["funcionario", "Funcionário"], ["horario", "Horário"]]} />
      </Linha>
    </JanelaRelatorio>
  );
}

// ---------- Inconsistências (§4.1) ----------

const MOSTRAR: [string, string][] = [["todas", "Todas"], ["extras", "Somente extras"], ["faltas", "Somente faltas/atrasos"], ["marcacoes", "Dias com falta de marcações"]];
const ehExtra = (nome: string) => nome === "Extras" || nome === "ExNot" || /^Ex\d/.test(nome);

function DialogoInconsistencias() {
  const cad = useCadastros();
  const abrir = useAbrirRelatorio();
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [func, setFunc] = useState<number | null>(null);
  const [empresa, setEmpresa] = useState<number | "">("");
  const [departamento, setDepartamento] = useState<number | "">("");
  const [funcao, setFuncao] = useState<number | "">("");
  const [horario, setHorario] = useState<number | "">("");
  const [mostrar, setMostrar] = useState("todas");
  const [cmp, setCmp] = useState<ComparadorTela[]>([comparadorVazio(), comparadorVazio(), comparadorVazio(), comparadorVazio()]);
  const [destacar, setDestacar] = useState(false);

  async function ok() {
    if (!cad) return;
    const p = validarPeriodo(de, ate);
    if ("erro" in p) return avisar(p.erro);
    const cs = cmp.map(paraComparador);
    const erro = cs.find((c): c is string => typeof c === "string");
    if (erro) return avisar(erro);
    const [cExt, cFal, cAlm, cInt] = cs as Comparador[];
    const fs = selecionar(cad, { empresa, departamento, funcao, horario, funcionario: func });
    const resultados = fs.length ? await calcularVarios(fs.map((f) => f.id), p.de, p.ate) : [];
    const cols: ColunaRel[] = [
      { titulo: "DATA", x: 2, w: 22 }, ...COLS_ENT_SAI.map((t, i) => ({ titulo: t, x: 24 + i * 12, w: 12 })),
      { titulo: "NORMAIS", x: 96, w: 12 }, { titulo: "FALTAS", x: 108, w: 12 }, { titulo: "EXTRAS", x: 120, w: 12 }, { titulo: "BTOTAL", x: 132, w: 12 },
      { titulo: "INCONSISTÊNCIA", x: 144, w: 44 },
    ];
    const grupos: GrupoRel[] = [];
    let totalDias = 0;
    for (const r of resultados) {
      const f = fs.find((x) => x.id === r.funcionario_id)!;
      const iB = COLUNAS_BATIDA.map((c) => indiceColuna(r, c));
      const v = (d: ResultadoCalculo["dias"][number], nome: string) => { const i = indiceColuna(r, nome); return i >= 0 ? d.valores[i] : null; };
      const extras = r.colunas.map((c, i) => (!c.invisivel && ehExtra(c.nome) ? i : -1)).filter((i) => i >= 0);
      const horarioF = diasDoHorario(cad, f.horario_num);
      const linhas: ReactNode[][] = [];
      const negrito: boolean[][] = [];
      r.dias.forEach((d, k) => {
        if (!d.no_periodo) return;
        const cel = iB.map((i) => (i >= 0 ? d.valores[i] : null));
        const ext = extras.reduce((s, i) => s + (minutos(d.valores[i]) ?? 0), 0);
        const falt = (minutos(v(d, "Faltas")) ?? 0) + (minutos(v(d, "Atras.")) ?? 0);
        const h = horarioF[diaSemana(d.data)];
        const previstas = h && !h.folga && !h.extra ? BATIDAS.filter((c) => h[c]).length : 0;
        const incompleta = marcacaoIncompleta(cel, previstas);
        const [s1, e2] = [minutos(cel[1]), minutos(cel[2])];
        const almoco = s1 !== null && e2 !== null ? e2 - s1 : null;
        const anteriores = k > 0 ? horasDasCelulas(iB.map((i) => (i >= 0 ? r.dias[k - 1].valores[i] : null))) : [];
        const hoje = horasDasCelulas(cel);
        const ij = interjornada(anteriores.length ? anteriores[anteriores.length - 1] : null, hoje.length ? hoje[0] : null);
        const passa = mostrar === "extras" ? ext > 0 : mostrar === "faltas" ? falt > 0 : mostrar === "marcacoes" ? incompleta : ext > 0 || falt > 0 || incompleta;
        if (!passa || !comparar(ext, cExt) || !comparar(falt, cFal) || !comparar(almoco, cAlm) || !comparar(ij, cInt)) return;
        const motivos = [ext > 0 && "Extra", falt > 0 && "Falta/atraso", incompleta && "Falta de marcação",
          cAlm.ativo && almoco !== null && `Almoço ${fmtHHMM(almoco)}`, cInt.ativo && ij !== null && `Interjornada ${fmtHHMM(ij)}`].filter(Boolean);
        linhas.push([dataBr(d.data), ...cel.slice(0, 6), v(d, "Normais"), v(d, "Faltas"), ext ? fmtHHMM(ext) : "", v(d, "BTotal"), motivos.join(", ")]);
        negrito.push(cel.slice(0, 6).map((c, i) => destacar && foraDaTolerancia(c, h, i)));
      });
      if (!linhas.length) continue;
      totalDias += linhas.length;
      grupos.push({
        titulo: `${f.nome} — Nº Folha ${f.n_folha ?? ""}`, linhas, subtotal: `Dias: ${linhas.length}`,
        classeCelula: (l, c) => (c >= 1 && c <= 6 && negrito[l][c - 1] ? "rel-negrito" : undefined),
      });
    }
    await abrir({ titulo: "INCONSISTÊNCIAS", subtitulo: subtitulo(p.de, p.ate), blocos: grupos.length ? montarListagem(cols, grupos, { total: `Total de dias: ${totalDias}` }) : [] });
  }

  const rotulos = ["Listar dias somente com extra", "Listar dias somente com falta", "Listar dias com intervalo de almoço", "Listar dias com interjornada"];
  return (
    <JanelaRelatorio titulo="Inconsistências" aoOk={ok}>
      <Periodo rotulo="Data" de={de} ate={ate} aoMudar={(a, b) => { setDe(a); setAte(b); }} />
      <CampoFuncionario cad={cad} valor={func} aoMudar={setFunc} largura={300} />
      <ComboCadastro tipo="empresa" cad={cad} valor={empresa} aoMudar={setEmpresa} largura={300} />
      <ComboCadastro tipo="departamento" cad={cad} valor={departamento} aoMudar={setDepartamento} largura={300} />
      <ComboCadastro tipo="funcao" cad={cad} valor={funcao} aoMudar={setFuncao} largura={300} />
      <ComboCadastro tipo="horario" cad={cad} valor={horario} aoMudar={setHorario} largura={300} />
      <Linha rotulo="Mostrar" largura={110}><Selecao largura={300} valor={mostrar} aoMudar={(v) => setMostrar(v || "todas")} opcoes={MOSTRAR} /></Linha>
      {rotulos.map((r, i) => <CampoComparador key={i} rotulo={r} valor={cmp[i]} aoMudar={(v) => setCmp((c) => c.map((x, k) => (k === i ? v : x)))} />)}
      <CaixaMarcar marcado={destacar} aoMudar={setDestacar}>Destacar batidas fora da tolerância</CaixaMarcar>
    </JanelaRelatorio>
  );
}

/** Batida fora da tolerância do horário (§4.1): dia sem carga com batida, justificativa, ou |batida − prevista| > tolerância.
 *  shortcut: usa a maior das tolerâncias do dia (t_extra/t_falta) para todas as batidas; tolerância específica não aplicada. */
function foraDaTolerancia(c: string | null, h: Registro | undefined, i: number): boolean {
  const s = String(c ?? "").trim();
  if (!s) return false;
  const m = minutos(s.replace(/[^\d:]/g, ""));
  if (m === null) return true;
  if (!h || h.folga || h.extra || !h.entrada1) return true;
  const prev = minutos(h[BATIDAS[i]]);
  if (prev === null) return true;
  const tol = Math.max(Number(h.t_extra ?? 0) || 0, Number(h.t_falta ?? 0) || 0);
  return Math.abs(m - prev) > tol;
}

// ---------- Afastamentos (§4.4) ----------

function DialogoAfastamentos() {
  const cad = useCadastros();
  const abrir = useAbrirRelatorio();
  const { params } = useJanela(); // o cadastro de funcionários abre com {funcionario_id}
  const [campo, setCampo] = useState<string>("inicio");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [func, setFunc] = useState<number | null>(typeof params.funcionario_id === "number" ? params.funcionario_id : null);
  const [empresa, setEmpresa] = useState<number | "">("");
  const [funcao, setFuncao] = useState<number | "">("");
  const [departamento, setDepartamento] = useState<number | "">("");
  const [marcadas, setMarcadas] = useState<number[] | null>(null);
  const [porDep, setPorDep] = useState(false);
  const todas = (cad?.justificativas ?? []).map((j) => j.id);

  async function ok() {
    if (!cad) return;
    const p = validarPeriodo(de, ate);
    if ("erro" in p) return avisar(p.erro);
    const js = marcadas ?? todas;
    const fs = selecionar(cad, { empresa, funcao, departamento, funcionario: func });
    const lancadas = await dbListar<Registro>("justificativas_lancadas");
    type Af = { f: Func; ini: string; fim: string; jid: number; motivo: string };
    const vistos = new Set<string>();
    const afs: Af[] = [];
    const add = (a: Af) => { const k = `${a.f.id}|${a.ini}|${a.fim}|${a.jid}`; if (!vistos.has(k)) { vistos.add(k); afs.push(a); } };
    for (const f of fs) {
      if (f.afast_data_ini) add({ f, ini: dia10(f.afast_data_ini), fim: dia10(f.afast_data_fim), jid: Number(f.afast_justificativa_id), motivo: String(f.afast_motivo ?? "") });
      for (const l of lancadas.filter((x) => x.funcionario_id === f.id)) add({ f, ini: dia10(l.data_inicio), fim: dia10(l.data_fim), jid: Number(l.justificativa_id), motivo: String(l.obs ?? "") });
    }
    const filtrados = afs.filter((a) => js.includes(a.jid) && (() => { const d = campo === "inicio" ? a.ini : a.fim; return !!d && d >= p.de && d <= p.ate; })())
      .sort((a, b) => normalizar(a.f.nome).localeCompare(normalizar(b.f.nome)) || a.ini.localeCompare(b.ini));
    const cols: ColunaRel[] = [{ titulo: "NOME", x: 2, w: 60 }, { titulo: "JUSTIFICATIVA", x: 62, w: 22 }, { titulo: "DATA INICIAL", x: 84, w: 20 },
      { titulo: "DATA FINAL", x: 104, w: 20 }, { titulo: "DIAS", x: 124, w: 12, alinhar: "direita" }, { titulo: "MOTIVO", x: 136, w: 54 }];
    const linha = (a: Af) => [a.f.nome, cad.justificativas.find((j) => j.id === a.jid)?.nome ?? "", dataBr(a.ini), dataBr(a.fim),
      a.fim ? diasEntre(a.ini, a.fim).length : "", a.motivo];
    const grupos = new Map<string, Af[]>();
    for (const a of filtrados) { const k = porDep ? descricao(cad.departamentos, a.f.departamento_id) || "(Sem departamento)" : ""; grupos.set(k, [...(grupos.get(k) ?? []), a]); }
    const gs: GrupoRel[] = [...grupos].sort(([a], [b]) => a.localeCompare(b)).map(([k, as]) => ({ titulo: porDep ? k : undefined, linhas: as.map(linha), subtotal: porDep ? as.length : undefined }));
    await abrir({ titulo: "AFASTAMENTOS", subtitulo: subtitulo(p.de, p.ate), blocos: filtrados.length ? montarListagem(cols, gs, { total: filtrados.length }) : [] });
  }

  return (
    <JanelaRelatorio titulo="Afastamentos" aoOk={ok}>
      <Periodo rotulo="" de={de} ate={ate} aoMudar={(a, b) => { setDe(a); setAte(b); }}
        antes={<Selecao largura={100} valor={campo} aoMudar={(v) => setCampo(v || "inicio")} opcoes={[["inicio", "Data Inicial"], ["fim", "Data Final"]]} />} />
      <CampoFuncionario cad={cad} valor={func} aoMudar={setFunc} />
      <ComboCadastro tipo="empresa" cad={cad} valor={empresa} aoMudar={setEmpresa} />
      <ComboCadastro tipo="funcao" cad={cad} valor={funcao} aoMudar={setFuncao} />
      <ComboCadastro tipo="departamento" cad={cad} valor={departamento} aoMudar={setDepartamento} />
      <Linha rotulo="Justificativas" largura={110}>
        <CheckList itens={(cad?.justificativas ?? []).map((j) => [j.id, j.nome])} marcados={marcadas ?? todas} aoMudar={setMarcadas} largura={240} altura={120} />
      </Linha>
      <div style={{ marginLeft: 116 }}><CaixaMarcar marcado={porDep} aoMudar={setPorDep}>Agrupado por departamentos</CaixaMarcar></div>
    </JanelaRelatorio>
  );
}

// ---------- Extrato Individual do Banco de Horas (§3.4) ----------

function DialogoBancoHoras() {
  const cad = useCadastros();
  const abrir = useAbrirRelatorio();
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [func, setFunc] = useState<number | null>(null);
  const [empresa, setEmpresa] = useState<number | "">("");
  const [departamento, setDepartamento] = useState<number | "">("");
  const [ultimoDia, setUltimoDia] = useState(true);
  const [todoDia, setTodoDia] = useState("");
  const [termos, setTermos] = useState(false);

  async function ok() {
    if (!cad) return;
    const p = validarPeriodo(de, ate);
    if ("erro" in p) return avisar(p.erro);
    const n = Number(todoDia);
    if (!ultimoDia && !(n >= 1 && n <= 31)) return avisar("Informe um dia entre 1 e 31.");
    const valores = await dbListar<Registro>("valores");
    const comBanco = new Set(valores.filter((v) => v.bh_habilitado).map((v) => v.horario_num));
    const fs = selecionar(cad, { empresa, departamento, funcionario: func }).filter((f) => comBanco.has(f.horario_num));
    const resultados = fs.length ? await calcularVarios(fs.map((f) => f.id), p.de, p.ate) : [];
    const sub = dividirPeriodos(p.de, p.ate, ultimoDia ? null : n);
    const cols: ColunaRel[] = [{ titulo: "PERÍODO", x: 2, w: 46 }, ...["SALDO ANTERIOR", "CRÉDITOS", "DÉBITOS", "AJUSTES", "SALDO"].map((t, i): ColunaRel => ({ titulo: t, x: 48 + i * 28, w: 28, alinhar: "direita" }))];
    const texto = termos ? termosMtb(p.de, p.ate) : "";
    const blocos: Bloco[] = [];
    for (const r of resultados) {
      const f = fs.find((x) => x.id === r.funcionario_id)!;
      const col = (nome: string) => indiceColuna(r, nome);
      const [iS, iC, iD, iA] = [col("BSaldo"), col("BCred."), col("BDeb."), col("BAjus.")];
      const val = (d: ResultadoCalculo["dias"][number], i: number) => (i >= 0 ? minutos(d.valores[i]) : null);
      /** Último BSaldo informado até `dia` (inclusive); 0 se nenhum. */
      const saldoAte = (dia: string) => r.dias.filter((d) => d.data <= dia && val(d, iS) !== null).map((d) => val(d, iS)!).pop() ?? 0;
      const linhas = sub.map(([a, b]) => {
        const ds = r.dias.filter((d) => d.data >= a && d.data <= b);
        const s = (i: number) => ds.reduce((t, d) => t + (val(d, i) ?? 0), 0);
        const anterior = saldoAte(somarDias(a, -1));
        const final = ds.some((d) => val(d, iS) !== null) ? saldoAte(b) : anterior + s(iC) - Math.abs(s(iD)) + s(iA);
        return [`${dataBr(a)} a ${dataBr(b)}`, fmtHHMM(anterior), fmtHHMM(s(iC)), fmtHHMM(Math.abs(s(iD))), fmtHHMM(s(iA)), fmtHHMM(final)];
      });
      blocos.push({ altura: 60, quebra: true, manter: true, render: () => <Caixa altura={60} classe="rel-faixa"><IdentificacaoFuncionario cad={cad} func={f} largura={190} miniatura={false} /></Caixa> });
      blocos.push(...montarListagem(cols, [{ linhas }]));
      blocos.push(assinaturas(f, cad, texto));
    }
    await abrir({ titulo: "EXTRATO DO BANCO DE HORAS", subtitulo: subtitulo(p.de, p.ate), blocos });
  }

  return (
    <JanelaRelatorio titulo="Banco de Horas" aoOk={ok}>
      <Periodo rotulo="Período do relatório" de={de} ate={ate} aoMudar={(a, b) => { setDe(a); setAte(b); }} />
      <CampoFuncionario cad={cad} valor={func} aoMudar={setFunc} />
      <ComboCadastro tipo="empresa" cad={cad} valor={empresa} aoMudar={setEmpresa} />
      <ComboCadastro tipo="departamento" cad={cad} valor={departamento} aoMudar={setDepartamento} />
      <Linha rotulo="Dividir períodos" largura={110}>
        <Opcao marcado={ultimoDia} aoMarcar={() => setUltimoDia(true)}>Último dia do mês</Opcao>
        <Opcao marcado={!ultimoDia} aoMarcar={() => setUltimoDia(false)}>Todo dia</Opcao>
        <CampoNumero largura={40} desabilitado={ultimoDia} valor={todoDia} aoMudar={setTodoDia} tamanho={2} />
      </Linha>
      <div style={{ marginLeft: 116 }}><CaixaMarcar marcado={termos} aoMudar={setTermos}>Termos do MTB</CaixaMarcar></div>
    </JanelaRelatorio>
  );
}

/** Termos (opcional) e linhas de assinatura do empregado e do responsável. */
function assinaturas(f: Func, cad: Cadastros, termos: string): Bloco {
  const emp = cad.empresas.find((e) => e.id === f.empresa_id);
  const hT = termos ? 18 : 0;
  const altura = hT + 26;
  return {
    altura,
    render: () => (
      <Caixa altura={altura}>
        {termos && <Cel x={4} w={182} y={3} h={hT - 2} classe="quebra rel-mono" estilo={{ fontSize: "9pt" }}>{termos}</Cel>}
        <span style={{ position: "absolute", left: "4mm", width: "88mm", top: `${hT + 10}mm`, borderTop: "0.5pt solid #000" }} />
        <span style={{ position: "absolute", left: "98mm", width: "88mm", top: `${hT + 10}mm`, borderTop: "0.5pt solid #000" }} />
        <Cel x={4} w={88} y={hT + 11} h={4} alinhar="centro">{f.nome}</Cel>
        <Cel x={98} w={88} y={hT + 11} h={4} alinhar="centro">{String(emp?.cartao_responsavel ?? "")}</Cel>
        <Cel x={98} w={88} y={hT + 15} h={4} alinhar="centro">{String(emp?.cartao_cargo ?? "")}</Cel>
      </Caixa>
    ),
  };
}

export const telas: DefTela[] = [
  { id: "mnu2OCO", titulo: "Ocorrências", icone: ICONE_REL, largura: 480, altura: 600, componente: DialogoOcorrencias },
  { id: "mnu2AU", titulo: "Absenteísmo", icone: ICONE_REL, largura: 450, altura: 500, componente: DialogoAbsenteismo },
  { id: "mnu2INCO", titulo: "Inconsistências", icone: ICONE_REL, largura: 600, altura: 520, componente: DialogoInconsistencias },
  { id: "mnu2REL_AFAST", titulo: "Afastamentos", icone: ICONE_REL, largura: 450, altura: 480, componente: DialogoAfastamentos },
  { id: "rel-banco-horas", titulo: "Banco de Horas", icone: ICONE_REL, largura: 470, altura: 360, componente: DialogoBancoHoras },
];
