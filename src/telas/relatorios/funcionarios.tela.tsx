// Listagens de funcionários (spec 08 §5.1–§5.4, §5.6, §5.7, §6.2, §6.3): Listagem, por Situação,
// por Departamento, por Função, por Centro de Custo, Distribuição de Horários, Números Provisórios,
// Quadro de Horários e Etiquetas.
import { Minus, Plus, Tags } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { dbListar, type Registro } from "../../api";
import { Caixa as CaixaMarcar, CampoMascara, CampoNumero, CampoTexto, Linha, Opcao, Selecao, Botao } from "../../componentes/Campos";
import { normalizar } from "../../componentes/formato";
import { CabecalhoTela, Grid } from "../../componentes/Grid";
import { avisar } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import type { DefTela } from "../registro";
import { IdentificacaoFuncionario } from "./impressao/CartaoPontoImpressao";
import { carregarCadastros, descricao, nomeEmpresa, nomeHorario, selecionar, situacao, type Cadastros, type Func } from "./impressao/dados";
import { CampoFuncionario, ComboCadastro, ICONE_REL, JanelaRelatorio, Periodo, useCadastros } from "./impressao/Dialogo";
import { COLUNAS_FUNC, montarListagem, type ColunaRel, type GrupoRel } from "./impressao/Listagem";
import { aniversarioNoIntervalo, brParaDia, compararNatural, dataBr, hojeDia } from "./impressao/regras";
import { Caixa, Cel, LinhaH, RelatorioDireto, useAbrirRelatorio, type Bloco, type Modelo } from "./impressao/Relatorio";

const linhaFunc = (c: Cadastros, f: Func): ReactNode[] => [f.n_folha ?? "", f.nome, f.n_identificador ?? "", nomeEmpresa(c, f.empresa_id), nomeHorario(c, f.horario_num)];

/** Agrupa funcionários por uma ou mais chaves; grupos na ordem de `ordem` (padrão alfabética). */
function agrupar(fs: Func[], chaves: (f: Func) => string[], ordem?: (a: string, b: string) => number): [string, Func[]][] {
  const m = new Map<string, Func[]>();
  for (const f of fs) for (const k of chaves(f)) m.set(k, [...(m.get(k) ?? []), f]);
  return [...m].sort(([a], [b]) => (ordem ?? compararNatural)(a, b));
}

/** Listagem agrupada padrão (§5.0) com SUB-TOTAL por grupo e TOTAL GERAL = soma dos subtotais. */
function listagemAgrupada(c: Cadastros, grupos: [string, Func[]][], colunas = COLUNAS_FUNC, linha = linhaFunc): Bloco[] {
  const gs: GrupoRel[] = grupos.map(([t, fs]) => ({ titulo: t, linhas: fs.map((f) => linha(c, f)), subtotal: fs.length }));
  return montarListagem(colunas, gs, { total: grupos.reduce((s, [, fs]) => s + fs.length, 0) });
}

const semGrupoPorUltimo = (sem: string) => (a: string, b: string) => (a === sem ? 1 : b === sem ? -1 : compararNatural(a, b));

async function porSituacao(): Promise<Modelo> {
  const c = await carregarCadastros();
  const gs = agrupar(selecionar(c, {}), (f) => [situacao(f.estado)], (a, b) => (a === "Ativo" ? -1 : b === "Ativo" ? 1 : compararNatural(a, b)));
  return { titulo: "LISTAGEM DE FUNCIONÁRIOS", subtitulo: "POR SITUAÇÃO", blocos: listagemAgrupada(c, gs) };
}

async function porDepartamento(): Promise<Modelo> {
  const c = await carregarCadastros();
  const sem = "(Sem departamento)";
  const gs = agrupar(selecionar(c, {}), (f) => [descricao(c.departamentos, f.departamento_id) || sem], semGrupoPorUltimo(sem));
  return { titulo: "LISTAGEM DE FUNCIONÁRIOS", subtitulo: "POR DEPARTAMENTO", blocos: listagemAgrupada(c, gs) };
}

async function porFuncao(): Promise<Modelo> {
  const c = await carregarCadastros();
  const sem = "(Sem função)";
  const gs = agrupar(selecionar(c, {}), (f) => [descricao(c.funcoes, f.funcao_id) || sem], semGrupoPorUltimo(sem));
  return { titulo: "LISTAGEM DE FUNCIONÁRIOS", subtitulo: "POR FUNÇÃO", blocos: listagemAgrupada(c, gs) };
}

const TODOS_CENTROS = "(Todos os Centros de Custo)";

/** Ids de `funcionarios.centro_custos`.
 *  shortcut: formato do legado não confirmado (spec 08 §5.4); aceita ids separados por ";" ou "," e "*"/"todos"/"-1" = todos. */
