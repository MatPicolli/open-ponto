// Cadastro de Funcionários (spec 05 §5.3): lista, formulário e painéis Dados Adicionais, Assinatura Digital,
// Afastamento, Centro de custos, Perguntas Adicionais, Nº Provisório e visualização do horário.
import { CalendarDays } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { chamar, dbListar, dbLote, dbProximo, type Operacao, type Registro } from "../../api";
import { Botao, Caixa, CampoData, CampoMascara, CampoTexto, Linha, Opcao, Selecao } from "../../componentes/Campos";
import { agoraIso, hojeIso, isoParaData } from "../../componentes/formato";
import { avisar, mostrarErro, perguntar } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { registrarLog, sessao } from "../../sessao";
import type { DefTela } from "../registro";
import {
  AvisoPortaria, BotaoIcone, BotaoMais, CampoVinculo, Checklist, coluna, ComboAuto, resolverAuto, txtMascara, dataBanco, dataTela, escolherImagem, FormCadastro, gravarImagem, lerConfigs,
  lerImagem, ligada, Link, ListaCadastro, nulo, opcoes, opExcluir, opSalvar, Painel, porNome, QuadroImagem, Secao, txt, type ImagemPendente,
} from "./comum";
import { IconeFuncionarios } from "./icones";
import { cpfValido, gravarCentros, lerCentros, mudouParaRep, pisValido, planoHistorico, soDigitos, UFS } from "./regras";

const ICONE = <IconeFuncionarios />;
const foto = (id: unknown) => `fotos/${id}.jpg`;

// ---------------------------------------------------------------- lista
function Lista() {
  const janela = useJanela();
  const [deps, setDeps] = useState(new Map<number, string>());
  const [filtros, setFiltros] = useState<{ ativo: boolean; f1: Registro[]; f2: Registro[]; n1: string; n2: string }>({ ativo: false, f1: [], f2: [], n1: "", n2: "" });
  const [f1, setF1] = useState<number | "">("");
  const [f2, setF2] = useState<number | "">("");
  const [achado, setAchado] = useState<number>();
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    (async () => {
      const cfg = await lerConfigs();
      if (ligada(cfg, "FiltrosAvancados")) {
        setFiltros({ ativo: true, f1: await dbListar("filtro1", undefined, "descricao"), f2: await dbListar("filtro2", undefined, "descricao"),
          n1: cfg.get("Filtro1Plural") || "Filtro 1", n2: cfg.get("Filtro2Plural") || "Filtro 2" });
      }
    })().catch(mostrarErro);
  }, []);

  async function carregar() {
    const [fs, ds] = await Promise.all([dbListar("funcionarios", { invisivel: 0 }), dbListar("departamentos")]);
    setDeps(new Map(ds.map((d) => [Number(d.id), txt(d.descricao)])));
    return porNome(fs, "nome").filter((f) => (f1 === "" || f.filtro1_id === f1) && (f2 === "" || f.filtro2_id === f2));
  }

  async function excluir(r: Registro) {
    const ok = await perguntar("Excluir o funcionário apaga também as batidas, cálculos e lançamentos dele. Prefira tornar invisível (Manutenção › Visualizar Funcionários). Deseja excluir mesmo assim?", true);
    if (!ok) return false;
    // O backend apaga os dependentes numa transação e preserva fonte_dados (Portaria) com funcionario_id = NULL — spec 05 §5.3.2.
    await chamar("manutencao", "excluir_funcionario", { id: r.id });
    await chamar("manutencao", "imagem_excluir", { nome: foto(r.id) }).catch(() => undefined);
    await registrarLog(11, `ID ${r.id}`);
    return true;
  }

  const comboFiltro = (rot: string, itens: Registro[], v: number | "", set: (x: number | "") => void) => (
    <Linha rotulo={rot} largura={70}><Selecao largura={200} valor={v} vazio="Todos" opcoes={opcoes(itens)} aoMudar={(x) => { set(x); setVersao((n) => n + 1); }} /></Linha>
  );

  return (
    <ListaCadastro key={versao} icone={ICONE} titulo="Funcionários" form="mnu2FUNCIONARIOS:form" carregar={carregar} excluir={excluir} selecionarId={achado}
      topo={filtros.ativo && <div style={{ display: "flex", gap: 16, padding: "0 0 6px 117px" }}>{comboFiltro(filtros.n1, filtros.f1, f1, setF1)}{comboFiltro(filtros.n2, filtros.f2, f2, setF2)}</div>}
      colunas={[coluna("Nome", "nome", 200), coluna("Nº Folha", "n_folha", 100), coluna("Nº Identificador", "n_identificador", 105), coluna("Nº PIS", "n_pis", 100),
        coluna("Departamento", "departamento_id", 175, (v) => deps.get(Number(v)) ?? "")]}
      extras={() => <Botao aoClicar={() => void janela.abrirModal<number>("pesquisa-funcionario").then((id) => id !== undefined && setAchado(id))}>Pesquisar</Botao>} />
  );
}

