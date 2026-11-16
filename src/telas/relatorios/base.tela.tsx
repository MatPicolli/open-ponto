// Telas comuns dos relatórios: visualização, pesquisa de funcionário e o diálogo do Cartão Ponto /
// Espelho de Ponto / Extrato de Totais (spec 08 §3).
import { useEffect, useMemo, useState } from "react";
import { dbListar, dbSalvar } from "../../api";
import { Caixa, Linha, Selecao } from "../../componentes/Campos";
import { avisar } from "../../shell/dialogos";
import type { DefTela } from "../registro";
import { useJanela } from "../../shell/mdi";
import { selecionar } from "./impressao/dados";
import { CheckList, ComboCadastro, ICONE_REL, JanelaRelatorio, ListaDupla, Periodo, telaPesquisa, useCadastros } from "./impressao/Dialogo";
import { COLUNAS_DISPONIVEIS, gerarImpressao, opcoesSalvas, type OpcoesCartao, type TipoImpressao } from "./impressao/CartaoPontoImpressao";
import { dataBr, validarPeriodo } from "./impressao/regras";
import { telaVisualizar, useAbrirRelatorio } from "./impressao/Relatorio";

function DialogoCartaoPonto() {
  // Aberto pela tela Cálculos (Imprimir): {funcionario_ids?, inicio?, fim?} com datas "AAAA-MM-DD".
  const { params } = useJanela();
  const idsPedidos = useMemo(() => (Array.isArray(params.funcionario_ids) ? (params.funcionario_ids as number[]) : null), [params]);
  const cad = useCadastros();
  const abrirRel = useAbrirRelatorio();
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [empresa, setEmpresa] = useState<number | "">("");
  const [departamento, setDepartamento] = useState<number | "">("");
  const [marcados, setMarcados] = useState<number[]>([]);
  const [tipo, setTipo] = useState<TipoImpressao>("cartao");
  const [op, setOp] = useState<OpcoesCartao | null>(null);
  const [idAcesso, setIdAcesso] = useState<number | null>(null);

  useEffect(() => {
    void opcoesSalvas().then(setOp);
    void dbListar("ultimo_acesso", undefined, "id").then(([u]) => {
      if (!u) return;
      setIdAcesso(Number(u.id));
      if (!params.inicio) {
        setDe(dataBr(u.calculos_data_ini));
        setAte(dataBr(u.calculos_data_fim));
      }
    });
    if (typeof params.inicio === "string" && typeof params.fim === "string") {
      setDe(dataBr(params.inicio));
      setAte(dataBr(params.fim));
    }
  }, [params]);

  const funcs = useMemo(() => (cad ? selecionar(cad, { empresa, departamento }) : []), [cad, empresa, departamento]);
  useEffect(() => setMarcados(funcs.map((f) => f.id).filter((id) => !idsPedidos || idsPedidos.includes(id))), [funcs, idsPedidos]);

  const alterar = (m: Partial<OpcoesCartao>) => setOp((o) => (o ? { ...o, ...m } : o));
  const cartao = tipo === "cartao", espelho = tipo === "espelho";

  async function ok() {
    const p = validarPeriodo(de, ate);
    if ("erro" in p) return avisar(p.erro);
    if (!op) return;
    const ids = funcs.map((f) => f.id).filter((id) => marcados.includes(id));
    if (!ids.length) return avisar("Selecione ao menos um funcionário.");
    if (!espelho && !op.colunas.length) return avisar("Selecione ao menos um campo para impressão.");
    if (idAcesso !== null) {
      await dbSalvar("ultimo_acesso", { id: idAcesso, miniatura: op.miniatura ? 1 : 0, incluir_mtb: op.termosMtb ? 1 : 0, relatorio_paisagem: op.paisagem ? 1 : 0 });
    }
    await dbSalvar("configs", { nome: "TotaisRodape", valor: op.totaisRodape ? "1" : "0" });
    await abrirRel(await gerarImpressao(tipo, ids, p.de, p.ate, op));
  }

  return (
    <JanelaRelatorio titulo="Cartão Ponto" aoOk={ok}>
      <Periodo de={de} ate={ate} aoMudar={(a, b) => { setDe(a); setAte(b); }} />
      <ComboCadastro tipo="empresa" cad={cad} valor={empresa} aoMudar={setEmpresa} largura={300} />
      <ComboCadastro tipo="departamento" cad={cad} valor={departamento} aoMudar={setDepartamento} largura={300} />
      <Linha rotulo="Funcionários" largura={110}>
        <CheckList itens={funcs.map((f) => [f.id, `${f.n_folha ?? ""} - ${f.nome}`])} marcados={marcados} aoMudar={setMarcados} largura={300} altura={110} />
      </Linha>
      <Linha rotulo="Tipo de relatório" largura={110}>
        <Selecao largura={300} valor={tipo} aoMudar={(v) => setTipo(v || "cartao")}
          opcoes={[["cartao", "Cartão Ponto"], ["extrato", "Extrato de totais"], ["espelho", "Espelho de Ponto (Portaria 1510)"]]} />
      </Linha>
      {op && (
        <div style={{ display: "flex", gap: 24, marginTop: 8 }}>
          <div style={{ opacity: espelho ? 0.5 : 1, pointerEvents: espelho ? "none" : undefined }}>
            <ListaDupla itens={COLUNAS_DISPONIVEIS.map((c) => [c, c])} selecionados={op.colunas} aoMudar={(colunas) => alterar({ colunas })} altura={150} largura={120} />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4, paddingTop: 16 }}>
            <b>Incluir no relatório</b>
            <Caixa marcado={op.termosMtb} desabilitado={!cartao} aoMudar={(v) => alterar({ termosMtb: v })}>Termos do MTB</Caixa>
            <Caixa marcado={op.miniatura} desabilitado={!cartao} aoMudar={(v) => alterar({ miniatura: v })}>Miniatura do horário</Caixa>
            <b style={{ marginTop: 6 }}>Opções</b>
            <Caixa marcado={op.paisagem} desabilitado={espelho} aoMudar={(v) => alterar({ paisagem: v })}>Modo paisagem</Caixa>
            <Caixa marcado={op.totaisRodape} desabilitado={!cartao} aoMudar={(v) => alterar({ totaisRodape: v })}>Totais no rodapé</Caixa>
            <Caixa marcado={op.agruparDepartamento} desabilitado={tipo !== "extrato"} aoMudar={(v) => alterar({ agruparDepartamento: v })}>Agrupado por departamento</Caixa>
          </div>
        </div>
      )}
    </JanelaRelatorio>
  );
}

export const telas: DefTela[] = [
  telaVisualizar,
  telaPesquisa,
  { id: "rel-cartao-ponto", titulo: "Cartão Ponto", icone: ICONE_REL, largura: 600, altura: 640, componente: DialogoCartaoPonto },
];