function centrosDoFuncionario(v: unknown): number[] | "todos" {
  const s = normalizar(v);
  if (["*", "todos", "-1"].includes(s)) return "todos";
  return s.split(/[;,]/).map((x) => Number(x.trim())).filter((n) => n > 0);
}

async function porCentroCusto(): Promise<Modelo> {
  const c = await carregarCadastros();
  const centros = await dbListar<{ id: number; descricao: string }>("centro_custos", undefined, "descricao");
  const gs = agrupar(selecionar(c, {}), (f) => {
    const ids = centrosDoFuncionario(f.centro_custos);
    return ids === "todos" ? [TODOS_CENTROS] : ids.map((id) => descricao(centros, id)).filter(Boolean);
  }, (a, b) => (a === TODOS_CENTROS ? -1 : b === TODOS_CENTROS ? 1 : compararNatural(a, b)));
  return { titulo: "LISTAGEM DE FUNCIONÁRIOS", subtitulo: "POR CENTRO DE CUSTO", blocos: listagemAgrupada(c, gs) };
}

// ---------- Listagem de Funcionários (§5.1) ----------

const ORDENS: [string, string][] = [
  ["nome", "Nome"], ["n_folha", "Nº Folha"], ["n_identificador", "Nº Identificador"], ["horario", "Horário"], ["funcao", "Função"],
  ["departamento", "Departamento"], ["estado", "Estado"], ["admissao", "Admissão"], ["empresa", "Empresa"], ["aniversario", "Data de Aniversário"],
];

function chaveOrdem(c: Cadastros, f: Func, o: string): unknown {
  switch (o) {
    case "horario": return f.horario_num ?? 0;
    case "funcao": return descricao(c.funcoes, f.funcao_id);
    case "departamento": return descricao(c.departamentos, f.departamento_id);
    case "estado": return situacao(f.estado);
    case "empresa": return nomeEmpresa(c, f.empresa_id);
    case "aniversario": return String(f.nascimento ?? "").slice(5, 10).replace("-", "");
    default: return f[o] ?? "";
  }
}

