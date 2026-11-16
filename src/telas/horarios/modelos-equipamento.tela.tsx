// Modelos de Equipamentos (spec 05 §6.5/§6.11, spec 04 B4.1): modelos genéricos que gravam batidas em arquivo texto.
// Tabela `equipamentos_modelos`. v1: só identificação e o layout do arquivo de coleta; os caminhos `prg_*` ficam
// fora da tela e são preservados (a edição grava só as colunas abaixo).
import { PackagePlus } from "lucide-react";
import { useEffect, useState } from "react";
import { dbContar, dbListar, dbProximo, dbSalvar, dbExcluir, type Registro } from "../../api";
import { Botao, CampoNumero, CampoTexto, Linha as LinhaCampo, Selecao } from "../../componentes/Campos";
import { normalizar } from "../../componentes/formato";
import { CabecalhoTela } from "../../componentes/Grid";
import { avisar, mostrarErro, perguntar, useOcupado } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { registrarLog } from "../../sessao";
import type { DefTela } from "../registro";
import { ListaPadrao, Marca, Painel, tentar } from "./comum";
import { erroLayoutColeta, type Posicoes } from "./util";

const ID = "modelos-equipamento";
const icone = <PackagePlus size={30} color="#c07020" />;
/** equipamentos.tipo >= 100 aponta para equipamentos_modelos.id (spec 03), então os ids começam em 100. */
const PRIMEIRO_ID = 100;

const ROTULO = (m: Registro) => `${m.marca ?? ""} - ${m.modelo ?? ""}`;

function Lista() {
  const janela = useJanela();
  const [linhas, setLinhas] = useState<Registro[]>([]);
  const [sel, setSel] = useState(0);
  async function recarregar(id?: unknown) {
    const ms = (await dbListar("equipamentos_modelos")).sort((a, b) => normalizar(ROTULO(a)).localeCompare(normalizar(ROTULO(b))));
    setLinhas(ms);
    setSel(Math.max(0, id === undefined ? 0 : ms.findIndex((m) => m.id === id)));
  }
  useEffect(() => { recarregar().catch(mostrarErro); }, []);
  async function editar(m?: Registro) {
    const r = await janela.abrirModal<Registro>(ID + ":form", { registro: m });
    if (r) await recarregar(r.id);
  }
  async function excluir() {
    const m = linhas[sel];
    if (!m || !(await perguntar("Deseja realmente excluir o registro selecionado?", true))) return;
    const usos = await dbContar("equipamentos", { tipo: m.id });
    if (usos) return void (await avisar(`Não é possível excluir. Existem ${usos} equipamentos vinculados a este modelo.`));
    await dbExcluir("equipamentos_modelos", { id: m.id });
    await registrarLog(56, `ID ${m.id}`);
    await recarregar();
  }
  return (
    <ListaPadrao icone={icone} titulo="Modelos de Equipamentos" linhas={linhas} sel={sel} aoSelecionar={setSel}
      colunas={[{ titulo: "Marca", largura: 180, valor: (m) => String(m.marca ?? "") }, { titulo: "Modelo", valor: (m) => String(m.modelo ?? "") }]}
      aoIncluir={() => void tentar(() => editar())} aoAlterar={() => void tentar(() => editar(linhas[sel]))}
      aoExcluir={() => void tentar(excluir)} aoFechar={() => janela.fechar()} />
  );
}

/** Campos posicionais do arquivo de coleta: [rótulo, prefixo da coluna, opcional (checkbox)]. */
const CAMPOS: [string, string, boolean][] = [
  ["Data", "rec_data", false], ["Hora", "rec_hora", false], ["Equipamento", "rec_equip", true],
  ["Sentido", "rec_sentido", true], ["Função", "rec_funcao", true], ["NSR", "rec_nsr", true],
];
const COLUNAS = [
  "marca", "modelo", "rec_nome_arquivo", "tipo_numero", "formato_data", "rec_sentido_palavra_sai",
  "rec_cracha_ini", "rec_cracha_tam", ...CAMPOS.flatMap(([, c]) => [c + "_ini", c + "_tam"]),
];

