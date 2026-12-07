// Feriados (spec 05 §5.14): lista por data decrescente, botão Padrões, vínculos por departamento/cidade/empresa.
import { useEffect, useState } from "react";
import { dbListar, dbLote, type Registro } from "../../api";
import { Botao, CampoData, CampoTexto, Linha } from "../../componentes/Campos";
import { informar, mostrarErro, perguntar, avisar } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { registrarLog } from "../../sessao";
import type { DefTela } from "../registro";
import { Checklist, coluna, dataBanco, dataTela, FormCadastro, ListaCadastro, opcoes, opExcluir, opSalvar, Painel, porNome, regravarLigacao, salvarComLog, Secao, txt } from "./comum";
import { IconeFeriados } from "./icones";
import { feriadosPadrao } from "./regras";

const ICONE = <IconeFeriados />;
// tabela de ligação, coluna do outro lado, tabela de origem, coluna de texto, rótulo
const VINCULOS = [
  ["feriados_departamentos", "departamento_id", "departamentos", "descricao", "Departamentos"],
  ["feriados_cidades", "cidade_id", "cidades", "descricao", "Cidades"],
  ["feriados_empresas", "empresa_id", "empresas", "nome", "Empresas"],
] as const;

function Lista() {
  async function excluir(r: Registro) {
    if (!(await perguntar("Deseja realmente excluir o registro selecionado?", true))) return false;
    const ligacoes = await Promise.all(VINCULOS.map(([tab, col]) => regravarLigacao(tab, "feriado_id", Number(r.id), col, [])));
    await dbLote([...ligacoes.flat(), opExcluir("feriados", { id: r.id })]);
    await registrarLog(41, `ID ${r.id}`);
    return true;
  }
  async function padroes(recarregar: () => Promise<void>) {
    try {
      const ano = new Date().getFullYear();
      const novos = feriadosPadrao(ano, (await dbListar("feriados")).map((f) => f.data));
      if (!novos.length) return void (await informar(`Os feriados padrões de ${ano} já estão cadastrados.`));
      if (!(await perguntar(`Incluir ${novos.length} feriado(s) nacional(is) de ${ano}?`))) return;
      for (const s of (await dbLote(novos.map((f) => opSalvar("feriados", f)))) as Registro[]) await registrarLog(39, `ID ${s.id}`);
      await recarregar();
    } catch (e) {
      await mostrarErro(e);
    }
  }
  return (
    <ListaCadastro icone={ICONE} titulo="Feriados" form="mnu2FERIADOS:form" excluir={excluir}
      carregar={async () => (await dbListar("feriados", undefined, "data")).reverse()}
      colunas={[coluna("Data", "data", 120, dataTela), coluna("Descrição", "descricao")]}
      extras={({ recarregar }) => <Botao aoClicar={() => void padroes(() => recarregar())}>Padrões</Botao>} />
  );
}

function Formulario() {
  const janela = useJanela();
  const o = janela.params.registro as Registro | undefined;
  const [data, setData] = useState(dataTela(o?.data));
  const [descricao, setDescricao] = useState(txt(o?.descricao));
  const [listas, setListas] = useState<[number, string][][]>([[], [], []]);
  const [marcados, setMarcados] = useState<number[][]>([[], [], []]);
  const [painel, setPainel] = useState<number | null>(null);

  useEffect(() => {
    Promise.all(VINCULOS.map(async ([tab, col, origem, texto]) => [
      opcoes(porNome(await dbListar(origem), texto), (r) => txt(r[texto])),
      o ? (await dbListar(tab, { feriado_id: o.id })).map((r) => Number(r[col])) : [],
    ] as const)).then((rs) => { setListas(rs.map((r) => r[0])); setMarcados(rs.map((r) => r[1])); }, mostrarErro);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function concluir() {
    const d = dataBanco(data);
    if (!d) return void (await avisar(d === null ? 'O campo "Data" é obrigatório.' : "Data inválida."));
    if (!descricao.trim()) return void (await avisar('O campo "Descrição" é obrigatório.'));
    return salvarComLog("feriados", { data: d, descricao: descricao.trim() }, o, [39, 40],
      async (id) => (await Promise.all(VINCULOS.map(([tab, col], i) => regravarLigacao(tab, "feriado_id", id, col, marcados[i])))).flat());
  }

  return (
    <>
      <FormCadastro icone={ICONE} titulo="Feriados" concluir={concluir}>
        <Secao>Dados de Identificação</Secao>
        <Linha rotulo="Data"><CampoData valor={data} aoMudar={setData} autoFocus /></Linha>
        <Linha rotulo="Descrição">
          <CampoTexto largura={315} tamanho={50} valor={descricao} aoMudar={setDescricao} />
          {VINCULOS.map(([, , , , rot], i) => <Botao key={rot} aoClicar={() => setPainel(i)}>{rot}</Botao>)}
        </Linha>
      </FormCadastro>
      {painel !== null && (
        <Painel titulo={VINCULOS[painel][4]} largura={320} altura={260} aoFechar={() => setPainel(null)}>
          <div style={{ marginBottom: 6 }}>Marque onde este feriado vale (nenhum marcado = vale para todos).</div>
          <Checklist itens={listas[painel]} marcados={marcados[painel]} largura={255} altura={150}
            aoMudar={(ids) => setMarcados((m) => m.map((x, i) => (i === painel ? ids : x)))} />
        </Painel>
      )}
    </>
  );
}

export const telas: DefTela[] = [
  { id: "mnu2FERIADOS", titulo: "Cadastro de Feriados", largura: 672, altura: 492, icone: ICONE, redimensionavel: true, componente: Lista },
  { id: "mnu2FERIADOS:form", titulo: "Feriados", largura: 762, altura: 272, icone: ICONE, componente: Formulario },
];