function DialogoListagem() {
  const cad = useCadastros();
  const abrir = useAbrirRelatorio();
  const [f, setF] = useState({ nome: "", folha: "", ident: "", admDe: "", admAte: "", aniDe: "", aniAte: "", ordem: "nome", decrescente: false, tipo: "simples" });
  const [empresa, setEmpresa] = useState<number | "">("");
  const [horario, setHorario] = useState<number | "">("");
  const [funcao, setFuncao] = useState<number | "">("");
  const [departamento, setDepartamento] = useState<number | "">("");
  const [motivo, setMotivo] = useState<number | "">("");
  const [centro, setCentro] = useState<number | "">("");
  const [motivos, setMotivos] = useState<[number, string][]>([]);
  const [centros, setCentros] = useState<[number, string][]>([]);
  useEffect(() => {
    void dbListar<{ id: number; descricao: string }>("motivos_demissao", undefined, "descricao").then((l) => setMotivos(l.map((m) => [m.id, m.descricao])));
    void dbListar<{ id: number; descricao: string }>("centro_custos", undefined, "descricao").then((l) => setCentros(l.map((m) => [m.id, m.descricao])));
  }, []);
  const set = (m: Partial<typeof f>) => setF((x) => ({ ...x, ...m }));

  async function ok() {
    if (!cad) return;
    const adm = [f.admDe, f.admAte].map((d) => (d.trim() ? brParaDia(d) : ""));
    if (adm.includes(null)) return avisar("Informe uma data de admissão válida.");
    const ani = [f.aniDe, f.aniAte];
    if (ani.some((a) => a && !/^\d{2}\/\d{2}$/.test(a)) || (!!ani[0] !== !!ani[1])) return avisar("Informe o aniversário no formato dd/mm (de e até).");
    let fs = selecionar(cad, { empresa, horario, funcao, departamento }).filter((x) =>
      (!f.nome.trim() || normalizar(x.nome).includes(normalizar(f.nome))) &&
      (!f.folha.trim() || String(x.n_folha ?? "").trim() === f.folha.trim()) &&
      (!f.ident.trim() || String(x.n_identificador ?? "").trim() === f.ident.trim()) &&
      (!adm[0] || String(x.admissao ?? "").slice(0, 10) >= adm[0]!) &&
      (!adm[1] || (!!x.admissao && String(x.admissao).slice(0, 10) <= adm[1]!)) &&
      (!ani[0] || aniversarioNoIntervalo(x.nascimento, ani[0], ani[1])) &&
      (motivo === "" || x.motivo_demissao_id === motivo) &&
      (centro === "" || (() => { const c = centrosDoFuncionario(x.centro_custos); return c === "todos" || c.includes(centro); })()));
    fs = [...fs].sort((a, b) => compararNatural(chaveOrdem(cad, a, f.ordem), chaveOrdem(cad, b, f.ordem)) || compararNatural(a.nome, b.nome));
    if (f.decrescente) fs.reverse();
    let modelo: Modelo;
    if (f.tipo === "aniversariantes") {
      const cols: ColunaRel[] = [{ titulo: "DIA/MÊS", x: 2, w: 16 }, { titulo: "NOME", x: 18, w: 70 }, { titulo: "DEPARTAMENTO", x: 88, w: 50 }, { titulo: "FUNÇÃO", x: 138, w: 50 }];
      const linhas = fs.map((x) => [dataBr(x.nascimento).slice(0, 5), x.nome, descricao(cad.departamentos, x.departamento_id), descricao(cad.funcoes, x.funcao_id)]);
      modelo = { titulo: "LISTAGEM DE FUNCIONÁRIOS", subtitulo: "ANIVERSARIANTES", blocos: fs.length ? montarListagem(cols, [{ linhas }], { total: fs.length }) : [] };
    } else if (f.tipo === "ficha") {
      modelo = { titulo: "FICHA CADASTRAL", blocos: await fichas(cad, fs) };
    } else {
      modelo = { titulo: "LISTAGEM DE FUNCIONÁRIOS", blocos: fs.length ? montarListagem(COLUNAS_FUNC, [{ linhas: fs.map((x) => linhaFunc(cad, x)) }], { total: fs.length }) : [] };
    }
    await abrir(modelo);
  }

  const L = 220;
  return (
    <JanelaRelatorio titulo="Listagem de Funcionários" aoOk={ok}>
      <div className="secao-titulo">Filtros</div>
      <Linha rotulo="Nome" largura={130}><CampoTexto largura={L} valor={f.nome} aoMudar={(nome) => set({ nome })} /></Linha>
      <Linha rotulo="Nº Folha" largura={130}><CampoTexto largura={L} valor={f.folha} aoMudar={(folha) => set({ folha })} /></Linha>
      <Linha rotulo="Nº Identificador" largura={130}><CampoTexto largura={L} valor={f.ident} aoMudar={(ident) => set({ ident })} /></Linha>
      <Periodo rotulo="Admissão" de={f.admDe} ate={f.admAte} aoMudar={(admDe, admAte) => set({ admDe, admAte })} />
      <ComboCadastro tipo="empresa" cad={cad} valor={empresa} aoMudar={setEmpresa} largura={L} />
      <ComboCadastro tipo="horario" cad={cad} valor={horario} aoMudar={setHorario} largura={L} />
      <ComboCadastro tipo="funcao" cad={cad} valor={funcao} aoMudar={setFuncao} largura={L} />
      <ComboCadastro tipo="departamento" cad={cad} valor={departamento} aoMudar={setDepartamento} largura={L} />
      <Linha rotulo="Aniversário" largura={110}>
        <CampoMascara mascara="99/99" largura={90} valor={f.aniDe} aoMudar={(aniDe) => set({ aniDe })} />
        <span style={{ margin: "0 14px" }}>até</span>
        <CampoMascara mascara="99/99" largura={90} valor={f.aniAte} aoMudar={(aniAte) => set({ aniAte })} />
      </Linha>
      <Linha rotulo="Motivo de Demissão" largura={110}><Selecao largura={L} valor={motivo} aoMudar={setMotivo} opcoes={motivos} vazio="Todos" /></Linha>
      <Linha rotulo="Centro de Custos" largura={110}><Selecao largura={L} valor={centro} aoMudar={setCentro} opcoes={centros} vazio="Todos" /></Linha>
      <div className="secao-titulo" style={{ marginTop: 10 }}>Opções do Relatório</div>
      <Linha rotulo="Ordenado por" largura={110}>
        <Selecao largura={140} valor={f.ordem} aoMudar={(o) => set({ ordem: o || "nome" })} opcoes={ORDENS} />
        <CaixaMarcar marcado={f.decrescente} aoMudar={(decrescente) => set({ decrescente })}>Decrescente</CaixaMarcar>
      </Linha>
      <Linha rotulo="Tipo de Relatório" largura={110}>
        <Selecao largura={L} valor={f.tipo} aoMudar={(t) => set({ tipo: t || "simples", ...(t === "aniversariantes" ? { ordem: "aniversario" } : {}) })}
          opcoes={[["simples", "Listagem simples"], ["aniversariantes", "Listagem aniversariantes"], ["ficha", "Ficha cadastral completa"]]} />
      </Linha>
    </JanelaRelatorio>
  );
}

