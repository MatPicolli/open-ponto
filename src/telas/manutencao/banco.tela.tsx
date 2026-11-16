// Manutenção > Banco de Dados: Cópia de Segurança, Compactar, Importar/Restaurar (spec 06 §14).
// Sem plugin de diálogo de arquivos: os caminhos são digitados (com valor padrão).
import { DatabaseBackup, FileArchive, FolderInput } from "lucide-react";
import { useEffect, useState } from "react";
import { chamar, dbListar, dbSalvar } from "../../api";
import { Botao, Caixa, CampoData, CampoTexto, Linha, Opcao, Selecao } from "../../componentes/Campos";
import { agoraIso, dataParaIso } from "../../componentes/formato";
import { CabecalhoTela } from "../../componentes/Grid";
import { avisar, informar, mostrarErro, perguntar, useOcupado } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import type { DefTela } from "../registro";
import { juntar, mb, Painel, separarCaminho, useInfoBanco } from "./comum";

const icBackup = <DatabaseBackup size={30} color="#2a6fb5" />;

function hojeArquivo() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `Ponto_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.bak`;
}

function Backup() {
  const j = useJanela();
  const info = useInfoBanco();
  const [ini, setIni] = useState("");
  const [fim, setFim] = useState("");
  const [arquivo, setArquivo] = useState("");
  const { ocupado, executar } = useOcupado();
  useEffect(() => { if (info && !arquivo) setArquivo(juntar(info.pasta_backups, hojeArquivo())); }, [info, arquivo]);

  async function ok() {
    if ((ini || fim) && !(dataParaIso(ini) && dataParaIso(fim))) return void (await avisar("Período inválido: preencha as duas datas ou nenhuma."));
    if (!arquivo.trim()) return void (await avisar("Informe o arquivo da cópia de segurança."));
    const [pasta, nome] = separarCaminho(arquivo.trim());
    const args = { destino_pasta: pasta || undefined, nome, inicio: dataParaIso(ini), fim: dataParaIso(fim), agora: agoraIso() };
    await executar(async () => {
      let r = await chamar<{ arquivo: string; existe?: boolean }>("manutencao", "backup", args);
      if (r.existe) {
        if (!(await perguntar(`O arquivo ${r.arquivo} já existe. Deseja substituir?`, true))) return;
        r = await chamar("manutencao", "backup", { ...args, substituir: true });
      }
      await informar(`Cópia de segurança concluída.\n${r.arquivo}`);
      j.fechar();
    });
  }

  return (
    <>
      <CabecalhoTela icone={icBackup} titulo="Backup do sistema" />
      <Painel>
        <div className="secao-titulo">Período</div>
        <div style={{ paddingLeft: 16 }}>
          <Linha rotulo="Data Inicial" largura={100}><CampoData valor={ini} aoMudar={setIni} autoFocus /></Linha>
          <Linha rotulo="Data Final" largura={100}><CampoData valor={fim} aoMudar={setFim} /></Linha>
          <div style={{ margin: "6px 0" }}>O preenchimento do período é opcional</div>
          <Linha rotulo="Arquivo" largura={100}><CampoTexto valor={arquivo} aoMudar={setArquivo} largura={270} /></Linha>
        </div>
        <div className="man-importante">IMPORTANTE</div>
        <div className="man-texto">* Este backup faz cópia somente do banco de dados. Fotos e a pasta de recebidos não estão incluídos.</div>
        <div className="man-texto">Para um backup completo, copie a pasta de dados inteira{info ? ` (${info.pasta_dados})` : ""}.</div>
      </Painel>
      <div className="rodape-botoes">
        <Botao padrao desabilitado={ocupado} aoClicar={() => void ok()}>OK</Botao>
        <Botao aoClicar={() => j.fechar()}>Cancelar</Botao>
        <span style={{ flex: 1 }} />
        <Botao desabilitado titulo="O agendamento de backup ainda não está disponível nesta versão" aoClicar={() => {}}>Agendar</Botao>
        <Botao aoClicar={() => void j.abrirModal("mnu3BACKUP:config")}>Configurar</Botao>
      </div>
    </>
  );
}

