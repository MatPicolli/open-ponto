// Comunicação: Enviar e Receber (spec 06 §4), Receber de Arquivo AFD (§6), Receber de Arquivo texto (§5)
// e Status da Bobina (§12). Sem plugin de diálogo de arquivos: os caminhos são digitados.
import { ArrowLeftRight, CircleDot, FileDown, FolderInput, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { chamar, dbListar, type Registro } from "../../api";
import { Botao, Caixa, CampoNumero, CampoTexto, Linha, Selecao } from "../../componentes/Campos";
import { CabecalhoTela, Grid } from "../../componentes/Grid";
import { avisar, informar, mostrarErro } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { registrarLog } from "../../sessao";
import type { DefTela } from "../registro";
import { type Opcao, configLigada, equipamentos, gravarConfig, lerConfig } from "./dados";
import { situacaoEnvio } from "./regras";
import { baixarTexto } from "../cadastros2/comum";
import { CampoDia } from "./ui";
import { PainelComunicando, useComunicacao } from "../../componentes/Comunicando";
import "./movimentacoes.css";

const agora = () => new Date().toTimeString().slice(0, 8);
const TEMP_INDISPONIVEL = "A tabela temporária de batidas ainda não é suportada pelo módulo de importação.";

type ResultadoImportacao = { lidos?: number; importados?: number; duplicados?: number; rejeitados?: number; nao_encontrados?: number; arquivo_rejeitados?: string | null; ultimo_nsr?: unknown };

function somar(a: ResultadoImportacao, b: ResultadoImportacao): ResultadoImportacao {
  const n = (k: keyof ResultadoImportacao) => (Number(a[k]) || 0) + (Number(b[k]) || 0);
  return { lidos: n("lidos"), importados: n("importados"), duplicados: n("duplicados"), rejeitados: n("rejeitados"), nao_encontrados: n("nao_encontrados"), arquivo_rejeitados: b.arquivo_rejeitados ?? a.arquivo_rejeitados };
}
const resumo = (r: ResultadoImportacao) =>
  `Importação concluída. Lidos: ${r.lidos ?? 0}. Importados: ${r.importados ?? 0}. Já importados: ${r.duplicados ?? 0}. Rejeitados: ${r.rejeitados ?? 0}.` +
  (r.nao_encontrados ? `\nNúmeros não encontrados: ${r.nao_encontrados}.` : "") +
  (r.rejeitados && r.arquivo_rejeitados ? `\nAs batidas rejeitadas foram gravadas em:\n${r.arquivo_rejeitados}` : "");

/** Checkboxes "Não renomear / Alocar / Tabela temporária" comuns às telas de recebimento. */
function OpcoesRecebimento(p: { renomear?: [boolean, (v: boolean) => void]; alocar: [boolean, (v: boolean) => void]; tempPrimeiro?: boolean }) {
  const temp = <Linha><span title={TEMP_INDISPONIVEL}><Caixa marcado={false} desabilitado aoMudar={() => {}}>Salvar batidas em tabela temporária</Caixa></span></Linha>;
  return (
    <>
      {p.renomear && <Linha><Caixa marcado={p.renomear[0]} aoMudar={p.renomear[1]}>Não renomear o arquivo após importação</Caixa></Linha>}
      {p.tempPrimeiro && temp}
      <Linha><span title="Esta opção substitui as marcações existentes no dia."><Caixa marcado={p.alocar[0]} aoMudar={p.alocar[1]}>Alocar batidas</Caixa></span></Linha>
      {!p.tempPrimeiro && temp}
    </>
  );
}

// ---------- Enviar e Receber ----------

function EnviarReceber() {
  const janela = useJanela();
  const [equips, setEquips] = useState<Opcao[]>([]);
  const [equip, setEquip] = useState<number | "">("");
  const [alocar, setAlocar] = useState(false);
  const [status, setStatus] = useState<string[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const com = useComunicacao();
  const log = (m: string) => setStatus((s) => [...s, `${agora()} ${m}`]);
  // Fechar a janela no meio da comunicação é bloqueado (spec 06 §4): use Cancelar.
  useEffect(() => janela.aoFechar(() => !com.ativo), [com.ativo]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void (async () => {
      try {
        const [es, ult, aloc] = await Promise.all([equipamentos(), lerConfig("ComunicacaoEquipamento"), lerConfig("Alocar_Batidas")]);
        setEquips(es);
        setEquip(es.find(([id]) => String(id) === ult)?.[0] ?? es[0]?.[0] ?? "");
        setAlocar(configLigada(aloc));
      } catch (e) { await mostrarErro(e); }
    })();
  }, []);

  async function receber() {
    if (equip === "") return void (await avisar("Selecione o equipamento."));
    const nome = equips.find(([id]) => id === equip)?.[1] ?? "";
    setOcupado(true);
    try {
      await gravarConfig("ComunicacaoEquipamento", String(equip));
      await registrarLog(97, `ID ${equip}`);
      log(`Conectando ao equipamento ${nome}...`);
      const r = await com.executar(() => chamar<{ registros: number; ultimo_nsr: unknown; arquivo: string | null }>("rep", "receber", { equipamento_id: equip }));
      log(`${r.registros ?? 0} registro(s) recebido(s). Último NSR: ${r.ultimo_nsr ?? "-"}`);
      let imp: ResultadoImportacao = {};
      if (r.arquivo && r.registros) {
        log("Importando registros...");
        imp = await chamar<ResultadoImportacao>("afd", "importar_afd", { caminho: r.arquivo, equipamento_id: equip, verificar_crc: true, alocar });
      }
      log(`Coleta concluída: ${r.registros ?? 0} recebidos, ${imp.importados ?? 0} importados, ${imp.rejeitados ?? 0} rejeitados`);
      await registrarLog(98, `ID ${equip}`);
      await informar("Coleta concluída com êxito" + (imp.rejeitados && imp.arquivo_rejeitados ? `\n\nAs batidas rejeitadas foram gravadas em:\n${imp.arquivo_rejeitados}` : ""));
    } catch (e) {
      log(`${String(e) === "Processo cancelado" ? "" : "Erro: "}${String(e)}`);
      if (String(e) === "Processo cancelado") await informar("Processo cancelado. Nenhuma batida foi gravada; a próxima coleta recebe tudo de novo.");
      else await mostrarErro(e);
    } finally { setOcupado(false); }
  }

  async function enviar() {
    if (equip === "") return void (await avisar("Selecione o equipamento."));
    await janela.abrirModal("mnu3ENVIAR_RECEBER:enviar", { equipamento_id: equip, nome: equips.find(([id]) => id === equip)?.[1] ?? "" });
  }

  return (
    <div className="mov">
      <CabecalhoTela icone={<ArrowLeftRight size={30} color="#2e9b2e" />} titulo="Enviar e Receber" />
      <div style={{ display: "flex", gap: 16, flex: 1, minHeight: 0, padding: "0 12px" }}>
        <div style={{ flex: 1 }}>
          <div>Equipamento</div>
          <Selecao valor={equip} estilo={{ width: "100%" }} opcoes={equips} desabilitado={ocupado} aoMudar={setEquip} />
          <div style={{ marginTop: 6 }}><OpcoesRecebimento tempPrimeiro alocar={[alocar, setAlocar]} /></div>
        </div>
        <div style={{ width: 180, display: "flex", flexDirection: "column" }}>
          <div>Status</div>
          <textarea className="campo mov-status" readOnly value={status.join("\n")} />
        </div>
      </div>
      <PainelComunicando comunicacao={com} rotulo="batidas recebidas" />
      <div className="rodape-botoes direita">
        <Botao desabilitado={ocupado} aoClicar={() => void enviar()}>Enviar</Botao>
        <Botao desabilitado={ocupado} aoClicar={() => void receber()}>Receber</Botao>
        <Botao desabilitado={ocupado} aoClicar={() => janela.fechar()}>Fechar</Botao>
      </div>
    </div>
  );
}

/** Diálogo "Enviar dados" (spec 06 §4.2). */
function EnviarDados() {
  const janela = useJanela();
  const { equipamento_id, nome } = janela.params as { equipamento_id: number; nome: string };
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => janela.definirTitulo(`${nome} | Enviar dados`), []); // eslint-disable-line react-hooks/exhaustive-deps
  async function dataHora() {
    setOcupado(true);
    try {
      await chamar("rep", "ajustar_data_hora", { equipamento_id });
      await informar("Data e hora enviada com êxito");
    } catch (e) { await mostrarErro(e); } finally { setOcupado(false); }
  }
  const link = (texto: string, f: () => void) => <div style={{ padding: "6px 0" }}><span className={ocupado ? undefined : "link"} onClick={() => !ocupado && f()}>{texto}</span></div>;
  return (
    <div className="mov-dialogo">
      <div className="titulo-dlg">Enviar dados</div>
      {link("Enviar funcionários", () => void janela.abrirModal("mnu3ENVIAR_RECEBER:funcionarios", { equipamento_id }))}
      {link("Enviar data e hora", () => void dataHora())}
      {ocupado && <div className="aviso">Comunicando...</div>}
      <div className="rodape-botoes direita" style={{ padding: "8px 0 0", marginTop: "auto" }}><Botao desabilitado={ocupado} aoClicar={() => janela.fechar()}>Fechar</Botao></div>
    </div>
  );
}

