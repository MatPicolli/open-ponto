// Peças comuns às telas de cadastros2 (lista, formulário, painel-diálogo, checklist, vínculo, autocadastro).
// Ficam aqui (e não em componentes/) porque só estas telas usam; ver spec 05 §1.4, §4.
import { Binoculars, Check, Eraser, Info, X } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { chamar, dbContar, dbListar, dbLote, dbProximo, type Operacao, type Registro } from "../../api";
import { Botao } from "../../componentes/Campos";
import { dataParaIso, isoParaData, normalizar } from "../../componentes/formato";
import { CabecalhoTela, Grid, type ColunaGrid } from "../../componentes/Grid";
import { avisar, mostrarErro, perguntar } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { registrarLog } from "../../sessao";

// ---------- conversões tela <-> banco ----------
export const txt = (v: unknown) => (v === null || v === undefined ? "" : String(v));
/** Campo com máscara: o sistema antigo gravava a máscara vazia ("_____-___"); sem dígitos = vazio. */
export const txtMascara = (v: unknown) => (/\d/.test(txt(v)) ? txt(v) : "");
export const nulo = (s: string) => (s.trim() === "" ? null : s.trim());
export const num = (s: string | number | "") => (s === "" || s === null ? null : Number(s));
export const bit = (v: unknown) => v === 1 || v === true;
export const dataTela = isoParaData;
/** "" → null; inválida → undefined (para validar). */
export const dataBanco = (s: string): string | null | undefined => (s.trim() === "" || s === "__/__/____" ? null : dataParaIso(s) ?? undefined);
export const porNome = <T extends Registro>(rs: T[], col: string) => [...rs].sort((a, b) => normalizar(a[col]).localeCompare(normalizar(b[col])));
export const opcoes = (rs: Registro[], texto: (r: Registro) => string = (r) => txt(r.descricao)): [number, string][] => rs.map((r) => [Number(r.id), texto(r)]);

// ---------- configs ----------
export async function lerConfigs(): Promise<Map<string, string>> {
  const rs = await dbListar<{ nome: string; valor: string | null }>("configs");
  return new Map(rs.map((r) => [r.nome, r.valor ?? ""]));
}
export const ligada = (cfg: Map<string, string>, chave: string) => (cfg.get(chave) ?? "").toLowerCase() === "true";

// ---------- gravação (operações para dbLote: tudo numa transação) ----------
export const opSalvar = (tabela: string, registro: Registro): Operacao => ({ op: "salvar", tabela, registro });
export const opExcluir = (tabela: string, chave: Registro): Operacao => ({ op: "excluir", tabela, chave });

/** Exclusões de todas as linhas de `tabela` com `coluna = valor`, cada uma pela chave `chave` (sem PK: todas as colunas). */
export async function apagarOnde(tabela: string, coluna: string, valor: unknown, chave: string[] = ["id"]): Promise<Operacao[]> {
  return (await dbListar(tabela, { [coluna]: valor })).map((r) => opExcluir(tabela, Object.fromEntries(chave.map((c) => [c, r[c]]))));
}

/** Tabela de ligação (idA, idB) — spec §4.10: apaga todas as linhas de `idA` e insere uma por id marcado. */
export async function regravarLigacao(tabela: string, colA: string, idA: number, colB: string, ids: number[]): Promise<Operacao[]> {
  return [...(await apagarOnde(tabela, colA, idA, [colA, colB])), ...[...new Set(ids)].map((id) => opSalvar(tabela, { [colA]: idA, [colB]: id }))];
}

/** Confirmação + bloqueio por referências (spec §4.5). Devolve true se pode excluir. */
export async function podeExcluir(id: unknown, refs: [tabela: string, coluna: string, entidade: string][], pergunta = "Deseja realmente excluir o registro selecionado?") {
  if (!(await perguntar(pergunta, true))) return false;
  for (const [tabela, coluna, entidade] of refs) {
    const n = await dbContar(tabela, { [coluna]: id });
    if (n > 0) {
      await avisar(`Não é possível excluir. Existem ${n} ${entidade} vinculados a este registro.`);
      return false;
    }
  }
  return true;
}

