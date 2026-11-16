// Log de Informações (spec 05 §6.4): consulta, filtros, exportação (.csv) e limpeza de registros antigos.
import { useEffect, useState } from "react";
import { chamar, dbListar, type Registro } from "../../api";
import { Botao, CampoData, CampoHora, CampoNumero, Linha, Selecao } from "../../componentes/Campos";
import { horaValida, isoParaData } from "../../componentes/formato";
import { CabecalhoTela, Grid } from "../../componentes/Grid";
import { avisar, informar, mostrarErro, perguntar } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { sessao } from "../../sessao";
import type { DefTela } from "../registro";
import { baixarTexto, bit, coluna, dataBanco, opcoes, Painel, txt } from "./comum";
import { IconeLogs } from "./icones";
import { limitesPeriodo, logsXml } from "./regras";

const ICONE = <IconeLogs />;
type Filtros = { max: string; usuario: number | ""; de: string; ate: string; horaDe: string; horaAte: string };
const dataHora = (v: unknown) => `${isoParaData(v)} ${txt(v).slice(11, 19)}`;

function Logs() {
  const janela = useJanela();
  const [usuarios, setUsuarios] = useState<Registro[]>([]);
  const [acoes, setAcoes] = useState(new Map<number, string>());
  const [admin, setAdmin] = useState(false);
  const [filtros, setFiltros] = useState<Filtros>({ max: "100", usuario: "", de: "", ate: "", horaDe: "", horaAte: "" });
  const [rascunho, setRascunho] = useState<Filtros>(filtros);
  const [linhas, setLinhas] = useState<Registro[]>([]);
  const [sel, setSel] = useState(0);
  const [painel, setPainel] = useState<null | "filtros" | "limpar" | "salvar">(null);
  const [limparAte, setLimparAte] = useState("");
  const [ocupado, setOcupado] = useState("");

  async function carregar(f: Filtros, adm = admin) {
    try {
      const usuario = adm ? f.usuario : sessao.usuarioId; // não-administrador só vê os próprios registros
      const de = dataBanco(f.de) ?? null, ate = dataBanco(f.ate) ?? null;
      const max = Math.max(1, Number(f.max) || 100);
      // Consulta no banco com período e LIMIT (60 mil linhas no banco real), mais recentes primeiro — spec 05 §6.4.
      const args = { ...limitesPeriodo(de, ate, f.horaDe, f.horaAte), max, ...(usuario === "" ? {} : { usuario_id: usuario }) };
      setLinhas(await chamar<Registro[]>("manutencao", "listar_logs", args));
      setSel(0);
    } catch (e) {
      await mostrarErro(e);
    }
  }

  useEffect(() => {
    (async () => {
      const [us, ac] = await Promise.all([dbListar("usuarios", undefined, "id"), dbListar("logs_acoes")]);
      setUsuarios(us);
      setAcoes(new Map(ac.map((a) => [Number(a.id), txt(a.descricao)])));
      const adm = bit(us.find((u) => u.id === sessao.usuarioId)?.administrador);
      setAdmin(adm);
      await carregar(filtros, adm);
    })().catch(mostrarErro);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const nomeUsuario = (id: unknown) => txt(usuarios.find((u) => u.id === id)?.nome);
  const colunas = [
    coluna("Usuário", "usuario_id", 200, nomeUsuario),
    coluna("Descrição", "acao_id", 235, (v) => acoes.get(Number(v)) ?? ""),
    coluna("OBS", "obs", 200),
    coluna("Data/Hora", "data_hora", 130, dataHora),
  ];

  function salvar(xml: boolean) {
    setPainel(null);
    const dados = linhas.map((r) => [nomeUsuario(r.usuario_id), acoes.get(Number(r.acao_id)) ?? "", txt(r.obs), dataHora(r.data_hora)]);
    if (xml) return baixarTexto("log-informacoes.xml", logsXml(dados), "application/xml");
    const csv = [["Usuário", "Descrição", "OBS", "Data/Hora"], ...dados].map((l) => l.map((c) => `"${c.replace(/"/g, '""')}"`).join(";")).join("\r\n");
    baixarTexto("log-informacoes.csv", csv);
  }

  async function aplicarFiltros() {
    for (const [d, rot] of [[rascunho.de, "inicial"], [rascunho.ate, "final"]]) if (dataBanco(d) === undefined) return void (await avisar(`Data ${rot} inválida.`));
    for (const h of [rascunho.horaDe, rascunho.horaAte]) if (h && !horaValida(h)) return void (await avisar("Hora inválida."));
    setFiltros(rascunho);
    setPainel(null);
    await carregar(rascunho);
  }

  async function limpar() {
    const ate = dataBanco(limparAte);
    if (!ate) return void (await avisar("Informe uma data válida."));
    try {
      if (!(await perguntar(`Apagar os registros de log anteriores a ${limparAte}? Esta operação não pode ser desfeita.`, true))) return;
      setPainel(null);
      setOcupado("Apagando...");
      const n = await chamar<unknown>("manutencao", "limpar_logs", { antes_de: ate });
      await carregar(filtros);
      if (typeof n === "number") await informar(n ? `${n} registro(s) apagado(s).` : "Não há registros anteriores a esta data.");
    } catch (e) {
      await mostrarErro(e);
    } finally {
      setOcupado("");
    }
  }

  return (
    <>
      <CabecalhoTela icone={ICONE} titulo="Log de Informações" sub="Dados Gerais" direita={ocupado && <span>{ocupado}</span>} />
      <div style={{ display: "flex", flex: 1, minHeight: 0, paddingBottom: 8 }}>
        <div className="coluna-botoes">
          <Botao desabilitado={!linhas.length} aoClicar={() => setPainel("salvar")}>Salvar</Botao>
          <Botao desabilitado={!admin || !!ocupado} aoClicar={() => setPainel("limpar")}>Limpar</Botao>
          <Botao aoClicar={() => { setRascunho(filtros); setPainel("filtros"); }}>Filtros</Botao>
          <Botao aoClicar={() => janela.fechar()}>Fechar</Botao>
        </div>
        <div style={{ flex: 1, display: "flex", marginRight: 8 }}>
          <Grid linhas={linhas} colunas={colunas} selecionada={sel} aoSelecionar={setSel} estilo={{ flex: 1 }} />
        </div>
      </div>
      {painel === "filtros" && (
        <Painel titulo="Filtros" largura={430} altura={215} semFechar aoFechar={() => setPainel(null)}
          botoes={<><Botao padrao aoClicar={() => void aplicarFiltros()}>OK</Botao><Botao aoClicar={() => setPainel(null)}>Cancelar</Botao></>}>
          <Linha rotulo="Máximo de registros" largura={140}><CampoNumero largura={65} valor={rascunho.max} aoMudar={(x) => setRascunho({ ...rascunho, max: x })} /></Linha>
          <Linha rotulo="Usuário" largura={140}>
            <Selecao largura={230} valor={admin ? rascunho.usuario : sessao.usuarioId} desabilitado={!admin} vazio="Todos" opcoes={opcoes(usuarios, (u) => txt(u.nome))}
              aoMudar={(x) => setRascunho({ ...rascunho, usuario: x })} />
          </Linha>
          <Linha rotulo="Data" largura={140}><CampoData valor={rascunho.de} aoMudar={(x) => setRascunho({ ...rascunho, de: x })} /><span>até</span><CampoData valor={rascunho.ate} aoMudar={(x) => setRascunho({ ...rascunho, ate: x })} /></Linha>
          <Linha rotulo="Hora" largura={140}><CampoHora valor={rascunho.horaDe} aoMudar={(x) => setRascunho({ ...rascunho, horaDe: x })} /><span>até</span><CampoHora valor={rascunho.horaAte} aoMudar={(x) => setRascunho({ ...rascunho, horaAte: x })} /></Linha>
        </Painel>
      )}
      {painel === "salvar" && (
        <Painel titulo="Salvar" largura={300} altura={110} semFechar aoFechar={() => setPainel(null)}
          botoes={<><Botao padrao aoClicar={() => salvar(true)}>XML</Botao><Botao aoClicar={() => salvar(false)}>CSV</Botao><Botao aoClicar={() => setPainel(null)}>Cancelar</Botao></>}>
          <div>Formato do arquivo com os {linhas.length} registro(s) da lista:</div>
        </Painel>
      )}
      {painel === "limpar" && (
        <Painel titulo="Limpar registros" largura={330} altura={130} semFechar aoFechar={() => setPainel(null)}
          botoes={<><Botao padrao aoClicar={() => void limpar()}>OK</Botao><Botao aoClicar={() => setPainel(null)}>Cancelar</Botao></>}>
          <Linha rotulo="Apagar registros anteriores a" largura={190}><CampoData valor={limparAte} aoMudar={setLimparAte} /></Linha>
        </Painel>
      )}
    </>
  );
}

export const telas: DefTela[] = [
  { id: "mnu3USU_LOGS", titulo: "Log de Informações", largura: 928, altura: 548, icone: ICONE, redimensionavel: true, componente: Logs },
];
