// Cadastro genérico "lista + formulário" (spec de telas §4.1–§4.6), configurado por campos.
// Serve para os cadastros de uma tabela só (Funções, Departamentos, Cidades, ...).
// Telas mais ricas (Funcionários, Horários...) usam os mesmos componentes à mão.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { dbContar, dbExcluir, dbListar, dbSalvar, type Registro } from "../api";
import { avisar, mostrarErro, perguntar } from "../shell/dialogos";
import { useJanela } from "../shell/mdi";
import { registrarLog } from "../sessao";
import type { DefTela } from "../telas/registro";
import { Botao, Caixa, CampoData, CampoHora, CampoNumero, CampoTexto, Linha, Selecao } from "./Campos";
import { dataParaIso, horaValida, isoParaData, normalizar } from "./formato";
import { CabecalhoTela, Grid, type ColunaGrid } from "./Grid";

export type CampoCadastro = {
  coluna: string;
  rotulo: string;
  tipo: "texto" | "data" | "hora" | "inteiro" | "decimal" | "bool" | "selecao";
  tamanho?: number;
  largura?: number;
  obrigatorio?: boolean;
  /** Único sem diferenciar maiúsculas/acentos. */
  unico?: boolean;
  portaria?: boolean;
  opcoes?: [string | number, string][];
  /** Para `bool`: habilita estes outros campos só quando marcado. */
  habilita?: string[];
  min?: number;
  max?: number;
};

export type ConfigCadastro = {
  id: string; // id da tela (o mesmo de shell/menus.ts)
  tabela: string;
  titulo: string; // título da janela de lista
  tituloForm?: string; // título da janela de formulário (padrão = titulo)
  icone?: ReactNode;
  chave?: string; // padrão "id"
  ordem: string;
  decrescente?: boolean;
  colunasLista: { titulo: string; coluna: string; largura?: number; formato?: (v: unknown, r: Registro) => ReactNode }[];
  campos: CampoCadastro[];
  mostrarCodigo?: boolean;
  /** Exclusão bloqueada se houver linhas referenciando (tabela.coluna = id). */
  referencias?: { tabela: string; coluna: string; entidade: string }[];
  logAcoes?: [incluir: number, alterar: number, excluir: number];
  lista?: { largura: number; altura: number };
  form?: { largura: number; altura: number };
  /** Botões extras na coluna da lista. */
  botoesExtras?: (ctx: { recarregar: () => Promise<void>; selecionado?: Registro }) => ReactNode;
  /** Valores padrão de inclusão. */
  padrao?: () => Registro;
};

function valorTela(c: CampoCadastro, v: unknown): string | boolean {
  if (c.tipo === "bool") return v === 1 || v === true;
  if (v === null || v === undefined) return "";
  if (c.tipo === "data") return isoParaData(v);
  if (c.tipo === "decimal") return String(v).replace(".", ",");
  return String(v);
}

function valorBanco(c: CampoCadastro, v: string | boolean): unknown {
  if (c.tipo === "bool") return v ? 1 : 0;
  const s = String(v).trim();
  if (s === "") return null;
  switch (c.tipo) {
    case "data": return dataParaIso(s);
    case "inteiro": return Number(s);
    case "decimal": return Number(s.replace(",", "."));
    case "selecao": return c.opcoes?.find(([o]) => String(o) === s)?.[0] ?? s;
    default: return s;
  }
}