/** Ficha cadastral completa: um funcionário por página, seções com pares rótulo/valor (§5.1). */
async function fichas(c: Cadastros, fs: Func[]): Promise<Bloco[]> {
  const [estados, motivos, centros, estruturas, perguntas, respostas] = await Promise.all([
    dbListar<{ id: number; descricao: string }>("estados_civis"),
    dbListar<{ id: number; descricao: string }>("motivos_demissao"),
    dbListar<{ id: number; descricao: string }>("centro_custos"),
    dbListar<{ id: number; descricao: string }>("estruturas"),
    dbListar<Registro>("perguntas_adicionais", undefined, "ordem"),
    dbListar<Registro>("funcionarios_respostas"),
  ]);
  const secao = (t: string, quebra = false): Bloco => ({
    altura: 7, manter: true, quebra,
    render: () => <Caixa altura={7}><span className="rel-barra-col" style={{ left: 0, right: 0, top: "1.5mm", height: "5mm" }}><Cel x={1} w={180} classe="rel-negrito" estilo={{ fontSize: "8pt" }}>{t}</Cel></span></Caixa>,
  });
  const pares = (ps: [string, unknown][]): Bloco[] => {
    const r: Bloco[] = [];
    for (let i = 0; i < ps.length; i += 2) {
      const par = ps.slice(i, i + 2);
      r.push({
        altura: 5,
        render: () => (
          <Caixa altura={5}>
            {par.map(([rot, v], k) => (
              <span key={k}>
                <Cel x={2 + k * 95} w={32} classe="rel-negrito">{rot}</Cel>
                <Cel x={34 + k * 95} w={61}>{String(v ?? "")}</Cel>
              </span>
            ))}
            <LinhaH x1={0} x2={190} y={5} cor="var(--rel-linha)" />
          </Caixa>
        ),
      });
    }
    return r;
  };
  return fs.flatMap((f) => {
    const centrosF = centrosDoFuncionario(f.centro_custos);
    return [
      secao("IDENTIFICAÇÃO", true),
      ...pares([
        ["Nº Folha", f.n_folha], ["Nome", f.nome], ["Nº PIS", f.n_pis], ["Nº Identificador", f.n_identificador], ["C.T.P.S.", f.carteira],
        ["Empresa", nomeEmpresa(c, f.empresa_id)], ["Estrutura", descricao(estruturas, f.estrutura_id)], ["Horário", nomeHorario(c, f.horario_num)],
        ["Função", descricao(c.funcoes, f.funcao_id)], ["Departamento", descricao(c.departamentos, f.departamento_id)], ["Admissão", dataBr(f.admissao)],
        ["Demissão", dataBr(f.demissao)], ["Motivo de demissão", descricao(motivos, f.motivo_demissao_id)], ["Observações", f.obs],
      ]),
      secao("DADOS ADICIONAIS"),
      ...pares([
        ["Endereço", f.endereco], ["Bairro", f.bairro], ["Cidade", f.cidade], ["UF", f.uf], ["CEP", f.cep], ["Telefone", f.telefone], ["Celular", f.celular],
        ["E-mail", f.email], ["RG", f.rg], ["Expedição", dataBr(f.expedicao)], ["SSP", f.ssp], ["CPF", f.cpf], ["Mãe", f.mae], ["Pai", f.pai],
        ["Nascimento", dataBr(f.nascimento)], ["Sexo", f.sexo_masculino ? "Masculino" : "Feminino"], ["Estado civil", descricao(estados, f.estado_civil_id)],
        ["Nacionalidade", f.nacionalidade], ["Naturalidade", f.naturalidade],
        ["Nº provisório", f.n_provisorio ? `${f.n_provisorio} (${dataBr(f.provisorio_data_ini)} a ${dataBr(f.provisorio_data_fim)})` : ""],
        ["Início banco de horas", dataBr(f.bh_inicio)],
        ["Centros de custo", centrosF === "todos" ? "Todos" : centrosF.map((id) => descricao(centros, id)).join(", ")],
      ]),
      ...(perguntas.length ? [secao("PERGUNTAS ADICIONAIS"), ...pares(perguntas.map((p): [string, unknown] =>
        [String(p.descricao ?? ""), respostas.find((r) => r.funcionario_id === f.id && r.pergunta_id === p.id)?.resposta]))] : []),
    ];
  });
}

// ---------- Distribuição de Horários (§5.6) ----------

