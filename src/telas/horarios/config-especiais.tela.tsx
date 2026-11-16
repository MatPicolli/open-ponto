// Configurações Especiais (spec 05 §6.11): chaves da tabela `configs`; cada chave alterada grava log 63.
// Nomes de chaves INCERTOS no original seguem as PROPOSTAS da spec e os nomes já usados pelos outros módulos.
import { Settings2, TriangleAlert } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Botao, CampoHora, CampoTexto } from "../../componentes/Campos";
import { informar, mostrarErro, useOcupado } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import type { DefTela } from "../registro";
import { ListaSecoes, Marca, Painel, Radio, gravarConfigs, lerConfigs } from "./comum";
import { cfgBool, horaRelogio, sim } from "./util";

const ID = "mnu2CONFIG";
const SECOES = ["Gerais", "Adicional Noturno", "Nomes", "Cálculos", "Legislação"];
type Cfg = Record<string, string | null>;

const NOMES: [string, string][] = [
  ["Nome_Abono2", "Abono 2"], ["Nome_Abono3", "Abono 3"], ["Nome_Abono4", "Abono 4"],
  ["Nome_CalculosExtra", "Cálculos Extra"], ["Nome_CalculosFolga", "Cálculos Folga"], ["Nome_CalculosFeriado", "Cálculos Feriado"],
];
const NOMES_FUNC: [string, string][] = [
  ["Nome_NFolha", "Campo 'Nº Folha'"], ["Nome_Demissao", "Campo 'Demissão'"], ["Nome_MotivoDemissao", "Campo 'Motivo de Demissão'"],
  ["Nome_RG", "Campo 'RG'"], ["Nome_CPF", "Campo 'CPF'"], ["Nome_PIS", "Campo 'PIS'"], ["Nome_CTPS", "Campo 'CTPS'"],
];
const NOMES_END: [string, string][] = [["Nome_Estado", "Campo 'Estado'"], ["Nome_Cidade", "Campo 'Cidade'"], ["Nome_CidadePlural", "Plural de 'Cidade'"]];
const FILTROS: [string, string, string][] = [
  ["Filtro1Singular", "Filtro 1 - Singular", "Filtro 1"], ["Filtro1Plural", "Filtro 1 - Plural", "Filtro 1"],
  ["Filtro2Singular", "Filtro 2 - Singular", "Filtro 2"], ["Filtro2Plural", "Filtro 2 - Plural", "Filtro 2"],
];
const LEGISLACOES: [string, string][] = [
  ["CLT Brasileira + Portaria 1510", "Segue a CLT e a Portaria 1510 do MTE; permite imprimir o Termo de Responsabilidade e Atestado Técnico."],
  ["Outra orientação", "Para empresas com acordo ou regimento próprio no lugar da CLT; libera os tipos de controle de acesso nos horários."],
  ["Ponto para equipamentos cartográficos", "Sem importação de batidas nem recursos da Portaria 1510; as batidas são lançadas à mão para o cálculo."],
];

