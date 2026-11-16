// Manutenção > Exportação de dados > Exportar Batidas (spec 07 §7.3) e a sub-tela Configuração do layout.
import { documentDir } from "@tauri-apps/api/path";
import { ArrowDown, ArrowUp, FolderOutput } from "lucide-react";
import { useEffect, useState } from "react";
import { chamar, dbListar, dbLote, type Registro } from "../../api";
import { Botao, Caixa, CampoData, CampoHora, CampoTexto, Linha, Selecao } from "../../componentes/Campos";
import { dataParaIso, horaValida } from "../../componentes/formato";
import { CabecalhoTela, Grid } from "../../componentes/Grid";
import { avisar, informar, mostrarErro, useOcupado } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { BotaoIcone, CampoVinculo } from "../cadastros2/comum";
import type { DefTela } from "../registro";
import { CAMPOS_BATIDA, dicaBatida, exemploBatida, opcoesAlfabeticas, opsGravarBatidas, validarCampoBatida, type CampoBatida } from "./regras";

const ORDENACOES: [string, string][] = [["identificador", "Nº Identificador"], ["folha", "Nº Folha"], ["pis", "Nº PIS/PASEP"], ["nome", "Nome"], ["data", "Data"]];
const OPCOES_CAMPO = opcoesAlfabeticas(CAMPOS_BATIDA);
const campoDe = (r: Registro): CampoBatida => ({ campo: Number(r.campo), formato: r.formato == null ? "" : String(r.formato) });
const lerLayout = () => dbListar("layout_exp_batidas", undefined, "id");