function DialogoDistribuicao() {
  const abrir = useAbrirRelatorio();
  const [de, setDe] = useState<"horarios" | "escalas">("horarios");
  const [tipo, setTipo] = useState<"listagem" | "grafico">("listagem");
  async function ok() {
    const c = await carregarCadastros();
    let grupos: [string, Func[]][];
    if (de === "horarios") {
      grupos = agrupar(selecionar(c, {}).filter((f) => f.horario_num !== null), (f) => [String(f.horario_num)], (a, b) => +a - +b)
        .map(([n, fs]) => [nomeHorario(c, Number(n)).toUpperCase(), fs]);
    } else {
      const escalas = await dbListar<{ id: number; descricao: string }>("escalas", undefined, "descricao");
      grupos = agrupar(selecionar(c, {}).filter((f) => f.escala_id), (f) => [descricao(escalas, f.escala_id)]);
    }
    const cols: ColunaRel[] = [...COLUNAS_FUNC.slice(0, 4), { titulo: "ESTADO", x: 142, w: 46 }];
    const blocos = tipo === "listagem"
      ? listagemAgrupada(c, grupos, cols, (cc, f) => [...linhaFunc(cc, f).slice(0, 4), situacao(f.estado)])
      : grupos.length ? [graficoBarras(grupos.map(([t, fs]) => [t, fs.length]))] : [];
    await abrir({ titulo: "DISTRIBUIÇÃO DE HORÁRIOS", subtitulo: de === "escalas" ? "ESCALAS CÍCLICAS" : undefined, blocos });
  }
  return (
    <JanelaRelatorio titulo="Distribuição de Horários" aoOk={ok}>
      <div className="secao-titulo">Distribuição de</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginLeft: 8 }}>
        <Opcao marcado={de === "horarios"} aoMarcar={() => setDe("horarios")}>Horários</Opcao>
        <Opcao marcado={de === "escalas"} aoMarcar={() => setDe("escalas")}>Escalas cíclicas</Opcao>
      </div>
      <div className="secao-titulo" style={{ marginTop: 14 }}>Tipo de Relatório</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginLeft: 8 }}>
        <Opcao marcado={tipo === "listagem"} aoMarcar={() => setTipo("listagem")}>Listagem</Opcao>
        <Opcao marcado={tipo === "grafico"} aoMarcar={() => setTipo("grafico")}>Gráfico</Opcao>
      </div>
    </JanelaRelatorio>
  );
}

/** Barras horizontais com a quantidade por grupo, da maior para a menor. */
function graficoBarras(itens: [string, number][]): Bloco {
  const ord = [...itens].sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...ord.map(([, n]) => n));
  const altura = 6 + ord.length * 7;
  return {
    altura,
    render: () => (
      <Caixa altura={altura}>
        {ord.map(([t, n], i) => (
          <span key={i}>
            <Cel x={2} w={68} y={4 + i * 7} h={5}>{t}</Cel>
            <span style={{ position: "absolute", left: "72mm", top: `${4.5 + i * 7}mm`, height: "4mm", width: `${(n / max) * 100}mm`, background: "var(--rel-barra-cartao)" }} />
            <Cel x={74 + (n / max) * 100} w={14} y={4 + i * 7} h={5} classe="rel-negrito">{n}</Cel>
          </span>
        ))}
      </Caixa>
    ),
  };
}

// ---------- Números Provisórios (§6.2) ----------

function DialogoProvisorios() {
  const cad = useCadastros();
  const abrir = useAbrirRelatorio();
  const [validade, setValidade] = useState<"inicial" | "final">("inicial");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [vencidos, setVencidos] = useState(false);
  const [numero, setNumero] = useState("");
  const [departamento, setDepartamento] = useState<number | "">("");
  const [ordem, setOrdem] = useState<"nome" | "numero">("nome");
  async function ok() {
    if (!cad) return;
    const a = de.trim() ? brParaDia(de) : "", b = ate.trim() ? brParaDia(ate) : "";
    if (!vencidos && (a === null || b === null || (a && b && a > b))) return avisar("Informe um período válido.");
    const hoje = hojeDia();
    const fs = selecionar(cad, { departamento }).filter((f) => {
      if (!String(f.n_provisorio ?? "").trim()) return false;
      if (numero.trim() && String(f.n_provisorio).trim() !== numero.trim()) return false;
      const fim = String(f.provisorio_data_fim ?? "").slice(0, 10);
      if (vencidos) return !!fim && fim < hoje;
      const d = String((validade === "inicial" ? f.provisorio_data_ini : f.provisorio_data_fim) ?? "").slice(0, 10);
      return (!a || d >= a) && (!b || (!!d && d <= b));
    }).sort((x, y) => (ordem === "nome" ? 0 : compararNatural(x.n_provisorio, y.n_provisorio)));
    const cols: ColunaRel[] = [
      { titulo: "Nº PROVISÓRIO", x: 2, w: 24 }, { titulo: "NOME", x: 26, w: 64 }, { titulo: "Nº FOLHA", x: 90, w: 18 },
      { titulo: "DEPARTAMENTO", x: 108, w: 40 }, { titulo: "VALIDADE INICIAL", x: 148, w: 20 }, { titulo: "VALIDADE FINAL", x: 168, w: 20 },
    ];
    const linhas = fs.map((f) => [f.n_provisorio, f.nome, f.n_folha, descricao(cad.departamentos, f.departamento_id), dataBr(f.provisorio_data_ini), dataBr(f.provisorio_data_fim)].map((v) => String(v ?? "")));
    await abrir({ titulo: "NÚMEROS PROVISÓRIOS", blocos: fs.length ? montarListagem(cols, [{ linhas }], { total: fs.length }) : [] });
  }
  return (
    <JanelaRelatorio titulo="Números Provisórios" aoOk={ok}>
      <Periodo rotulo="Validade" de={de} ate={ate} desabilitado={vencidos} aoMudar={(a, b) => { setDe(a); setAte(b); }}
        antes={<Selecao largura={90} desabilitado={vencidos} valor={validade} aoMudar={(v) => setValidade(v || "inicial")} opcoes={[["inicial", "Inicial"], ["final", "Final"]]} />} />
      <div style={{ marginLeft: 116 }}><CaixaMarcar marcado={vencidos} aoMudar={setVencidos}>Listar somente os números provisórios vencidos</CaixaMarcar></div>
      <Linha rotulo="Nº Provisório" largura={110}><CampoTexto largura={180} valor={numero} aoMudar={setNumero} /></Linha>
      <ComboCadastro tipo="departamento" cad={cad} valor={departamento} aoMudar={setDepartamento} largura={300} />
      <Linha rotulo="Ordem" largura={110}><Selecao largura={120} valor={ordem} aoMudar={(o) => setOrdem(o || "nome")} opcoes={[["nome", "Nome"], ["numero", "Nº Provisório"]]} /></Linha>
    </JanelaRelatorio>
  );
}

