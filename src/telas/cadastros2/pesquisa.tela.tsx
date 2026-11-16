// Pesquisa rápida de funcionários (spec 05 §4.8) — diálogo reutilizável:
//   const id = await janela.abrirModal<number>("pesquisa-funcionario");   // undefined = cancelado
import { useEffect, useState } from "react";
import { dbListar, type Registro } from "../../api";
import { Botao, Caixa, CampoTexto, Linha } from "../../componentes/Campos";
import { CabecalhoTela, Grid } from "../../componentes/Grid";
import { mostrarErro } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import type { DefTela } from "../registro";
import { coluna, enterComoTab, porNome, Secao } from "./comum";
import { IconeFuncionarios } from "./icones";
import { filtrarPesquisa } from "./regras";

function Pesquisa() {
  const janela = useJanela();
  const [todos, setTodos] = useState<Registro[]>([]);
  const [res, setRes] = useState<Registro[]>([]);
  const [sel, setSel] = useState(0);
  const [c, setC] = useState({ n_folha: "", n_identificador: "", n_pis: "", nome: "" });
  const [qualquer, setQualquer] = useState(false);

  useEffect(() => {
    dbListar("funcionarios", { invisivel: 0 }).then((rs) => { const o = porNome(rs, "nome"); setTodos(o); setRes(o); }, mostrarErro);
  }, []);

  const pesquisar = () => { setRes(filtrarPesquisa(todos, c, qualquer)); setSel(0); };
  const retornar = (i = sel) => res[i] && janela.fechar(Number(res[i].id));
  const campo = (rot: string, col: keyof typeof c, largura: number) => (
    <Linha rotulo={rot} largura={100}><CampoTexto largura={largura} valor={c[col]} aoMudar={(v) => setC({ ...c, [col]: v })} autoFocus={col === "n_folha"} /></Linha>
  );

  return (
    <>
      <CabecalhoTela icone={<IconeFuncionarios />} titulo="Funcionários" sub="Pesquisar" />
      <div className="painel" style={{ flex: 1, margin: "0 12px 12px", padding: "6px 8px", display: "flex", gap: 12, minHeight: 0 }}>
        <div style={{ width: 315 }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); pesquisar(); } else enterComoTab(e); }}>
          <Secao>Procurar por</Secao>
          {campo("Nº Folha", "n_folha", 115)}
          {campo("Nº Identificador", "n_identificador", 115)}
          {campo("Nº PIS/PASEP", "n_pis", 205)}
          {campo("Nome", "nome", 205)}
          <div style={{ margin: "24px 0 16px" }}><Caixa marcado={qualquer} aoMudar={setQualquer}>Pesquisar por qualquer parte do campo</Caixa></div>
          <div style={{ display: "flex", gap: 6 }}>
            <Botao padrao aoClicar={pesquisar}>Pesquisar</Botao>
            <Botao aoClicar={() => janela.fechar()}>Cancelar</Botao>
          </div>
        </div>
        <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
          <Secao>Resultado da Busca</Secao>
          <Grid linhas={res} colunas={[coluna("Nº Folha", "n_folha", 100), coluna("Nome", "nome")]} selecionada={sel} aoSelecionar={setSel}
            aoAbrir={retornar} estilo={{ flex: 1 }} />
          <div style={{ display: "flex", justifyContent: "flex-end", paddingTop: 8 }}>
            <Botao desabilitado={!res.length} aoClicar={() => retornar()}>Retornar</Botao>
          </div>
        </div>
      </div>
    </>
  );
}

export const telas: DefTela[] = [
  { id: "pesquisa-funcionario", titulo: "Pesquisa rápida de Funcionários", largura: 760, altura: 400, icone: <IconeFuncionarios />, componente: Pesquisa },
];