function ConfigEspeciais() {
  const janela = useJanela();
  const [orig, setOrig] = useState<Cfg | null>(null);
  const [c, setC] = useState<Cfg>({});
  const [secao, setSecao] = useState(0);
  const [painel, setPainel] = useState<"filtros" | "func" | "end" | null>(null);
  const { ocupado, executar } = useOcupado();
  useEffect(() => { lerConfigs().then((o) => { setOrig(o); setC(o); }).catch(mostrarErro); }, []);

  const set = (k: string, v: string | null) => setC((x) => ({ ...x, [k]: v }));
  const txt = (k: string, padrao = "") => c[k] ?? padrao;
  const ck = (k: string, texto: ReactNode, padrao = false, desab = false) => (
    <Marca marcado={k in c && c[k] != null ? sim(c[k]) : padrao} desabilitado={desab} aoMudar={(v) => set(k, cfgBool(v))}>{texto}</Marca>
  );
  const campoTexto = (k: string, rotulo: string, largura = 105, padrao = "", largRotulo = 170) => (
    <div className="linha-campo" key={k}><span style={{ width: largRotulo }}>{rotulo}</span><CampoTexto largura={largura} valor={txt(k, padrao)} aoMudar={(v) => set(k, v)} /></div>
  );
  const botaoMais = (aoClicar: () => void) => <button className="botao" style={{ minWidth: 0, width: 20, height: 18, padding: 0, marginLeft: 8 }} onClick={aoClicar}>...</button>;
  // "Habilitar ponto 10 batidas": a chave nova é Ponto10Batidas; a legada (Hora_completo) só serve de valor inicial.
  const ponto10 = c.Ponto10Batidas != null ? sim(c.Ponto10Batidas) : sim(c.Hora_completo);
  const exNotModo = Number(c.ExNotModo ?? 0);

  async function concluir() {
    await executar(async () => {
      for (const k of ["Ad_Noturno1", "Ad_Noturno2", "ExNotLimite"]) {
        if (c[k] && !horaRelogio(String(c[k]))) return void (await informar(`Adicional Noturno: hora inválida (${c[k]}).`));
      }
      if (c.JanelamentoFechamento && !/^\d+$/.test(c.JanelamentoFechamento)) return void (await informar("Janelamento do fechamento: informe um número inteiro."));
      if (c.NotReduzido && !/^\d+(,\d+)?$/.test(c.NotReduzido)) return void (await informar("Valor do Adicional Noturno Reduzido inválido (ex.: 52,5)."));
      await gravarConfigs(c, orig ?? {});
      janela.fechar();
    });
  }

  if (!orig) return null;
  const conteudo: ReactNode[] = [
    <>
      <Marca marcado={ponto10} aoMudar={(v) => set("Ponto10Batidas", cfgBool(v))}>Habilitar ponto de 10 batidas</Marca>
      {ck("DesabilitarFormatoCNPJ", "Desabilitar formato CNPJ")}
      {ck("QuatroHorariosFuncionario", "4 horários por funcionário")}
      {ck("ReceberSomenteArquivo", "Receber somente de arquivo texto")}
      {ck("SugerirNFolhaMultiEmpresa", "Sugerir nº folha para multi-empresa")}
      {ck("Alocar_Batidas_Comp", "Alocar batidas para horários com Compensado")}
      {ck("HistoricoAvancadoBatidas", "Histórico avançado de batidas")}
      <div style={{ display: "flex", alignItems: "flex-start" }}>
        {ck("FiltrosAvancados", "Filtros avançados em funcionários")}
        {botaoMais(() => setPainel("filtros"))}
      </div>
      {ck("InvisivelMaster", "Tornar invisível funcionários com a opção MASTER")}
      <div style={{ marginTop: 30 }}>Configuração Especial</div>
      <CampoTexto largura={250} valor={txt("TDR_Config")} aoMudar={(v) => set("TDR_Config", v)} />
    </>,
    <>
      <div className="linha-campo" style={{ marginBottom: 4 }}>
        <span style={{ width: 70 }}>Período</span>
        <CampoHora valor={txt("Ad_Noturno1", "22:00")} aoMudar={(v) => set("Ad_Noturno1", v)} /><span>até</span>
        <CampoHora valor={txt("Ad_Noturno2", "05:00")} aoMudar={(v) => set("Ad_Noturno2", v)} />
      </div>
      {ck("NotIndependenteTolerancia", "Independente da tolerância")}
      {ck("NotAteUltimaBatida", "Calcular NOT até a última batida")}
      <div className="linha-campo" style={{ margin: "6px 0 8px" }}>
        <span style={{ width: 240 }}>Valor do Adicional Noturno Reduzido</span>
        <CampoTexto largura={55} valor={txt("NotReduzido")} aoMudar={(v) => /^[\d,]*$/.test(v) && set("NotReduzido", v)} />
      </div>
      {ck("NotReduzidoExtras", "Aplicar também em extras noturnas")}
      {ck("NotSepararReduzido", "Separar cálculo reduzido noturno")}
      {ck("ExNotSepararReduzido", "Separar cálculo reduzido de extras noturnas")}
      {ck("AbonarFaltasReduzidas", "Abonar faltas com horas reduzidas")}
      <div className="hz-subtitulo" style={{ marginTop: 12 }}>Calcular extra noturna</div>
      <div style={{ marginLeft: 16 }}>
        <Radio nome="exnot" marcado={exNotModo === 1} aoMarcar={() => set("ExNotModo", "1")}>Até a última batida</Radio>
        <div className="linha-campo" style={{ marginLeft: 20, marginBottom: 6 }}>
          <label style={{ display: "inline-flex", gap: 4, alignItems: "center", color: exNotModo === 1 ? undefined : "#a0a0a0" }}>
            <input type="checkbox" disabled={exNotModo !== 1} checked={!!c.ExNotLimite} onChange={(e) => set("ExNotLimite", e.target.checked ? "05:00" : null)} />Limitado até
          </label>
          <CampoHora desabilitado={exNotModo !== 1 || !c.ExNotLimite} valor={txt("ExNotLimite")} aoMudar={(v) => set("ExNotLimite", v)} />
        </div>
        <Radio nome="exnot" marcado={exNotModo !== 1} aoMarcar={() => set("ExNotModo", "0")}>Até final do AD.NOT.</Radio>
      </div>
    </>,
    <>
      {NOMES.map(([k, r]) => campoTexto(k, r))}
      <div style={{ height: 28 }} />
      <div className="link" style={{ marginBottom: 6 }} onClick={() => setPainel("func")}>Dados Funcionário</div>
      <div className="link" onClick={() => setPainel("end")}>Dados Endereço</div>
    </>,
    <>
      {ck("PreencherFolga", "Preencher FOLGA quando dia estiver em branco")}
      {ck("ListarTodosFuncionarios", "Listar todos os funcionários automaticamente ao abrir telas de relatórios quando acima de 200 funcionários")}
      {ck("PreencherExtra", "Preencher EXTRA quando dia estiver em branco e configurado como extra")}
      {ck("DsrFolgaEscalaMensal", "Gerar DSR quando o dia estiver configurado como folga em escala mensal")}
      <div className="linha-campo" style={{ marginTop: 10 }}>
        <span style={{ width: 180 }}>Janelamento do fechamento</span>
        <CampoTexto largura={55} valor={txt("JanelamentoFechamento")} aoMudar={(v) => /^\d*$/.test(v) && set("JanelamentoFechamento", v)} />
      </div>
    </>,
    <>
      <div className="hz-subtitulo" style={{ marginBottom: 14 }}>Sistema orientado pela legislação</div>
      {LEGISLACOES.map(([t, ajuda], i) => (
        <div key={t} style={{ marginLeft: 16, marginBottom: 12 }}>
          <Radio nome="legislacao" marcado={Number(c.Legislacao ?? 0) === i} aoMarcar={() => set("Legislacao", String(i))}>{t}</Radio>
          <div style={{ marginLeft: 20, marginTop: -6 }}>{ajuda}</div>
        </div>
      ))}
    </>,
  ];

  const painelNomes = (titulo: string, itens: [string, string][], altura: number) => (
    <Painel titulo={titulo} largura={320} altura={altura} aoFechar={() => setPainel(null)} rodape={<Botao aoClicar={() => setPainel(null)}>Fechar</Botao>}>
      {itens.map(([k, r]) => campoTexto(k, r))}
    </Painel>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: "6px 10px 0", position: "relative" }}>
      <div style={{ display: "flex", gap: 8, alignItems: "flex-start", marginBottom: 8 }}>
        <TriangleAlert size={30} color="#000" fill="#f5c400" />
        <div><b>ATENÇÃO</b><div>Configurações feitas de maneira ERRADA causam danos no sistema.</div></div>
      </div>
      <div style={{ display: "flex", gap: 6, flex: 1, minHeight: 0 }}>
        <ListaSecoes itens={SECOES} sel={secao} aoSelecionar={setSecao} largura={148} />
        <div className="hz-conteudo" style={{ padding: "20px 14px" }}>{conteudo[secao]}</div>
      </div>
      <div className="rodape-botoes" style={{ padding: "8px 0" }}>
        <Botao padrao desabilitado={ocupado} aoClicar={() => void concluir()}>Concluir</Botao>
        <Botao aoClicar={() => janela.fechar()}>Cancelar</Botao>
        <span style={{ flex: 1 }} />
        <Botao largura={180} aoClicar={() => janela.abrir("modelos-equipamento")}>Modelos de Equipamentos</Botao>
      </div>
      {painel === "filtros" && (
        <Painel titulo="Configuração dos filtros" largura={320} altura={205} aoFechar={() => setPainel(null)} rodape={<Botao aoClicar={() => setPainel(null)}>Fechar</Botao>}>
          {FILTROS.map(([k, r, padrao]) => campoTexto(k, r, 170, padrao, 120))}
        </Painel>
      )}
      {painel === "func" && painelNomes("Dados Funcionário", NOMES_FUNC, 265)}
      {painel === "end" && painelNomes("Dados Endereço", NOMES_END, 150)}
    </div>
  );
}

export const telas: DefTela[] = [
  { id: ID, titulo: "Configurações Especiais", icone: <Settings2 size={16} />, largura: 545, altura: 430, componente: ConfigEspeciais },
];