// ---------- Quadro de Horários (§5.7) ----------

function DialogoQuadro() {
  const cad = useCadastros();
  const abrir = useAbrirRelatorio();
  const [empresa, setEmpresa] = useState<number | "">("");
  const [departamento, setDepartamento] = useState<number | "">("");
  async function ok() {
    if (!cad) return;
    const fs = selecionar(cad, { empresa, departamento });
    const blocos: Bloco[] = [];
    // 3 funcionários por página, com a assinatura do responsável no fim de cada página.
    for (let i = 0; i < fs.length; i += 3) {
      const grupo = fs.slice(i, i + 3);
      grupo.forEach((f, k) => blocos.push({
        altura: 62, quebra: k === 0,
        render: () => <Caixa altura={62}><span className="rel-faixa" style={{ position: "absolute", inset: "0 0 4mm 0" }} /><IdentificacaoFuncionario cad={cad} func={f} largura={190} miniatura semObs /></Caixa>,
      }));
      const emp = cad.empresas.find((e) => e.id === grupo[0].empresa_id);
      blocos.push({
        altura: 24,
        render: () => (
          <Caixa altura={24}>
            <span style={{ position: "absolute", left: "98mm", width: "88mm", top: "10mm", height: "4mm", borderBottom: "0.5pt solid #000" }} />
            <Cel x={104} w={82} y={14.5} h={4} alinhar="centro">{String(emp?.cartao_responsavel ?? "")}</Cel>
            <Cel x={104} w={82} y={18.5} h={4} alinhar="centro">{String(emp?.cartao_cargo ?? "")}</Cel>
          </Caixa>
        ),
      });
    }
    await abrir({ titulo: "QUADRO DE HORÁRIOS", blocos });
  }
  return (
    <JanelaRelatorio titulo="Quadro de Horários" aoOk={ok}>
      <ComboCadastro tipo="empresa" cad={cad} valor={empresa} aoMudar={setEmpresa} largura={200} />
      <ComboCadastro tipo="departamento" cad={cad} valor={departamento} aoMudar={setDepartamento} largura={200} />
    </JanelaRelatorio>
  );
}

// ---------- Etiquetas (§6.3) ----------

type CampoEtiqueta = { campo: string; x: number; y: number; w: number; h: number; tamanho?: number; negrito?: boolean };
type LayoutEtiqueta = { id: number | string; nome: string; margem_esquerda: number; margem_superior: number; largura: number; altura: number; n_horizontal: number; n_vertical: number; campos: CampoEtiqueta[] };

/** Layout embutido usado quando não há layout cadastrado (A4, 3 × 8, sem margens). */
const LAYOUT_PADRAO: LayoutEtiqueta = {
  id: "padrao", nome: "Padrão A4 (3 × 8)", margem_esquerda: 0, margem_superior: 0, largura: 70, altura: 37.1, n_horizontal: 3, n_vertical: 8,
  campos: [
    { campo: "nome", x: 4, y: 5, w: 62, h: 5, tamanho: 9, negrito: true },
    { campo: "n_folha", x: 4, y: 11, w: 62, h: 4 },
    { campo: "empresa", x: 4, y: 16, w: 62, h: 4 },
    { campo: "departamento", x: 4, y: 21, w: 62, h: 4 },
    { campo: "funcao", x: 4, y: 26, w: 62, h: 4 },
  ],
};

function valorCampo(c: Cadastros, f: Func, campo: string): string {
  const e = c.empresas.find((x) => x.id === f.empresa_id);
  const m: Record<string, unknown> = {
    nome: f.nome, n_folha: f.n_folha, n_identificador: f.n_identificador, n_pis: f.n_pis, empresa: e?.nome,
    endereco_empresa: [e?.endereco, e?.bairro, e?.cidade, e?.estado].filter(Boolean).join(" - "),
    departamento: descricao(c.departamentos, f.departamento_id), funcao: descricao(c.funcoes, f.funcao_id), admissao: dataBr(f.admissao),
  };
  return String(m[campo] ?? (campo.startsWith("texto:") ? campo.slice(6) : ""));
}

