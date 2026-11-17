// Grade editável de batidas (spec 06 §1.4–§1.10), usada pelo Cartão Ponto (linhas = dias) e pelo
// Ponto Diário (linhas = funcionários). Cada alteração confirmada é gravada na hora (useEdicao).
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { dbSalvar, type Registro } from "../../api";
import { avisar, mostrarErro, perguntar, perguntarCancelar } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { registrarLog } from "../../sessao";
import { type LinhaBatida, type Pendencias, atributosDe, salvarPendencias, tipoPosicao, valorAtual } from "./dados";
import { POSICOES, TITULOS_POSICAO, ehHora, interpretarBatida, mascaraHoraDigitando, normalizarQuantidade } from "./regras";

export type ColunaGrade = {
  chave: string;
  titulo: string;
  largura: number;
  tipo: "batida" | "check" | "texto" | "qtd" | "qtdSinal" | "calc";
  tamanho?: number;
};

/** Colunas de batida visíveis: 6, ou 10 com "ponto 10 batidas" ou algum valor nas posições 4/5. */
export function colunasBatida(dez: boolean): ColunaGrade[] {
  return POSICOES.slice(0, dez ? 10 : 6).map((chave, i) => ({ chave, titulo: TITULOS_POSICAO[i], largura: 67, tipo: "batida" }));
}
export const temDezBatidas = (regs: (Registro | null)[]) => regs.some((r) => POSICOES.slice(6).some((c) => r?.[c]));

type Cel = { l: number; c: number }; // c = -1: coluna de rótulo (Data / Nome)
type Resultado = "ok" | "invalido" | "cancelado";

let ultimoMotivo = ""; // pré-preenche o próximo diálogo de motivo (spec 06 §1.7 passo 3)

/**
 * Pendências de edição de uma tela (spec 06 §0.5): salvar, perguntar antes de trocar/fechar.
 * `aposSalvar` recarrega os dados da tela.
 */
export function useEdicao(linhas: LinhaBatida[], aposSalvar: () => Promise<void> | void) {
  const janela = useJanela();
  const [pend, setPend] = useState<Pendencias>({});
  const ref = useRef({ pend, linhas, aposSalvar });
  ref.current = { pend, linhas, aposSalvar };

  async function salvar(): Promise<boolean> {
    const { pend, linhas } = ref.current;
    if (!Object.keys(pend).length) return true;
    try {
      await salvarPendencias(linhas, pend);
      setPend({});
      await ref.current.aposSalvar();
      return true;
    } catch (x) {
      const { gravadas = [], erro = x } = x as { gravadas?: string[]; erro?: unknown };
      setPend((p) => Object.fromEntries(Object.entries(p).filter(([k]) => !gravadas.includes(k))));
      await mostrarErro(erro);
      if (gravadas.length) await ref.current.aposSalvar();
      return false;
    }
  }

  // Gravação automática: cada alteração confirmada (hora com motivo, justificativa, marcação, mover)
  // é gravada na hora — não é preciso clicar em "Salvar" a cada detalhe.
  const gravando = useRef(false);
  useEffect(() => {
    if (gravando.current || !Object.keys(pend).length) return;
    const lote = pend;
    gravando.current = true;
    // Tira da fila só o que foi gravado: uma alteração feita durante a gravação é um objeto novo e fica.
    const tirar = (gravadas: string[]) =>
      setPend((p) => Object.fromEntries(Object.entries(p).filter(([k, v]) => !(gravadas.includes(k) && v === lote[k]))));
    void (async () => {
      try {
        await salvarPendencias(ref.current.linhas, lote);
        await ref.current.aposSalvar(); // recarrega antes de tirar da fila: a célula não pisca o valor antigo
        tirar(Object.keys(lote));
      } catch (x) {
        // Falhou: desfaz na tela o que não foi gravado (o banco não mudou) e avisa; sem repetir sozinho.
        const { gravadas = [], erro = x } = x as { gravadas?: string[]; erro?: unknown };
        tirar(Object.keys(lote));
        await ref.current.aposSalvar();
        await mostrarErro(gravadas.length ? erro : `Não foi possível gravar a alteração:\n${erro}`);
      } finally {
        gravando.current = false;
      }
    })();
  }, [pend]); // eslint-disable-line react-hooks/exhaustive-deps

  async function podeProsseguir(): Promise<boolean> {
    if (!Object.keys(ref.current.pend).length) return true;
    const r = await perguntarCancelar("Existem alterações não salvas. Deseja salvar?");
    if (r === "cancelar") return false;
    if (r === "nao") { ref.current.pend = {}; setPend({}); return true; }
    return salvar();
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => janela.aoFechar(podeProsseguir), []);
  return { pend, setPend, salvar, podeProsseguir, pendente: Object.keys(pend).length > 0 };
}