type ItemEnvio = { f: Registro; situacao: "I" | "A" | "E"; marcado: boolean };

/** Lista de envio de funcionários (spec 06 §4.2.1). */
function ListaEnvio() {
  const janela = useJanela();
  const { equipamento_id } = janela.params as { equipamento_id: number };
  const [itens, setItens] = useState<ItemEnvio[]>([]);
  const [todos, setTodos] = useState<Registro[]>([]);
  const [sel, setSel] = useState(0);
  const [situacao, setSituacao] = useState<"I" | "A" | "E" | "">("");
  const [ocupado, setOcupado] = useState(false);
  const com = useComunicacao();
  useEffect(() => janela.aoFechar(() => !com.ativo), [com.ativo]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void (async () => {
      try {
        const [fs, envios, naoBloq] = await Promise.all([dbListar("funcionarios", undefined, "nome"), dbListar("ultimo_envio_rep", { equipamento_id }), lerConfig("Nao_Enviar_Bloqueados")]);
        const hoje = new Date().toISOString().slice(0, 10);
        const pis = (x: unknown) => String(x ?? "").replace(/\D/g, "").replace(/^0+/, "");
        const lista = fs.filter((f) => !(configLigada(naoBloq) && f.invisivel));
        setTodos(lista);
        // Lista do backend (documento PIS/CPF conforme o equipamento); sem ela, cálculo local por PIS.
        const doBackend = await chamar<{ funcionario_id: number | null; n_identificador?: string; nome?: string; documento?: string; status?: string }[]>("rep", "lista_envio", { equipamento_id }).catch(() => null);
        if (doBackend) return setItens(doBackend.flatMap((x) => x.status === "I" || x.status === "A" || x.status === "E"
          ? [{ f: { id: x.funcionario_id, n_identificador: x.n_identificador, nome: x.nome, n_pis: x.documento }, situacao: x.status, marcado: true }] : []));
        setItens(lista.flatMap((f) => {
          const s = situacaoEnvio(f, envios.find((e) => pis(e.funcionario_pis) === pis(f.n_pis)), hoje);
          return s ? [{ f, situacao: s, marcado: true }] : [];
        }));
      } catch (e) { await mostrarErro(e); }
    })();
  }, [equipamento_id]);

  function adicionarTodos() {
    const ja = new Set(itens.map((i) => i.f.id));
    setItens([...itens, ...todos.filter((f) => !ja.has(f.id) && !f.invisivel).map((f): ItemEnvio => ({ f, situacao: "A", marcado: true }))]);
  }

  async function enviar() {
    const marcados = itens.filter((i) => i.marcado);
    if (!marcados.length) return void (await avisar("Nenhum funcionário marcado."));
    // A validação (PIS/CPF, Nº Identificador) e a recusa do equipamento vêm do backend em `rejeitados`
    // (`erros` são só textos; a falha geral vem em `erro`).
    const rejeitados: Rejeitado[] = [];
    let ok = true;
    setOcupado(true);
    try {
      for (const excluir of [false, true]) {
        const grupo = marcados.filter((i) => (i.situacao === "E") === excluir);
        // Exclusão pendente sem funcionário cadastrado (ex.: PIS antigo) vai pelo documento.
        const funcionario_ids = grupo.filter((i) => i.f.id != null).map((i) => i.f.id);
        const documentos = grupo.filter((i) => i.f.id == null).map((i) => String(i.f.n_pis ?? ""));
        if (!funcionario_ids.length && !documentos.length) continue;
        const r = await com.executar(() => chamar<{ rejeitados?: Rejeitado[]; erro?: string | null }>("rep", "enviar_funcionarios", { equipamento_id, funcionario_ids, documentos, excluir }));
        rejeitados.push(...(r?.rejeitados ?? []));
        if (r?.erro) throw r.erro;
      }
    } catch (e) { ok = false; await mostrarErro(e); } finally { setOcupado(false); }
    if (rejeitados.length) await janela.abrirModal("mnu3ENVIAR_RECEBER:rejeitados", { rejeitados });
    else if (ok) await informar("Funcionários enviados com êxito");
    if (ok) janela.fechar(true);
  }

  const alternar = (i: number) => setItens(itens.map((x, k) => (k === i ? { ...x, marcado: !x.marcado } : x)));
  return (
    <div className="mov-dialogo">
      <Grid linhas={itens} selecionada={sel} aoSelecionar={setSel} aoAbrir={alternar} estilo={{ flex: 1 }} colunas={[
        { titulo: "", largura: 26, valor: (x) => <input type="checkbox" checked={x.marcado} onChange={() => alternar(itens.indexOf(x))} /> },
        { titulo: "Nº Identificador", largura: 110, valor: (x) => String(x.f.n_identificador ?? "") },
        { titulo: "Nome", valor: (x) => String(x.f.nome ?? "") },
        { titulo: "PIS / CPF", largura: 110, valor: (x) => String(x.f.n_pis ?? "") },
        { titulo: "Situação", largura: 60, alinhar: "center", valor: (x) => x.situacao },
      ]} />
      <div className="rodape-botoes" style={{ padding: "8px 0 0", alignItems: "center" }}>
        <Botao desabilitado={ocupado} aoClicar={adicionarTodos}>Adicionar</Botao>
        <span style={{ marginLeft: 8 }}>Alterar situação de todos</span>
        <Selecao valor={situacao} largura={60} vazio="" opcoes={[["I", "I"], ["A", "A"], ["E", "E"]]}
          aoMudar={(v) => { setSituacao(v); if (v) setItens(itens.map((x) => (x.marcado && x.f.id != null ? { ...x, situacao: v } : x))); }} />
        <span style={{ flex: 1 }} />
        <Botao padrao desabilitado={ocupado} aoClicar={() => void enviar()}>Enviar</Botao>
        <Botao desabilitado={ocupado} aoClicar={() => janela.fechar()}>Fechar</Botao>
      </div>
      <PainelComunicando comunicacao={com} rotulo="funcionários enviados" />
    </div>
  );
}