/** Uma página por folha de etiquetas, começando na posição `inicio` (1-based). */
export function blocosEtiquetas(c: Cadastros, fs: Func[], l: LayoutEtiqueta, inicio: number): Bloco[] {
  const porFolha = Math.max(1, l.n_horizontal * l.n_vertical);
  const posicoes = fs.map((f, i) => ({ f, p: i + Math.max(0, inicio - 1) }));
  const folhas = new Map<number, typeof posicoes>();
  for (const x of posicoes) { const k = Math.floor(x.p / porFolha); folhas.set(k, [...(folhas.get(k) ?? []), x]); }
  return [...folhas.values()].map((itens) => ({
    altura: 297, quebra: true,
    render: () => (
      <Caixa altura={297}>
        {itens.map(({ f, p }) => {
          const i = p % porFolha;
          const x0 = l.margem_esquerda + (i % l.n_horizontal) * l.largura, y0 = l.margem_superior + Math.floor(i / l.n_horizontal) * l.altura;
          return l.campos.map((cp, k) => (
            <Cel key={`${p}-${k}`} x={x0 + cp.x} y={y0 + cp.y} w={cp.w} h={cp.h} classe={cp.negrito ? "rel-negrito" : undefined} estilo={{ fontSize: `${cp.tamanho ?? 8}pt` }}>
              {valorCampo(c, f, cp.campo)}
            </Cel>
          ));
        })}
      </Caixa>
    ),
  }));
}

function TelaEtiquetas() {
  const cad = useCadastros();
  const { abrirModal } = useJanela();
  const abrir = useAbrirRelatorio();
  const [lista, setLista] = useState<Func[]>([]);
  const [sel, setSel] = useState(0);
  const [layouts, setLayouts] = useState<LayoutEtiqueta[]>([LAYOUT_PADRAO]);
  const [layout, setLayout] = useState<string>("padrao");
  const [inicio, setInicio] = useState("1");
  useEffect(() => {
    void dbListar<Registro>("etiquetas_layouts", undefined, "nome").then((ls) => setLayouts([LAYOUT_PADRAO, ...ls.map((r) => {
      let campos: CampoEtiqueta[] = [];
      try { campos = JSON.parse(String(r.controles ?? "[]")); } catch { /* controles em formato desconhecido: etiqueta vazia */ }
      return { id: Number(r.id), nome: String(r.nome ?? ""), margem_esquerda: Number(r.margem_esquerda ?? 0), margem_superior: Number(r.margem_superior ?? 0),
        largura: Number(r.largura ?? 70), altura: Number(r.altura ?? 37), n_horizontal: Number(r.n_horizontal ?? 1), n_vertical: Number(r.n_vertical ?? 1), campos };
    })]));
  }, []);

  async function adicionar() {
    const ids = await abrirModal<number[]>(ID_ADICIONAR);
    if (!ids || !cad) return;
    setLista((l) => [...l, ...cad.funcionarios.filter((f) => ids.includes(f.id) && !l.some((x) => x.id === f.id))]);
  }
  async function imprimir() {
    if (!cad) return;
    if (!lista.length) return avisar("Adicione ao menos um funcionário.");
    const l = layouts.find((x) => String(x.id) === layout) ?? LAYOUT_PADRAO;
    const n = Math.max(1, Math.min(Number(inicio) || 1, l.n_horizontal * l.n_vertical));
    await abrir({ titulo: "ETIQUETAS", semCabecalho: true, blocos: blocosEtiquetas(cad, lista, l, n) });
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      <CabecalhoTela icone={<Tags size={30} color="#5a7394" />} titulo="Impressão de Etiquetas" />
      <div style={{ display: "flex", alignItems: "center", padding: "0 12px" }}>
        <span style={{ flex: 1 }}>Funcionários</span>
        <button className="botao" style={{ minWidth: 0, width: 24, padding: 0 }} title="Adicionar" onClick={() => void adicionar()}><Plus size={14} color="#2e9b2e" /></button>
        <button className="botao" style={{ minWidth: 0, width: 24, padding: 0, marginLeft: 4 }} title="Remover" onClick={() => setLista((l) => l.filter((_, i) => i !== sel))}><Minus size={14} color="#d32f2f" /></button>
      </div>
      <Grid estilo={{ flex: 1, margin: "4px 12px" }} linhas={lista} selecionada={sel} aoSelecionar={setSel} aoExcluir={(i) => setLista((l) => l.filter((_, k) => k !== i))}
        colunas={[
          { titulo: "Nº Folha", largura: 100, valor: (f) => f.n_folha ?? "" },
          { titulo: "Nome", largura: 200, valor: (f) => f.nome },
          { titulo: "Empresa", largura: 150, valor: (f) => (cad ? nomeEmpresa(cad, f.empresa_id) : "") },
          { titulo: "Departamento", valor: (f) => (cad ? descricao(cad.departamentos, f.departamento_id) : "") },
        ]} />
      <div className="linha-campo" style={{ padding: "4px 12px", gap: 8 }}>
        <span>Layout</span>
        <Selecao largura={180} valor={layout} aoMudar={(v) => setLayout(String(v || "padrao"))} opcoes={layouts.map((l) => [String(l.id), l.nome])} />
        <span style={{ flex: 1 }} />
        <span>Iniciar na etiqueta</span>
        <CampoNumero largura={40} valor={inicio} aoMudar={setInicio} />
      </div>
      <div className="rodape-botoes">
        <Botao padrao aoClicar={() => void imprimir()}>Imprimir</Botao>
        <BotaoFechar />
      </div>
    </div>
  );
}