// ---------------------------------------------------------------- formulário
type Valores = Record<string, string>;
const TEXTOS = ["n_folha", "nome", "n_pis", "n_identificador", "carteira", "obs", "endereco", "bairro", "cidade", "uf", "cep", "telefone", "celular", "email",
  "rg", "ssp", "cpf", "pai", "mae", "nacionalidade", "naturalidade", "n_provisorio", "afast_motivo", "assinatura_eletronica"];
const DATAS = ["admissao", "demissao", "expedicao", "nascimento", "provisorio_data_ini", "provisorio_data_fim", "bh_inicio", "afast_data_ini", "afast_data_fim"];
const IDS = ["empresa_id", "estrutura_id", "horario_num", "alt2_horario_num", "alt3_horario_num", "alt4_horario_num", "motivo_demissao_id", "estado_civil_id",
  "cidade_empresa_id", "afast_justificativa_id"];
const BITS = ["nao_digital", "master", "sexo_masculino"];

type Apoio = {
  cfg: Map<string, string>; empresas: Registro[]; horarios: Registro[]; funcoes: Registro[]; departamentos: Registro[]; motivos: Registro[];
  filtro1: Registro[]; filtro2: Registro[]; estruturas: Registro[]; estadosCivis: Registro[]; cidades: Registro[]; justificativas: Registro[];
  centros: Registro[]; perguntas: Registro[]; respostas: Registro[]; funcionarios: Registro[]; usuarios: Registro[];
};

async function carregarApoio(id: unknown): Promise<Apoio> {
  const l = (t: string, o?: string) => dbListar(t, undefined, o);
  const [cfg, empresas, horarios, funcoes, departamentos, motivos, filtro1, filtro2, estruturas, estadosCivis, cidades, justificativas, centros, perguntas, funcionarios, usuarios] =
    await Promise.all([lerConfigs(), l("empresas", "nome"), dbListar("horarios", { dia_semana: 1 }, "numero"), l("funcoes"), l("departamentos"), l("motivos_demissao"),
      l("filtro1"), l("filtro2"), l("estruturas"), l("estados_civis"), l("cidades"), l("justificativas", "nome"), l("centro_custos"), l("perguntas_adicionais"),
      l("funcionarios"), l("usuarios")]);
  const respostas = id === undefined ? [] : await dbListar("funcionarios_respostas", { funcionario_id: id });
  perguntas.sort((a, b) => txt(a.grupo).localeCompare(txt(b.grupo)) || Number(a.ordem) - Number(b.ordem));
  return { cfg, empresas, horarios, funcoes: porNome(funcoes, "descricao"), departamentos: porNome(departamentos, "descricao"), motivos: porNome(motivos, "descricao"),
    filtro1: porNome(filtro1, "descricao"), filtro2: porNome(filtro2, "descricao"), estruturas, estadosCivis: porNome(estadosCivis, "descricao"),
    cidades: porNome(cidades, "descricao"), justificativas, centros: porNome(centros, "descricao"), perguntas, respostas, funcionarios, usuarios };
}

function valoresIniciais(o: Registro, a: Apoio): Valores {
  const v: Valores = {};
  for (const c of TEXTOS) v[c] = txt(o[c]);
  v.cep = txtMascara(o.cep);
  v.cpf = txtMascara(o.cpf);
  for (const c of DATAS) v[c] = dataTela(o[c]);
  for (const c of IDS) v[c] = txt(o[c]);
  for (const c of BITS) v[c] = o[c] === 1 ? "1" : "";
  const desc = (rs: Registro[], id: unknown) => txt(rs.find((r) => r.id === id)?.descricao);
  v.funcao = desc(a.funcoes, o.funcao_id);
  v.departamento = desc(a.departamentos, o.departamento_id);
  v.filtro1 = desc(a.filtro1, o.filtro1_id);
  v.filtro2 = desc(a.filtro2, o.filtro2_id);
  if (!o.id && a.empresas.length === 1) v.empresa_id = txt(a.empresas[0].id);
  return v;
}

type PainelAberto = null | "adicionais" | "assinatura" | "afastamento" | "centros" | "perguntas" | "provisorio" | "horario" | "foto" | "camera";