type Rejeitado = { n_identificador?: string; nome?: string; documento?: string; motivo?: string };

/** "Lista de funcionários rejeitados" (spec 06 §4.2.1). */
function Rejeitados() {
  const janela = useJanela();
  const { rejeitados } = janela.params as { rejeitados: Rejeitado[] };
  const [sel, setSel] = useState(0);
  const salvar = () => baixarTexto("rejeitados.txt", rejeitados.map((x) => [x.n_identificador, x.nome, x.documento, x.motivo].map((c) => c ?? "").join(";")).join("\r\n"), "text/plain");
  return (
    <div className="mov-dialogo">
      <div style={{ marginBottom: 6 }}>Os seguintes registros não foram enviados pois foram negados pelo equipamento</div>
      <Grid linhas={rejeitados} selecionada={sel} aoSelecionar={setSel} estilo={{ flex: 1 }} colunas={[
        { titulo: "Nº Identificador", largura: 110, valor: (x) => x.n_identificador ?? "" },
        { titulo: "Nome", largura: 200, valor: (x) => x.nome ?? "" },
        { titulo: "Documento", largura: 110, valor: (x) => x.documento ?? "" },
        { titulo: "Motivo", valor: (x) => x.motivo ?? "" },
      ]} />
      <div className="rodape-botoes direita" style={{ padding: "8px 0 0" }}>
        <Botao aoClicar={salvar}>Salvar em arquivo</Botao>
        <Botao padrao aoClicar={() => janela.fechar()}>Fechar</Botao>
      </div>
    </div>
  );
}