function ExportarBatidas() {
  const janela = useJanela();
  const { ocupado, executar } = useOcupado();
  const [f, setF] = useState({
    ini: "", fim: "", hIni: "", hFim: "", horario: "" as number | "", empresa: "" as number | "", departamento: "" as number | "",
    manuais: false, ordenacao: "identificador", decrescente: false, justificativas: false, usarSep: false, sep: "",
  });
  const [func, setFunc] = useState<{ id: number; nome: string } | null>(null);
  const [horarios, setHorarios] = useState<[number, string][]>([]);
  const [empresas, setEmpresas] = useState<[number, string][]>([]);
  const [deptos, setDeptos] = useState<[number, string][]>([]);
  const [layout, setLayout] = useState<CampoBatida[]>([]);
  const [caminho, setCaminho] = useState("");
  const muda = (m: Partial<typeof f>) => setF({ ...f, ...m });

  useEffect(() => {
    void (async () => {
      const [hs, es, ds, l] = await Promise.all([dbListar("horarios", undefined, "numero"), dbListar("empresas"), dbListar("departamentos"), lerLayout()]);
      const vistos = new Set<number>();
      setHorarios(hs.filter((h) => h.numero != null && !vistos.has(Number(h.numero)) && vistos.add(Number(h.numero))).map((h) => [Number(h.numero), `${h.numero} - ${h.nome ?? ""}`]));
      setEmpresas(es.filter((e) => Number(e.id) !== 1).map((e) => [Number(e.id), String(e.nome ?? "")]));
      setDeptos(ds.map((d) => [Number(d.id), String(d.descricao ?? "")]));
      setLayout(l.map(campoDe));
      const pasta = await documentDir().catch(() => "");
      setCaminho(pasta ? `${pasta.replace(/[\\/]+$/, "")}\\batidas.txt` : "batidas.txt");
    })().catch(mostrarErro);
  }, []);

  const configurar = async () => {
    await janela.abrirModal("exportar-batidas:layout");
    setLayout((await lerLayout()).map(campoDe));
  };

  const gerar = () => executar(async () => {
    const inicio = dataParaIso(f.ini)?.slice(0, 10), fim = dataParaIso(f.fim)?.slice(0, 10);
    if (!inicio || !fim || inicio > fim) return void (await avisar("Preencha o período corretamente"));
    for (const h of [f.hIni, f.hFim]) if (h && !horaValida(h)) return void (await avisar("Preencha a hora corretamente"));
    if (!layout.length) return void (await avisar("Configure o layout de exportação"));
    const arquivo = caminho.trim().split(/[\\/]/).pop() ?? "";
    if (!arquivo || /[<>:"|?*]/.test(arquivo)) return void (await avisar("Nome do arquivo incorreto"));
    const r = await chamar<{ arquivo: string; linhas: number }>("exportacao", "exportar_batidas", {
      inicio, fim, caminho: caminho.trim(),
      funcionario_ids: func ? [func.id] : undefined,
      empresa_id: f.empresa === "" ? undefined : f.empresa,
      departamento_id: f.departamento === "" ? undefined : f.departamento,
      horario: f.horario === "" ? undefined : f.horario,
      hora_ini: f.hIni || undefined, hora_fim: f.hFim || undefined,
      somente_manuais: f.manuais, ordenacao: f.ordenacao, decrescente: f.decrescente,
      com_justificativas: f.justificativas, usar_separador: f.usarSep, separador: f.sep,
    });
    await informar(`Arquivo gerado com êxito.\n${r.arquivo}\n${r.linhas} linha(s).`);
  });

  const L = 95;
  return (
    <>
      <CabecalhoTela icone={<FolderOutput size={28} color="#c9a227" />} titulo="Exportar batidas" />
      <div className="painel" style={{ margin: "0 12px", padding: "8px 10px" }}>
        <Linha rotulo="Período" largura={L}><CampoData valor={f.ini} aoMudar={(v) => muda({ ini: v })} autoFocus /> até <CampoData valor={f.fim} aoMudar={(v) => muda({ fim: v })} /></Linha>
        <Linha rotulo="Hora" largura={L}><CampoHora valor={f.hIni} aoMudar={(v) => muda({ hIni: v })} /> até <CampoHora valor={f.hFim} aoMudar={(v) => muda({ hFim: v })} /></Linha>
        <Linha rotulo="Horário" largura={L}><Selecao largura={270} valor={f.horario} vazio="Todos" opcoes={horarios} aoMudar={(v) => muda({ horario: v })} /></Linha>
        <Linha rotulo="Empresa" largura={L}><Selecao largura={270} valor={f.empresa} vazio="Todas" opcoes={empresas} aoMudar={(v) => muda({ empresa: v })} /></Linha>
        <Linha rotulo="Departamento" largura={L}><Selecao largura={270} valor={f.departamento} vazio="Todos" opcoes={deptos} aoMudar={(v) => muda({ departamento: v })} /></Linha>
        <Linha rotulo="Funcionário" largura={L}>
          <CampoVinculo texto={func?.nome ?? ""} largura={270} aoLimpar={() => setFunc(null)}
            aoProcurar={() => void janela.abrirModal<number>("pesquisa-funcionario").then(async (id) => {
              if (id === undefined) return;
              const [r] = await dbListar("funcionarios", { id });
              setFunc({ id, nome: String(r?.nome ?? id) });
            }).catch(mostrarErro)} />
        </Linha>
        <Linha rotulo="Tipo" largura={L}><Selecao largura={270} valor={f.manuais ? 1 : 0} opcoes={[[0, "Todas"], [1, "Somente Manuais"]]} aoMudar={(v) => muda({ manuais: v === 1 })} /></Linha>
        <Linha rotulo="Ordenação" largura={L}><Selecao largura={270} valor={f.ordenacao} opcoes={ORDENACOES} aoMudar={(v) => muda({ ordenacao: v || "identificador" })} /></Linha>
        <div style={{ paddingLeft: L + 6, display: "flex", flexDirection: "column", gap: 4 }}>
          <Caixa marcado={f.decrescente} aoMudar={(v) => muda({ decrescente: v })}>Decrescente</Caixa>
          <Caixa marcado={f.justificativas} aoMudar={(v) => muda({ justificativas: v })}>Exportar batidas com justificativas</Caixa>
          <Caixa marcado={f.usarSep} aoMudar={(v) => muda({ usarSep: v })}>Utilizar separador entre dias</Caixa>
          <Linha rotulo="Separador" largura={70}><CampoTexto largura={180} desabilitado={!f.usarSep} valor={f.sep} aoMudar={(v) => muda({ sep: v })} /></Linha>
        </div>
      </div>
      <div style={{ padding: "6px 12px 0", display: "flex", flexDirection: "column", gap: 3 }}>
        <span className="link" onClick={() => void configurar()}>Configurar layout</span>
        <div>Exemplo do arquivo</div>
        <input className="campo" readOnly value={exemploBatida(layout).replace(/\t/g, "→")} style={{ background: "var(--aviso-bg)", fontFamily: "monospace" }} />
        <div>Arquivo a gerar</div>
        <CampoTexto largura={0} estilo={{ width: "100%", boxSizing: "border-box" }} valor={caminho} aoMudar={setCaminho} />
      </div>
      <div className="rodape-botoes">
        <Botao padrao desabilitado={ocupado} aoClicar={() => void gerar()}>Gerar</Botao>
        <Botao aoClicar={() => janela.fechar()}>Fechar</Botao>
      </div>
    </>
  );
}

function Configuracao() {
  const janela = useJanela();
  const [antigos, setAntigos] = useState<Registro[]>([]);
  const [sel, setSel] = useState(0); // = linhas.length → <Adicionar>
  const [campo, setCampo] = useState<number | "">("");
  const [formato, setFormato] = useState("");
  const linhas = antigos.map(campoDe);

  const carregar = async () => setAntigos(await lerLayout());
  useEffect(() => { carregar().catch(mostrarErro); }, []);
  useEffect(() => {
    const c = linhas[sel];
    setCampo(c ? c.campo : "");
    setFormato(c ? c.formato : "");
  }, [sel, antigos]); // eslint-disable-line react-hooks/exhaustive-deps

  const gravar = async (novos: CampoBatida[]) => {
    await dbLote(opsGravarBatidas(antigos, novos));
    await carregar();
  };
  const tentar = (f: () => Promise<void>) => f().catch(mostrarErro);
  const salvar = () => tentar(async () => {
    const erro = validarCampoBatida(campo, formato);
    if (erro || campo === "") return void (await avisar(erro ?? ""));
    const item = { campo, formato };
    const novos = sel < linhas.length ? linhas.map((c, i) => (i === sel ? item : c)) : [...linhas, item];
    await gravar(novos);
    if (sel >= linhas.length) setSel(novos.length);
  });
  const excluir = () => tentar(async () => { if (linhas[sel]) await gravar(linhas.filter((_, i) => i !== sel)); });
  const mover = (d: number) => tentar(async () => {
    const j = sel + d;
    if (!linhas[sel] || !linhas[j]) return;
    const novos = [...linhas];
    [novos[sel], novos[j]] = [novos[j], novos[sel]];
    await gravar(novos);
    setSel(j);
  });

  return (
    <>
      <CabecalhoTela titulo="Configuração" />
      <div style={{ flex: 1, padding: "0 12px", display: "flex", flexDirection: "column", minHeight: 0 }}>
        <div>Configurações do arquivo</div>
        <div style={{ display: "flex", gap: 4, flex: 1, minHeight: 0 }}>
          <Grid linhas={[...linhas, null]} selecionada={sel} aoSelecionar={setSel} aoExcluir={() => void excluir()} estilo={{ flex: 1 }}
            colunas={[
              { titulo: "Campo", largura: 160, valor: (c) => (c ? CAMPOS_BATIDA[c.campo] ?? `Campo ${c.campo}` : "<Adicionar>") },
              { titulo: "Formato", valor: (c) => c?.formato ?? "" },
            ]} />
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <BotaoIcone titulo="Subir" desabilitado={!linhas[sel] || sel === 0} aoClicar={() => void mover(-1)}><ArrowUp size={16} /></BotaoIcone>
            <BotaoIcone titulo="Descer" desabilitado={!linhas[sel + 1]} aoClicar={() => void mover(1)}><ArrowDown size={16} /></BotaoIcone>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <div><div>Campo</div><Selecao largura={150} valor={campo} vazio="" opcoes={OPCOES_CAMPO} aoMudar={setCampo} /></div>
          <div style={{ flex: 1 }}><div>Configuração</div>
            <CampoTexto largura={0} estilo={{ width: "100%", boxSizing: "border-box", fontFamily: "monospace" }} tamanho={255} valor={formato} aoMudar={setFormato} />
          </div>
        </div>
        {campo !== "" && <div className="aviso" style={{ marginTop: 6 }}>! {dicaBatida(campo)}</div>}
      </div>
      <div className="rodape-botoes direita">
        <Botao aoClicar={() => void salvar()}>Salvar</Botao>
        <Botao desabilitado={!linhas[sel]} aoClicar={() => void excluir()}>Excluir</Botao>
        <Botao aoClicar={() => janela.fechar()}>Fechar</Botao>
      </div>
    </>
  );
}

export const telas: DefTela[] = [
  { id: "exportar-batidas", titulo: "Exportar batidas", largura: 500, altura: 600, icone: <FolderOutput size={16} />, componente: ExportarBatidas },
  { id: "exportar-batidas:layout", titulo: "Exportar batidas", largura: 480, altura: 400, icone: <FolderOutput size={16} />, componente: Configuracao },
];
