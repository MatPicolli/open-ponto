// Movimentações > Cartão Ponto (spec 06 §1): batidas de um funcionário dia a dia num período.
import { Contact, Filter, ListChecks, Save, Settings2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { dbExcluir, dbListar, dbSalvar, type Registro } from "../../api";
import { Botao, Caixa, CampoHora, Linha, Selecao } from "../../componentes/Campos";
import { CabecalhoTela, Grid } from "../../componentes/Grid";
import { avisar, mostrarErro, perguntar } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { registrarLog } from "../../sessao";
import type { DefTela } from "../registro";
import {
  FILTRO_VAZIO, type FiltroFunc, type Funcionario, type LinhaBatida, carregarArquivados, carregarFeriados, configLigada,
  gravarConfig, lerBatidas, lerConfig, listarFuncionarios, nomesJustificativas, opcoes, proximoId, renomes,
} from "./dados";
import { type ColunaGrade, GradeBatidas, colunasBatida, temDezBatidas, useEdicao } from "./GradeBatidas";
import {
  bancoParaDia, diaParaBanco, diaParaBr, diaSemana, diasEntre, ehHora, mesCorrente, periodoValido, rotuloData,
} from "./regras";
import { BotaoLink, CampoDia, BarraFuncionario, CamposFiltroFunc, Popover } from "./ui";

function CartaoPonto() {
  const janela = useJanela();
  const somenteLeitura = !!janela.params.somenteLeitura;
  const [filtro, setFiltro] = useState<FiltroFunc>(FILTRO_VAZIO);
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([]);
  const [funcId, setFuncId] = useState<number | null>(null);
  const [ini, setIni] = useState("");
  const [fim, setFim] = useState("");
  const [linhas, setLinhas] = useState<LinhaBatida[]>([]);
  const [colunas, setColunas] = useState<ColunaGrade[]>([]);
  const [justificativas, setJustificativas] = useState<string[]>([]);
  const [pop, setPop] = useState<"filtros" | "opcoes" | null>(null);
  const estado = useRef({ funcId, ini, fim });
  estado.current = { funcId, ini, fim };
  const ed = useEdicao(linhas, () => carregar());

  useEffect(() => {
    if (somenteLeitura) janela.definirTitulo("Cartão Ponto - Somente Leitura");
    void (async () => {
      try {
        const [a, b, fs] = await Promise.all([lerConfig("CartaoPeriodoIni"), lerConfig("CartaoPeriodoFim"), listarFuncionarios(FILTRO_VAZIO)]);
        const [mi, mf] = mesCorrente(new Date().toISOString().slice(0, 10));
        setFuncionarios(fs);
        await carregar(fs[0]?.id ?? null, a ? bancoParaDia(a) : mi, b ? bancoParaDia(b) : mf);
      } catch (e) { await mostrarErro(e); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function carregar(id = estado.current.funcId, i = estado.current.ini, f = estado.current.fim) {
    setFuncId(id); setIni(i); setFim(f);
    estado.current = { funcId: id, ini: i, fim: f };
    if (!periodoValido(i, f)) return void (await avisar("Período inválido"));
    try {
      const [func] = id ? await dbListar<Funcionario>("funcionarios", { id }) : [];
      const [feriado, arquivado, js, nomes, dezCfg] = await Promise.all([carregarFeriados(), carregarArquivados(), nomesJustificativas(), renomes(), lerConfig("Ponto10Batidas")]);
      setJustificativas(js);
      const dias = diasEntre(i, f);
      const { registros, fonte } = func ? await lerBatidas(dias.map((dia) => ({ funcionario_id: func.id, dia }))) : { registros: [], fonte: new Map() };
      const adm = bancoParaDia(func?.admissao), dem = bancoParaDia(func?.demissao);
      setLinhas(func ? dias.map((dia, k) => {
        const fer = feriado(func, dia);
        return {
          chave: `${func.id}|${dia}`, funcionario_id: func.id, dia, rotulo: rotuloData(dia, fer), rotuloVermelho: fer || diaSemana(dia) === 0,
          arquivado: arquivado(dia), fora: (!!adm && dia < adm) || (!!dem && dia > dem), registro: registros[k], fonte,
        };
      }) : []);
      const nome = (n: string, padrao: string) => nomes.get(n) ?? padrao;
      const chk = (chave: string, titulo: string): ColunaGrade => ({ chave, titulo, largura: 53, tipo: "check" });
      setColunas([
        ...colunasBatida(configLigada(dezCfg) || temDezBatidas(registros)),
        chk("compensado", "Comp"), chk("almoco_livre", "Alm Liv"), chk("neutro", "Neutro"), chk("folga", "Folga"), chk("nbanco", "N Banco"),
        { chave: "obs", titulo: "OBS", largura: 87, tipo: "texto", tamanho: 50 },
        { chave: "ajuste", titulo: nome("Ajuste", "Ajuste"), largura: 60, tipo: "qtdSinal" },
        { chave: "abono2", titulo: nome("Abono2", "Abono 2"), largura: 60, tipo: "qtd" },
        { chave: "abono3", titulo: nome("Abono3", "Abono 3"), largura: 60, tipo: "qtd" },
        { chave: "abono4", titulo: nome("Abono4", "Abono 4"), largura: 60, tipo: "qtd" },
        chk("reserva_refeicao", "Ref."),
      ]);
      await Promise.all([gravarConfig("CartaoPeriodoIni", diaParaBanco(i)), gravarConfig("CartaoPeriodoFim", diaParaBanco(f))]);
    } catch (e) { await mostrarErro(e); }
  }

  async function trocar(id: number | null, i = ini, f = fim) {
    if (await ed.podeProsseguir()) await carregar(id, i, f);
  }

  async function aplicarFiltro(novo: FiltroFunc) {
    setFiltro(novo);
    try {
      const fs = await listarFuncionarios(novo);
      setFuncionarios(fs);
      if (!fs.some((x) => x.id === funcId)) await trocar(fs[0]?.id ?? null);
    } catch (e) { await mostrarErro(e); }
  }

  const abrirLista = (tipo: TipoLista) => {
    setPop(null);
    if (funcId) void janela.abrirModal("cartao-ponto:lista", { tipo, funcionario_id: funcId, ini, fim, somenteLeitura });
  };

  return (
    <div className="mov">
      <CabecalhoTela icone={<Contact size={30} color="#5a7394" />} titulo="Cartão Ponto" direita={<>
        <BotaoLink icone={<Filter size={18} color="#2e9b2e" />} texto="Filtros" aoClicar={() => setPop(pop === "filtros" ? null : "filtros")} />
        <BotaoLink icone={<Save size={18} color="#3a6ea5" />} texto="Salvar" desabilitado={somenteLeitura || !ed.pendente} aoClicar={() => void ed.salvar()} />
        <BotaoLink icone={<Settings2 size={18} color="#8a5aa5" />} texto="Opções" aoClicar={() => setPop(pop === "opcoes" ? null : "opcoes")} />
      </>} />
      <BarraFuncionario funcionarios={funcionarios} funcId={funcId} trocarFuncionario={(id) => void trocar(id)}
        ini={ini} fim={fim} setIni={setIni} setFim={setFim} aoAtualizar={() => void trocar(funcId)} aoCadastroFechado={() => void aplicarFiltro(filtro)} />
      <GradeBatidas linhas={linhas} colunas={colunas} tituloRotulo="Data" larguraRotulo={100} somenteLeitura={somenteLeitura}
        justificativas={justificativas} pend={ed.pend} setPend={ed.setPend} aoRecarregar={() => void carregar()} />

      <Popover titulo="Filtros" aberto={pop === "filtros"} aoFechar={() => setPop(null)} largura={330}>
        <CamposFiltroFunc filtro={filtro} aoMudar={(f) => void aplicarFiltro(f)} />
      </Popover>
      <Popover titulo="Outras Opções" aberto={pop === "opcoes"} aoFechar={() => setPop(null)} largura={230}>
        {(Object.keys(LISTAS) as TipoLista[]).map((t) => (
          <div key={t} style={{ padding: "5px 0" }}><span className="link" onClick={() => abrirLista(t)}>{LISTAS[t].titulo}</span></div>
        ))}
      </Popover>
    </div>
  );
}

// ---------- Opções: Ajustes Parciais, Observações, Registros de funções, Sobre aviso, Horas em Espera (§1.12) ----------

type Campo = { coluna: string; rotulo: string; tipo: "data" | "hora" | "texto" | "bool" | "selecao"; opcoes?: () => Promise<[number, string][]>; obrigatorio?: boolean };
type DefLista = { titulo: string; tabela: string; colunas: [string, string][]; campos: Campo[]; log?: number; aviso?: string; idManual?: boolean; horas?: [string, string] };

const justOpcoes = () => opcoes("justificativas", "nome");
const LISTAS: Record<"ajustes" | "obs" | "funcoes" | "aviso" | "espera", DefLista> = {
  ajustes: {
    titulo: "Ajustes Parciais", tabela: "abonos_parciais", log: 99, horas: ["hora_inicio", "hora_fim"],
    colunas: [["data", "Data"], ["justificativa_id", "Justificativa"], ["hora_inicio", "Início"], ["hora_fim", "Fim"]],
    campos: [
      { coluna: "data", rotulo: "Data", tipo: "data", obrigatorio: true },
      { coluna: "justificativa_id", rotulo: "Justificativa", tipo: "selecao", opcoes: justOpcoes, obrigatorio: true },
      { coluna: "hora_inicio", rotulo: "Hora Inicial", tipo: "hora", obrigatorio: true },
      { coluna: "hora_fim", rotulo: "Hora Fim", tipo: "hora", obrigatorio: true },
      { coluna: "tipo", rotulo: "Tipo", tipo: "selecao", opcoes: async () => [[1, "Positivo"], [0, "Negativo"]], obrigatorio: true },
      { coluna: "nao_alterar_ajuste", rotulo: "Não alterar horas em Ajuste", tipo: "bool" },
    ],
  },
  obs: {
    titulo: "Observações", tabela: "observacoes", idManual: true,
    aviso: "Para impressão em Cartão Ponto em modo Retrato, a quantidade máxima de caracteres visíveis é 82. Em modo Paisagem, a quantidade máxima é 132.",
    colunas: [["data", "Data"], ["obs", "Observação"]],
    campos: [{ coluna: "data", rotulo: "Data", tipo: "data", obrigatorio: true }, { coluna: "obs", rotulo: "Observação", tipo: "texto", obrigatorio: true }],
  },
  funcoes: {
    titulo: "Registros de funções", tabela: "registros_funcoes",
    colunas: [["data", "Data"], ["hora", "Hora"], ["funcao_id", "Função"], ["equipamento_id", "Equipamento"]],
    campos: [
      { coluna: "data", rotulo: "Data", tipo: "data", obrigatorio: true },
      { coluna: "hora", rotulo: "Hora Inicial", tipo: "hora", obrigatorio: true },
      { coluna: "funcao_id", rotulo: "Função", tipo: "selecao", opcoes: () => opcoes("equipamentos_funcoes"), obrigatorio: true },
      { coluna: "equipamento_id", rotulo: "Equipamento", tipo: "selecao", opcoes: () => opcoes("equipamentos") },
    ],
  },
  aviso: {
    titulo: "Sobre aviso", tabela: "sobre_aviso", horas: ["inicio", "fim"],
    colunas: [["data", "Data"], ["inicio", "Início"], ["fim", "Fim"]],
    campos: [{ coluna: "data", rotulo: "Data", tipo: "data", obrigatorio: true }, { coluna: "inicio", rotulo: "Hora Inicial", tipo: "hora", obrigatorio: true }, { coluna: "fim", rotulo: "Hora Fim", tipo: "hora", obrigatorio: true }],
  },
  espera: {
    titulo: "Horas em Espera", tabela: "horas_espera", horas: ["inicio", "fim"],
    colunas: [["data", "Data"], ["inicio", "Início"], ["fim", "Fim"]],
    campos: [{ coluna: "data", rotulo: "Data", tipo: "data", obrigatorio: true }, { coluna: "inicio", rotulo: "Hora Inicial", tipo: "hora", obrigatorio: true }, { coluna: "fim", rotulo: "Hora Fim", tipo: "hora", obrigatorio: true }],
  },
};
type TipoLista = keyof typeof LISTAS;

async function rotulosOpcoes(def: DefLista) {
  const m = new Map<string, Map<number, string>>();
  for (const c of def.campos) if (c.opcoes) m.set(c.coluna, new Map(await c.opcoes()));
  return m;
}

function ListaOpcoes() {
  const janela = useJanela();
  const { tipo, funcionario_id, ini, fim, somenteLeitura } = janela.params as { tipo: TipoLista; funcionario_id: number; ini: string; fim: string; somenteLeitura: boolean };
  const def = LISTAS[tipo];
  const [linhas, setLinhas] = useState<Registro[]>([]);
  const [rotulos, setRotulos] = useState(new Map<string, Map<number, string>>());
  const [sel, setSel] = useState(0);

  async function recarregar() {
    try {
      const rs = await dbListar(def.tabela, { funcionario_id }, "data");
      setLinhas(rs.filter((r) => { const d = bancoParaDia(r.data); return d >= ini && d <= fim; }));
      setRotulos(await rotulosOpcoes(def));
    } catch (e) { await mostrarErro(e); }
  }
  useEffect(() => { janela.definirTitulo(def.titulo); void recarregar(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function editar(registro?: Registro) {
    if (somenteLeitura) return;
    if (await janela.abrirModal("cartao-ponto:item", { tipo, funcionario_id, registro, dia: ini })) await recarregar();
  }
  async function excluir() {
    const r = linhas[sel];
    if (!r || somenteLeitura || !(await perguntar("Confirma a exclusão do registro selecionado?", true))) return;
    try {
      await dbExcluir(def.tabela, def.idManual ? { funcionario_id: r.funcionario_id, data: r.data } : { id: r.id });
      if (def.log) await registrarLog(def.log, `FUNCIONÁRIO_ID ${funcionario_id}, DATA ${diaParaBr(bancoParaDia(r.data))}`);
      await recarregar();
    } catch (e) { await mostrarErro(e); }
  }

  const txt = (r: Registro, c: string) => {
    const v = r[c];
    if (c === "data") return diaParaBr(bancoParaDia(v));
    return rotulos.get(c)?.get(Number(v)) ?? String(v ?? "");
  };
  return (
    <div className="mov">
      <CabecalhoTela titulo={def.titulo} />
      <div style={{ display: "flex", flex: 1, minHeight: 0, paddingBottom: 8 }}>
        <div className="coluna-botoes">
          <Botao desabilitado={somenteLeitura} aoClicar={() => void editar()}>Incluir</Botao>
          <Botao desabilitado={somenteLeitura || !linhas.length} aoClicar={() => void editar(linhas[sel])}>Alterar</Botao>
          <Botao desabilitado={somenteLeitura || !linhas.length} aoClicar={() => void excluir()}>Excluir</Botao>
          <Botao aoClicar={() => janela.fechar()}>Fechar</Botao>
        </div>
        <Grid linhas={linhas} selecionada={sel} aoSelecionar={setSel} aoAbrir={(i) => void editar(linhas[i])} aoExcluir={() => void excluir()}
          estilo={{ flex: 1, marginRight: 8 }} colunas={def.colunas.map(([c, t]) => ({ titulo: t, largura: c === "data" ? 90 : undefined, valor: (r: Registro) => txt(r, c) }))} />
      </div>
    </div>
  );
}

function ItemOpcoes() {
  const janela = useJanela();
  const { tipo, funcionario_id, registro, dia } = janela.params as { tipo: TipoLista; funcionario_id: number; registro?: Registro; dia: string };
  const def = LISTAS[tipo];
  const [v, setV] = useState<Record<string, unknown>>(() => registro ? { ...registro, data: bancoParaDia(registro.data) } : { data: dia, tipo: 1, nao_alterar_ajuste: 0 });
  const [rotulos, setRotulos] = useState(new Map<string, Map<number, string>>());
  useEffect(() => { void rotulosOpcoes(def).then(setRotulos).catch(mostrarErro); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (c: string, x: unknown) => setV((a) => ({ ...a, [c]: x }));

  async function ok() {
    for (const c of def.campos) {
      const x = v[c.coluna];
      if (c.obrigatorio && (x === undefined || x === null || x === "")) return void (await avisar(`O campo "${c.rotulo}" é obrigatório.`));
      if (c.tipo === "hora" && x && !ehHora(x)) return void (await avisar(`${c.rotulo}: hora inválida.`));
    }
    if (def.horas && v[def.horas[0]] === v[def.horas[1]]) return void (await avisar("A hora final deve ser diferente da inicial."));
    try {
      const r: Registro = { funcionario_id, data: diaParaBanco(String(v.data)) };
      for (const c of def.campos) if (c.coluna !== "data") r[c.coluna] = c.tipo === "bool" ? (v[c.coluna] ? 1 : 0) : v[c.coluna] === "" ? null : v[c.coluna] ?? null;
      if (def.idManual) {
        // observacoes: chave (funcionario_id, data); id não é autoincremento.
        if (registro && bancoParaDia(registro.data) !== v.data) await dbExcluir(def.tabela, { funcionario_id, data: registro.data });
        r.id = registro?.id ?? (await proximoId(def.tabela));
      } else if (registro) r.id = registro.id;
      await dbSalvar(def.tabela, r);
      if (def.log) await registrarLog(def.log, `FUNCIONÁRIO_ID ${funcionario_id}, DATA ${diaParaBr(String(v.data))}`);
      janela.fechar(true);
    } catch (e) { await mostrarErro(e); }
  }

  return (
    <div className="mov-dialogo" onKeyDown={(e) => { if (e.key === "Enter" && (e.target as HTMLElement).tagName !== "TEXTAREA") void ok(); }}>
      <div className="titulo-dlg">{def.titulo}</div>
      {def.campos.map((c) => {
        const x = v[c.coluna];
        if (c.tipo === "bool") return <Linha key={c.coluna}><Caixa marcado={!!x} aoMudar={(b) => set(c.coluna, b ? 1 : 0)}>{c.rotulo}</Caixa></Linha>;
        return (
          <Linha key={c.coluna} rotulo={c.rotulo}>
            {c.tipo === "data" && <CampoDia dia={String(x ?? "")} aoMudar={(d) => set(c.coluna, d)} />}
            {c.tipo === "hora" && <CampoHora valor={String(x ?? "")} aoMudar={(h) => set(c.coluna, h)} />}
            {c.tipo === "texto" && <textarea className="campo" rows={4} maxLength={255} style={{ width: 300 }} value={String(x ?? "")} onChange={(e) => set(c.coluna, e.target.value)} />}
            {c.tipo === "selecao" && <Selecao valor={x === null || x === undefined ? "" : Number(x)} vazio="" opcoes={[...(rotulos.get(c.coluna) ?? [])]} aoMudar={(n) => set(c.coluna, n)} />}
          </Linha>
        );
      })}
      {def.aviso && <div className="aviso" style={{ marginTop: 6 }}><b style={{ color: "#c08000" }}>! </b>{def.aviso}</div>}
      <div className="rodape-botoes direita" style={{ padding: "8px 0 0", marginTop: "auto" }}>
        <Botao padrao aoClicar={() => void ok()}>OK</Botao>
        <Botao aoClicar={() => janela.fechar()}>Cancelar</Botao>
      </div>
    </div>
  );
}

export const telas: DefTela[] = [
  { id: "cartao-ponto", titulo: "Cartão Ponto", icone: <Contact size={16} />, largura: 1180, altura: 540, redimensionavel: true, escFecha: false, componente: CartaoPonto },
  { id: "cartao-ponto:lista", titulo: "Outras Opções", icone: <ListChecks size={16} />, largura: 620, altura: 360, redimensionavel: true, componente: ListaOpcoes },
  { id: "cartao-ponto:item", titulo: "Incluir - Editar", icone: <ListChecks size={16} />, largura: 470, altura: 330, componente: ItemOpcoes },
];