function Lista({ cfg }: { cfg: ConfigCadastro }) {
  const janela = useJanela();
  const chave = cfg.chave ?? "id";
  const [linhas, setLinhas] = useState<Registro[]>([]);
  const [sel, setSel] = useState(0);
  const grid = useRef<HTMLDivElement | null>(null);

  async function recarregar(selecionarId?: unknown) {
    try {
      let rs = await dbListar(cfg.tabela, undefined, cfg.ordem);
      if (cfg.decrescente) rs = rs.reverse();
      if (cfg.tabela && rs.length && typeof rs[0][cfg.ordem] === "string") {
        rs.sort((a, b) => normalizar(a[cfg.ordem]).localeCompare(normalizar(b[cfg.ordem])) * (cfg.decrescente ? -1 : 1));
      }
      setLinhas(rs);
      const i = selecionarId === undefined ? 0 : rs.findIndex((r) => r[chave] === selecionarId);
      setSel(Math.max(0, i));
    } catch (e) {
      await mostrarErro(e);
    }
  }
  useEffect(() => { void recarregar(); }, []);

  async function editar(registro?: Registro) {
    const salvo = await janela.abrirModal<Registro>(cfg.id + ":form", { registro });
    if (salvo) await recarregar(salvo[chave]);
  }

  async function excluir() {
    const r = linhas[sel];
    if (!r) return;
    if (!(await perguntar("Deseja realmente excluir o registro selecionado?", true))) return;
    try {
      for (const ref of cfg.referencias ?? []) {
        const n = await dbContar(ref.tabela, { [ref.coluna]: r[chave] });
        if (n > 0) return void (await avisar(`Não é possível excluir. Existem ${n} ${ref.entidade} vinculados a este registro.`));
      }
      await dbExcluir(cfg.tabela, { [chave]: r[chave] });
      if (cfg.logAcoes) await registrarLog(cfg.logAcoes[2], `ID ${r[chave]}`);
      await recarregar();
    } catch (e) {
      await mostrarErro(e);
    }
  }

  const colunas: ColunaGrid<Registro>[] = cfg.colunasLista.map((c) => ({
    titulo: c.titulo,
    largura: c.largura,
    valor: (r) => (c.formato ? c.formato(r[c.coluna], r) : String(r[c.coluna] ?? "")),
  }));
  const vazio = linhas.length === 0;

  return (
    <>
      <CabecalhoTela icone={cfg.icone} titulo={cfg.titulo} sub="Dados Gerais" />
      <div style={{ display: "flex", flex: 1, minHeight: 0, paddingBottom: 8 }}>
        <div className="coluna-botoes">
          <Botao aoClicar={() => void editar()}>Incluir</Botao>
          <Botao desabilitado={vazio} aoClicar={() => void editar(linhas[sel])}>Alterar</Botao>
          <Botao desabilitado={vazio} aoClicar={() => void excluir()}>Excluir</Botao>
          <Botao aoClicar={() => janela.fechar()}>Fechar</Botao>
          {cfg.botoesExtras?.({ recarregar: () => recarregar(), selecionado: linhas[sel] })}
        </div>
        <div ref={grid} style={{ flex: 1, display: "flex", marginRight: 8 }}>
          <Grid linhas={linhas} colunas={colunas} selecionada={sel} aoSelecionar={setSel} aoAbrir={(i) => void editar(linhas[i])} aoExcluir={() => void excluir()} estilo={{ flex: 1 }} />
        </div>
      </div>
    </>
  );
}