function Formulario() {
  const janela = useJanela();
  const original = janela.params.registro as Registro | undefined;
  const [a, setA] = useState<Apoio>();
  const [v, setV] = useState<Valores>({});
  const [painel, setPainel] = useState<PainelAberto>(null);
  const [centros, setCentros] = useState<{ todos: boolean; ids: number[] }>({ todos: true, ids: [] });
  const [respostas, setRespostas] = useState(new Map<number, string>());
  const [conf, setConf] = useState(""); // confirmação da assinatura digital
  const [fotoUrl, setFotoUrl] = useState<string | null>(null);
  const [fotoNova, setFotoNova] = useState<ImagemPendente>(undefined);
  const [daCamera, setDaCamera] = useState(false);

  useEffect(() => {
    (async () => {
      const ap = await carregarApoio(original?.id);
      setA(ap);
      setV(valoresIniciais(original ?? {}, ap));
      setConf(txt(original?.assinatura_eletronica));
      const ids = lerCentros(original?.centro_custos);
      setCentros({ todos: ids.length === 0, ids });
      setRespostas(new Map(ap.respostas.map((r) => [Number(r.pergunta_id), txt(r.resposta)])));
      if (original) setFotoUrl(await lerImagem(foto(original.id)));
    })().catch(mostrarErro);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!a) return null;
  const set = (c: string) => (x: string | number | boolean) => setV((o) => ({ ...o, [c]: typeof x === "boolean" ? (x ? "1" : "") : String(x) }));
  const quatro = ligada(a.cfg, "QuatroHorariosFuncionario");
  const comFiltros = ligada(a.cfg, "FiltrosAvancados");
  const optHorarios: [string, string][] = a.horarios.map((h) => [txt(h.numero), `${h.numero} - ${txt(h.nome)}`]);
  const optIds = (rs: Registro[], t: (r: Registro) => string = (r) => txt(r.descricao)): [string, string][] => rs.map((r) => [txt(r.id), t(r)]);
  const estrutura = a.estruturas.find((e) => txt(e.id) === v.estrutura_id);
  const alt = original?.alt_usuario_id ? `${txt(a.usuarios.find((u) => u.id === original.alt_usuario_id)?.nome)} - ${isoParaData(original.alt_data)}` : "";

  function validar(): string | null {
    const datas: Record<string, string> = { admissao: "Admissão", demissao: "Demissão", expedicao: "Expedição", nascimento: "Nascimento",
      provisorio_data_ini: "Validade do Nº Provisório", provisorio_data_fim: "Validade do Nº Provisório", bh_inicio: "Início do banco de horas",
      afast_data_ini: "Período de afastamento", afast_data_fim: "Período de afastamento" };
    for (const [c, rot] of Object.entries(datas)) if (dataBanco(v[c]) === undefined) return `${rot}: data inválida.`;
    if (!v.nome.trim()) return 'O campo "Nome" é obrigatório.';
    if (!v.n_pis.trim()) return 'O campo "Nº PIS/PASEP" é obrigatório.';
    if (!pisValido(v.n_pis)) return "Nº PIS/PASEP inválido.";
    const outros = a!.funcionarios.filter((f) => f.id !== original?.id);
    if (outros.some((f) => !f.demissao && soDigitos(f.n_pis) === soDigitos(v.n_pis))) return "Já existe um funcionário com este PIS.";
    if (v.n_identificador.trim() && outros.some((f) => txt(f.n_identificador).trim() === v.n_identificador.trim())) return "Já existe um funcionário com este Nº Identificador.";
    if (!v.empresa_id) return 'O campo "Empresa" é obrigatório.';
    if (!v.horario_num) return 'O campo "Horário" é obrigatório.';
    if (!v.funcao.trim()) return 'O campo "Função" é obrigatório.';
    if (!v.departamento.trim()) return 'O campo "Departamento" é obrigatório.';
    if (!dataBanco(v.admissao)) return 'O campo "Admissão" é obrigatório.';
    const dem = dataBanco(v.demissao);
    if (dem && dem < dataBanco(v.admissao)!) return "A demissão não pode ser anterior à admissão.";
    if (v.cpf.trim() && !cpfValido(v.cpf)) return "CPF inválido.";
    if (v.uf.trim() && !UFS.includes(v.uf.trim())) return "Estado (UF) inválido.";
    const ai = dataBanco(v.afast_data_ini), af = dataBanco(v.afast_data_fim);
    if ((ai || af) && !(ai && af)) return "Afastamento: informe o período completo.";
    if (ai && af && af < ai) return "Afastamento: a data final deve ser igual ou posterior à inicial.";
    if (ai && !v.afast_justificativa_id) return "Afastamento: informe a justificativa.";
    if (v.assinatura_eletronica !== conf) return "Assinatura Digital: a confirmação não confere.";
    return null;
  }

  async function concluir() {
    const erro = validar();
    if (erro) return void (await avisar(erro));
    const ap = a!;
    const folha = v.n_folha.trim();
    if (folha && ap.funcionarios.some((f) => f.id !== original?.id && txt(f.n_folha).trim() === folha && txt(f.empresa_id) === v.empresa_id)
      && !(await perguntar("Já existe um funcionário com este Nº Folha nesta empresa. Deseja continuar?"))) return;
    if (v.nome.trim().length > 52) await avisar("O relógio aceita nomes de até 52 caracteres; o nome será cortado no envio.");

    const r: Registro = {};
    for (const c of TEXTOS) r[c] = nulo(v[c]);
    for (const c of DATAS) r[c] = dataBanco(v[c]) ?? null;
    for (const c of IDS) r[c] = v[c] ? Number(v[c]) : null;
    for (const c of BITS) r[c] = v[c] ? 1 : 0;
    if (!quatro) for (const c of ["alt2_horario_num", "alt3_horario_num", "alt4_horario_num"]) delete r[c];
    if (!r.demissao) r.motivo_demissao_id = null;
    if (ap.centros.length) r.centro_custos = gravarCentros(centros.todos, centros.ids);
    // Autocadastro (§4.7) entra no mesmo lote: um lote com erro não deixa função/departamento criados (índice único em descricao).
    const autoOps: Operacao[] = [];
    const criados: [log: number, id: number][] = [];
    const auto = async (tabela: string, texto: string, lista: Registro[], log: number) => {
      const [aid, op] = await resolverAuto(tabela, texto, lista);
      if (op) { autoOps.push(op); criados.push([log, aid!]); }
      return aid;
    };
    r.funcao_id = await auto("funcoes", v.funcao, ap.funcoes, 15);
    r.departamento_id = await auto("departamentos", v.departamento, ap.departamentos, 18);
    if (comFiltros) {
      r.filtro1_id = await auto("filtro1", v.filtro1, ap.filtro1, 21);
      r.filtro2_id = await auto("filtro2", v.filtro2, ap.filtro2, 24);
    }
    let desativou = false;
    if (r.demissao && !original?.demissao && original?.invisivel !== 1 && (await perguntar("Deseja tornar este funcionário invisível?"))) {
      r.invisivel = 1;
      r.web_bloqueado = 1;
      desativou = true;
    }
    if (mudouParaRep(original, r)) r.data_alteracao_portaria = agoraIso();
    r.alt_usuario_id = sessao.usuarioId;
    r.alt_data = hojeIso();
    const id = original ? original.id : await dbProximo("funcionarios", "id");
    r.id = id;
    const ops: Operacao[] = [opSalvar("funcionarios", r), ...autoOps];

    // Histórico de horários: inclusão abre; troca fecha a linha aberta e abre outra (hoje).
    const abertas = original ? await dbListar("horarios_historicos", { funcionario_id: id, data_fim: null }) : [];
    const plano = planoHistorico(!original, original?.horario_num, r.horario_num, abertas);
    for (const h of plano.fechar) ops.push(opSalvar("horarios_historicos", { id: h, data_fim: hojeIso() }));
    if (plano.abrir) ops.push(opSalvar("horarios_historicos", { funcionario_id: id, horario_numero: r.horario_num, data_inicio: hojeIso(), data_fim: null }));

    // Perguntas adicionais: uma linha por pergunta respondida.
    for (const p of ap.perguntas) {
      const pid = Number(p.id), resp = (respostas.get(pid) ?? "").trim();
      const atual = ap.respostas.find((x) => Number(x.pergunta_id) === pid);
      if (atual && !resp) ops.push(opExcluir("funcionarios_respostas", { id: atual.id }));
      else if (atual && resp !== txt(atual.resposta)) ops.push(opSalvar("funcionarios_respostas", { id: atual.id, resposta: resp }));
      else if (!atual && resp) ops.push(opSalvar("funcionarios_respostas", { funcionario_id: id, pergunta_id: pid, resposta: resp }));
    }

    ops.push(...(await opsAfastamento(id, original, r)));
    const [salvo] = (await dbLote(ops)) as Registro[];
    for (const [log, cid] of criados) await registrarLog(log, `ID ${cid}`);
    await gravarImagem(foto(id), fotoNova);
    if (desativou) await registrarLog(92, `ID ${id}`);
    await registrarLog(original ? 10 : 9, `ID ${id}`);
    return salvo;
  }

  const L = 100; // largura dos rótulos
  const data = (c: string) => <CampoData valor={v[c]} aoMudar={set(c)} />;
  const texto = (c: string, largura: number, tamanho?: number, maiusculas?: boolean) => <CampoTexto largura={largura} tamanho={tamanho} maiusculas={maiusculas} valor={v[c]} aoMudar={set(c)} />;
  const combo = (c: string, opts: [string, string][], largura = 280, desabilitado = false) => <Selecao largura={largura} valor={v[c]} vazio="" opcoes={opts} aoMudar={set(c)} desabilitado={desabilitado} />;
  const auto = (c: string, rs: Registro[]) => <ComboAuto id={`auto-${c}-${original?.id ?? "novo"}`} valor={v[c]} aoMudar={set(c)} itens={rs.map((r) => txt(r.descricao))} />;
  const fechar = () => setPainel(null);

  return (
    <>
      <FormCadastro icone={ICONE} titulo="Funcionários" concluir={concluir}>
        <div style={{ display: "flex", gap: 14 }}>
          <div style={{ flex: 1 }}>
            <Secao>Dados de Identificação</Secao>
            <Linha rotulo="Nº Folha" largura={L}><CampoTexto largura={170} tamanho={22} valor={v.n_folha} aoMudar={set("n_folha")} autoFocus /></Linha>
            <Linha rotulo="Nome" portaria largura={L}>{texto("nome", 290, 100)}</Linha>
            <Secao estilo={{ marginTop: 10 }}>Dados Genéricos</Secao>
            <Linha rotulo="Nº PIS/PASEP" portaria largura={L}><CampoTexto largura={155} tamanho={11} valor={v.n_pis} aoMudar={(x) => set("n_pis")(soDigitos(x))} /></Linha>
            <Linha rotulo="Nº Identificador" largura={L}><CampoTexto largura={155} tamanho={20} valor={v.n_identificador} aoMudar={(x) => set("n_identificador")(soDigitos(x))} /></Linha>
            <Linha rotulo="C.T.P.S." largura={L}>{texto("carteira", 130, 50)}</Linha>
            <Linha rotulo="Empresa" portaria largura={L}>{combo("empresa_id", optIds(a.empresas, (e) => txt(e.nome)), 265)}</Linha>
            <Linha rotulo="Estrutura" largura={L}>
              <CampoVinculo texto={txt(estrutura?.descricao)} largura={218}
                aoProcurar={() => void janela.abrirModal<number>("selecionar-estrutura").then((id) => id !== undefined && set("estrutura_id")(id))}
                aoLimpar={() => set("estrutura_id")("")} />
            </Linha>
            <Linha rotulo="Horário" largura={L}>
              {combo("horario_num", optHorarios, 240)}
              <BotaoIcone titulo="Visualizar horário" desabilitado={!v.horario_num} aoClicar={() => setPainel("horario")}><CalendarDays size={16} color="#1f6fc5" /></BotaoIcone>
            </Linha>
            {quatro && (["alt2", "alt3", "alt4"] as const).map((h, i) => (
              <Linha key={h} rotulo={`Horário ${i + 2}`} largura={L}>{combo(`${h}_horario_num`, optHorarios, 240)}</Linha>
            ))}
            <Linha rotulo="Função" largura={L}>{auto("funcao", a.funcoes)}</Linha>
            <Linha rotulo="Departamento" largura={L}>{auto("departamento", a.departamentos)}</Linha>
            <Linha rotulo="Admissão" largura={L}>{data("admissao")}</Linha>
            <Linha rotulo="Demissão" largura={L}><CampoData valor={v.demissao} aoMudar={(x) => setV((o) => ({ ...o, demissao: x, motivo_demissao_id: x.replace(/\D/g, "") ? o.motivo_demissao_id : "" }))} /></Linha>
            <Linha rotulo="Motivo de Demissão" largura={L}>{combo("motivo_demissao_id", optIds(a.motivos), 265, !dataBanco(v.demissao))}</Linha>
            {comFiltros && <Linha rotulo={a.cfg.get("Filtro1Singular") || "Filtro 1"} largura={L}>{auto("filtro1", a.filtro1)}</Linha>}
            {comFiltros && <Linha rotulo={a.cfg.get("Filtro2Singular") || "Filtro 2"} largura={L}>{auto("filtro2", a.filtro2)}</Linha>}
          </div>
          <div style={{ width: 262 }}>
            <Secao estilo={{ marginLeft: 36 }}>Fotografia</Secao>
            <div style={{ marginLeft: 36 }}><QuadroImagem url={fotoNova === undefined ? fotoUrl : fotoNova} lado={480} aoMudar={setFotoNova} aoAlterar={() => setPainel("foto")} /></div>
            <div style={{ marginTop: 12 }}>Observações</div>
            <textarea className="campo" style={{ width: 250, height: 50 }} maxLength={255} value={v.obs} onChange={(e) => set("obs")(e.target.value)} />
            <div style={{ margin: "6px 0" }}><Caixa marcado={!!v.nao_digital} aoMudar={set("nao_digital")}>Não verificar a digital</Caixa></div>
            <div><Caixa marcado={!!v.master} aoMudar={set("master")}>Master</Caixa></div>
            <div style={{ marginTop: 14 }}>Outras opções</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4, padding: "4px 8px" }}>
              <Link aoClicar={() => setPainel("adicionais")}>Dados adicionais</Link>
              {a.centros.length > 0 ? <Link aoClicar={() => setPainel("centros")}>Centro de custo</Link> : <span />}
              <Link aoClicar={() => setPainel("afastamento")}>Afastamento</Link>
            </div>
            <div style={{ marginTop: 12 }}>Última alteração</div>
            <div style={{ fontWeight: "bold", padding: "2px 8px 8px", minHeight: 18 }}>{alt}</div>
            <AvisoPortaria largura={255} />
          </div>
        </div>
      </FormCadastro>

      {painel === "adicionais" && (
        <Painel titulo="Dados Adicionais" largura={685} aoFechar={fechar}
          botoes={a.perguntas.length > 0 && <Botao largura={135} aoClicar={() => setPainel("perguntas")}>Perguntas Adicionais</Botao>}>
          <div style={{ display: "flex", gap: 16 }}>
            <div style={{ width: 365 }}>
              <Linha rotulo="Endereço" largura={85}>{texto("endereco", 270, 100)}</Linha>
              <Linha rotulo="Bairro" largura={85}>{texto("bairro", 175, 30)}</Linha>
              <Linha rotulo="Cidade" largura={85}>{texto("cidade", 175, 50)}</Linha>
              <Linha rotulo="Estado" largura={85}>{texto("uf", 40, 2, true)}</Linha>
              <Linha rotulo="CEP" largura={85}><CampoMascara mascara="99999-999" largura={90} valor={v.cep} aoMudar={set("cep")} /></Linha>
              <Linha rotulo="Telefone" largura={85}>{texto("telefone", 140, 20)}</Linha>
              <Linha rotulo="Celular" largura={85}>{texto("celular", 140, 20)}</Linha>
              <Linha rotulo="Email" largura={85}>{texto("email", 270, 255)}</Linha>
              <Linha rotulo="RG" largura={85}>{texto("rg", 140, 14)}</Linha>
              <Linha rotulo="Expedição" largura={85}>{data("expedicao")}<span style={{ marginLeft: 50 }}>SSP</span>{texto("ssp", 38, 2, true)}</Linha>
              <Linha rotulo="CPF" largura={85}><CampoMascara mascara="999.999.999-99" largura={140} valor={v.cpf} aoMudar={set("cpf")} /></Linha>
              <Linha rotulo="Pai" largura={85}>{texto("pai", 270, 100)}</Linha>
              <Linha rotulo="Mãe" largura={85}>{texto("mae", 270, 100)}</Linha>
              <div style={{ display: "flex", gap: 16, padding: "18px 0 0 90px" }}>
                <Link aoClicar={() => setPainel("assinatura")}>Assinatura Digital</Link>
              </div>
            </div>
            <div style={{ flex: 1 }}>
              <Linha rotulo="Nascimento" largura={95}>{data("nascimento")}</Linha>
              <Linha rotulo="Sexo" largura={95}>
                <Opcao nome="sexo" marcado={!!v.sexo_masculino} aoMarcar={() => set("sexo_masculino")(true)}>Masculino</Opcao>
                <Opcao nome="sexo" marcado={!v.sexo_masculino} aoMarcar={() => set("sexo_masculino")(false)}>Feminino</Opcao>
              </Linha>
              <Linha rotulo="Estado Civil" largura={95}>{combo("estado_civil_id", optIds(a.estadosCivis), 150)}</Linha>
              <Linha rotulo="Nacionalidade" largura={95}>{texto("nacionalidade", 150, 50)}</Linha>
              <Linha rotulo="Naturalidade" largura={95}>{texto("naturalidade", 150, 50)}</Linha>
              <Linha rotulo="Nº Provisório" largura={95}>{texto("n_provisorio", 120, 20)}<BotaoMais aoClicar={() => setPainel("provisorio")} /></Linha>
              <Linha rotulo="Cidade Empresa" largura={95}>{combo("cidade_empresa_id", optIds(a.cidades), 150)}</Linha>
              <div style={{ marginTop: 120 }}><Linha rotulo="Início do banco de horas" largura={160}>{data("bh_inicio")}</Linha></div>
            </div>
          </div>
        </Painel>
      )}

      {painel === "assinatura" && (
        <Painel titulo="Assinatura Digital" largura={320} altura={140}
          aoFechar={() => (v.assinatura_eletronica === conf ? setPainel("adicionais") : void avisar("A confirmação não confere com a assinatura digital."))}>
          <Linha rotulo="Assinatura Digital" largura={130}><input type="password" className="campo" style={{ width: 150 }} maxLength={50} value={v.assinatura_eletronica} onChange={(e) => set("assinatura_eletronica")(e.target.value)} /></Linha>
          <Linha rotulo="Confirmação" largura={130}><input type="password" className="campo" style={{ width: 150 }} maxLength={50} value={conf} onChange={(e) => setConf(e.target.value)} /></Linha>
        </Painel>
      )}

      {painel === "provisorio" && (
        <Painel titulo="Validade do Nº Provisório" largura={350} altura={110} aoFechar={() => setPainel("adicionais")}>
          <Linha rotulo="Período" largura={60}>{data("provisorio_data_ini")}<span>até</span>{data("provisorio_data_fim")}</Linha>
        </Painel>
      )}

      {painel === "perguntas" && (
        <Painel titulo="Perguntas Adicionais" largura={520} altura={420} aoFechar={() => setPainel("adicionais")}>
          {a.perguntas.map((p, i) => (
            <div key={txt(p.id)}>
              {(i === 0 || p.grupo !== a.perguntas[i - 1].grupo) && <div style={{ fontWeight: "bold", margin: "8px 0 4px" }}>{txt(p.grupo)}</div>}
              <Linha rotulo={txt(p.descricao)} largura={200}>
                <CampoTexto largura={260} tamanho={Number(p.tamanho) || 255} valor={respostas.get(Number(p.id)) ?? ""}
                  aoMudar={(x) => setRespostas((m) => new Map(m).set(Number(p.id), x))} />
              </Linha>
            </div>
          ))}
        </Painel>
      )}

      {painel === "afastamento" && (
        <Painel titulo="Afastamento" largura={350} altura={270} aoFechar={fechar}
          botoes={<span style={{ marginRight: "auto", alignSelf: "center" }}><Link aoClicar={() => janela.abrir("mnu2REL_AFAST", { funcionario_id: original?.id })}>Relatório de Afastamentos</Link></span>}>
          <Linha rotulo="Período" largura={80}>{data("afast_data_ini")}<span>até</span>{data("afast_data_fim")}</Linha>
          <Linha rotulo="Justificativa" largura={80}>{combo("afast_justificativa_id", optIds(a.justificativas, (j) => txt(j.nome)), 110)}</Linha>
          <div style={{ marginTop: 6 }}>Motivo</div>
          <textarea className="campo" style={{ width: "100%", height: 80 }} maxLength={100} value={v.afast_motivo} onChange={(e) => set("afast_motivo")(e.target.value)} />
        </Painel>
      )}

      {painel === "centros" && (
        <Painel titulo="Centro de custos" largura={310} altura={325} aoFechar={fechar}>
          <div style={{ marginBottom: 6 }}>Centros de Custo que este funcionário participa:</div>
          <div style={{ display: "flex", gap: 16, marginBottom: 6 }}>
            <Opcao nome="cc" marcado={centros.todos} aoMarcar={() => setCentros({ ...centros, todos: true })}>Todos</Opcao>
            <Opcao nome="cc" marcado={!centros.todos} aoMarcar={() => setCentros({ ...centros, todos: false })}>Lista Específica</Opcao>
          </div>
          <Checklist itens={opcoes(a.centros)} marcados={centros.ids} desabilitado={centros.todos} largura={250} altura={190} aoMudar={(ids) => setCentros({ ...centros, ids })} />
        </Painel>
      )}

      {painel === "horario" && <VerHorario numero={Number(v.horario_num)} aoFechar={fechar} />}

      {painel === "foto" && (
        <Painel titulo="Alterar Foto" largura={260} altura={150} aoFechar={fechar}
          botoes={<Botao padrao aoClicar={() => (daCamera ? setPainel("camera") : (fechar(), void escolherImagem(480).then((u) => u && setFotoNova(u))))}>OK</Botao>}>
          <div style={{ marginBottom: 6 }}>Selecione como deseja capturar a foto</div>
          <div><Opcao nome="origem-foto" marcado={!daCamera} aoMarcar={() => setDaCamera(false)}>Abrir arquivo de imagem</Opcao></div>
          <div><Opcao nome="origem-foto" marcado={daCamera} aoMarcar={() => setDaCamera(true)}>Capturar de uma câmera</Opcao></div>
        </Painel>
      )}
      {painel === "camera" && <Camera lado={480} aoFechar={fechar} aoCapturar={(u) => { setFotoNova(u); fechar(); }} />}
    </>
  );
}