function BotaoFechar() {
  const { fechar } = useJanela();
  return <Botao aoClicar={() => fechar()}>Fechar</Botao>;
}

const ID_ADICIONAR = "mnu2ETIQUETAS:adicionar";

/** "Adicionar": um funcionário, uma empresa ou um departamento → ids dos funcionários visíveis. */
function AdicionarEtiquetas() {
  const cad = useCadastros();
  const { fechar } = useJanela();
  const [modo, setModo] = useState<"func" | "empresa" | "departamento">("func");
  const [func, setFunc] = useState<number | null>(null);
  const [empresa, setEmpresa] = useState<number | "">("");
  const [departamento, setDepartamento] = useState<number | "">("");
  function ok() {
    if (!cad) return;
    const fs = modo === "func" ? selecionar(cad, { funcionario: func ?? -1 })
      : modo === "empresa" ? (empresa === "" ? [] : selecionar(cad, { empresa })) : (departamento === "" ? [] : selecionar(cad, { departamento }));
    if (!fs.length) return void avisar("Selecione um item para adicionar.");
    fechar(fs.map((f) => f.id));
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: "8px 12px", gap: 4 }}>
      <Opcao marcado={modo === "func"} aoMarcar={() => setModo("func")}>Um funcionário</Opcao>
      <div style={{ marginLeft: 16 }}><CampoFuncionario cad={cad} valor={func} aoMudar={setFunc} largura={200} /></div>
      <Opcao marcado={modo === "empresa"} aoMarcar={() => setModo("empresa")}>Uma empresa</Opcao>
      <div style={{ marginLeft: 16 }}><ComboCadastro tipo="empresa" semTodos cad={cad} valor={empresa} aoMudar={setEmpresa} largura={200} /></div>
      <Opcao marcado={modo === "departamento"} aoMarcar={() => setModo("departamento")}>Um departamento</Opcao>
      <div style={{ marginLeft: 16 }}><ComboCadastro tipo="departamento" semTodos cad={cad} valor={departamento} aoMudar={setDepartamento} largura={200} /></div>
      <div className="rodape-botoes" style={{ padding: "8px 0 0" }}>
        <Botao padrao aoClicar={ok}>OK</Botao>
        <Botao aoClicar={() => fechar()}>Fechar</Botao>
      </div>
    </div>
  );
}

const direto = (id: string, titulo: string, gerar: () => Promise<Modelo>): DefTela =>
  ({ id, titulo, icone: ICONE_REL, largura: 940, altura: 680, redimensionavel: true, componente: () => <RelatorioDireto gerar={gerar} /> });

export const telas: DefTela[] = [
  { id: "mnu3L_F", titulo: "Listagem de Funcionários", icone: ICONE_REL, largura: 470, altura: 680, componente: DialogoListagem },
  direto("mnu3P_SIT", "Funcionários por Situação", porSituacao),
  direto("mnu3P_DEPAR", "Funcionários por Departamento", porDepartamento),
  direto("mnu3P_FUNCAO", "Funcionários por Função", porFuncao),
  direto("mnu3P_CENTRO", "Funcionários por Centro de Custo", porCentroCusto),
  { id: "mnu2DIST", titulo: "Distribuição de Horários", icone: ICONE_REL, largura: 320, altura: 350, componente: DialogoDistribuicao },
  { id: "mnu2REL_N_PROVISORIOS", titulo: "Números Provisórios", icone: ICONE_REL, largura: 560, altura: 300, componente: DialogoProvisorios },
  { id: "mnu2QUADRO_HORARIOS", titulo: "Quadro de Horários", icone: ICONE_REL, largura: 400, altura: 230, componente: DialogoQuadro },
  { id: "mnu2ETIQUETAS", titulo: "Etiquetas", icone: <Tags size={14} />, largura: 670, altura: 530, redimensionavel: true, componente: TelaEtiquetas },
  { id: ID_ADICIONAR, titulo: "Adicionar", largura: 420, altura: 300, componente: AdicionarEtiquetas },
];