// ---------- lista "Dados Gerais" ----------
export type CtxLista = { selecionado?: Registro; recarregar: (id?: unknown) => Promise<void>; linhas: Registro[] };

export function ListaCadastro(p: {
  icone: ReactNode;
  titulo: string;
  carregar: () => Promise<Registro[]>;
  colunas: ColunaGrid<Registro>[];
  form: string; // id da tela de formulário (abrirModal com { registro })
  excluir: (r: Registro) => Promise<boolean>; // confirma, apaga e loga; true = apagou
  extras?: (c: CtxLista) => ReactNode;
  pesquisaRapida?: (r: Registro, texto: string) => boolean;
  topo?: ReactNode;
  selecionarId?: unknown; // seleciona este id quando muda (ex.: retorno da pesquisa)
  chave?: string;
}) {
  const janela = useJanela();
  const chave = p.chave ?? "id";
  const [linhas, setLinhas] = useState<Registro[]>([]);
  const [sel, setSel] = useState(0);
  const [busca, setBusca] = useState("");

  const visiveis = p.pesquisaRapida && busca.trim() ? linhas.filter((r) => p.pesquisaRapida!(r, normalizar(busca))) : linhas;

  async function recarregar(id?: unknown) {
    try {
      const rs = await p.carregar();
      setLinhas(rs);
      setSel(Math.max(0, id === undefined ? 0 : rs.findIndex((r) => r[chave] === id)));
    } catch (e) {
      await mostrarErro(e);
    }
  }
  useEffect(() => { void recarregar(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (p.selecionarId === undefined) return;
    setBusca("");
    setSel(Math.max(0, linhas.findIndex((r) => r[chave] === p.selecionarId)));
  }, [p.selecionarId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function editar(registro?: Registro) {
    const salvo = await janela.abrirModal<Registro>(p.form, { registro });
    if (salvo) await recarregar(salvo[chave]);
  }
  async function excluir() {
    const r = visiveis[sel];
    if (!r) return;
    try {
      if (await p.excluir(r)) await recarregar();
    } catch (e) {
      await mostrarErro(e);
    }
  }
  const vazio = visiveis.length === 0;

  return (
    <>
      <CabecalhoTela icone={p.icone} titulo={p.titulo} sub="Dados Gerais" direita={
        p.pesquisaRapida && (
          <span className="pesquisa-rapida" style={{ display: "inline-flex", alignItems: "center", border: "1px solid var(--input-borda)", background: "#fff", width: 225 }}>
            <input className="campo" style={{ border: "none", flex: 1, fontStyle: busca ? "normal" : "italic" }} placeholder="Pesquisa Rápida" value={busca}
              onChange={(e) => { setBusca(e.target.value); setSel(0); }} />
            <Binoculars size={14} style={{ margin: "0 4px" }} />
          </span>
        )
      } />
      {p.topo}
      <div style={{ display: "flex", flex: 1, minHeight: 0, paddingBottom: 8 }}>
        <div className="coluna-botoes">
          <Botao aoClicar={() => void editar()}>Incluir</Botao>
          <Botao desabilitado={vazio} aoClicar={() => void editar(visiveis[sel])}>Alterar</Botao>
          <Botao desabilitado={vazio} aoClicar={() => void excluir()}>Excluir</Botao>
          {p.extras?.({ selecionado: visiveis[sel], recarregar, linhas })}
          <Botao aoClicar={() => janela.fechar()}>Fechar</Botao>
        </div>
        <div style={{ flex: 1, display: "flex", marginRight: 8 }}>
          <Grid linhas={visiveis} colunas={p.colunas} selecionada={sel} aoSelecionar={setSel} aoAbrir={(i) => void editar(visiveis[i])} aoExcluir={() => void excluir()} estilo={{ flex: 1 }} />
        </div>
      </div>
    </>
  );
}

// ---------- formulário "Incluir - Editar" ----------
/** Moldura do formulário: cabeçalho, painel branco (Enter = Tab), rodapé Concluir/Cancelar. */
export function FormCadastro(p: { icone: ReactNode; titulo: string; sub?: string; concluir: () => Promise<unknown>; children: ReactNode; rodape?: ReactNode; estiloPainel?: CSSProperties }) {
  const janela = useJanela();
  const [gravando, setGravando] = useState(false);
  async function concluir() {
    if (gravando) return;
    setGravando(true);
    try {
      const r = await p.concluir();
      if (r !== false && r !== undefined) janela.fechar(r);
    } catch (e) {
      await mostrarErro(e);
    } finally {
      setGravando(false);
    }
  }
  return (
    <>
      <CabecalhoTela icone={p.icone} titulo={p.titulo} sub={p.sub ?? "Incluir - Editar"} />
      <div className="painel" style={{ flex: 1, margin: "0 12px", padding: "6px 16px", overflow: "auto", ...p.estiloPainel }} onKeyDown={enterComoTab}>
        {p.children}
      </div>
      <div className="rodape-botoes">
        <Botao padrao desabilitado={gravando} aoClicar={() => void concluir()}>Concluir</Botao>
        <Botao aoClicar={() => janela.fechar()}>Cancelar</Botao>
        {p.rodape}
      </div>
    </>
  );
}

/** Enter num campo de texto avança para o próximo campo (spec §3.3). */
export function enterComoTab(e: React.KeyboardEvent<HTMLElement>) {
  if (e.key !== "Enter" || (e.target as HTMLElement).tagName !== "INPUT") return;
  e.preventDefault();
  const campos = [...e.currentTarget.querySelectorAll<HTMLElement>("input:not([disabled]):not([readonly]),select:not([disabled]),textarea:not([disabled])")];
  campos[campos.indexOf(e.target as HTMLElement) + 1]?.focus();
}

/**
 * Grava o registro e as operações dependentes (`extras(id)`, ex.: ligações) numa transação, depois o log
 * (inclusão/alteração) — devolve a linha gravada. Na inclusão com extras o id é reservado antes (max + 1).
 */
export async function salvarComLog(tabela: string, registro: Registro, original: Registro | undefined, logs: [number, number],
  extras?: (id: number) => Promise<Operacao[]>) {
  if (original) registro.id = original.id;
  else if (extras) registro.id = await dbProximo(tabela, "id");
  const ops = [opSalvar(tabela, registro), ...(extras ? await extras(Number(registro.id)) : [])];
  const salvo = (await dbLote(ops))[0] as Registro;
  await registrarLog(original ? logs[1] : logs[0], `ID ${salvo.id}`);
  return salvo;
}

export const Secao = (p: { children: ReactNode; estilo?: CSSProperties }) => <div className="secao-titulo" style={p.estilo}>{p.children}</div>;

export function Link(p: { children: ReactNode; aoClicar: () => void; desabilitado?: boolean }) {
  return p.desabilitado
    ? <span style={{ color: "#a0a0a0", textDecoration: "underline" }}>{p.children}</span>
    : <span className="link" role="button" tabIndex={0} onClick={p.aoClicar} onKeyDown={(e) => e.key === "Enter" && p.aoClicar()}>{p.children}</span>;
}

export function AvisoPortaria(p: { largura?: number }) {
  return (
    <div className="aviso" style={{ display: "flex", gap: 6, alignItems: "flex-start", width: p.largura ?? 260 }}>
      <Info size={14} color="#7a7a7a" style={{ flex: "none", marginTop: 1 }} />
      <span>Os campos em azul são utilizados para relatórios, arquivos e comprovantes exigidos pela Portaria 1510 do MTE.</span>
    </div>
  );
}

/** Botão-ícone 18px (binóculo, borracha, calendário...). */
export function BotaoIcone(p: { titulo: string; aoClicar: () => void; children: ReactNode; desabilitado?: boolean }) {
  return (
    <button type="button" title={p.titulo} disabled={p.desabilitado} onClick={p.aoClicar}
      style={{ border: "none", background: "transparent", padding: 1, display: "inline-flex", cursor: "default", opacity: p.desabilitado ? 0.4 : 1 }}>
      {p.children}
    </button>
  );
}

/** Botão "..." pequeno ao lado de um campo. */
export const BotaoMais = (p: { aoClicar: () => void; desabilitado?: boolean }) => (
  <button type="button" className="botao" style={{ minWidth: 0, width: 24, padding: 0 }} disabled={p.desabilitado} onClick={p.aoClicar}>...</button>
);

/** Vínculo por pesquisa (§4.9): texto somente leitura + binóculo + borracha. */
export function CampoVinculo(p: { texto: string; largura?: number; aoProcurar: () => void; aoLimpar?: () => void }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
      <input className="campo" readOnly value={p.texto} style={{ width: p.largura ?? 230 }} />
      <BotaoIcone titulo="Procurar" aoClicar={p.aoProcurar}><Binoculars size={16} color="#3a3a3a" /></BotaoIcone>
      {p.aoLimpar && <BotaoIcone titulo="Limpar" aoClicar={p.aoLimpar}><Eraser size={16} color="#d32f2f" /></BotaoIcone>}
    </span>
  );
}

/** Combobox de autocadastro (§4.7): escolhe da lista ou digita um texto novo (criado no Concluir). */
export function ComboAuto(p: { valor: string; aoMudar: (v: string) => void; itens: string[]; largura?: number; id: string; desabilitado?: boolean }) {
  return (
    <>
      <input className="campo" list={p.id} style={{ width: p.largura ?? 280 }} value={p.valor} disabled={p.desabilitado} onChange={(e) => p.aoMudar(e.target.value)} />
      <datalist id={p.id}>{p.itens.map((t) => <option key={t} value={t} />)}</datalist>
    </>
  );
}

/**
 * Resolve o texto de um autocadastro: id existente (sem diferenciar maiúsculas/espaços) ou reserva um id novo e
 * devolve a inclusão para ir no mesmo lote do registro pai (se o lote falhar, nada fica criado pela metade).
 */
export async function resolverAuto(tabela: string, texto: string, lista: Registro[]): Promise<[id: number | null, inclusao?: Operacao]> {
  const t = texto.trim();
  if (!t) return [null];
  const achou = lista.find((r) => normalizar(r.descricao) === normalizar(t));
  if (achou) return [Number(achou.id)];
  const id = await dbProximo(tabela, "id");
  return [id, opSalvar(tabela, { id, descricao: t })];
}

// ---------- painel-diálogo embutido ----------
/** Painel modal sobre a janela atual (sem barra de título; Esc fecha) — spec §1.4. */
export function Painel(p: { titulo: string; largura: number; altura?: number; aoFechar: () => void; children: ReactNode; botoes?: ReactNode; semFechar?: boolean }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => { ref.current?.querySelector<HTMLElement>("input:not([disabled]),select:not([disabled]),button")?.focus(); }, []);
  return (
    <div style={{ position: "absolute", inset: 0, zIndex: 20, display: "grid", placeItems: "center", background: "rgba(235,240,246,.45)" }}
      onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); p.aoFechar(); } }}>
      <div ref={ref} onKeyDown={enterComoTab}
        style={{ width: p.largura, height: p.altura, maxWidth: "calc(100% - 8px)", maxHeight: "calc(100% - 8px)", overflow: "auto", display: "flex", flexDirection: "column",
          background: "var(--bg-janela)", border: "1px solid var(--borda-painel)", boxShadow: "2px 3px 10px rgba(0,0,0,.3)", padding: "8px 10px" }}>
        <div style={{ fontWeight: "bold", marginBottom: 8 }}>{p.titulo}</div>
        <div style={{ flex: 1 }}>{p.children}</div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 4, marginTop: 8 }}>
          {p.botoes}
          {!p.semFechar && <Botao aoClicar={p.aoFechar}>Fechar</Botao>}
        </div>
      </div>
    </div>
  );
}