// ---------- Receber de Arquivo AFD ----------

function ReceberAfd() {
  const janela = useJanela();
  const [arquivo, setArquivo] = useState("");
  const [naoRenomear, setNaoRenomear] = useState(false);
  const [alocar, setAlocar] = useState(false);
  const [equips, setEquips] = useState<Opcao[]>([]);
  const [equip, setEquip] = useState<number | "">("");
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const [a, n, al, es] = await Promise.all([lerConfig("ImpArquivoAFDNome"), lerConfig("ImpNaoArquivoAFDRenomear"), lerConfig("Alocar_Batidas"), equipamentos()]);
        setArquivo(a ?? ""); setNaoRenomear(configLigada(n)); setAlocar(configLigada(al)); setEquips(es);
      } catch (e) { await mostrarErro(e); }
    })();
  }, []);

  async function importar() {
    const arquivos = arquivo.split(";").map((s) => s.trim()).filter(Boolean);
    if (!arquivos.length) return void (await avisar("Selecione o arquivo AFD"));
    if (arquivos.some((a) => a.length > 255)) return void (await avisar("Arquivo AFD com nome muito extenso"));
    setOcupado(true);
    try {
      await Promise.all([gravarConfig("ImpArquivoAFDNome", arquivo), gravarConfig("ImpNaoArquivoAFDRenomear", naoRenomear ? "True" : "False")]);
      let total: ResultadoImportacao = {};
      for (const caminho of arquivos) {
        total = somar(total, await chamar<ResultadoImportacao>("afd", "importar_afd", { caminho, equipamento_id: equip === "" ? null : equip, verificar_crc: true, alocar, nao_renomear: naoRenomear }));
      }
      await informar(resumo(total));
    } catch (e) { await mostrarErro(e); } finally { setOcupado(false); }
  }

  return (
    <div className="mov">
      <CabecalhoTela icone={<FolderInput size={30} color="#d39a2a" />} titulo="Receber de Arquivo AFD" />
      <div style={{ padding: "0 12px", flex: 1 }}>
        <div>Arquivo AFD <span style={{ color: "#888" }}>(vários: separe por ";")</span></div>
        <CampoTexto valor={arquivo} aoMudar={setArquivo} estilo={{ width: "100%" }} />
        <div style={{ display: "flex", alignItems: "flex-start", marginTop: 4 }}>
          <div style={{ flex: 1 }}><OpcoesRecebimento renomear={[naoRenomear, setNaoRenomear]} alocar={[alocar, setAlocar]} /></div>
          <span title="Filtro de registros ainda não suportado pelo módulo de importação."><Botao desabilitado aoClicar={() => {}}>Filtrar</Botao></span>
        </div>
        <Linha rotulo="Associar ao REP"><Selecao valor={equip} vazio="Nenhum" largura={260} opcoes={equips} aoMudar={setEquip} /></Linha>
      </div>
      <div className="rodape-botoes direita">
        <Botao padrao desabilitado={ocupado} aoClicar={() => void importar()}>Importar</Botao>
        <Botao desabilitado={ocupado} aoClicar={() => janela.fechar()}>Fechar</Botao>
      </div>
    </div>
  );
}

