// Manutenção > Arquivar Cálculos (spec 06 §10, spec 02 §12).
import { Lock } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { chamar } from "../../api";
import { Botao, CampoData, Linha, Opcao } from "../../componentes/Campos";
import { agoraIso, dataParaIso, isoParaData } from "../../componentes/formato";
import { CabecalhoTela, Grid } from "../../componentes/Grid";
import { sessao } from "../../sessao";
import { avisar, informar, mostrarErro, perguntar, useOcupado } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import type { DefTela } from "../registro";
import { Painel } from "./comum";

const icone = <Lock size={30} color="#d4a017" />;
type Periodo = { id: number; data_inicio: string; data_fim: string; alt_data: string | null; usuario: string | null };
type Resultado = { confirmar?: string; inicio: string; fim: string; funcionarios?: number; erros?: string[] };

function Arquivar() {
  const j = useJanela();
  const [data, setData] = useState("");
  const { ocupado, executar } = useOcupado();

  async function ok() {
    const antes_de = dataParaIso(data);
    if (!antes_de) return void (await avisar("Data inválida."));
    if (!(await perguntar(`Os cálculos anteriores a ${data} serão gravados e não poderão mais ser alterados. Continuar?`, true))) return;
    const args = { antes_de, usuario_id: sessao.usuarioId, agora: agoraIso() };
    await executar(async () => {
      let r = await chamar<Resultado>("manutencao", "arquivar_calculos", args);
      if (r.confirmar) {
        if (!(await perguntar(r.confirmar))) return;
        r = await chamar<Resultado>("manutencao", "arquivar_calculos", { ...args, confirmado: true });
      }
      const erros = r.erros?.length ? `\n\nNão foi possível calcular ${r.erros.length} funcionário(s):\n${r.erros.slice(0, 10).join("\n")}` : "";
      await informar(`Cálculos arquivados de ${isoParaData(r.inicio)} a ${isoParaData(r.fim)} (${r.funcionarios} funcionário(s)).${erros}`);
      j.fechar(true);
    });
  }

  return (
    <>
      <CabecalhoTela icone={icone} titulo="Arquivar Cálculos" />
      <Painel>
        <div className="man-texto">
          O sistema pode gravar dados de cálculos de modo que estes fiquem arquivados e não sejam permitidas alterações sobre eles,
          mantendo assim sua originalidade.
        </div>
        <div style={{ marginTop: 14 }}>
          <Linha rotulo="Arquivar dados antes de" largura={170}><CampoData valor={data} aoMudar={setData} autoFocus /></Linha>
        </div>
        <span className="link" onClick={() => void j.abrirModal("mnu2ARQUIVAR_CALCULOS:periodos")}>Visualizar períodos já arquivados</span>
        <div className="man-texto" style={{ marginTop: 14 }}>
          Por questões de segurança, somente usuários administradores podem alterar estas configurações
        </div>
      </Painel>
      <div className="rodape-botoes">
        <Botao padrao desabilitado={ocupado} aoClicar={() => void ok()}>OK</Botao>
        <Botao desabilitado={ocupado} aoClicar={() => j.fechar()}>Cancelar</Botao>
      </div>
    </>
  );
}

function Periodos() {
  const j = useJanela();
  const [lista, setLista] = useState<Periodo[]>([]);
  const [sel, setSel] = useState(0);
  const carregar = useCallback(() => chamar<Periodo[]>("manutencao", "periodos_arquivados").then(setLista).catch(mostrarErro), []);
  useEffect(() => { void carregar(); }, [carregar]);

  async function excluir() {
    if (!lista.length) return void (await avisar("Não há períodos arquivados."));
    const ultimo = lista.reduce((a, b) => (b.data_fim > a.data_fim ? b : a));
    if (await j.abrirModal("mnu2ARQUIVAR_CALCULOS:excluir", { inicio: ultimo.data_inicio, fim: ultimo.data_fim })) await carregar();
  }

  return (
    <>
      <CabecalhoTela icone={icone} titulo="Arquivar Cálculos" sub="Períodos Arquivados" />
      <div style={{ flex: 1, display: "flex", margin: "0 12px" }}>
        <Grid
          linhas={lista}
          selecionada={sel}
          aoSelecionar={setSel}
          estilo={{ flex: 1 }}
          colunas={[
            { titulo: "Data Início", largura: 80, valor: (p) => isoParaData(p.data_inicio) },
            { titulo: "Data Fim", largura: 80, valor: (p) => isoParaData(p.data_fim) },
            { titulo: "Data do Arquivamento", largura: 146, valor: (p) => (p.alt_data ? `${isoParaData(p.alt_data)} ${p.alt_data.slice(11, 19)}` : "") },
            { titulo: "Usuário", largura: 232, valor: (p) => p.usuario ?? "" },
          ]}
        />
      </div>
      <div className="rodape-botoes">
        <span className="link" onClick={() => void excluir()}>Excluir períodos arquivados</span>
        <span style={{ flex: 1 }} />
        <Botao aoClicar={() => j.fechar()}>Fechar</Botao>
      </div>
    </>
  );
}

function Excluir() {
  const j = useJanela();
  const { inicio, fim } = j.params as { inicio: string; fim: string };
  const [todos, setTodos] = useState(false);
  const { ocupado, executar } = useOcupado();
  async function ok() {
    const texto = todos ? "todos os períodos arquivados" : `o período arquivado de ${isoParaData(inicio)} até ${isoParaData(fim)}`;
    if (!(await perguntar(`Confirma a exclusão de ${texto}? Os dias voltarão a ser calculados e poderão ser alterados.`, true))) return;
    const r = await executar(() => chamar("manutencao", "desarquivar", { todos, usuario_id: sessao.usuarioId, agora: agoraIso() }));
    if (r !== undefined) j.fechar(true);
  }
  return (
    <div style={{ padding: "10px 14px", display: "flex", flexDirection: "column", gap: 8, height: "100%" }}>
      <div className="secao-titulo">Excluir Períodos Arquivados</div>
      <Opcao nome="excluir-arq" marcado={!todos} aoMarcar={() => setTodos(false)}>
        <span>Excluir último período<br />{isoParaData(inicio)} até {isoParaData(fim)}</span>
      </Opcao>
      <Opcao nome="excluir-arq" marcado={todos} aoMarcar={() => setTodos(true)}>Excluir todos os períodos</Opcao>
      <div className="rodape-botoes" style={{ padding: 0, marginTop: "auto" }}>
        <Botao padrao desabilitado={ocupado} aoClicar={() => void ok()}>OK</Botao>
        <Botao desabilitado={ocupado} aoClicar={() => j.fechar()}>Cancelar</Botao>
      </div>
    </div>
  );
}

export const telas: DefTela[] = [
  { id: "mnu2ARQUIVAR_CALCULOS", titulo: "Arquivar Cálculos", icone: <Lock size={16} />, largura: 440, altura: 300, componente: Arquivar },
  { id: "mnu2ARQUIVAR_CALCULOS:periodos", titulo: "Arquivar Cálculos", icone: <Lock size={16} />, largura: 640, altura: 500, redimensionavel: true, componente: Periodos },
  { id: "mnu2ARQUIVAR_CALCULOS:excluir", titulo: "Excluir Períodos Arquivados", icone: <Lock size={16} />, largura: 270, altura: 190, componente: Excluir },
];