// ---------- listas ----------
/** Listbox com checkbox por item + marcar/desmarcar todos (§1.4). */
export function Checklist(p: { itens: [number, string][]; marcados: number[]; aoMudar: (ids: number[]) => void; largura?: number; altura?: number; desabilitado?: boolean }) {
  const [foco, setFoco] = useState<number | null>(null);
  const set = new Set(p.marcados);
  const alternar = (id: number) => p.aoMudar(set.has(id) ? p.marcados.filter((x) => x !== id) : [...p.marcados, id]);
  return (
    <div style={{ display: "flex", gap: 4, alignItems: "flex-start" }}>
      <div className="grid" tabIndex={0} style={{ width: p.largura ?? 265, height: p.altura ?? 125, opacity: p.desabilitado ? 0.6 : 1 }}
        onKeyDown={(e) => { if (e.key === " " && foco !== null && !p.desabilitado) { e.preventDefault(); alternar(foco); } }}>
        {p.itens.map(([id, texto]) => (
          <label key={id} onMouseDown={() => setFoco(id)}
            style={{ display: "flex", alignItems: "center", gap: 4, padding: "0 2px", height: 16, whiteSpace: "nowrap",
              background: foco === id ? "var(--sel-lista-foco)" : undefined, color: foco === id ? "#fff" : undefined }}>
            <input type="checkbox" checked={set.has(id)} disabled={p.desabilitado} onChange={() => alternar(id)} />
            {texto}
          </label>
        ))}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <BotaoIcone titulo="Marcar todos" desabilitado={p.desabilitado} aoClicar={() => p.aoMudar(p.itens.map(([id]) => id))}><Check size={18} color="#2e9b2e" strokeWidth={3} /></BotaoIcone>
        <BotaoIcone titulo="Desmarcar todos" desabilitado={p.desabilitado} aoClicar={() => p.aoMudar([])}><X size={18} color="#d32f2f" strokeWidth={3} /></BotaoIcone>
      </div>
    </div>
  );
}

