// Grade editável de batidas (spec 06 §1.4–§1.10), usada pelo Cartão Ponto (linhas = dias) e pelo
// Ponto Diário (linhas = funcionários). As alterações ficam pendentes (vermelhas) até "Salvar"; dá para
// misturar quantas quiser no mesmo dia, elas são gravadas na ordem em que foram feitas.
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { dbSalvar, type Registro } from "../../api";
import { avisar, mostrarErro, perguntar, perguntarCancelar } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { registrarLog } from "../../sessao";
import { type ErroSalvar, type LinhaBatida, type Pendencias, salvarPendencias, tipoPosicao, valorAtual } from "./dados";
import { type Operacao, POSICOES, type Retangulo, TITULOS_POSICAO, destinosColagem, ehHora, interpretarBatida, lerColagem, mascaraHoraDigitando, normalizarQuantidade, planejarMovimento, trocarPosicoes } from "./regras";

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
      const { gravadas = [], parcial, erro = x } = x as Partial<ErroSalvar>;
      // Tira o que já foi gravado (dias inteiros e, no dia que falhou, as operações já aplicadas),
      // para um novo "Salvar" não aplicar de novo.
      setPend((p) => {
        const r = Object.fromEntries(Object.entries(p).filter(([k]) => !gravadas.includes(k)));
        if (parcial && r[parcial.chave]) r[parcial.chave] = { ...r[parcial.chave], ops: r[parcial.chave].ops.slice(parcial.aplicadas) };
        return r;
      });
      await mostrarErro(erro);
      if (gravadas.length || parcial) await ref.current.aposSalvar();
      return false;
    }
  }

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
  const [pos, setPos] = useState<{ mover?: CSSProperties; combo?: CSSProperties; destino?: CSSProperties }>({});
  const arrastando = useRef(false);
  /** Ctrl+arrastar: retângulo de origem, célula onde começou e deslocamento atual. */
  const [arrasto, setArrasto] = useState<{ r: Retangulo; l: number; c: number; dl: number; dc: number } | null>(null);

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

  /** Guarda uma alteração pendente: `valores` é como a linha passa a aparecer; `op` é o que gravar no Salvar. */
  function registrar(l: LinhaBatida, valores: Record<string, unknown>, op: Operacao, incluiu = false) {
    p.setPend((ant) => {
      const atual = ant[l.chave] ?? { valores: {}, ops: [] };
      return { ...ant, [l.chave]: { valores: { ...atual.valores, ...valores }, ops: [...atual.ops, op], incluiu: atual.incluiu || incluiu } };
    });
  }
  const alterar = (l: LinhaBatida, valores: Record<string, unknown>, motivo?: string, incluiu = false) =>
    registrar(l, valores, { tipo: "valores", valores, motivo }, incluiu);

  async function pedirMotivo(titulo: string, l: LinhaBatida, horas: string[], tipo: string, inicial = ultimoMotivo): Promise<string | undefined> {
    const m = await janela.abrirModal<string>("mov:motivo", { titulo, registro: `${ddmmaa(l.dia)} - ${horas.join(", ")}`, tipo, motivo: inicial });
    if (m) ultimoMotivo = m;
    foco();
    return m;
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
    const a = colunas[sel.c].chave, b = colunas[j].chave;
    registrar(l, trocarPosicoes((c) => valor(l, c), a, b), { tipo: "mover", de: a, para: b });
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

  // ---------- copiar e colar (Ctrl+C / Ctrl+V) ----------

  /** Texto de uma célula como aparece na grade (é o que vai para a área de transferência). */
  function textoDe(l: LinhaBatida, c: number): string {
    if (c < 0) return l.rotulo;
    const col = colunas[c], v = valor(l, col.chave);
    if (col.tipo === "check") return v ? "X" : "";
    if (col.tipo === "calc") return l.calc?.[c - colunas.findIndex((x) => x.tipo === "calc")] ?? "";
    return v === null || v === undefined ? "" : String(v);
  }

  const retangulo = () => ({ l0: Math.min(sel.l, ancora.l), l1: Math.max(sel.l, ancora.l), c0: Math.min(sel.c, ancora.c), c1: Math.max(sel.c, ancora.c) });

  function copiar(e: React.ClipboardEvent) {
    if (editando || combo || !linhas.length) return; // no editor da célula vale o copiar normal do texto
    e.preventDefault();
    const r = retangulo();
    const texto: string[] = [];
    for (let l = r.l0; l <= r.l1; l++) {
      const cols: string[] = [];
      for (let c = r.c0; c <= r.c1; c++) cols.push(textoDe(linhas[l], c));
      texto.push(cols.join("\t"));
    }
    e.clipboardData.setData("text/plain", texto.join("\r\n"));
  }

  /** Cada valor colado vale como se tivesse sido digitado na célula; batidas pedem um motivo só para a colagem toda. */
  async function colar(e: React.ClipboardEvent) {
    if (editando || combo || p.somenteLeitura || !linhas.length) return;
    e.preventDefault();
    const conteudo = e.clipboardData.getData("text/plain");
    if (!conteudo) return;
    type Plano = { l: LinhaBatida; col: string; valor: unknown; comHora?: boolean; incluiu?: boolean };
    const planos: Plano[] = [];
    let ignoradas = 0;
    for (const d of destinosColagem(lerColagem(conteudo), retangulo(), linhas.length, colunas.length)) {
      const l = linhas[d.l], col = colunas[d.c];
      if (d.c < 0 || !col || col.tipo === "calc" || bloqueio(l, d.c) !== null) { ignoradas++; continue; }
      const t = d.texto.trim(), antigo = valor(l, col.chave);
      if (col.tipo === "batida") {
        if (t === "") {
          if (antigo !== null && antigo !== "") planos.push({ l, col: col.chave, valor: null, comHora: ehHora(antigo) });
          continue;
        }
        const ent = interpretarBatida(t, p.justificativas);
        if ("erro" in ent) { ignoradas++; continue; }
        const novo = "hora" in ent ? ent.hora : ent.justificativa;
        if (novo !== antigo) planos.push({ l, col: col.chave, valor: novo, comHora: ehHora(antigo) || "hora" in ent, incluiu: "hora" in ent && !ehHora(antigo) });
      } else if (col.tipo === "check") {
        const v = /^(x|1|s|sim)$/i.test(t) ? 1 : t === "" || t === "0" ? 0 : undefined;
        if (v === undefined) ignoradas++;
        else planos.push({ l, col: col.chave, valor: v });
      } else if (col.tipo === "texto") {
        planos.push({ l, col: col.chave, valor: t.slice(0, col.tamanho ?? 50) || null });
      } else {
        const q = normalizarQuantidade(t, col.tipo === "qtdSinal");
        if (q === undefined) ignoradas++;
        else planos.push({ l, col: col.chave, valor: q });
      }
    }
    const avisoIgnoradas = ignoradas ? `${ignoradas} célula(s) não receberam a colagem (dia bloqueado, coluna calculada ou valor inválido).` : "";
    if (!planos.length) { if (avisoIgnoradas) await avisar(avisoIgnoradas); return; }
    // Portaria 1510: batida incluída, alterada ou apagada exige motivo — um só para toda a colagem.
    const comHora = planos.filter((x) => x.comHora);
    let motivo: string | undefined;
    if (comHora.length) {
      const resumo = comHora.slice(0, 6).map((x) => `${ddmmaa(x.l.dia)} ${x.valor ?? "(apagar)"}`).join(", ") + (comHora.length > 6 ? ", ..." : "");
      motivo = await janela.abrirModal<string>("mov:motivo", { titulo: "Informe o motivo das alterações", registro: resumo, tipo: `Colagem de ${comHora.length} batida(s)`, motivo: ultimoMotivo });
      foco();
      if (!motivo) return;
      ultimoMotivo = motivo;
    }
    for (const x of planos) alterar(x.l, { [x.col]: x.valor }, x.comHora ? motivo : undefined, x.incluiu);
    if (avisoIgnoradas) await avisar(avisoIgnoradas);
    foco();
  }

  // ---------- mover com Ctrl+arrastar ----------

  /** Deslocamento até a célula sob o mouse, limitado para o destino caber na grade (e não cair na coluna de rótulo). */
  const deslocar = (a: NonNullable<typeof arrasto>, l: number, c: number) => ({
    ...a,
    dl: Math.max(-a.r.l0, Math.min(linhas.length - 1 - a.r.l1, l - a.l)),
    dc: Math.max(-a.r.c0, Math.min(colunas.length - 1 - a.r.c1, c - a.c)),
  });

  async function executarMovimento({ r, dl, dc }: NonNullable<typeof arrasto>) {
    if (!dl && !dc) return;
    const plano = planejarMovimento(r, dl, dc, {
      linhas: linhas.length, colunas: colunas.length,
      tipo: (c) => (colunas[c].tipo === "check" ? `check:${colunas[c].chave}` : colunas[c].tipo),
      ler: (l, c) => valor(linhas[l], colunas[c].chave),
      bloqueio: (l, c) => bloqueio(linhas[l], c),
    });
    if ("erro" in plano) { if (plano.erro) await avisar(plano.erro); return foco(); }
    // Portaria 1510: batida que muda de dia/funcionário é exclusão + inclusão manual — um motivo para o movimento todo.
    const comHora = plano.passos.filter((x) => x.tipo === "valor" && x.comHora);
    let motivo: string | undefined;
    if (comHora.length) {
      const rot = (l: number) => (linhas[0].dia === linhas[linhas.length - 1].dia ? linhas[l].rotulo : ddmmaa(linhas[l].dia));
      const itens = comHora.flatMap((x) => x.tipo !== "valor" ? [] : x.de
        ? [`${rot(x.de.l)} ${x.valor ?? "(vazio)"} → ${rot(x.l)}${ehHora(x.antigo) ? ` (substitui ${x.antigo})` : ""}`]
        : comHora.some((y) => y.tipo === "valor" && y.de?.l === x.l && y.de.c === x.c) ? [] : [`${rot(x.l)} ${x.antigo} (apagar)`]);
      motivo = await janela.abrirModal<string>("mov:motivo", { titulo: "Informe o motivo da movimentação", registro: itens.slice(0, 6).join(", ") + (itens.length > 6 ? ", ..." : ""), tipo: `Movimentação de ${itens.length} batida(s)`, motivo: ultimoMotivo });
      foco();
      if (!motivo) return;
      ultimoMotivo = motivo;
    }
    // p.pend só muda no próximo render: as trocas seguidas leem umas às outras por aqui.
    const local = new Map<string, unknown>();
    const ler = (l: LinhaBatida, col: string) => { const k = `${l.chave}|${col}`; return local.has(k) ? local.get(k) : valor(l, col); };
    for (const x of plano.passos) {
      const l = linhas[x.l];
      if (x.tipo === "trocar") {
        const de = colunas[x.de].chave, para = colunas[x.para].chave;
        const v = trocarPosicoes((c) => ler(l, c), de, para);
        for (const [c, y] of Object.entries(v)) local.set(`${l.chave}|${c}`, y);
        registrar(l, v, { tipo: "mover", de, para });
      } else alterar(l, { [colunas[x.c].chave]: x.valor }, x.comHora ? motivo : undefined, x.incluiu);
    }
    setAncora({ l: r.l0 + dl, c: r.c0 + dc });
    setSel({ l: r.l1 + dl, c: r.c1 + dc });
    foco();
  }

  // Soltar fora da grade cancela (dentro dela o onMouseUp da grade executa antes).
  useEffect(() => {
    if (!arrasto) return;
    const cancelar = () => setArrasto(null);
    window.addEventListener("mouseup", cancelar);
    return () => window.removeEventListener("mouseup", cancelar);
  }, [arrasto]);

  // ---------- teclado e mouse ----------

  function tecla(e: React.KeyboardEvent) {
    if (arrasto) { if (e.key === "Escape") setArrasto(null); return e.preventDefault(); }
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
    if (arrasto || (e.button === 2 && selecionada(cel.l, cel.c))) return;
    if (editando) return;
    setCombo(false);
    // Ctrl+arrastar move a seleção (ou só a célula clicada, se ela está fora da seleção); a coluna de rótulo fica.
    if (e.button === 0 && e.ctrlKey && !p.somenteLeitura) {
      const r = selecionada(cel.l, cel.c) ? retangulo() : { l0: cel.l, l1: cel.l, c0: cel.c, c1: cel.c };
      if (!selecionada(cel.l, cel.c)) { setSel(cel); setAncora(cel); }
      if (r.c1 >= 0) { arrastando.current = false; return setArrasto({ r: { ...r, c0: Math.max(0, r.c0) }, l: cel.l, c: cel.c, dl: 0, dc: 0 }); }
    }
    if (e.shiftKey) setSel(cel);
    else { setSel(cel); setAncora(cel); }
    arrastando.current = e.button === 0;
  }

  /** Mouse entrando numa célula: estende a seleção (arrastar) ou move o destino (Ctrl+arrastar). */
  function entrar(e: React.MouseEvent, cel: Cel) {
    if (arrasto) setArrasto(e.buttons & 1 ? deslocar(arrasto, cel.l, cel.c) : null);
    else if (arrastando.current && e.buttons === 1) setSel(cel);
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
      mover: unica && conteudo && !editando && !combo && !arrasto && bloqueio(l, sel.c) === null ? { left: td.offsetLeft + td.offsetWidth / 2 - 20, top: Math.max(0, td.offsetTop - 18) } : undefined,
      combo: combo ? { left: td.offsetLeft, top: td.offsetTop + td.offsetHeight } : undefined,
      destino: moldura(),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, ancora, editando, combo, linhas, p.pend, arrasto]);

  /** Contorno tracejado do destino do Ctrl+arrastar, da primeira à última célula. */
  function moldura(): CSSProperties | undefined {
    if (!arrasto) return;
    const { r, dl, dc } = arrasto;
    const td = (l: number, c: number) => caixa.current?.querySelector<HTMLElement>(`[data-k="${l}:${c}"]`);
    const a = td(r.l0 + dl, r.c0 + dc), b = td(r.l1 + dl, r.c1 + dc);
    if (!a || !b) return;
    return { left: a.offsetLeft, top: a.offsetTop, width: b.offsetLeft + b.offsetWidth - a.offsetLeft, height: b.offsetTop + b.offsetHeight - a.offsetTop };
  }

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
          entrar(e, { l: li, c: ci });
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
    <div className={"mov-grade" + (arrasto ? " mv-movendo" : "")} ref={caixa} tabIndex={0} onKeyDown={tecla} onCopy={copiar} onPaste={(e) => void colar(e)}
      onMouseUp={(e) => {
        arrastando.current = false;
        // Soltar outro botão no meio do Ctrl+arrastar cancela.
        if (arrasto) { setArrasto(null); if (e.button === 0) void executarMovimento(arrasto); }
      }}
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
                onMouseEnter={(e) => entrar(e, { l: li, c: -1 })}
                onDoubleClick={() => duploClique({ l: li, c: -1 })}>
                {l.rotulo}
              </td>
              {colunas.map((c, ci) => celula(l, li, c, ci))}
            </tr>
          ))}
        </tbody>
      </table>

      {pos.destino && <div className="mv-destino" style={pos.destino} />}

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
