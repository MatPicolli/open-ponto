// Estruturas (spec 05 §5.8): árvore em vez de grid; hierarquia em `cod_estrutura` ("3.7.12") e `nivel`.
// Também o diálogo "selecionar-estrutura" (usado por Funcionários e Usuários): devolve o id escolhido.
import { Minus, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { dbListar, dbLote, dbProximo, type Registro } from "../../api";
import { Botao, CampoTexto, Linha, Selecao } from "../../componentes/Campos";
import { normalizar } from "../../componentes/formato";
import { CabecalhoTela } from "../../componentes/Grid";
import { avisar, mostrarErro } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { registrarLog } from "../../sessao";
import type { DefTela } from "../registro";
import { BotaoIcone, CampoVinculo, FormCadastro, Link, ListaSimples, opExcluir, opSalvar, Painel, podeExcluir, regravarLigacao, Secao, txt } from "./comum";
import { IconeEstruturas } from "./icones";
import { codFilho, ehDescendente, ordenarArvore, type NoEstrutura } from "./regras";

const ICONE = <IconeEstruturas />;

function Arvore(p: { nos: NoEstrutura[]; sel: number | null; aoSelecionar: (id: number) => void; aoAbrir: (id: number) => void }) {
  const i = p.nos.findIndex((n) => n.id === p.sel);
  const tecla = (e: React.KeyboardEvent) => {
    const ir = (j: number) => { e.preventDefault(); const n = p.nos[Math.max(0, Math.min(p.nos.length - 1, j))]; if (n) p.aoSelecionar(n.id); };
    if (e.key === "ArrowDown") ir(i + 1);
    else if (e.key === "ArrowUp") ir(i - 1);
    else if (e.key === "Enter" && p.sel !== null) p.aoAbrir(p.sel);
  };
  return (
    <div className="grid" tabIndex={0} onKeyDown={tecla} style={{ flex: 1, padding: 4 }}>
      {p.nos.map((n, k) => {
        const temFilhos = p.nos[k + 1]?.nivel > n.nivel;
        return (
          <div key={n.id} onMouseDown={() => p.aoSelecionar(n.id)} onDoubleClick={() => p.aoAbrir(n.id)}
            style={{ paddingLeft: 4 + n.nivel * 18, height: 16, display: "flex", alignItems: "center", gap: 3, whiteSpace: "nowrap" }}>
            <span style={{ width: 9, height: 9, border: temFilhos ? "1px solid #919191" : "none", fontSize: 9, lineHeight: "7px", textAlign: "center", color: "#333" }}>{temFilhos ? "−" : ""}</span>
            <span style={{ borderBottom: "1px dotted #a0a0a0", width: 6 }} />
            <span style={n.id === p.sel ? { background: "var(--sel-lista-foco)", color: "#fff", padding: "0 2px" } : { padding: "0 2px" }}>{n.descricao}</span>
          </div>
        );
      })}
    </div>
  );
}

function useArvore() {
  const [rs, setRs] = useState<Registro[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  async function recarregar(id?: unknown) {
    try {
      const l = await dbListar("estruturas");
      setRs(l);
      const nos = ordenarArvore(l);
      setSel(id !== undefined ? Number(id) : nos[0]?.id ?? null);
    } catch (e) {
      await mostrarErro(e);
    }
  }
  useEffect(() => { void recarregar(); }, []);
  return { rs, nos: ordenarArvore(rs), sel, setSel, recarregar };
}

function Lista() {
  const janela = useJanela();
  const { rs, nos, sel, setSel, recarregar } = useArvore();
  const atual = rs.find((r) => r.id === sel);

  async function editar(registro?: Registro) {
    const salvo = await janela.abrirModal<Registro>("mnu2ESTRUTURAS:form", { registro, pai: registro ? undefined : sel ?? undefined });
    if (salvo) await recarregar(salvo.id);
  }
  async function excluir() {
    if (!atual) return;
    const cod = nos.find((n) => n.id === sel)!.cod;
    if (nos.some((n) => ehDescendente(n.cod, cod))) return void (await avisar("Não é possível excluir. Esta estrutura possui estruturas dentro dela."));
    try {
      if (!(await podeExcluir(atual.id, [["funcionarios", "estrutura_id", "funcionários"], ["usuarios", "estrutura_id", "usuários"]]))) return;
      await dbLote([...(await regravarLigacao("estruturas_responsaveis", "estrutura_id", Number(atual.id), "responsavel_id", [])), opExcluir("estruturas", { id: atual.id })]);
      await registrarLog(29, `ID ${atual.id}`);
      await recarregar();
    } catch (e) {
      await mostrarErro(e);
    }
  }

  return (
    <>
      <CabecalhoTela icone={ICONE} titulo="Estruturas" sub="Dados Gerais" />
      <div style={{ display: "flex", flex: 1, minHeight: 0, paddingBottom: 8 }}>
        <div className="coluna-botoes">
          <Botao aoClicar={() => void editar()}>Incluir</Botao>
          <Botao desabilitado={!atual} aoClicar={() => void editar(atual)}>Alterar</Botao>
          <Botao desabilitado={!atual} aoClicar={() => void excluir()}>Excluir</Botao>
          <Botao aoClicar={() => janela.fechar()}>Fechar</Botao>
        </div>
        <div style={{ flex: 1, display: "flex", marginRight: 8 }} onKeyDown={(e) => e.key === "Delete" && void excluir()}>
          <Arvore nos={nos} sel={sel} aoSelecionar={setSel} aoAbrir={(id) => void editar(rs.find((r) => r.id === id))} />
        </div>
      </div>
    </>
  );
}

function Selecionar() {
  const janela = useJanela();
  const { nos, sel, setSel } = useArvore();
  return (
    <>
      <CabecalhoTela icone={ICONE} titulo="Estruturas" sub="Pesquisar" />
      <div style={{ flex: 1, display: "flex", margin: "0 12px", minHeight: 0 }}>
        <Arvore nos={nos} sel={sel} aoSelecionar={setSel} aoAbrir={(id) => janela.fechar(id)} />
      </div>
      <div className="rodape-botoes direita">
        <Botao padrao desabilitado={sel === null} aoClicar={() => janela.fechar(sel)}>Selecionar</Botao>
        <Botao aoClicar={() => janela.fechar()}>Cancelar</Botao>
      </div>
    </>
  );
}

function Formulario() {
  const janela = useJanela();
  const original = janela.params.registro as Registro | undefined;
  const [todas, setTodas] = useState<Registro[]>([]);
  const [funcs, setFuncs] = useState(new Map<number, string>());
  const [codigo, setCodigo] = useState(txt(original?.codigo));
  const [descricao, setDescricao] = useState(txt(original?.descricao));
  const [pai, setPai] = useState<number | "">("");
  const [resp, setResp] = useState<number | null>((original?.pessoa_responsavel_id as number) ?? null);
  const [mais, setMais] = useState<number[]>([]);
  const [painel, setPainel] = useState(false);
  const [selMais, setSelMais] = useState<number | null>(null);

  useEffect(() => {
    (async () => {
      const [es, fs] = await Promise.all([dbListar("estruturas"), dbListar("funcionarios")]);
      setTodas(es);
      setFuncs(new Map(fs.map((f) => [Number(f.id), txt(f.nome)])));
      const nos = ordenarArvore(es);
      if (original) {
        const cod = nos.find((n) => n.id === original.id)?.cod ?? "";
        const codPai = cod.split(".").slice(0, -1).join(".");
        setPai(nos.find((n) => n.cod === codPai)?.id ?? "");
        setMais((await dbListar("estruturas_responsaveis", { estrutura_id: original.id })).map((r) => Number(r.responsavel_id)));
      } else if (janela.params.pai !== undefined) setPai(Number(janela.params.pai));
    })().catch(mostrarErro);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const nos = ordenarArvore(todas);
  const meuCod = original ? nos.find((n) => n.id === original.id)?.cod : undefined;
  const opcoesPai: [number, string][] = nos.filter((n) => !meuCod || (n.cod !== meuCod && !ehDescendente(n.cod, meuCod)))
    .map((n) => [n.id, "   ".repeat(n.nivel) + n.descricao]);

  async function concluir() {
    if (!codigo.trim()) return void (await avisar('O campo "Código" é obrigatório.'));
    if (!descricao.trim()) return void (await avisar('O campo "Descrição" é obrigatório.'));
    if (todas.some((e) => e.id !== original?.id && normalizar(e.codigo) === normalizar(codigo))) return void (await avisar("Já existe um registro com este Código."));
    const id = original ? Number(original.id) : await dbProximo("estruturas", "id");
    const codPai = pai === "" ? null : nos.find((n) => n.id === pai)!.cod;
    const novoCod = codFilho(codPai, id);
    const nivel = (c: string) => c.split(".").length - 1;
    const ops = [opSalvar("estruturas", { id, codigo: codigo.trim(), descricao: descricao.trim(), pessoa_responsavel_id: resp, cod_estrutura: novoCod, nivel: nivel(novoCod) })];
    // Mover um nó leva junto os descendentes.
    if (meuCod && novoCod !== meuCod) for (const n of nos.filter((x) => ehDescendente(x.cod, meuCod))) {
      const c = novoCod + n.cod.slice(meuCod.length);
      ops.push(opSalvar("estruturas", { id: n.id, cod_estrutura: c, nivel: nivel(c) }));
    }
    ops.push(...(await regravarLigacao("estruturas_responsaveis", "estrutura_id", id, "responsavel_id", mais)));
    const [salvo] = (await dbLote(ops)) as Registro[];
    await registrarLog(original ? 28 : 27, `ID ${id}`);
    return salvo;
  }

  const procurar = () => janela.abrirModal<number>("pesquisa-funcionario");
  return (
    <>
      <FormCadastro icone={ICONE} titulo="Estruturas" concluir={concluir}>
        <Secao>Dados de Identificação</Secao>
        <Linha rotulo="Código"><CampoTexto largura={90} tamanho={20} valor={codigo} aoMudar={setCodigo} autoFocus /></Linha>
        <Linha rotulo="Descrição"><CampoTexto largura={315} tamanho={50} valor={descricao} aoMudar={setDescricao} /></Linha>
        <Linha rotulo="Dentro de"><Selecao largura={315} valor={pai} vazio="(Início)" opcoes={opcoesPai} aoMudar={setPai} /></Linha>
        <Linha rotulo="Responsável">
          <CampoVinculo texto={resp ? funcs.get(resp) ?? "" : ""} largura={315} aoProcurar={() => void procurar().then((id) => id !== undefined && setResp(id))} aoLimpar={() => setResp(null)} />
          <Link aoClicar={() => setPainel(true)}>Mais Responsáveis</Link>
        </Linha>
      </FormCadastro>
      {painel && (
        <Painel titulo="Mais Responsáveis" largura={340} altura={260} aoFechar={() => setPainel(false)}>
          <div style={{ display: "flex", gap: 4 }}>
            <ListaSimples itens={mais.map((id) => [id, funcs.get(id) ?? `#${id}`])} sel={selMais} aoSelecionar={setSelMais} estilo={{ width: 280, height: 170 }} />
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <BotaoIcone titulo="Incluir" aoClicar={() => void procurar().then((id) => id !== undefined && !mais.includes(id) && setMais([...mais, id]))}><Plus size={18} color="#2e9b2e" strokeWidth={3} /></BotaoIcone>
              <BotaoIcone titulo="Remover" desabilitado={selMais === null} aoClicar={() => { setMais(mais.filter((x) => x !== selMais)); setSelMais(null); }}><Minus size={18} color="#d32f2f" strokeWidth={3} /></BotaoIcone>
            </div>
          </div>
        </Painel>
      )}
    </>
  );
}

export const telas: DefTela[] = [
  { id: "mnu2ESTRUTURAS", titulo: "Cadastro de Estruturas", largura: 672, altura: 492, icone: ICONE, redimensionavel: true, componente: Lista },
  { id: "mnu2ESTRUTURAS:form", titulo: "Estruturas", largura: 725, altura: 335, icone: ICONE, componente: Formulario },
  { id: "selecionar-estrutura", titulo: "Selecionar Estrutura", largura: 420, altura: 420, icone: ICONE, componente: Selecionar },
];