/** Listbox simples de seleção única (sem cabeçalho). */
export function ListaSimples(p: { itens: [number, string][]; sel: number | null; aoSelecionar: (id: number) => void; aoAbrir?: (id: number) => void; estilo?: CSSProperties }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => { ref.current?.querySelector("[data-sel]")?.scrollIntoView({ block: "nearest" }); }, [p.sel]);
  function tecla(e: React.KeyboardEvent) {
    const i = p.itens.findIndex(([id]) => id === p.sel);
    const ir = (j: number) => { e.preventDefault(); const it = p.itens[Math.max(0, Math.min(p.itens.length - 1, j))]; if (it) p.aoSelecionar(it[0]); };
    if (e.key === "ArrowDown") ir(i + 1);
    else if (e.key === "ArrowUp") ir(i - 1);
    else if (e.key === "Enter" && p.sel !== null) p.aoAbrir?.(p.sel);
  }
  return (
    <div ref={ref} className="grid" tabIndex={0} style={p.estilo} onKeyDown={tecla}>
      {p.itens.map(([id, texto]) => (
        <div key={id} data-sel={id === p.sel ? "" : undefined} onMouseDown={() => p.aoSelecionar(id)} onDoubleClick={() => p.aoAbrir?.(id)}
          style={{ padding: "1px 4px", whiteSpace: "nowrap", background: id === p.sel ? "var(--sel-bg)" : undefined }}>
          {texto}
        </div>
      ))}
    </div>
  );
}

