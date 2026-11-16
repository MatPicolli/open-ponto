// Cálculos > Exportar (spec 07 §5): colunas → códigos de evento (selecao_arquivo, por lista), layout e arquivo.
// Abrir com: janela.abrir("exportar-calculos", { funcionario_ids, inicio: "AAAA-MM-DD", fim: "AAAA-MM-DD" });
// sem eles, usa o período gravado pela tela Cálculos (configs CalculosPeriodoIni/Fim) e todos os funcionários.
import { documentDir } from "@tauri-apps/api/path";
import { FileOutput } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { chamar, dbListar, dbLote, dbSalvar, type Registro, type ResultadoCalculo } from "../../api";
import { Botao, Caixa, CampoTexto, Selecao } from "../../componentes/Campos";
import { CabecalhoTela, Grid } from "../../componentes/Grid";
import { avisar, informar, mostrarErro, useOcupado } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import type { DefTela } from "../registro";
import { layoutsDistintos, paraIso, pastaDe } from "./regras";

const PADRAO = "\u0000padrao"; // valor do combo para lista NULL
const NOVA = "\u0000nova";
const ehBatida = (c: string) => /^(Ent\.|Saí\.|Sai\.)/.test(c);
const br = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

type Sel = { id: number; coluna: string; evento: string };