// ---------- Receber de Arquivo (texto com layout) ----------

type Campo = { ativo?: boolean; ini: number; tam: number };
type Layout = {
  identificador: Campo & { campo: "n_identificador" | "n_folha" | "n_pis" };
  data: Campo & { formato: "DMA" | "MDA" | "AMD" };
  hora: Campo;
  equipamento: Campo; sentido: Campo & { palavra_entrada: string; palavra_saida: string };
  refeicao: Campo & { palavra: string }; liberado: Campo & { palavra: string }; funcao: Campo; nsr: Campo;
  filtro: { data_ini: string | null; data_fim: string | null; identificador: string | null };
};
const vazio = (): Campo => ({ ativo: false, ini: 0, tam: 0 });
const LAYOUT_PADRAO: Layout = {
  identificador: { campo: "n_identificador", ini: 0, tam: 0 }, data: { ini: 0, tam: 0, formato: "DMA" }, hora: { ini: 0, tam: 0 },
  equipamento: vazio(), sentido: { ...vazio(), palavra_entrada: "", palavra_saida: "" }, refeicao: { ...vazio(), palavra: "" },
  liberado: { ...vazio(), palavra: "" }, funcao: vazio(), nsr: vazio(), filtro: { data_ini: null, data_fim: null, identificador: null },
};
async function lerLayout(): Promise<Layout | null> {
  const t = await lerConfig("LayoutArquivoTexto");
  try { return t ? { ...LAYOUT_PADRAO, ...JSON.parse(t) } : null; } catch { return null; }
}