/** Coluna de grid lendo `r[col]` (com formato opcional). */
export const coluna = (titulo: string, col: string, largura?: number, formato?: (v: unknown, r: Registro) => ReactNode): ColunaGrid<Registro> =>
  ({ titulo, largura, valor: (r) => (formato ? formato(r[col], r) : txt(r[col])) });

/** Descarrega um texto como arquivo (Salvar do Log). */
export function baixarTexto(nome: string, conteudo: string, tipo = "text/csv") {
  const url = URL.createObjectURL(new Blob(["﻿" + conteudo], { type: `${tipo};charset=utf-8` }));
  const a = Object.assign(document.createElement("a"), { href: url, download: nome });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Imprime uma tabela HTML simples num iframe oculto. */
export function imprimirTabela(titulo: string, cabecalho: string[], linhas: string[][], paisagem = false) {
  const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
  const html = `<!doctype html><meta charset="utf-8"><title>${esc(titulo)}</title>
<style>@page{size:${paisagem ? "landscape" : "portrait"}}body{font:11px Verdana,sans-serif}table{border-collapse:collapse;width:100%}
th,td{border-bottom:1px solid #999;padding:2px 4px;text-align:left}h1{font-size:15px}</style>
<h1>${esc(titulo)}</h1><table><tr>${cabecalho.map((c) => `<th>${esc(c)}</th>`).join("")}</tr>
${linhas.map((l) => `<tr>${l.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</table>`;
  const f = Object.assign(document.createElement("iframe"), { style: "position:fixed;width:0;height:0;border:0" });
  document.body.appendChild(f);
  f.contentDocument!.open();
  f.contentDocument!.write(html);
  f.contentDocument!.close();
  setTimeout(() => { f.contentWindow!.print(); setTimeout(() => f.remove(), 1000); }, 50);
}

// ---------- imagens (foto do funcionário, logotipo da empresa) ----------
// Os arquivos ficam na pasta de dados: manutencao.imagem_ler/imagem_salvar/imagem_excluir { nome, dados? } (dados = data URL).
/** undefined = não mexeu; null = limpar; string = data URL nova. */
export type ImagemPendente = string | null | undefined;

export async function lerImagem(nome: string): Promise<string | null> {
  try {
    const d = await chamar<string | null>("manutencao", "imagem_ler", { nome });
    if (!d) return null;
    return d.startsWith("data:") ? d : `data:image/${nome.endsWith(".png") ? "png" : "jpeg"};base64,${d}`; // aceita base64 puro
  } catch {
    return null;
  }
}

export async function gravarImagem(nome: string, img: ImagemPendente) {
  if (img === undefined) return;
  try {
    if (img === null) await chamar("manutencao", "imagem_excluir", { nome });
    else await chamar("manutencao", "imagem_salvar", { nome, dados: img });
  } catch (e) {
    await avisar(`Os dados foram gravados, mas a imagem não: ${e}`);
  }
}

/** Abre o seletor de arquivo e devolve a imagem reduzida (máx. `lado` px) como data URL JPEG (ou PNG). */
export function escolherImagem(lado: number, png = false): Promise<string | null> {
  return new Promise((res) => {
    const inp = Object.assign(document.createElement("input"), { type: "file", accept: "image/png,image/jpeg,image/bmp" });
    inp.onchange = () => {
      const arq = inp.files?.[0];
      if (!arq) return res(null);
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, lado / Math.max(img.width, img.height));
        const c = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
        c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(img.src);
        res(png ? c.toDataURL("image/png") : c.toDataURL("image/jpeg", 0.9));
      };
      img.onerror = () => res(null);
      img.src = URL.createObjectURL(arq);
    };
    inp.click();
  });
}

/** Moldura 110x85 + Alterar / Limpar. */
export function QuadroImagem(p: { url: string | null; aoMudar: (v: ImagemPendente) => void; lado: number; png?: boolean; aoAlterar?: () => void }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 6 }}>
      <div style={{ width: 110, height: 85, border: "1px solid var(--borda-painel)", background: "#fff", display: "grid", placeItems: "center", overflow: "hidden" }}>
        {p.url && <img src={p.url} alt="" style={{ maxWidth: "100%", maxHeight: "100%" }} />}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <Botao largura={65} aoClicar={() => (p.aoAlterar ? p.aoAlterar() : void escolherImagem(p.lado, p.png).then((u) => u && p.aoMudar(u)))}>Alterar</Botao>
        <Botao largura={65} aoClicar={() => p.aoMudar(null)}>Limpar</Botao>
      </div>
    </div>
  );
}