function ExportarCalculos() {
  const janela = useJanela();
  const { ocupado, executar } = useOcupado();
  const [periodo, setPeriodo] = useState<{ ids?: number[]; inicio: string; fim: string } | null>(null);
  const [catalogo, setCatalogo] = useState<string[]>([]); // nomes internos das colunas de cálculo (e batidas)
  const [renomes, setRenomes] = useState(new Map<string, string>());
  const [listas, setListas] = useState<string[]>([]);
  const [lista, setLista] = useState<string>(PADRAO);
  const [novaLista, setNovaLista] = useState<string | null>(null);
  const [sel, setSel] = useState<Sel[]>([]);
  const [iDisp, setIDisp] = useState(0);
  const [iSel, setISel] = useState(0);
  const [layouts, setLayouts] = useState<{ nome: string; tipo: number }[]>([]);
  const [layout, setLayout] = useState<string>("");
  const [ua, setUa] = useState<Registro>({});
  const [incluirEventos, setIncluirEventos] = useState(false);
  const [decimais, setDecimais] = useState(false);
  const [caminho, setCaminho] = useState("");

  const listaDb = lista === PADRAO ? null : lista;
  const carregarSel = async (l: string | null = listaDb) => {
    const todas = await dbListar("selecao_arquivo", undefined, "id");
    // A lista atual fica no combo mesmo sem linhas (lista nova ainda vazia, ou após ⇇).
    setListas([...new Set([...todas.map((r) => r.lista), l].filter((x): x is string => typeof x === "string" && x !== ""))].sort());
    setSel(todas.filter((r) => (r.lista ?? null) === l).map((r) => ({ id: Number(r.id), coluna: String(r.coluna ?? ""), evento: String(r.evento ?? "") })));
  };

  useEffect(() => {
    void (async () => {
      const p = janela.params;
      const [uas, cfgs, lays, nomes, funcs] = await Promise.all([
        dbListar("ultimo_acesso", undefined, "id"), dbListar("configs"), dbListar("layouts"), dbListar("nomes_colunas", { tela: 0 }), dbListar("funcionarios", { invisivel: 0 }),
      ]);
      const u = uas[0] ?? {};
      const cfg = new Map(cfgs.map((r) => [String(r.nome), r.valor == null ? "" : String(r.valor)]));
      // Sem parâmetros: o período que a tela Cálculos gravou por último.
      const inicio = paraIso(p.inicio ?? cfg.get("CalculosPeriodoIni") ?? u.calculos_data_ini);
      const fim = paraIso(p.fim ?? cfg.get("CalculosPeriodoFim") ?? u.calculos_data_fim);
      const ids = Array.isArray(p.funcionario_ids) ? (p.funcionario_ids as number[]) : undefined;
      setPeriodo({ ids, inicio, fim });
      setUa(u);
      setIncluirEventos(!!Number(u.incluir_eventos ?? 0));
      setDecimais(!!Number(u.calculos_decimais ?? 0));
      const ls = layoutsDistintos(lays);
      setLayouts(ls);
      setLayout(ls.some((l) => l.nome === cfg.get("ArqExportLayout")) ? cfg.get("ArqExportLayout")! : "");
      setRenomes(new Map(nomes.filter((r) => r.novo_nome).map((r) => [String(r.nome_coluna), String(r.novo_nome)])));
      let pasta = pastaDe(cfg.get("ArqExportNome") ?? "");
      if (!pasta) pasta = await documentDir().catch(() => "");
      setCaminho(`${pasta.replace(/[\\/]+$/, "")}${pasta ? "\\" : ""}exportacao_${inicio.slice(0, 7)}.txt`);
      await carregarSel(null);
      // Catálogo de colunas = as do cálculo de um funcionário no período, sem as ocultas na tela Cálculos.
      const fid = ids?.[0] ?? Number(funcs[0]?.id);
      if (fid && inicio && fim) {
        const r = await chamar<ResultadoCalculo>("calculo", "calcular", { funcionario_id: fid, inicio, fim });
        const ocultas = (cfg.get("CalculosColunasOcultas") ?? "").split(";").filter(Boolean);
        setCatalogo([...new Set(r.colunas.slice(1).filter((c) => !c.invisivel && !ocultas.includes(c.nome)).map((c) => c.nome))]);
      }
    })().catch(mostrarErro);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const tipo = layouts.find((l) => l.nome === layout)?.tipo;
  const disponiveis = useMemo(
    () => catalogo.filter((c) => (tipo === 3 || !ehBatida(c)) && !sel.some((s) => s.coluna === c)),
    [catalogo, sel, tipo],
  );
  const nomeCol = (c: string) => renomes.get(c) ?? c;
  const tentar = (f: () => Promise<void>) => f().catch(mostrarErro);

  const incluir = (cols: string[]) => tentar(async () => {
    if (!cols.length) return;
    await dbLote(cols.map((coluna) => ({ op: "salvar" as const, tabela: "selecao_arquivo", registro: { coluna, evento: "", lista: listaDb } })));
    await carregarSel();
  });
  const remover = (ss: Sel[]) => tentar(async () => {
    if (!ss.length) return;
    await dbLote(ss.map((s) => ({ op: "excluir" as const, tabela: "selecao_arquivo", chave: { id: s.id } })));
    await carregarSel();
    setISel(0);
  });
  // Grava a cada digitação (o original gravava ao sair da caixa; aqui não se perde ao trocar de linha).
  function mudarEvento(v: string) {
    const s = sel[iSel];
    if (!s) return;
    setSel(sel.map((x) => (x === s ? { ...x, evento: v } : x)));
    void dbSalvar("selecao_arquivo", { id: s.id, evento: v.trim() }).catch(mostrarErro);
  }

  function trocarLista(v: string) {
    if (v === NOVA) return setNovaLista("");
    setLista(v);
    setISel(0);
    void carregarSel(v === PADRAO ? null : v).catch(mostrarErro);
  }
  function criarLista() {
    const n = (novaLista ?? "").trim().slice(0, 15);
    if (!n) return void avisar("Digite um nome para a nova lista");
    setNovaLista(null);
    if (!listas.includes(n)) setListas([...listas, n].sort());
    trocarLista(n); // a lista só passa a existir no banco quando receber a primeira coluna
  }

  const gerar = () => executar(async () => {
    if (!periodo) return;
    if (!periodo.inicio || !periodo.fim) return void (await avisar("Período inválido"));
    if (!layout) return void (await avisar("Selecione um layout"));
    if (!caminho.trim()) return void (await avisar("Informe o nome do arquivo"));
    const r = await chamar<{ arquivo: string; linhas: number; funcionarios: number; avisos: string[] }>("exportacao", "exportar_calculos", {
      layout_id: layout, inicio: periodo.inicio, fim: periodo.fim, funcionario_ids: periodo.ids, caminho: caminho.trim(),
      colunas: sel.map((s) => ({ coluna: s.coluna, evento: s.evento.trim() })), incluir_eventos: incluirEventos, decimais,
    });
    await dbLote([
      { op: "salvar", tabela: "configs", registro: { nome: "ArqExportLayout", valor: layout } },
      { op: "salvar", tabela: "configs", registro: { nome: "ArqExportNome", valor: caminho.trim() } },
      { op: "salvar", tabela: "ultimo_acesso", registro: { ...(ua.id != null ? { id: ua.id } : {}), incluir_eventos: incluirEventos ? 1 : 0, calculos_decimais: decimais ? 1 : 0 } },
    ]);
    await informar([`Arquivo gerado com êxito.`, r.arquivo, `${r.linhas} linha(s), ${r.funcionarios} funcionário(s).`, ...r.avisos].join("\n"));
  });

  const s = sel[iSel];
  return (
    <>
      <CabecalhoTela icone={<FileOutput size={28} color="#2a8a8a" />} titulo="Exportação"
        sub={periodo?.inicio ? `${br(periodo.inicio)} a ${br(periodo.fim)}${periodo.ids ? ` — ${periodo.ids.length} funcionário(s)` : ""}` : undefined} />
      <div style={{ flex: 1, padding: "0 12px", display: "flex", flexDirection: "column", gap: 6, minHeight: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span>Lista de campos</span>
          {novaLista === null ? (
            <Selecao largura={200} valor={lista} aoMudar={(v) => trocarLista(String(v))}
              opcoes={[[PADRAO, "(Lista padrão)"], ...listas.map((l): [string, string] => [l, l]), [NOVA, "Nova lista"]]} />
          ) : (
            <>
              <CampoTexto largura={150} tamanho={15} valor={novaLista} aoMudar={setNovaLista} autoFocus />
              <Botao aoClicar={criarLista}>OK</Botao>
              <Botao aoClicar={() => setNovaLista(null)}>Cancelar</Botao>
            </>
          )}
        </div>
        <div style={{ display: "flex", gap: 6, flex: 1, minHeight: 120 }}>
          <Grid linhas={disponiveis} colunas={[{ titulo: "Disponíveis", valor: nomeCol }]} selecionada={iDisp} aoSelecionar={setIDisp}
            aoAbrir={(i) => void incluir([disponiveis[i]])} estilo={{ flex: 1 }} />
          <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", gap: 4 }}>
            <Botao largura={36} titulo="Incluir" desabilitado={!disponiveis[iDisp]} aoClicar={() => void incluir([disponiveis[iDisp]])}>→</Botao>
            <Botao largura={36} titulo="Incluir todas" desabilitado={!disponiveis.length} aoClicar={() => void incluir(disponiveis)}>⇉</Botao>
            <Botao largura={36} titulo="Remover" desabilitado={!s} aoClicar={() => void remover(s ? [s] : [])}>←</Botao>
            <Botao largura={36} titulo="Remover todas" desabilitado={!sel.length} aoClicar={() => void remover(sel)}>⇇</Botao>
          </div>
          <Grid linhas={sel} selecionada={iSel} aoSelecionar={setISel} aoAbrir={(i) => void remover([sel[i]])} estilo={{ flex: 1 }}
            colunas={[{ titulo: "Selecionadas", valor: (x) => nomeCol(x.coluna) }, { titulo: "Evento", largura: 70, valor: (x) => x.evento }]} />
        </div>
        <fieldset className="painel" style={{ padding: "4px 8px" }}>
          <legend>Configurações</legend>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span>Código do Evento</span>
            <CampoTexto largura={90} tamanho={20} desabilitado={!s} valor={s?.evento ?? ""} aoMudar={mudarEvento} />
            <span>Layout</span>
            <Selecao largura={170} valor={layout} vazio="" opcoes={layouts.map((l): [string, string] => [l.nome, l.nome])} aoMudar={(v) => setLayout(String(v))} />
          </div>
          <div style={{ display: "flex", gap: 16, marginTop: 4 }}>
            <Caixa marcado={incluirEventos} aoMudar={setIncluirEventos}>Incluir eventos</Caixa>
            <Caixa marcado={decimais} aoMudar={setDecimais}>Horas decimais (centésimos)</Caixa>
          </div>
        </fieldset>
        <div>Nome do arquivo</div>
        <CampoTexto largura={0} estilo={{ width: "100%", boxSizing: "border-box" }} valor={caminho} aoMudar={setCaminho} />
      </div>
      <div className="rodape-botoes direita">
        <Botao padrao desabilitado={ocupado || !periodo} aoClicar={() => void gerar()}>Gerar</Botao>
        <Botao aoClicar={() => janela.fechar()}>Fechar</Botao>
      </div>
    </>
  );
}

export const telas: DefTela[] = [
  { id: "exportar-calculos", titulo: "Exportação", largura: 560, altura: 470, redimensionavel: true, icone: <FileOutput size={16} />, componente: ExportarCalculos },
];