function ReceberArquivo() {
  const janela = useJanela();
  const [arquivo, setArquivo] = useState("");
  const [naoRenomear, setNaoRenomear] = useState(false);
  const [alocar, setAlocar] = useState(false);
  const [equips, setEquips] = useState<Opcao[]>([]);
  const [equip, setEquip] = useState<number | "">("");
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const [a, n, al, es] = await Promise.all([lerConfig("ImpArquivoNome"), lerConfig("ImpNaoArquivoRenomear"), lerConfig("Alocar_Batidas"), equipamentos()]);
        setArquivo(a ?? ""); setNaoRenomear(configLigada(n)); setAlocar(configLigada(al)); setEquips(es);
      } catch (e) { await mostrarErro(e); }
    })();
  }, []);

  async function importar() {
    if (!arquivo.trim()) return void (await avisar("Selecione o arquivo"));
    setOcupado(true);
    try {
      // Equipamento com modelo de arquivo próprio (tipo >= 100, Configurações Especiais › Modelos) usa o layout do modelo.
      const tipoEquip = equip === "" ? null : Number((await dbListar("equipamentos", { id: equip }))[0]?.tipo ?? 0);
      const modeloId = tipoEquip !== null && tipoEquip >= 100 ? tipoEquip : null;
      const layout = modeloId ? null : await lerLayout();
      if (!modeloId) {
        if (!layout) return void (await avisar("Você deve configurar o layout do arquivo primeiramente"));
        for (const [k, nome] of [["identificador", "do nº identificador"], ["data", "da data"], ["hora", "da hora"]] as const) {
          if (!layout[k].ini || !layout[k].tam) return void (await avisar(`Você deve configurar o posicionamento ${nome} corretamente`));
        }
      }
      await Promise.all([gravarConfig("ImpArquivoNome", arquivo), gravarConfig("ImpNaoArquivoRenomear", naoRenomear ? "True" : "False")]);
      const r = await chamar<ResultadoImportacao>("afd", "importar_texto", { caminho: arquivo.trim(), modelo_id: modeloId, layout, equipamento_id: equip === "" ? null : equip, alocar, nao_renomear: naoRenomear });
      await informar(resumo(r));
    } catch (e) { await mostrarErro(e); } finally { setOcupado(false); }
  }

  return (
    <div className="mov">
      <CabecalhoTela icone={<FolderInput size={30} color="#d39a2a" />} titulo="Receber de Arquivo" />
      <div style={{ padding: "0 12px", flex: 1 }}>
        <div>Arquivo</div>
        <CampoTexto valor={arquivo} aoMudar={setArquivo} estilo={{ width: "100%" }} />
        <div style={{ display: "flex", alignItems: "flex-start", marginTop: 4 }}>
          <div style={{ flex: 1 }}><OpcoesRecebimento renomear={[naoRenomear, setNaoRenomear]} alocar={[alocar, setAlocar]} /></div>
          <Botao aoClicar={() => void janela.abrirModal("receber-arquivo:layout")}>Configurar</Botao>
        </div>
        <div style={{ marginTop: 6 }}>Equipamento</div>
        <Selecao valor={equip} vazio="Conforme configurado no layout" largura={310} opcoes={equips} aoMudar={setEquip} />
      </div>
      <div className="rodape-botoes">
        <Botao padrao desabilitado={ocupado} aoClicar={() => void importar()}>Importar</Botao>
        <Botao desabilitado={ocupado} aoClicar={() => janela.fechar()}>Fechar</Botao>
        <span style={{ flex: 1 }} />
        <span title="O agendamento de recebimento ainda não está disponível."><Botao desabilitado aoClicar={() => {}}>Agendar</Botao></span>
      </div>
    </div>
  );
}