const ddmmaa = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(2, 4)}`;

export function GradeBatidas(p: {
  linhas: LinhaBatida[];
  colunas: ColunaGrade[];
  tituloRotulo: string;
  larguraRotulo: number;
  somenteLeitura: boolean;
  justificativas: string[];
  pend: Pendencias;
  setPend: (f: (p: Pendencias) => Pendencias) => void;
  /** Recarrega dados do banco (após "Editar motivo" ou nova justificativa). */
  aoRecarregar: () => void;
}) {
  const janela = useJanela();
  const { linhas, colunas } = p;
  const caixa = useRef<HTMLDivElement | null>(null);
  const [sel, setSel] = useState<Cel>({ l: 0, c: 0 });
  const [ancora, setAncora] = useState<Cel>({ l: 0, c: 0 });
  const [editando, setEditando] = useState<{ texto: string; tudo?: boolean } | null>(null);
  const [combo, setCombo] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [dica, setDica] = useState<{ x: number; y: number; titulo: string; texto: string } | null>(null);
  const [pos, setPos] = useState<{ mover?: CSSProperties; combo?: CSSProperties }>({});
  const arrastando = useRef(false);

  const batidas = colunas.map((c, i) => (c.tipo === "batida" ? i : -1)).filter((i) => i >= 0);
  const valor = (l: LinhaBatida, col: string) => valorAtual(l, p.pend, col);
  const foco = () => setTimeout(() => caixa.current?.focus(), 0);

  function bloqueio(l: LinhaBatida | undefined, c: number): string | null {
    if (!l || c < 0 || colunas[c].tipo === "calc" || p.somenteLeitura) return "";
    if (l.arquivado) return "Este dia pertence a um período de cálculos arquivado e não pode ser alterado.";
    if (l.fora) return "Este dia está fora do período de contrato do funcionário.";
    return null;
  }
  /** true se editável; senão avisa (quando há motivo) e devolve false. */
  function podeEditar(l: LinhaBatida | undefined, c: number): boolean {
    const b = bloqueio(l, c);
    if (b) void avisar(b);
    return b === null;
  }

  function celulasSelecionadas(): Cel[] {
    const r: Cel[] = [];
    for (let l = Math.min(sel.l, ancora.l); l <= Math.max(sel.l, ancora.l); l++)
      for (let c = Math.min(sel.c, ancora.c); c <= Math.max(sel.c, ancora.c); c++) r.push({ l, c });
    return r;
  }
  const selecionada = (l: number, c: number) =>
    l >= Math.min(sel.l, ancora.l) && l <= Math.max(sel.l, ancora.l) && c >= Math.min(sel.c, ancora.c) && c <= Math.max(sel.c, ancora.c);

  function ir(l: number, c: number, estender = false) {
    const n = { l: Math.max(0, Math.min(linhas.length - 1, l)), c: Math.max(-1, Math.min(colunas.length - 1, c)) };
    setSel(n);
    if (!estender) setAncora(n);
    setTimeout(() => caixa.current?.querySelector(`[data-k="${n.l}:${n.c}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" }), 0);
  }

  // ---------- alterações pendentes ----------

  const temMotivo = (l: LinhaBatida) => Object.keys(p.pend[l.chave]?.motivos ?? {}).length > 0;
  const temMovimento = (l: LinhaBatida) => Object.keys(p.pend[l.chave]?.valores ?? {}).some((k) => k.startsWith("fdados_"));

  function alterar(l: LinhaBatida, valores: Record<string, unknown>, motivo?: string, incluiu = false) {
    p.setPend((ant) => {
      const atual = ant[l.chave] ?? { valores: {}, motivos: {} };
      const motivos = { ...atual.motivos };
      for (const k of Object.keys(valores)) {
        if (motivo !== undefined && POSICOES.includes(k)) motivos[k] = motivo;
        else if (POSICOES.includes(k)) delete motivos[k];
      }
      return { ...ant, [l.chave]: { valores: { ...atual.valores, ...valores }, motivos, incluiu: atual.incluiu || incluiu } };
    });
  }

  async function pedirMotivo(titulo: string, l: LinhaBatida, horas: string[], tipo: string, inicial = ultimoMotivo): Promise<string | undefined> {
    const m = await janela.abrirModal<string>("mov:motivo", { titulo, registro: `${ddmmaa(l.dia)} - ${horas.join(", ")}`, tipo, motivo: inicial });
    if (m) ultimoMotivo = m;
    foco();
    return m;
  }

  async function exigirSemMistura(l: LinhaBatida, movendo: boolean): Promise<boolean> {
    if (movendo ? !temMotivo(l) : !temMovimento(l)) return true;
    await avisar("Salve as alterações deste dia antes de continuar.");
    return false;
  }

  async function confirmarEdicao(cel: Cel, texto: string): Promise<Resultado> {
    const l = linhas[cel.l], col = colunas[cel.c];
    const t = texto.trim();
    if (col.tipo === "batida") {
      if (t === "") { await apagar([cel]); return "ok"; }
      const ent = interpretarBatida(t, p.justificativas);
      if ("erro" in ent) { await avisar(ent.erro); return "invalido"; }
      if ("justificativa" in ent) { await aplicarJustificativa([cel], ent.justificativa); return "ok"; }
      const antigo = valor(l, col.chave);
      if (ent.hora === antigo) return "ok";
      if (!(await exigirSemMistura(l, false))) return "cancelado";
      const alteracao = ehHora(antigo);
      const motivo = await pedirMotivo(alteracao ? "Informe o motivo da alteração" : "Informe o motivo da inclusão manual", l, [ent.hora],
        alteracao ? `Alteração (de ${antigo} para ${ent.hora})` : "Inclusão manual");
      if (!motivo) return "cancelado";
      alterar(l, { [col.chave]: ent.hora }, motivo, !alteracao);
      return "ok";
    }
    if (col.tipo === "texto") { alterar(l, { [col.chave]: t.slice(0, col.tamanho ?? 50) || null }); return "ok"; }
    const q = normalizarQuantidade(t, col.tipo === "qtdSinal");
    if (q === undefined) { await avisar("Valor de horas inválido."); return "invalido"; }
    alterar(l, { [col.chave]: q });
    return "ok";
  }

  async function apagar(cels: Cel[]) {
    const alvos = cels.filter((x) => x.c >= 0 && bloqueio(linhas[x.l], x.c) === null && colunas[x.c].tipo !== "calc");
    if (!alvos.length) return void podeEditar(linhas[cels[0]?.l], cels[0]?.c ?? -1);
    const comHora = alvos.filter((x) => colunas[x.c].tipo === "batida" && ehHora(valor(linhas[x.l], colunas[x.c].chave)));
    for (const x of comHora) if (!(await exigirSemMistura(linhas[x.l], false))) return;
    let motivo: string | undefined;
    if (comHora.length) {
      const l0 = linhas[comHora[0].l];
      motivo = await pedirMotivo("Informe o motivo da exclusão", l0, comHora.map((x) => String(valor(linhas[x.l], colunas[x.c].chave))), "Exclusão");
      if (!motivo) return;
    }
    for (const x of alvos) {
      const l = linhas[x.l], col = colunas[x.c];
      const v = valor(l, col.chave);
      if (col.tipo === "check") alterar(l, { [col.chave]: 0 });
      else if (v !== null && v !== "") alterar(l, { [col.chave]: null }, col.tipo === "batida" && ehHora(v) ? motivo : undefined);
    }
  }

  async function aplicarJustificativa(cels: Cel[], nome: string) {
    let alvos = cels.filter((x) => x.c >= 0 && colunas[x.c].tipo === "batida");
    // Seleção na coluna de rótulo: posições do horário do dia (memória) ou Entrada 1..Saída 2.
    for (const x of cels.filter((x) => x.c < 0)) {
      const l = linhas[x.l];
      const comMem = batidas.filter((c) => ehHora(l.registro?.[`mem_${colunas[c].chave}`]));
      alvos.push(...(comMem.length ? comMem : batidas.slice(0, 4)).map((c) => ({ l: x.l, c })));
    }
    // Data + batidas na mesma seleção repetiriam células.
    alvos = alvos.filter((x, i) => bloqueio(linhas[x.l], x.c) === null && alvos.findIndex((y) => y.l === x.l && y.c === x.c) === i);
    if (!alvos.length) return void podeEditar(linhas[cels[0]?.l], Math.max(0, cels[0]?.c ?? 0));
    const comHora = alvos.filter((x) => ehHora(valor(linhas[x.l], colunas[x.c].chave)));
    let motivo: string | undefined;
    if (comHora.length) {
      for (const x of comHora) if (!(await exigirSemMistura(linhas[x.l], false))) return;
      const horas = comHora.map((x) => String(valor(linhas[x.l], colunas[x.c].chave)));
      const texto = horas.length === 1 ? `A batida ${horas[0]} será substituída pela justificativa. Continuar?` : `As batidas ${horas.join(", ")} serão substituídas pela justificativa. Continuar?`;
      if (!(await perguntar(texto))) return;
      motivo = await pedirMotivo("Informe o motivo da exclusão", linhas[comHora[0].l], horas, "Exclusão");
      if (!motivo) return;
    }
    for (const x of alvos) {
      const l = linhas[x.l], col = colunas[x.c].chave;
      alterar(l, { [col]: nome }, ehHora(valor(l, col)) ? motivo : undefined);
    }
    foco();
  }

  async function escolherJustificativa(nome: string) {
    setCombo(false);
    if (nome !== "<Outra>") return void (await aplicarJustificativa(celulasSelecionadas(), nome));
    const nova = await janela.abrirModal<{ nome?: string }>("mnu2JUST:form", {});
    if (nova?.nome) {
      p.aoRecarregar();
      await aplicarJustificativa(celulasSelecionadas(), nova.nome);
    }
    foco();
  }

  async function mover(dir: -1 | 1) {
    const l = linhas[sel.l];
    const i = batidas.indexOf(sel.c), j = batidas[i + dir];
    if (i < 0 || j === undefined || !podeEditar(l, sel.c)) return;
    if (!(await exigirSemMistura(l, true))) return;
    const a = colunas[sel.c].chave, b = colunas[j].chave;
    const mudancas: Record<string, unknown> = {};
    [a, ...atributosDe(a)].forEach((ca, k) => {
      const cb = [b, ...atributosDe(b)][k];
      // auto_* é NOT NULL no banco.
      mudancas[ca] = valor(l, cb) ?? (k === 4 ? 0 : null);
      mudancas[cb] = valor(l, ca) ?? (k === 4 ? 0 : null);
    });
    alterar(l, mudancas);
    ir(sel.l, j);
  }

  async function editarMotivo() {
    const l = linhas[sel.l], col = colunas[sel.c]?.chave;
    const fd = Number(l?.registro?.[`fdados_${col}`]);
    const f = l?.fonte.get(fd);
    if (!f) return;
    const m = await pedirMotivo("Informe o motivo da alteração", l, [String(l.registro?.[col] ?? "")], "Inclusão manual", f.motivo);
    if (!m) return;
    try {
      await dbSalvar("fonte_dados", { id: fd, motivo: m });
      await registrarLog(103, `FUNCIONÁRIO_ID ${l.funcionario_id}, DATA ${ddmmaa(l.dia)}`);
      p.aoRecarregar();
    } catch (e) { await mostrarErro(e); }
  }

  function alternar(cel: Cel, marcar?: boolean) {
    const l = linhas[cel.l], col = colunas[cel.c];
    if (col?.tipo !== "check" || !podeEditar(l, cel.c)) return;
    alterar(l, { [col.chave]: (marcar ?? !valor(l, col.chave)) ? 1 : 0 });
  }

  /** `texto`: primeira tecla digitada (substitui); sem ele mantém o conteúdo; `tudo` o deixa selecionado (menu "Editar"). */
  function iniciarEdicao(texto?: string, tudo = false) {
    const l = linhas[sel.l], col = colunas[sel.c];
    if (!col || col.tipo === "check" || !podeEditar(l, sel.c)) return;
    setEditando({ texto: texto ?? String(valor(l, col.chave) ?? ""), tudo });
  }

  async function fecharEditor(texto: string, avancar: "direita" | "tab" | "nenhum", voltar = false) {
    const r = await confirmarEdicao(sel, texto);
    // Inválido: continua editando (o aviso tirou o foco do editor).
    if (r === "invalido") return void caixa.current?.querySelector<HTMLInputElement>("input.mv-editor")?.focus();
    setEditando(null);
    foco();
    if (r !== "ok") return;
    if (avancar === "tab") ir(sel.l, sel.c + (voltar ? -1 : 1));
    else if (avancar === "direita") {
      const i = batidas.indexOf(sel.c);
      if (i < 0) ir(sel.l + 1, sel.c);
      else if (i < batidas.length - 1) ir(sel.l, batidas[i + 1]);
      else if (sel.l < linhas.length - 1) ir(sel.l + 1, batidas[0]);
    }
  }

  // ---------- teclado e mouse ----------

  function tecla(e: React.KeyboardEvent) {
    if (editando || combo) return;
    const pagina = Math.max(1, Math.floor((caixa.current?.clientHeight ?? 300) / 20) - 2);
    const k = e.key, sh = e.shiftKey;
    const nav = (l: number, c: number, estender = sh) => { e.preventDefault(); ir(l, c, estender); };
    if (k === "ArrowDown") return nav(sel.l + 1, sel.c);
    if (k === "ArrowUp") return nav(sel.l - 1, sel.c);
    if (k === "ArrowRight") return nav(sel.l, sel.c + 1);
    if (k === "ArrowLeft") return nav(sel.l, sel.c - 1);
    if (k === "Tab") return nav(sel.l, sel.c + (sh ? -1 : 1), false);
    if (k === "Home") return nav(e.ctrlKey ? 0 : sel.l, e.ctrlKey ? sel.c : -1);
    if (k === "End") return nav(e.ctrlKey ? linhas.length - 1 : sel.l, e.ctrlKey ? sel.c : colunas.length - 1);
    if (k === "PageDown") return nav(sel.l + pagina, sel.c);
    if (k === "PageUp") return nav(sel.l - pagina, sel.c);
    if (k === "Enter") return nav(sel.l + 1, sel.c, false);
    if (k === "F2") { e.preventDefault(); return iniciarEdicao(); }
    if (k === "Delete" || k === "Backspace") { e.preventDefault(); return void apagar(celulasSelecionadas()); }
    const col = colunas[sel.c];
    if (col?.tipo === "check") {
      if (k === " ") { e.preventDefault(); return alternar(sel); }
      if (k === "x" || k === "X") { e.preventDefault(); return alternar(sel, true); }
      return;
    }
    if (k.length === 1 && !e.ctrlKey && !e.altKey && col) { e.preventDefault(); iniciarEdicao(k); }
  }

  function clicar(e: React.MouseEvent, cel: Cel) {
    if (e.button === 2 && selecionada(cel.l, cel.c)) return;
    if (editando) return;
    setCombo(false);
    if (e.shiftKey) setSel(cel);
    else { setSel(cel); setAncora(cel); }
    arrastando.current = e.button === 0;
  }

  function duploClique(cel: Cel) {
    const l = linhas[cel.l], col = colunas[cel.c];
    // Duplo clique na Data/Nome: justificativa nas posições do horário do dia (spec 06 §1.6).
    if (cel.c < 0) { if (!p.somenteLeitura && l && !l.arquivado && !l.fora) abrirCombo(); return; }
    if (!col) return;
    if (col.tipo === "batida") { if (podeEditar(l, cel.c)) abrirCombo(); }
    else if (col.tipo === "check") alternar(cel);
    else iniciarEdicao();
  }

  function abrirCombo() {
    setCombo(true);
  }

  // Posição do mini-controle de mover e do combo de justificativas (spec 06 §1.6, §1.9).
  useLayoutEffect(() => {
    const td = caixa.current?.querySelector<HTMLElement>(`[data-k="${sel.l}:${sel.c}"]`);
    if (!td) return setPos({});
    const l = linhas[sel.l], col = colunas[sel.c];
    const unica = sel.l === ancora.l && sel.c === ancora.c;
    const conteudo = col?.tipo === "batida" && !!valor(l, col.chave);
    setPos({
      mover: unica && conteudo && !editando && !combo && bloqueio(l, sel.c) === null ? { left: td.offsetLeft + td.offsetWidth / 2 - 20, top: Math.max(0, td.offsetTop - 18) } : undefined,
      combo: combo ? { left: td.offsetLeft, top: td.offsetTop + td.offsetHeight } : undefined,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, ancora, editando, combo, linhas, p.pend]);

  // ---------- renderização ----------

  function celula(l: LinhaBatida, li: number, col: ColunaGrade, ci: number) {
    const v = valor(l, col.chave);
    const alterada = !!p.pend[l.chave] && col.chave in p.pend[l.chave].valores;
    const cls: string[] = [];
    let texto = "";
    let manual = false;
    if (col.tipo === "calc") { texto = l.calc?.[ci - colunas.findIndex((c) => c.tipo === "calc")] ?? ""; cls.push("mv-calc"); }
    else if (col.tipo === "check") { texto = v ? "X" : ""; cls.push("mv-chk"); }
    else texto = v === null || v === undefined ? "" : String(v);
    if (col.tipo === "batida" && texto) {
      if (!ehHora(texto)) cls.push("mv-just");
      else if (!alterada) {
        const t = tipoPosicao(l, col.chave);
        manual = t === "manual";
        if (t === "pre") cls.push("mv-azul");
      }
    }
    if (l.arquivado) cls.push("mv-arq");
    if (l.fora) cls.push("mv-fora");
    if (alterada) cls.push("mv-alt");
    if (selecionada(li, ci) && !(editando && sel.l === li && sel.c === ci)) cls.push("mv-sel");
    const emEdicao = editando && sel.l === li && sel.c === ci;
    return (
      <td key={ci} data-k={`${li}:${ci}`} className={cls.join(" ")}
        onMouseDown={(e) => clicar(e, { l: li, c: ci })}
        onMouseEnter={(e) => {
          if (arrastando.current && e.buttons === 1) setSel({ l: li, c: ci });
          if (manual) {
            const fd = Number(l.registro?.[`fdados_${col.chave}`]);
            const f = l.fonte.get(fd);
            const bac = l.registro?.[`bac_${col.chave}`];
            setDica({ x: e.clientX + 12, y: e.clientY + 14, titulo: bac && bac !== texto ? "Alteração" : "Inclusão manual", texto: f?.motivo ?? "" });
          }
        }}
        onMouseLeave={() => manual && setDica(null)}
        onDoubleClick={() => duploClique({ l: li, c: ci })}>
        {emEdicao ? (
          <input className="mv-editor" autoFocus defaultValue={editando!.texto} maxLength={col.tipo === "texto" ? col.tamanho ?? 50 : 10}
            onFocus={(e) => { const n = e.target.value.length; e.target.setSelectionRange(editando!.tudo ? 0 : n, n); }}
            onInput={(e) => {
              // Só ao inserir: apagar com Backspace continua tirando os dois-pontos.
              if (col.tipo !== "batida" || !(e.nativeEvent as InputEvent).inputType?.startsWith("insert")) return;
              const v = mascaraHoraDigitando(e.currentTarget.value);
              if (v !== e.currentTarget.value) e.currentTarget.value = v;
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              const alvo = e.currentTarget.value;
              if (e.key === "Enter") { e.preventDefault(); void fecharEditor(alvo, "direita"); }
              else if (e.key === "Tab") { e.preventDefault(); void fecharEditor(alvo, "tab", e.shiftKey); }
              else if (e.key === "Escape") { e.preventDefault(); setEditando(null); foco(); }
            }} />
        ) : texto}
        {manual && <span className="mv-man">!</span>}
      </td>
    );
  }

  const cel = linhas[sel.l] ? colunas[sel.c] : undefined;
  const lSel = linhas[sel.l];
  const editavelSel = !!lSel && bloqueio(lSel, sel.c) === null;
  const ehBatida = cel?.tipo === "batida";
  const conteudoSel = !!cel && !!lSel && !!valor(lSel, cel.chave);
  const manualSalvo = ehBatida && !!lSel && !(p.pend[lSel.chave] && cel!.chave in p.pend[lSel.chave].valores) && tipoPosicao(lSel, cel!.chave) === "manual" && lSel.fonte.has(Number(lSel.registro?.[`fdados_${cel!.chave}`]));
  const iMover = batidas.indexOf(sel.c);
  type Item = { texto: string; acao: () => void; hab: boolean } | null;
  const itensMenu: Item[] = sel.c < 0 || ehBatida
    ? [
        { texto: "Lançar justificativa", acao: abrirCombo, hab: !p.somenteLeitura && (sel.c < 0 ? !!lSel && !lSel.arquivado && !lSel.fora : editavelSel) },
        null,
        { texto: "Editar", acao: () => iniciarEdicao(undefined, true), hab: editavelSel && ehBatida && ehHora(lSel && cel ? valor(lSel, cel.chave) : null) },
        { texto: "Apagar", acao: () => void apagar(celulasSelecionadas()), hab: editavelSel && conteudoSel },
        null,
        { texto: "Editar motivo da alteração", acao: () => void editarMotivo(), hab: !p.somenteLeitura && manualSalvo },
      ]
    : [{ texto: "Limpar", acao: () => void apagar(celulasSelecionadas()), hab: editavelSel && cel?.tipo !== "calc" }];

  return (
    <div className="mov-grade" ref={caixa} tabIndex={0} onKeyDown={tecla}
      onMouseUp={() => { arrastando.current = false; }}
      onContextMenu={(e) => { e.preventDefault(); if (linhas.length) setMenu({ x: e.clientX, y: e.clientY }); }}
      onScroll={() => setDica(null)}>
      <table>
        <colgroup>
          <col style={{ width: p.larguraRotulo }} />
          {colunas.map((c) => <col key={c.chave} style={{ width: c.largura }} />)}
        </colgroup>
        <thead>
          <tr>
            <th className="mv-rot">{p.tituloRotulo}</th>
            {colunas.map((c) => <th key={c.chave} style={{ textAlign: c.tipo === "check" ? "center" : undefined }}>{c.titulo}</th>)}
          </tr>
        </thead>
        <tbody>
          {linhas.map((l, li) => (
            <tr key={l.chave}>
              <td data-k={`${li}:-1`} className={"mv-rot" + (selecionada(li, -1) ? " mv-sel" : "") + (l.fora ? " mv-fora" : "")}
                style={l.rotuloVermelho ? { color: "#e00000" } : undefined}
                onMouseDown={(e) => clicar(e, { l: li, c: -1 })}
                onMouseEnter={(e) => { if (arrastando.current && e.buttons === 1) setSel({ l: li, c: -1 }); }}
                onDoubleClick={() => duploClique({ l: li, c: -1 })}>
                {l.rotulo}
              </td>
              {colunas.map((c, ci) => celula(l, li, c, ci))}
            </tr>
          ))}
        </tbody>
      </table>

      {pos.mover && (
        <div className="mov-mover" style={pos.mover} onMouseDown={(e) => e.stopPropagation()}>
          <button title="Mover para a coluna anterior" disabled={iMover <= 0} onClick={() => void mover(-1)}><ArrowLeft size={13} /></button>
          <button title="Mover para a próxima coluna" disabled={iMover < 0 || iMover >= batidas.length - 1} onClick={() => void mover(1)}><ArrowRight size={13} /></button>
        </div>
      )}

      {combo && pos.combo && (
        <select className="combo-just" style={pos.combo} size={Math.min(10, p.justificativas.length + 1)} autoFocus defaultValue={p.justificativas[0]}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") { e.preventDefault(); void escolherJustificativa(e.currentTarget.value); }
            if (e.key === "Escape") { e.preventDefault(); setCombo(false); foco(); }
          }}
          onClick={(e) => { const v = (e.target as HTMLOptionElement).value; if (v) void escolherJustificativa(v); }}
          onBlur={() => setCombo(false)}>
          {p.justificativas.map((j) => <option key={j} value={j}>{j}</option>)}
          <option value="<Outra>">{"<Outra>"}</option>
        </select>
      )}

      {menu && (
        <div style={{ position: "fixed", inset: 0, zIndex: 14999 }} onMouseDown={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null); }}>
          <div className="mov-menu" style={{ left: menu.x, top: menu.y }} onMouseDown={(e) => e.stopPropagation()}>
            {itensMenu.map((it, i) => it === null ? <div key={i} className="sep" /> : (
              <div key={i} className={"item" + (it.hab ? "" : " des")} onClick={() => { if (!it.hab) return; setMenu(null); it.acao(); }}>{it.texto}</div>
            ))}
          </div>
        </div>
      )}

      {dica && (
        <div className="mov-dica" style={{ left: dica.x, top: dica.y }}>
          <b>{dica.titulo}</b>{dica.texto ? `\n${dica.texto}` : ""}
        </div>
      )}
    </div>
  );
}
