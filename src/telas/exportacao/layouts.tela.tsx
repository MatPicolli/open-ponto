// Manutenção > Exportação de dados > Layouts de Exportação de Cálculos (spec 07 §4.5).
// Cada mudança regrava o layout inteiro numa transação (dbLote): ordem 1..n, nome e tipo em todas as linhas.
import { ArrowDown, ArrowUp, Minus, Plus, Settings } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { dbListar, dbLote, type Registro } from "../../api";
import { Botao, CampoTexto, Linha, Selecao } from "../../componentes/Campos";
import { CabecalhoTela, Grid } from "../../componentes/Grid";
import { avisar, mostrarErro, perguntar } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { BotaoIcone, Painel } from "../cadastros2/comum";
import type { DefTela } from "../registro";
import {
  CAMPOS_LAYOUT, TIPOS_LAYOUT, dicaLayout, exemploLayout, layoutsDistintos, opcoesAlfabeticas, opsGravarLayout, tamanhoCampo, validarCampoLayout,
  type CampoLayout,
} from "./regras";

const OPCOES_CAMPO = opcoesAlfabeticas(CAMPOS_LAYOUT);
const NOVA_LINHA = "<Clique aqui para incluir nova linha>";
// Mesma ordem do backend (ORDER BY ordem, id; NULL primeiro), para a 1ª gravação não reordenar o layout.
const ordem = (r: Registro) => (r.ordem == null ? -Infinity : Number(r.ordem));

type Dados = { nome: string; tipo: number; original?: string };