/** "Configuração do Layout" (spec 06 §5.2 / spec 04 B4.1), gravada em configs.LayoutArquivoTexto. */
function ConfigurarLayout() {
  const janela = useJanela();
  const [l, setL] = useState<Layout>(LAYOUT_PADRAO);
  useEffect(() => { void lerLayout().then((x) => x && setL(x)).catch(mostrarErro); }, []);
  const set = <K extends keyof Layout>(k: K, v: Partial<Layout[K]>) => setL((a) => ({ ...a, [k]: { ...a[k], ...v } }));
  const num = (v: number) => (v ? String(v) : "");

  function linha<K extends "identificador" | "data" | "hora" | "equipamento" | "sentido" | "refeicao" | "liberado" | "funcao" | "nsr">(k: K, rotulo: string, fixo: boolean, extra?: React.ReactNode) {
    const c = l[k] as Campo;
    const des = !fixo && !c.ativo;
    return (
      <Linha key={k}>
        <span style={{ width: 150 }}>{fixo ? rotulo : <Caixa marcado={!!c.ativo} aoMudar={(v) => set(k, { ativo: v } as Partial<Layout[K]>)}>{rotulo}</Caixa>}</span>
        Início <CampoNumero valor={num(c.ini)} largura={45} desabilitado={des} aoMudar={(v) => set(k, { ini: Number(v) || 0 } as Partial<Layout[K]>)} />
        Tamanho <CampoNumero valor={num(c.tam)} largura={45} desabilitado={des} aoMudar={(v) => set(k, { tam: Number(v) || 0 } as Partial<Layout[K]>)} />
        {extra}
      </Linha>
    );
  }

  async function concluir() {
    try { await gravarConfig("LayoutArquivoTexto", JSON.stringify(l)); janela.fechar(true); } catch (e) { await mostrarErro(e); }
  }
  return (
    <div className="mov-dialogo">
      <div className="titulo-dlg">Configuração do Layout</div>
      <Linha>
        <Selecao valor={l.identificador.campo} largura={145} opcoes={[["n_identificador", "Nº Identificador"], ["n_folha", "Nº Folha"], ["n_pis", "Nº PIS"]]} aoMudar={(v) => v && set("identificador", { campo: v })} />
        Início <CampoNumero valor={num(l.identificador.ini)} largura={45} aoMudar={(v) => set("identificador", { ini: Number(v) || 0 })} />
        Tamanho <CampoNumero valor={num(l.identificador.tam)} largura={45} aoMudar={(v) => set("identificador", { tam: Number(v) || 0 })} />
      </Linha>
      {linha("data", "Data", true, <Selecao valor={l.data.formato} largura={110} opcoes={[["DMA", "Dia/Mês/Ano"], ["MDA", "Mês/Dia/Ano"], ["AMD", "Ano/Mês/Dia"]]} aoMudar={(v) => v && set("data", { formato: v })} />)}
      {linha("hora", "Hora", true)}
      {linha("equipamento", "Equipamento", false)}
      {linha("sentido", "Sentido", false, <>
        Entrada <CampoTexto valor={l.sentido.palavra_entrada} largura={60} desabilitado={!l.sentido.ativo} aoMudar={(v) => set("sentido", { palavra_entrada: v })} />
        Saída <CampoTexto valor={l.sentido.palavra_saida} largura={60} desabilitado={!l.sentido.ativo} aoMudar={(v) => set("sentido", { palavra_saida: v })} />
      </>)}
      {linha("refeicao", "Refeição", false, <>Palavra <CampoTexto valor={l.refeicao.palavra} largura={70} desabilitado={!l.refeicao.ativo} aoMudar={(v) => set("refeicao", { palavra: v })} /></>)}
      {linha("liberado", "Liberado", false, <>Palavra <CampoTexto valor={l.liberado.palavra} largura={70} desabilitado={!l.liberado.ativo} aoMudar={(v) => set("liberado", { palavra: v })} /></>)}
      {linha("funcao", "Função", false)}
      {linha("nsr", "NSR", false)}
      <div style={{ marginTop: 6 }}><b>Filtrar registros no arquivo</b></div>
      <Linha rotulo="Período">
        <CampoDia dia={l.filtro.data_ini ?? ""} aoMudar={(d) => set("filtro", { data_ini: d || null })} /> até
        <CampoDia dia={l.filtro.data_fim ?? ""} aoMudar={(d) => set("filtro", { data_fim: d || null })} />
      </Linha>
      <Linha rotulo="Nº Identificador"><CampoTexto valor={l.filtro.identificador ?? ""} largura={120} aoMudar={(v) => set("filtro", { identificador: v || null })} /></Linha>
      <div style={{ color: "#888", marginTop: 4 }}>Posições contam a partir de 1; zeros à esquerda e separadores de data/hora entram no tamanho; não inclua os segundos.</div>
      <div className="rodape-botoes direita" style={{ padding: "8px 0 0", marginTop: "auto" }}>
        <Botao padrao aoClicar={() => void concluir()}>Concluir</Botao>
        <Botao aoClicar={() => janela.fechar()}>Cancelar</Botao>
      </div>
    </div>
  );
}