// Configurações do backup: pergunta ao sair do sistema (configs Bac_Agenda / Bac_Pergunta).
// INCERTO (spec 06 §14.1): códigos do legado; aqui Bac_Agenda = índice da lista e
// Bac_Pergunta = "True" quando o sistema deve perguntar.
const FREQUENCIAS: [string, string][] = [["0", "Sempre"], ["1", "Diariamente"], ["2", "Semanalmente"], ["3", "Mensalmente"], ["4", "Nunca"]];

function ConfigBackup() {
  const j = useJanela();
  const [agenda, setAgenda] = useState<string>("0");
  const [naoPerguntar, setNaoPerguntar] = useState(false);
  useEffect(() => {
    dbListar<{ nome: string; valor: string }>("configs").then((cs) => {
      const v = (n: string) => cs.find((c) => c.nome === n)?.valor;
      setAgenda(v("Bac_Agenda") ?? "0");
      setNaoPerguntar(v("Bac_Pergunta") === "False");
    }).catch(mostrarErro);
  }, []);
  async function ok() {
    try {
      await dbSalvar("configs", { nome: "Bac_Agenda", valor: agenda });
      await dbSalvar("configs", { nome: "Bac_Pergunta", valor: naoPerguntar ? "False" : "True" });
      j.fechar(true);
    } catch (e) { await mostrarErro(e); }
  }
  return (
    <>
      <CabecalhoTela icone={icBackup} titulo="Configurações do backup" />
      <Painel>
        <Linha rotulo="Perguntar backup" largura={110}>
          <Selecao valor={agenda} opcoes={FREQUENCIAS} aoMudar={(v) => setAgenda(v || "0")} largura={140} />
        </Linha>
        <div style={{ paddingLeft: 116, color: "var(--texto-subtitulo)" }}>ao sair do sistema</div>
        <Linha><Caixa marcado={naoPerguntar} aoMudar={setNaoPerguntar}>Não perguntar novamente</Caixa></Linha>
      </Painel>
      <div className="rodape-botoes direita">
        <Botao padrao aoClicar={() => void ok()}>OK</Botao>
        <Botao aoClicar={() => j.fechar()}>Cancelar</Botao>
      </div>
    </>
  );
}

function Compactar() {
  const j = useJanela();
  const info = useInfoBanco();
  const [resultado, setResultado] = useState("");
  const { ocupado, executar } = useOcupado();
  async function compactar() {
    await executar(async () => {
      const r = await chamar<{ antes_bytes: number; depois_bytes: number }>("manutencao", "compactar");
      setResultado(`Banco de dados compactado. Tamanho: ${mb(r.antes_bytes)} → ${mb(r.depois_bytes)}.`);
    });
  }
  return (
    <>
      <CabecalhoTela icone={<FileArchive size={30} color="#5a7394" />} titulo="Compactar" />
      <Painel>
        <div className="man-texto">O banco de dados será verificado e compactado, liberando o espaço de registros apagados.</div>
        <div className="man-texto">Recomenda-se fechar as outras telas antes de continuar.</div>
        {info && <div className="man-texto" style={{ marginTop: 6 }}>{info.caminho_db} ({mb(info.tamanho_bytes)})</div>}
        <div className="man-texto" style={{ marginTop: 6, fontWeight: "bold" }}>{ocupado ? "Compactando..." : resultado}</div>
      </Painel>
      <div className="rodape-botoes direita">
        <Botao padrao desabilitado={ocupado || !!resultado} aoClicar={() => void compactar()}>Compactar</Botao>
        <Botao desabilitado={ocupado} aoClicar={() => j.fechar()}>Fechar</Botao>
      </div>
    </>
  );
}

type ResultadoImportacao = { tabelas: number; registros: number; novo_banco: string; log: string[] };