function Layouts() {
  const janela = useJanela();
  const [linhas, setLinhas] = useState<Registro[]>([]);
  const [pendente, setPendente] = useState<{ nome: string; tipo: number } | null>(null); // novo, ainda sem campos gravados
  const [nomeSel, setNome] = useState("");
  const [sel, setSel] = useState(0); // = campos.length → "<Clique aqui...>"
  const [campo, setCampo] = useState<number | "">("");
  const [config, setConfig] = useState("");
  const [dados, setDados] = useState<Dados | null>(null);

  const carregar = async () => setLinhas(await dbListar("layouts"));
  useEffect(() => { carregar().catch(mostrarErro); }, []);

  const lista = useMemo(() => {
    const ls = layoutsDistintos(linhas);
    if (pendente && !ls.some((l) => l.nome === pendente.nome)) ls.push(pendente);
    return ls.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" }));
  }, [linhas, pendente]);
  // Derivado (e não corrigido por efeito) para não brigar com o setNome feito logo após gravar/recarregar.
  const nome = lista.some((l) => l.nome === nomeSel) ? nomeSel : lista[0]?.nome ?? "";

  const tipo = lista.find((l) => l.nome === nome)?.tipo ?? 0;
  const antigos = useMemo(
    () => linhas.filter((r) => r.nome === nome).sort((a, b) => ordem(a) - ordem(b) || Number(a.id) - Number(b.id)),
    [linhas, nome],
  );
  const campos: CampoLayout[] = antigos.map((r) => ({ id: Number(r.id), comando: Number(r.comando), valor: r.valor == null ? "" : String(r.valor) }));

  useEffect(() => {
    const c = campos[sel];
    setCampo(c ? c.comando : "");
    setConfig(c ? c.valor : "");
  }, [sel, antigos]); // eslint-disable-line react-hooks/exhaustive-deps


  async function gravar(novoNome: string, novoTipo: number, novos: CampoLayout[]) {
    await dbLote(opsGravarLayout(novoNome, novoTipo, novos, antigos));
    if (pendente?.nome === nome) setPendente(null);
    setNome(novoNome);
    await carregar();
  }
  const tentar = (f: () => Promise<void>) => f().catch(mostrarErro);

  const salvarCampo = () => tentar(async () => {
    const erro = validarCampoLayout(campo, config);
    if (erro || campo === "") return void (await avisar(erro ?? ""));
    const item: CampoLayout = { id: campos[sel]?.id, comando: campo, valor: campo === 5 && config === "" ? "1" : config };
    const novos = sel < campos.length ? campos.map((c, i) => (i === sel ? item : c)) : [...campos, item];
    await gravar(nome, tipo, novos);
    if (sel >= campos.length) setSel(novos.length);
  });
  const excluirCampo = () => tentar(async () => {
    if (!campos[sel]) return;
    await gravar(nome, tipo, campos.filter((_, i) => i !== sel));
  });
  const mover = (d: number) => tentar(async () => {
    const j = sel + d;
    if (!campos[sel] || !campos[j]) return;
    const novos = [...campos];
    [novos[sel], novos[j]] = [novos[j], novos[sel]];
    await gravar(nome, tipo, novos);
    setSel(j);
  });
  const excluirLayout = () => tentar(async () => {
    if (!nome || !(await perguntar(`Tem certeza que deseja excluir o layout ${nome}?`, true))) return;
    if (antigos.length) await dbLote(antigos.map((r) => ({ op: "excluir" as const, tabela: "layouts", chave: { id: r.id } })));
    if (pendente?.nome === nome) setPendente(null);
    setNome("");
    await carregar();
  });
  const confirmarDados = () => tentar(async () => {
    if (!dados) return;
    const n = dados.nome.trim();
    if (!n) return void (await avisar("Preencha o nome do layout corretamente"));
    if (lista.some((l) => l.nome !== dados.original && l.nome.toLowerCase() === n.toLowerCase())) return void (await avisar("Já existe um layout cadastrado com este nome"));
    if (dados.original === undefined || pendente?.nome === dados.original) setPendente({ nome: n, tipo: dados.tipo });
    else await gravar(n, dados.tipo, campos);
    setNome(n);
    setDados(null);
    setSel(0);
  });

  const grade: (CampoLayout | null)[] = [...campos, null];
  const semLayout = !nome;
  return (
    <>
      <CabecalhoTela icone={<Settings size={28} color="#7a7a7a" />} titulo="Layouts de Exportação" />
      <div style={{ flex: 1, display: "flex", gap: 8, padding: "0 12px", minHeight: 0 }}>
        <div style={{ width: 190, display: "flex", flexDirection: "column", minHeight: 0 }}>
          <div style={{ display: "flex", gap: 4, flex: 1, minHeight: 0 }}>
            <Grid linhas={lista} colunas={[{ titulo: "Nome do arquivo", valor: (l) => l.nome }]} estilo={{ flex: 1 }}
              selecionada={lista.findIndex((l) => l.nome === nome)} aoSelecionar={(i) => { setNome(lista[i].nome); setSel(0); }}
              aoAbrir={(i) => setDados({ nome: lista[i].nome, tipo: lista[i].tipo, original: lista[i].nome })} aoExcluir={() => void excluirLayout()} />
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <BotaoIcone titulo="Novo layout" aoClicar={() => setDados({ nome: "Novo layout", tipo: 0 })}><Plus size={16} color="#2e9b2e" /></BotaoIcone>
              <BotaoIcone titulo="Excluir layout" desabilitado={semLayout} aoClicar={() => void excluirLayout()}><Minus size={16} color="#d32f2f" /></BotaoIcone>
            </div>
          </div>
          <div style={{ padding: "6px 0", color: "var(--texto-subtitulo)" }}>Duplo clique no nome para renomear ou trocar o tipo.</div>
        </div>
        <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0, minWidth: 0 }}>
          <div>Configurações do arquivo{nome && ` — ${TIPOS_LAYOUT.find(([v]) => v === tipo)?.[1]}`}</div>
          <div style={{ display: "flex", gap: 4, flex: 1, minHeight: 0 }}>
            <Grid linhas={grade} selecionada={sel} aoSelecionar={setSel} aoExcluir={() => void excluirCampo()} estilo={{ flex: 1, fontFamily: "monospace" }}
              colunas={[
                { titulo: "Campo", largura: 210, valor: (c) => (c ? CAMPOS_LAYOUT[c.comando] ?? `Campo ${c.comando}` : NOVA_LINHA) },
                { titulo: "Configuração", valor: (c) => c?.valor ?? "" },
                { titulo: "Tam.", largura: 50, alinhar: "right", valor: (c) => (c ? tamanhoCampo(c.comando, c.valor) : "") },
              ]} />
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <BotaoIcone titulo="Subir" desabilitado={!campos[sel] || sel === 0} aoClicar={() => void mover(-1)}><ArrowUp size={16} /></BotaoIcone>
              <BotaoIcone titulo="Descer" desabilitado={!campos[sel + 1]} aoClicar={() => void mover(1)}><ArrowDown size={16} /></BotaoIcone>
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <div><div>Campo</div><Selecao largura={190} valor={campo} vazio="" opcoes={OPCOES_CAMPO} aoMudar={setCampo} desabilitado={semLayout} /></div>
            <div style={{ flex: 1 }}><div>Configuração</div>
              <CampoTexto largura={0} estilo={{ width: "100%", boxSizing: "border-box", fontFamily: "monospace" }} tamanho={2000} valor={config} aoMudar={setConfig} desabilitado={semLayout} />
            </div>
          </div>
          {campo !== "" && <div className="aviso" style={{ marginTop: 6 }}>! {dicaLayout(campo)}</div>}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 4, marginTop: 6 }}>
            <Botao desabilitado={semLayout} aoClicar={() => void salvarCampo()}>Salvar</Botao>
            <Botao desabilitado={!campos[sel]} aoClicar={() => void excluirCampo()}>Excluir</Botao>
          </div>
          <div style={{ marginTop: 4 }}>Exemplo do arquivo</div>
          <input className="campo" readOnly value={exemploLayout(campos)} style={{ background: "var(--aviso-bg)", fontFamily: "monospace", whiteSpace: "pre" }} />
        </div>
      </div>
      <div className="rodape-botoes direita"><Botao aoClicar={() => janela.fechar()}>Fechar</Botao></div>
      {dados && (
        <Painel titulo="Dados do arquivo" largura={300} aoFechar={() => setDados(null)} semFechar
          botoes={<><Botao padrao aoClicar={() => void confirmarDados()}>OK</Botao><Botao aoClicar={() => setDados(null)}>Cancelar</Botao></>}>
          <Linha rotulo="Nome" largura={50}><CampoTexto largura={210} tamanho={50} valor={dados.nome} aoMudar={(v) => setDados({ ...dados, nome: v })} autoFocus /></Linha>
          <Linha rotulo="Tipo" largura={50}><Selecao largura={210} valor={dados.tipo} opcoes={TIPOS_LAYOUT} aoMudar={(v) => setDados({ ...dados, tipo: v === "" ? 0 : v })} /></Linha>
        </Painel>
      )}
    </>
  );
}

export const telas: DefTela[] = [
  { id: "mnu2LAY", titulo: "Layouts de Exportação", largura: 780, altura: 520, redimensionavel: true, icone: <Settings size={16} />, componente: Layouts },
];