// ---------- Status da Bobina ----------

function StatusBobina() {
  const janela = useJanela();
  const [linhas, setLinhas] = useState<{ id: number; nome: string; status: string }[]>([]);
  const [sel, setSel] = useState(0);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const [es, regs] = await Promise.all([equipamentos(), dbListar("equipamentos")]);
        setLinhas(es.map(([id, nome]) => {
          let status = "Não informado";
          try { status = JSON.parse(String(regs.find((r) => r.id === id)?.config ?? "{}")).StatusBobina ?? status; } catch { /* config em outro formato */ }
          return { id, nome, status };
        }));
      } catch (e) { await mostrarErro(e); }
    })();
  }, []);

  async function verificar() {
    setOcupado(true);
    let erro: unknown = null;
    for (const l of linhas) {
      setLinhas((ls) => ls.map((x) => (x.id === l.id ? { ...x, status: "Consultando status..." } : x)));
      let status: string;
      try {
        const r = await chamar<unknown>("rep", "status_bobina", { equipamento_id: l.id });
        status = typeof r === "string" ? r : String((r as Registro)?.status ?? (r as Registro)?.texto ?? JSON.stringify(r));
      } catch (e) { erro ??= e; status = String(e); }
      setLinhas((ls) => ls.map((x) => (x.id === l.id ? { ...x, status } : x)));
    }
    setOcupado(false);
    if (erro) await mostrarErro(erro);
  }

  return (
    <div className="mov">
      <CabecalhoTela icone={<CircleDot size={30} color="#2a6fb5" />} titulo="Status da Bobina" />
      <Grid linhas={linhas} selecionada={sel} aoSelecionar={setSel} estilo={{ flex: 1, margin: "0 12px" }} colunas={[
        { titulo: "Equipamento", largura: 210, valor: (l) => l.nome },
        { titulo: "Status", valor: (l) => l.status },
      ]} />
      <div className="rodape-botoes direita">
        <Botao desabilitado={ocupado || !linhas.length} aoClicar={() => void verificar()}>Verificar Status</Botao>
        <Botao desabilitado={ocupado} aoClicar={() => janela.fechar()}>Fechar</Botao>
      </div>
    </div>
  );
}

export const telas: DefTela[] = [
  { id: "mnu3ENVIAR_RECEBER", titulo: "Enviar e Receber", icone: <ArrowLeftRight size={16} />, largura: 490, altura: 245, componente: EnviarReceber },
  { id: "mnu3ENVIAR_RECEBER:enviar", titulo: "Enviar dados", icone: <Send size={16} />, largura: 330, altura: 200, componente: EnviarDados },
  { id: "mnu3ENVIAR_RECEBER:funcionarios", titulo: "Enviar funcionários", icone: <Send size={16} />, largura: 680, altura: 420, redimensionavel: true, componente: ListaEnvio },
  { id: "mnu3ENVIAR_RECEBER:rejeitados", titulo: "Lista de funcionários rejeitados", icone: <Send size={16} />, largura: 640, altura: 360, redimensionavel: true, componente: Rejeitados },
  { id: "mnu2REC_ARQUIVO_AFD", titulo: "Receber de Arquivo AFD", icone: <FileDown size={16} />, largura: 470, altura: 280, componente: ReceberAfd },
  { id: "receber-arquivo", titulo: "Receber de Arquivo", icone: <FileDown size={16} />, largura: 470, altura: 300, componente: ReceberArquivo },
  { id: "receber-arquivo:layout", titulo: "Configuração do Layout", icone: <FileDown size={16} />, largura: 620, altura: 480, componente: ConfigurarLayout },
  { id: "mnu3STATUS_BOBINA", titulo: "Status da Bobina", icone: <CircleDot size={16} />, largura: 635, altura: 495, redimensionavel: true, componente: StatusBobina },
];