function Importar() {
  const j = useJanela();
  const info = useInfoBanco();
  const [tipo, setTipo] = useState<"restaurar" | "legado">("restaurar");
  const [arquivo, setArquivo] = useState("");
  const [novo, setNovo] = useState("");
  const [log, setLog] = useState("");
  const [importado, setImportado] = useState<string | null>(null);
  const { ocupado, executar } = useOcupado();
  useEffect(() => {
    if (!info || novo) return;
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, "0");
    setNovo(juntar(info.pasta_dados, `ponto-importado-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.db`));
  }, [info, novo]);

  async function restaurar(caminho: string) {
    const r = await chamar<{ backup_anterior: string }>("manutencao", "restaurar", { arquivo: caminho, agora: agoraIso() });
    await informar(
      `Restauração preparada.\nUma cópia dos dados atuais foi salva em:\n${r.backup_anterior}\n\n` +
      "Feche o sistema e abra-o novamente para concluir a restauração.",
    );
  }

  async function importar() {
    if (!arquivo.trim()) return void (await avisar("Informe o arquivo."));
    if (tipo === "restaurar") {
      if (!(await perguntar("Todos os dados atuais serão substituídos. Continuar?", true))) return;
      return void (await executar(() => restaurar(arquivo.trim())));
    }
    if (!novo.trim()) return void (await avisar("Informe o arquivo do novo banco."));
    setLog("Lendo o banco do sistema anterior e importando. Isso pode levar alguns minutos...");
    setImportado(null);
    const r = await executar(() => chamar<ResultadoImportacao>("manutencao", "importar_legado", { arquivo_access: arquivo.trim(), novo_banco: novo.trim() }));
    if (!r) return setLog("A importação não foi concluída.");
    setLog(r.log.join("\n"));
    setImportado(r.novo_banco);
    await informar(
      `Importação concluída: ${r.tabelas} tabelas, ${r.registros} registros.\n\nO novo banco foi criado em:\n${r.novo_banco}\n\n` +
      "O sistema continua usando o banco atual até ser reiniciado com o novo. " +
      'Use "Usar este banco" para trocá-lo na próxima abertura (os dados atuais são copiados antes).',
    );
  }

  async function usarImportado() {
    if (!importado || !(await perguntar(`Substituir os dados atuais pelos do banco importado na próxima abertura do sistema?\n${importado}`, true))) return;
    await executar(() => restaurar(importado));
  }

  return (
    <>
      <CabecalhoTela icone={<FolderInput size={30} color="#2a6fb5" />} titulo="Importação de Dados" />
      <Painel>
        <div style={{ marginBottom: 6 }}>Selecione de qual programa serão importados os dados</div>
        <div style={{ paddingLeft: 12, display: "flex", flexDirection: "column", gap: 4 }}>
          <Opcao nome="tipo-imp" marcado={tipo === "restaurar"} aoMarcar={() => setTipo("restaurar")} desabilitado={ocupado}>Restaurar cópia de segurança deste sistema (.bak)</Opcao>
          <Opcao nome="tipo-imp" marcado={tipo === "legado"} aoMarcar={() => setTipo("legado")} desabilitado={ocupado}>Banco de dados do sistema anterior (Access .dat / .mdb)</Opcao>
        </div>
        <Linha rotulo={tipo === "restaurar" ? "Cópia (.bak)" : "Banco antigo"} largura={90}>
          <CampoTexto valor={arquivo} aoMudar={setArquivo} largura={320} desabilitado={ocupado} />
        </Linha>
        {tipo === "legado" && (
          <>
            <Linha rotulo="Novo banco" largura={90}><CampoTexto valor={novo} aoMudar={setNovo} largura={320} desabilitado={ocupado} /></Linha>
            <div className="man-log">{log}</div>
          </>
        )}
      </Painel>
      <div className="rodape-botoes direita">
        {importado && <Botao desabilitado={ocupado} aoClicar={() => void usarImportado()}>Usar este banco</Botao>}
        <Botao padrao desabilitado={ocupado} aoClicar={() => void importar()}>Importar</Botao>
        <Botao desabilitado={ocupado} aoClicar={() => j.fechar()}>Fechar</Botao>
      </div>
    </>
  );
}

export const telas: DefTela[] = [
  { id: "mnu3BACKUP", titulo: "Backup", icone: icBackup, largura: 440, altura: 380, componente: Backup },
  { id: "mnu3BACKUP:config", titulo: "Configurações", icone: icBackup, largura: 330, altura: 220, componente: ConfigBackup },
  { id: "mnu3COMPAC", titulo: "Compactar", icone: <FileArchive size={16} />, largura: 440, altura: 240, componente: Compactar },
  { id: "mnu3IMPORT", titulo: "Importar Banco de Dados", icone: <FolderInput size={16} />, largura: 480, altura: 400, componente: Importar },
];