function Formulario({ cfg }: { cfg: ConfigCadastro }) {
  const janela = useJanela();
  const chave = cfg.chave ?? "id";
  const original = (janela.params.registro as Registro | undefined) ?? undefined;
  const inicial = original ?? cfg.padrao?.() ?? {};
  const [valores, setValores] = useState<Record<string, string | boolean>>(() =>
    Object.fromEntries(cfg.campos.map((c) => [c.coluna, valorTela(c, inicial[c.coluna])])),
  );
  const [gravando, setGravando] = useState(false);
  const set = (col: string, v: string | boolean) => setValores((x) => ({ ...x, [col]: v }));

  async function validar(): Promise<string | null> {
    for (const c of cfg.campos) {
      const v = valores[c.coluna];
      const vazio = typeof v === "string" && v.trim() === "";
      if (c.obrigatorio && vazio) return `O campo "${c.rotulo}" é obrigatório.`;
      if (vazio || typeof v === "boolean") continue;
      if (c.tipo === "data" && !dataParaIso(v)) return `${c.rotulo}: data inválida.`;
      if (c.tipo === "hora" && !horaValida(v)) return `${c.rotulo}: hora inválida.`;
      if ((c.tipo === "inteiro" || c.tipo === "decimal") && (c.min !== undefined || c.max !== undefined)) {
        const n = Number(v.replace(",", "."));
        if ((c.min !== undefined && n < c.min) || (c.max !== undefined && n > c.max)) return `${c.rotulo}: valor fora do intervalo ${c.min ?? ""}..${c.max ?? ""}.`;
      }
      if (c.unico) {
        const todos = await dbListar(cfg.tabela);
        if (todos.some((r) => normalizar(r[c.coluna]) === normalizar(v) && r[chave] !== original?.[chave])) return `Já existe um registro com este ${c.rotulo}.`;
      }
    }
    return null;
  }

  async function concluir() {
    if (gravando) return;
    setGravando(true);
    try {
      const erro = await validar();
      if (erro) return void (await avisar(erro));
      // Grava só as colunas que a tela expõe (preserva as demais, spec §0).
      const registro: Registro = Object.fromEntries(cfg.campos.map((c) => [c.coluna, valorBanco(c, valores[c.coluna])]));
      if (original) registro[chave] = original[chave];
      const salvo = await dbSalvar(cfg.tabela, registro);
      if (cfg.logAcoes) await registrarLog(original ? cfg.logAcoes[1] : cfg.logAcoes[0], `ID ${salvo[chave]}`);
      janela.fechar(salvo);
    } catch (e) {
      await mostrarErro(e);
    } finally {
      setGravando(false);
    }
  }

  const habilitado = (col: string) => !cfg.campos.some((c) => c.tipo === "bool" && c.habilita?.includes(col) && !valores[c.coluna]);

  return (
    <>
      <CabecalhoTela icone={cfg.icone} titulo={cfg.tituloForm ?? cfg.titulo} sub="Incluir - Editar" />
      <div className="painel" style={{ flex: 1, margin: "0 12px", padding: "8px 16px", overflow: "auto" }}
        onKeyDown={(e) => {
          // Enter num campo de texto = Tab (spec §3.3)
          if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") {
            e.preventDefault();
            const campos = [...e.currentTarget.querySelectorAll<HTMLElement>("input:not([disabled]),select:not([disabled])")];
            campos[campos.indexOf(e.target as HTMLElement) + 1]?.focus();
          }
        }}>
        <div className="secao-titulo">Dados de Identificação</div>
        {cfg.mostrarCodigo && <Linha rotulo="Código"><span>{original ? String(original[chave]) : "*"}</span></Linha>}
        {cfg.campos.map((c, i) => {
          const v = valores[c.coluna];
          const des = !habilitado(c.coluna);
          const comum = { desabilitado: des, largura: c.largura, autoFocus: i === 0 };
          if (c.tipo === "bool") return <Linha key={c.coluna}><Caixa marcado={!!v} desabilitado={des} aoMudar={(x) => set(c.coluna, x)}>{c.rotulo}</Caixa></Linha>;
          return (
            <Linha key={c.coluna} rotulo={c.rotulo} portaria={c.portaria}>
              {c.tipo === "texto" && <CampoTexto {...comum} valor={v as string} tamanho={c.tamanho} aoMudar={(x) => set(c.coluna, x)} />}
              {c.tipo === "data" && <CampoData {...comum} valor={v as string} aoMudar={(x) => set(c.coluna, x)} />}
              {c.tipo === "hora" && <CampoHora {...comum} valor={v as string} aoMudar={(x) => set(c.coluna, x)} />}
              {(c.tipo === "inteiro" || c.tipo === "decimal") && <CampoNumero {...comum} decimal={c.tipo === "decimal"} valor={v as string} aoMudar={(x) => set(c.coluna, x)} />}
              {c.tipo === "selecao" && <Selecao {...comum} valor={v as string} vazio="" opcoes={(c.opcoes ?? []).map(([o, t]) => [String(o), t])} aoMudar={(x) => set(c.coluna, x)} />}
            </Linha>
          );
        })}
      </div>
      <div className="rodape-botoes">
        <Botao padrao desabilitado={gravando} aoClicar={() => void concluir()}>Concluir</Botao>
        <Botao aoClicar={() => janela.fechar()}>Cancelar</Botao>
      </div>
    </>
  );
}

/** Gera as duas telas (lista e formulário) de um cadastro simples. */
export function definirCadastro(cfg: ConfigCadastro): DefTela[] {
  return [
    { id: cfg.id, titulo: cfg.titulo, icone: cfg.icone, largura: cfg.lista?.largura ?? 728, altura: cfg.lista?.altura ?? 480, redimensionavel: true, componente: () => <Lista cfg={cfg} /> },
    { id: cfg.id + ":form", titulo: cfg.tituloForm ?? cfg.titulo, icone: cfg.icone, largura: cfg.form?.largura ?? 725, altura: cfg.form?.altura ?? 245, componente: () => <Formulario cfg={cfg} /> },
  ];
}
