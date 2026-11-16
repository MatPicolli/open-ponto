// Usuários (spec 05 §6.2): lista, formulário, painel Senhas e restrições por departamento/empresa/justificativa.
import { useEffect, useState } from "react";
import { dbListar, dbLote, type Registro } from "../../api";
import { Botao, Caixa, CampoData, CampoTexto, Linha, Selecao } from "../../componentes/Campos";
import { isoParaData, normalizar } from "../../componentes/formato";
import { avisar, informar, mostrarErro } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { registrarLog, sessao } from "../../sessao";
import type { DefTela } from "../registro";
import {
  apagarOnde, bit, CampoVinculo, Checklist, coluna, dataBanco, dataTela, FormCadastro, Link, ListaCadastro, nulo, opcoes, Painel,
  opExcluir, podeExcluir, porNome, regravarLigacao, salvarComLog, Secao, txt,
} from "./comum";
import { IconeUsuarios } from "./icones";
import { emailValido, hashSenha, senhaConfere } from "./regras";

const ICONE = <IconeUsuarios />;
const dataHora = (v: unknown) => (typeof v === "string" && v.length >= 19 ? `${isoParaData(v)} ${v.slice(11, 19)}` : isoParaData(v));

function Lista() {
  async function excluir(r: Registro) {
    if (r.id === 1 || r.id === sessao.usuarioId) return void (await avisar("Este usuário não pode ser excluído.")), false;
    if (!(await podeExcluir(r.id, []))) return false;
    const filhas = await Promise.all([...RESTRICOES.map((x) => regravarLigacao(x.tabela, "usuario_id", Number(r.id), x.coluna, [])),
      apagarOnde("menus", "usuario_id", r.id, ["usuario_id", "nome_menu"])]);
    await dbLote([...filhas.flat(), opExcluir("usuarios", { id: r.id })]);
    await registrarLog(62, `ID ${r.id}`);
    return true;
  }
  return (
    <ListaCadastro icone={ICONE} titulo="Usuários" form="mnu3USU_CADASTRO:form" excluir={excluir} carregar={() => dbListar("usuarios", undefined, "id")}
      colunas={[coluna("Nome", "nome", 410), coluna("Último LogIn", "ultimo_login", 165, dataHora)]} />
  );
}

const RESTRICOES = [
  { chave: "dep", tabela: "usuarios_departamentos", coluna: "departamento_id", origem: "departamentos", texto: "descricao", titulo: "Restrições por Departamento", nome: "departamento", plural: "departamentos" },
  { chave: "emp", tabela: "usuarios_empresas", coluna: "empresa_id", origem: "empresas", texto: "nome", titulo: "Restrições por Empresa", nome: "empresa", plural: "empresas" },
  { chave: "jus", tabela: "usuarios_justificativas", coluna: "justificativa_id", origem: "justificativas", texto: "nome", titulo: "Restrições por Justificativa", nome: "justificativa", plural: "justificativas" },
];
type Restricao = { ativo: boolean; ids: number[] };

const TIPOS_SENHA: [string, string][] = [
  ["senha_entrada", "Entrada Sistema"], ["senha_alterar_ponto", "Alterar Ponto"], ["senha_comunicar", "Comunicação"],
  ["senha_ver_ponto", "Visualizar Ponto"], ["senha_cadastro", "Cadastros"], ["senha_exclusao", "Exclusão"],
];