/** Afastamento corrente: também mantém uma linha em `justificativas_lancadas` (spec 05 §5.3.5). */
async function opsAfastamento(id: unknown, o: Registro | undefined, r: Registro): Promise<Operacao[]> {
  const chave = (x: Registro | undefined) => (x?.afast_data_ini && x.afast_data_fim && x.afast_justificativa_id
    ? { funcionario_id: id, data_inicio: x.afast_data_ini, data_fim: x.afast_data_fim, justificativa_id: x.afast_justificativa_id } : null);
  const antes = chave(o), depois = chave(r);
  if (JSON.stringify(antes) === JSON.stringify(depois) && (o?.afast_motivo ?? null) === r.afast_motivo) return [];
  const ops = antes ? [opExcluir("justificativas_lancadas", antes)] : [];
  if (depois) ops.push(opSalvar("justificativas_lancadas", { ...depois, id: await dbProximo("justificativas_lancadas", "id"), obs: txt(r.afast_motivo).slice(0, 50) || null, alt_data: hojeIso() }));
  return ops;
}

/** "Tirar foto...": vídeo ao vivo da câmera; Concluir usa o quadro atual, Pausa congela/descongela (spec 05 §5.3.2). */
function Camera(p: { lado: number; aoCapturar: (url: string) => void; aoFechar: () => void }) {
  const video = useRef<HTMLVideoElement | null>(null);
  const [pausado, setPausado] = useState(false);
  const [erro, setErro] = useState("");
  useEffect(() => {
    let fluxo: MediaStream | undefined, vivo = true;
    if (!navigator.mediaDevices?.getUserMedia) return void setErro("Nenhuma câmera disponível.");
    navigator.mediaDevices.getUserMedia({ video: true }).then((s) => {
      fluxo = s;
      if (!vivo) s.getTracks().forEach((t) => t.stop());
      else if (video.current) video.current.srcObject = s;
    }, (e) => setErro(`Não foi possível acessar a câmera: ${e instanceof Error ? e.message : e}`));
    return () => { vivo = false; fluxo?.getTracks().forEach((t) => t.stop()); };
  }, []);
  function capturar() {
    const v = video.current;
    if (!v?.videoWidth) return;
    const k = Math.min(1, p.lado / Math.max(v.videoWidth, v.videoHeight));
    const c = Object.assign(document.createElement("canvas"), { width: Math.round(v.videoWidth * k), height: Math.round(v.videoHeight * k) });
    c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
    p.aoCapturar(c.toDataURL("image/jpeg", 0.9));
  }
  function pausa() {
    if (pausado) void video.current?.play();
    else video.current?.pause();
    setPausado(!pausado);
  }
  return (
    <Painel titulo="Tirar foto..." largura={360} altura={330} aoFechar={p.aoFechar}
      botoes={<><Botao padrao desabilitado={!!erro} aoClicar={capturar}>Concluir</Botao><Botao desabilitado={!!erro} aoClicar={pausa}>{pausado ? "Continuar" : "Pausa"}</Botao></>}>
      {erro ? <div>{erro}</div> : <video ref={video} autoPlay muted playsInline style={{ width: 320, height: 240, background: "#000" }} />}
    </Painel>
  );
}