function Formulario() {
  const janela = useJanela();
  const original = janela.params.registro as Registro | undefined;
  const [r, setR] = useState<Registro>(() => ({ tipo_numero: 0, ...original }));
  // Opcionais: marcados quando já têm posição gravada.
  const [ativos, setAtivos] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(CAMPOS.filter(([, , o]) => o).map(([, c]) => [c, Number(original?.[c + "_ini"] ?? 0) > 0])));
  const [comFormato, setComFormato] = useState(!!original?.formato_data);
  const [coleta, setColeta] = useState(false);
  const { ocupado, executar } = useOcupado();
  const set = (m: Registro) => setR((x) => ({ ...x, ...m }));
  const txt = (c: string) => (r[c] == null ? "" : String(r[c]));
  const num = (c: string) => (r[c] == null || r[c] === "" ? 0 : Number(r[c]));

  async function concluir() {
    await executar(async () => {
      const marca = txt("marca").trim(), modelo = txt("modelo").trim();
      if (!marca) return void (await avisar('O campo "Marca" é obrigatório.'));
      if (!modelo) return void (await avisar('O campo "Modelo" é obrigatório.'));
      const todos = await dbListar("equipamentos_modelos");
      if (todos.some((m) => m.id !== original?.id && normalizar(m.marca) === normalizar(marca) && normalizar(m.modelo) === normalizar(modelo))) {
        return void (await avisar("Já existe um registro com esta Marca e Modelo."));
      }
      const pos: Posicoes = { identificador: [num("rec_cracha_ini"), num("rec_cracha_tam")], data: [num("rec_data_ini"), num("rec_data_tam")], hora: [num("rec_hora_ini"), num("rec_hora_tam")] };
      const erro = txt("rec_nome_arquivo").trim() ? erroLayoutColeta(pos) : null;
      if (erro) { setColeta(true); return void (await avisar(erro)); }
      const reg: Registro = Object.fromEntries(COLUNAS.map((c) => [c, r[c] === "" ? null : r[c] ?? null]));
      for (const [, c, opcional] of CAMPOS) {
        if (opcional && !ativos[c]) { reg[c + "_ini"] = 0; reg[c + "_tam"] = 0; }
      }
      Object.assign(reg, { marca, modelo, rec_nome_arquivo: txt("rec_nome_arquivo").trim() || null, formato_data: comFormato ? txt("formato_data").trim() || null : null });
      if (!ativos.rec_sentido) reg.rec_sentido_palavra_sai = null;
      reg.id = original?.id ?? Math.max(PRIMEIRO_ID, await dbProximo("equipamentos_modelos", "id"));
      const salvo = await dbSalvar("equipamentos_modelos", reg);
      await registrarLog(original ? 55 : 54, `ID ${salvo.id}`);
      janela.fechar(salvo);
    });
  }

  const posicao = (c: string, desab = false) => (
    <>
      <CampoNumero largura={48} tamanho={4} desabilitado={desab} valor={desab ? "0" : txt(c + "_ini")} aoMudar={(v) => set({ [c + "_ini"]: v === "" ? null : Number(v) })} />
      <CampoNumero largura={48} tamanho={4} desabilitado={desab} valor={desab ? "0" : txt(c + "_tam")} aoMudar={(v) => set({ [c + "_tam"]: v === "" ? null : Number(v) })} />
    </>
  );

  return (
    <>
      <CabecalhoTela icone={icone} titulo="Modelos de Equipamentos" sub="Incluir - Editar" />
      <div className="painel" style={{ flex: 1, margin: "0 12px", padding: "8px 16px", position: "relative" }}>
        <div className="secao-titulo">Dados de Identificação</div>
        <LinhaCampo rotulo="Marca" largura={140}><CampoTexto autoFocus largura={308} tamanho={50} valor={txt("marca")} aoMudar={(v) => set({ marca: v })} /></LinhaCampo>
        <LinhaCampo rotulo="Modelo" largura={140}><CampoTexto largura={308} tamanho={50} valor={txt("modelo")} aoMudar={(v) => set({ modelo: v })} /></LinhaCampo>
        <div className="link" style={{ marginTop: 16, marginLeft: 140 }} onClick={() => setColeta(true)}>Configurações do arquivo de coleta</div>
      </div>
      <div className="rodape-botoes">
        <Botao padrao desabilitado={ocupado} aoClicar={() => void concluir()}>Concluir</Botao>
        <Botao aoClicar={() => janela.fechar()}>Cancelar</Botao>
      </div>
      {coleta && (
        <Painel titulo="Arquivo de Coleta de Batidas" largura={630} altura={350} aoFechar={() => setColeta(false)}
          rodape={<Botao aoClicar={() => setColeta(false)}>Fechar</Botao>}>
          <div className="linha-campo" style={{ margin: "14px 0 10px" }}>
            <span style={{ width: 110 }}>Nome do arquivo</span>
            <CampoTexto largura={460} tamanho={255} valor={txt("rec_nome_arquivo")} aoMudar={(v) => set({ rec_nome_arquivo: v })} />
          </div>
          <div style={{ display: "flex", gap: 40 }}>
            <div>
              <div className="linha-campo" style={{ marginLeft: 130, gap: 14 }}><span style={{ width: 48 }}>Início</span><span>Tamanho</span></div>
              <div className="linha-campo">
                <span style={{ width: 130 }}>
                  <Selecao largura={120} valor={num("tipo_numero")} aoMudar={(v) => set({ tipo_numero: v === "" ? 0 : v })}
                    opcoes={[[0, "Nº Identificador"], [1, "Nº Folha"], [2, "Nº PIS"]]} />
                </span>
                {posicao("rec_cracha")}
              </div>
              {CAMPOS.map(([rotulo, c, opcional]) => (
                <div className="linha-campo" key={c}>
                  <span style={{ width: 130 }}>
                    {opcional
                      ? <Marca marcado={ativos[c]} aoMudar={(v) => setAtivos({ ...ativos, [c]: v })}>{rotulo}</Marca>
                      : rotulo}
                  </span>
                  {posicao(c, opcional && !ativos[c])}
                </div>
              ))}
            </div>
            <div style={{ paddingTop: 20 }}>
              <Marca marcado={comFormato} aoMudar={setComFormato}>Configurar formato da data</Marca>
              <div className="linha-campo">
                <span style={{ width: 90 }}>Formato Data</span>
                <CampoTexto largura={180} tamanho={20} desabilitado={!comFormato} valor={comFormato ? txt("formato_data") : ""} aoMudar={(v) => set({ formato_data: v })} />
              </div>
              <div className="linha-campo" style={{ marginTop: 78 }}>
                <span style={{ width: 90 }}>Palavra Saída</span>
                <CampoTexto largura={180} tamanho={20} desabilitado={!ativos.rec_sentido} valor={ativos.rec_sentido ? txt("rec_sentido_palavra_sai") : ""} aoMudar={(v) => set({ rec_sentido_palavra_sai: v })} />
              </div>
            </div>
          </div>
        </Painel>
      )}
    </>
  );
}

export const telas: DefTela[] = [
  { id: ID, titulo: "Modelos de Equipamentos", icone: <PackagePlus size={16} color="#c07020" />, largura: 545, altura: 424, redimensionavel: true, componente: Lista },
  { id: ID + ":form", titulo: "Modelos de Equipamentos", icone: <PackagePlus size={16} color="#c07020" />, largura: 671, altura: 420, componente: Formulario },
];