function Formulario() {
  const janela = useJanela();
  const o = janela.params.registro as Registro | undefined;
  const [v, setV] = useState({ nome: txt(o?.nome), validade: dataTela(o?.validade_entrada), email: txt(o?.email) });
  const [flags, setFlags] = useState({ administrador: bit(o?.administrador), bloqueado: bit(o?.bloqueado), desativado: bit(o?.desativado), permitir_alterar: bit(o?.permitir_alterar) });
  const [estrutura, setEstrutura] = useState<number | null>((o?.estrutura_id as number) ?? null);
  const [estruturas, setEstruturas] = useState<Registro[]>([]);
  const [usuarios, setUsuarios] = useState<Registro[]>([]);
  const [listas, setListas] = useState<Record<string, [number, string][]>>({});
  const [rest, setRest] = useState<Record<string, Restricao>>({});
  const [senhas, setSenhas] = useState<Record<string, string | null>>({}); // alterações pendentes
  const [painel, setPainel] = useState<string | null>(null);
  const [copia, setCopia] = useState<Restricao>({ ativo: false, ids: [] });
  const [sen, setSen] = useState({ tipo: "senha_entrada", atual: "", nova: "", conf: "", dica: txt(o?.dica_senha_entrada) });
  const [souAdmin, setSouAdmin] = useState(true);

  useEffect(() => {
    (async () => {
      const [es, us] = await Promise.all([dbListar("estruturas"), dbListar("usuarios")]);
      setEstruturas(es);
      setUsuarios(us);
      setSouAdmin(bit(us.find((u) => u.id === sessao.usuarioId)?.administrador));
      const l: Record<string, [number, string][]> = {}, r: Record<string, Restricao> = {};
      for (const x of RESTRICOES) {
        l[x.chave] = opcoes(porNome(await dbListar(x.origem), x.texto), (y) => txt(y[x.texto]));
        const ids = o ? (await dbListar(x.tabela, { usuario_id: o.id })).map((y) => Number(y[x.coluna])) : [];
        r[x.chave] = { ativo: ids.length > 0, ids };
      }
      setListas(l);
      setRest(r);
    })().catch(mostrarErro);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function salvarSenha() {
    if (!souAdmin && !(await senhaConfere(sen.tipo in senhas ? senhas[sen.tipo] : o?.[sen.tipo], sen.atual))) return void (await avisar("A senha atual não confere."));
    if (sen.nova !== sen.conf) return void (await avisar("A confirmação não confere com a nova senha."));
    setSenhas({ ...senhas, [sen.tipo]: sen.nova ? await hashSenha(sen.nova) : null });
    setSen({ ...sen, atual: "", nova: "", conf: "" });
    await informar("Senha alterada. Ela será gravada ao concluir o cadastro.");
  }

  async function concluir() {
    if (!v.nome.trim()) return void (await avisar('O campo "Nome" é obrigatório.'));
    if (usuarios.some((u) => u.id !== o?.id && normalizar(u.nome) === normalizar(v.nome))) return void (await avisar("Já existe um registro com este Nome."));
    const validade = dataBanco(v.validade);
    if (validade === undefined) return void (await avisar("Validade: data inválida."));
    if (v.email.trim() && !emailValido(v.email)) return void (await avisar("E-mail inválido."));
    // Ativa sem itens não tem como ser gravada (só existem as linhas da ligação) e voltaria como "sem restrição".
    const vazia = RESTRICOES.find((x) => rest[x.chave]?.ativo && !rest[x.chave].ids.length);
    if (vazia) return void (await avisar(`Restrição por ${vazia.plural}: marque ao menos um item ou desative a restrição.`));
    const r: Registro = { nome: v.nome.trim(), validade_entrada: validade, email: nulo(v.email), estrutura_id: estrutura, ...senhas, dica_senha_entrada: nulo(sen.dica) };
    for (const [c, b] of Object.entries(flags)) r[c] = b ? 1 : 0;
    if (o?.id === 1) r.administrador = 1;
    return salvarComLog("usuarios", r, o, [60, 61],
      async (id) => (await Promise.all(RESTRICOES.map((x) => regravarLigacao(x.tabela, "usuario_id", id, x.coluna, rest[x.chave]?.ativo ? rest[x.chave].ids : [])))).flat());
  }

  const flag = (c: keyof typeof flags, rot: string, des = false) => <Caixa marcado={flags[c]} desabilitado={des} aoMudar={(b) => setFlags({ ...flags, [c]: b })}>{rot}</Caixa>;
  const abrirRest = (k: string) => { setCopia(rest[k]); setPainel(k); };
  const rx = RESTRICOES.find((x) => x.chave === painel);

  return (
    <>
      <FormCadastro icone={ICONE} titulo="Usuários" concluir={concluir}>
        <div style={{ display: "flex", gap: 24 }}>
          <div>
            <Secao>Dados de Identificação</Secao>
            <Linha rotulo="Código"><span>{o ? txt(o.id) : "*"}</span></Linha>
            <Linha rotulo="Nome"><CampoTexto largura={315} tamanho={20} valor={v.nome} aoMudar={(x) => setV({ ...v, nome: x })} autoFocus /></Linha>
            <Linha rotulo="Validade"><CampoData valor={v.validade} aoMudar={(x) => setV({ ...v, validade: x })} /></Linha>
            <Linha rotulo="E-mail"><CampoTexto largura={315} tamanho={255} valor={v.email} aoMudar={(x) => setV({ ...v, email: x })} /></Linha>
            <Linha rotulo="Estrutura">
              <CampoVinculo texto={txt(estruturas.find((e) => e.id === estrutura)?.descricao)} largura={265}
                aoProcurar={() => void janela.abrirModal<number>("selecionar-estrutura").then((id) => id !== undefined && setEstrutura(id))} aoLimpar={() => setEstrutura(null)} />
            </Linha>
            <div style={{ display: "grid", gridTemplateColumns: "130px auto", gap: 4, paddingLeft: 101, marginTop: 4 }}>
              {flag("administrador", "Administrador", o?.id === 1)}{flag("permitir_alterar", "Permitir alteração de ponto")}
              {flag("bloqueado", "Bloqueado")}<span />
              {flag("desativado", "Desativado")}
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, paddingTop: 50 }}>
            <Link aoClicar={() => setPainel("senhas")}>Alterar senhas</Link>
            {RESTRICOES.map((x) => <Link key={x.chave} aoClicar={() => abrirRest(x.chave)}>Restrição por {x.plural}</Link>)}
          </div>
        </div>
      </FormCadastro>

      {painel === "senhas" && (
        <Painel titulo="Senhas" largura={290} altura={225} aoFechar={() => setPainel(null)} botoes={<Botao aoClicar={() => void salvarSenha()}>Salvar</Botao>}>
          <Linha rotulo="Tipo" largura={100}><Selecao largura={150} valor={sen.tipo} opcoes={TIPOS_SENHA} aoMudar={(t) => setSen({ ...sen, tipo: String(t) })} /></Linha>
          {!souAdmin && <Linha rotulo="Senha atual" largura={100}><input type="password" className="campo" style={{ width: 125 }} value={sen.atual} onChange={(e) => setSen({ ...sen, atual: e.target.value })} /></Linha>}
          <Linha rotulo="Nova senha" largura={100}><input type="password" className="campo" style={{ width: 125 }} value={sen.nova} onChange={(e) => setSen({ ...sen, nova: e.target.value })} /></Linha>
          <Linha rotulo="Confirmar senha" largura={100}><input type="password" className="campo" style={{ width: 125 }} value={sen.conf} onChange={(e) => setSen({ ...sen, conf: e.target.value })} /></Linha>
          <Linha rotulo="Dica senha" largura={100}><CampoTexto largura={125} valor={sen.dica} desabilitado={sen.tipo !== "senha_entrada"} aoMudar={(x) => setSen({ ...sen, dica: x })} /></Linha>
        </Painel>
      )}

      {rx && rest[rx.chave] && (
        <Painel titulo={rx.titulo} largura={290} altura={230} aoFechar={() => { setRest({ ...rest, [rx.chave]: copia }); setPainel(null); }}
          botoes={<Botao aoClicar={() => setPainel(null)}>OK</Botao>}>
          <Caixa marcado={rest[rx.chave].ativo} aoMudar={(b) => setRest({ ...rest, [rx.chave]: { ...rest[rx.chave], ativo: b } })}>Ativar restrição de acesso por {rx.nome}</Caixa>
          <div style={{ margin: "6px 0 2px" }}>Selecione os(as) {rx.plural} que o usuário terá acesso</div>
          <Checklist itens={listas[rx.chave] ?? []} marcados={rest[rx.chave].ids} desabilitado={!rest[rx.chave].ativo} largura={235} altura={95}
            aoMudar={(ids) => setRest({ ...rest, [rx.chave]: { ...rest[rx.chave], ids } })} />
        </Painel>
      )}
    </>
  );
}

export const telas: DefTela[] = [
  { id: "mnu3USU_CADASTRO", titulo: "Usuários", largura: 728, altura: 480, icone: ICONE, redimensionavel: true, componente: Lista },
  { id: "mnu3USU_CADASTRO:form", titulo: "Usuários", largura: 725, altura: 390, icone: ICONE, componente: Formulario },
];