const DIAS = ["segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado", "domingo"];
function VerHorario(p: { numero: number; aoFechar: () => void }) {
  const [dias, setDias] = useState<Registro[]>([]);
  useEffect(() => { dbListar("horarios", { numero: p.numero }, "dia_semana").then(setDias, mostrarErro); }, [p.numero]);
  const cols = ["entrada1", "saida1", "entrada2", "saida2", "entrada3", "saida3"];
  return (
    <Painel titulo={`Horário ${p.numero} - ${txt(dias[0]?.nome)}`} largura={520} altura={250} aoFechar={p.aoFechar}>
      <div className="grid"><table>
        <thead><tr><th>Dia</th>{["Ent. 1", "Saí. 1", "Ent. 2", "Saí. 2", "Ent. 3", "Saí. 3"].map((t) => <th key={t}>{t}</th>)}</tr></thead>
        <tbody>
          {dias.map((d) => (
            <tr key={txt(d.dia_semana)}>
              <td>{DIAS[Number(d.dia_semana) - 1]}</td>
              {cols.map((c) => <td key={c} style={{ color: "#1a8a1a" }}>{d.folga === 1 ? "Folga" : d.extra === 1 ? "Extra" : txt(d[c])}</td>)}
            </tr>
          ))}
        </tbody>
      </table></div>
    </Painel>
  );
}

export const telas: DefTela[] = [
  { id: "mnu2FUNCIONARIOS", titulo: "Funcionários", largura: 828, altura: 480, icone: ICONE, redimensionavel: true, componente: Lista },
  { id: "mnu2FUNCIONARIOS:form", titulo: "Funcionários", largura: 730, altura: 600, icone: ICONE, componente: Formulario },
];
