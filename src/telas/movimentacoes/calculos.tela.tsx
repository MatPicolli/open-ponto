// Relatórios > Cálculos (spec 06 §3): grade diária com batidas + colunas de cálculo e linha de totais.
import { ArrowDown, ArrowUp, Check, FileOutput, FileSearch, Filter, Printer, Settings2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { chamar, dbExcluir, dbListar, dbSalvar, type ResultadoCalculo } from "../../api";
import { Botao, Caixa, CampoHora, CampoTexto, Linha, Selecao } from "../../componentes/Campos";
import { CabecalhoTela } from "../../componentes/Grid";
import { avisar, mostrarErro } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { registrarLog } from "../../sessao";
import type { DefTela } from "../registro";
import {
  FILTRO_VAZIO, type FiltroFunc, type Funcionario, carregarArquivados, configLigada, gravarConfig, lerConfig, listarFuncionarios, proximoId, renomes,
} from "./dados";
import {
  type Consistencia, bancoParaDia, diaParaBanco, diaParaBr, fmtDecimal, fmtHhmm, mesCorrente, minutos, normalizarQuantidade, ordenarColunas,
  foraTolerancia, passaConsistencia, periodoValido, totalVermelho,
} from "./regras";
import { ListaDupla } from "../relatorios/impressao/Dialogo";
import { BarraFuncionario, BotaoLink, CamposFiltroFunc, ListaSimples, Popover } from "./ui";

const PRIMEIRA_CALC = 11; // 0 = Data, 1..10 = batidas
const SEM_CONSISTENCIA: Consistencia = { coluna: "", modo: "branco", comparacao: "qualquer", limite: "" };

type Opcoes = { decimal: boolean; ocultas: string[]; min: string; max: string; destacar: boolean };

async function lerOpcoes(): Promise<Opcoes> {
  const [d, o, mi, ma, de] = await Promise.all(["CalculosTotaisDecimais", "CalculosColunasOcultas", "BH_Aviso_Min", "BH_Aviso_Max", "CalculosDestacarTolerancia"].map(lerConfig));
  return { decimal: configLigada(d), ocultas: (o ?? "").split(";").filter(Boolean), min: mi ?? "", max: ma ?? "", destacar: configLigada(de) };
}

function Calculos() {
  const janela = useJanela();
  const somenteLeitura = !!janela.params.somenteLeitura;
  const [filtro, setFiltro] = useState<FiltroFunc>(FILTRO_VAZIO);
  const [cons, setCons] = useState<[Consistencia, Consistencia]>([SEM_CONSISTENCIA, SEM_CONSISTENCIA]);
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([]);
  const [funcId, setFuncId] = useState<number | null>(null);
  const [ini, setIni] = useState("");
  const [fim, setFim] = useState("");
  const [res, setRes] = useState<ResultadoCalculo | null>(null);
  const [opc, setOpc] = useState<Opcoes>({ decimal: false, ocultas: [], min: "", max: "", destacar: false });
  const [negrito, setNegrito] = useState(new Map<string, boolean[]>());
  const [escolhidos, setEscolhidos] = useState<number[]>([]);
  const [nomes, setNomes] = useState(new Map<string, string>());
  const [sequencia, setSequencia] = useState<string[]>([]);
  const [arquivados, setArquivados] = useState<(d: string) => boolean>(() => () => false);
  const [sel, setSel] = useState(-1);
  const [menu, setMenu] = useState<{ x: number; y: number; dia: string } | null>(null);
  const [pop, setPop] = useState<"filtros" | null>(null);
  const estado = useRef({ funcId, ini, fim });
  estado.current = { funcId, ini, fim };

  useEffect(() => {
    if (somenteLeitura) janela.definirTitulo("Cálculos - Somente Leitura");
    void (async () => {
      try {
        const [a, b, fs] = await Promise.all([lerConfig("CalculosPeriodoIni"), lerConfig("CalculosPeriodoFim"), listarFuncionarios(FILTRO_VAZIO)]);
        const [mi, mf] = mesCorrente(new Date().toISOString().slice(0, 10));
        setFuncionarios(fs);
        await carregar(fs[0]?.id ?? null, a ? bancoParaDia(a) : mi, b ? bancoParaDia(b) : mf);
      } catch (e) { await mostrarErro(e); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function carregar(id = estado.current.funcId, i = estado.current.ini, f = estado.current.fim) {
    setFuncId(id); setIni(i); setFim(f);
    estado.current = { funcId: id, ini: i, fim: f };
    if (!periodoValido(i, f)) return void (await avisar("Período inválido"));
    try {
      const [o, n, seq, arq] = await Promise.all([lerOpcoes(), renomes(), dbListar("colunas_sequencia", undefined, "ordem"), carregarArquivados()]);
      setOpc(o); setNomes(n); setSequencia(seq.map((s) => String(s.nome))); setArquivados(() => arq);
      await Promise.all([gravarConfig("CalculosPeriodoIni", diaParaBanco(i)), gravarConfig("CalculosPeriodoFim", diaParaBanco(f))]);
      if (!id) return setRes(null);
      setRes(null);
      const [r, bs] = await Promise.all([
        chamar<ResultadoCalculo>("calculo", "calcular", { funcionario_id: id, inicio: i, fim: f }),
        o.destacar ? dbListar("batidas", { funcionario_id: id }) : Promise.resolve([]),
      ]);
      setNegrito(new Map(bs.filter((b) => { const d = bancoParaDia(b.data); return d >= i && d <= f; }).map((b) => [bancoParaDia(b.data), foraTolerancia(b)])));
      setRes(r);
      const saldo = r.colunas.findIndex((c) => c.nome === "BSaldo");
      if (saldo >= 0 && (o.min || o.max) && r.dias.some((d) => d.no_periodo && foraDoLimite(d.valores[saldo], o))) {
        await avisar("O saldo do banco de horas ultrapassou o limite configurado.");
      }
    } catch (e) { await mostrarErro(e); }
  }

  async function aplicarFiltro(novo: FiltroFunc, esc = escolhidos) {
    setFiltro(novo); setEscolhidos(esc);
    try {
      const fs = (await listarFuncionarios(novo)).filter((x) => !esc.length || esc.includes(x.id));
      setFuncionarios(fs);
      if (!fs.some((x) => x.id === funcId)) await carregar(fs[0]?.id ?? null);
    } catch (e) { await mostrarErro(e); }
  }

  // Colunas visíveis: batidas visíveis + cálculo na ordem de colunas_sequencia, sem as ocultas.
  const nomesCol = res?.colunas.map((c) => c.nome) ?? [];
  const batidas = (res?.colunas ?? []).map((c, i) => (i >= 1 && i < PRIMEIRA_CALC && !c.invisivel ? i : -1)).filter((i) => i >= 0);
  const calc = ordenarColunas(
    (res?.colunas ?? []).map((c, i) => (i >= PRIMEIRA_CALC && !c.invisivel && !opc.ocultas.includes(c.nome) ? i : -1)).filter((i) => i >= 0),
    nomesCol, sequencia);
  const visiveis = [...batidas, ...calc];
  const idx = (nome: string) => nomesCol.indexOf(nome);
  const dias = (res?.dias ?? []).filter((d) => d.no_periodo && cons.every((c) => passaConsistencia(c, d.valores[idx(c.coluna)])));
  const iSaldo = idx("BSaldo");

  function total(i: number) {
    const v = res?.totais[i] ?? "";
    const m = minutos(v);
    return opc.decimal && m !== null ? fmtDecimal(m) : v ?? "";
  }

  async function renomear(i: number) {
    if (i < PRIMEIRA_CALC) return;
    if (await janela.abrirModal("calculos:renomear", { nome: nomesCol[i], novo: nomes.get(nomesCol[i]) ?? "" })) await carregar();
  }

  // ---------- menu de contexto (spec 06 §3.5) ----------

  async function lerDia(dia: string) {
    return (await dbListar("batidas", { funcionario_id: funcId, data: diaParaBanco(dia) }))[0] ?? null;
  }
  async function alternarFlag(dia: string, col: string) {
    try {
      const b = await lerDia(dia);
      await chamar("afd", "salvar_dia", { funcionario_id: funcId, data: dia, valores: { [col]: b?.[col] ? 0 : 1 } });
      await registrarLog(86, `FUNCIONÁRIO_ID ${funcId}, DATA ${diaParaBr(dia)}`);
      await carregar();
    } catch (e) { await mostrarErro(e); }
  }
  async function abrirMenu(e: React.MouseEvent, dia: string) {
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY, dia });
    try { setFlags(await lerDia(dia)); } catch { setFlags(null); }
  }
  const [flags, setFlags] = useState<Record<string, unknown> | null>(null);
  const dialogo = async (tela: string, params: Record<string, unknown>) => { if (await janela.abrirModal(tela, params)) await carregar(); };

  const menuDia = menu?.dia ?? "";
  const editavel = !somenteLeitura && !!menu && !arquivados(menuDia);
  const saldoDia = iSaldo >= 0 ? res?.dias.find((d) => d.data === menuDia)?.valores[iSaldo] : null;
  const marca = (col: string, nome: string) => `${flags?.[col] ? "Desmarcar" : "Marcar"} ${nome}`;
  const itens: ({ texto: string; acao: () => void } | null)[] = [
    { texto: marca("compensado", "Compensado"), acao: () => void alternarFlag(menuDia, "compensado") },
    { texto: marca("almoco_livre", "Almoço Livre"), acao: () => void alternarFlag(menuDia, "almoco_livre") },
    { texto: marca("folga", "Folga"), acao: () => void alternarFlag(menuDia, "folga") },
    null,
    { texto: "Lançar ajuste no banco de horas", acao: () => void dialogo("calculos:ajuste-bh", { funcionario_id: funcId, dia: menuDia }) },
    { texto: "Zerar banco de horas neste dia", acao: () => void dialogo("calculos:ajuste-bh", { funcionario_id: funcId, dia: menuDia, zerar: fmtHhmm(-(minutos(saldoDia) ?? 0)) }) },
    null,
    { texto: "Lançar ajuste de cálculo", acao: () => void dialogo("calculos:ajuste", { funcionario_id: funcId, dia: menuDia, ajuste: flags?.ajuste ?? "" }) },
  ];

  // Exportar/Imprimir valem para a relação de nomes da tela (filtros aplicados), spec 06 §3.8/§3.10.
  const relacao = () => ({ funcionario_ids: funcionarios.map((x) => x.id), inicio: ini, fim });
  async function escolherFuncionarios() {
    const r = await janela.abrirModal<number[]>("calculos:funcionarios", { filtro, selecionados: escolhidos });
    if (r) await aplicarFiltro(filtro, r);
  }
  const nomesEscolhidos = escolhidos.length ? funcionarios.map((x) => x.nome).join(", ") : "";

  const setC = (k: 0 | 1, c: Partial<Consistencia>) => setCons((a) => (k === 0 ? [{ ...a[0], ...c }, a[1]] : [a[0], { ...a[1], ...c }]));
  const colunasCalc: [string, string][] = calc.map((i) => [nomesCol[i], nomes.get(nomesCol[i]) ?? nomesCol[i]]);

  return (
    <div className="mov">
      <CabecalhoTela icone={<FileSearch size={30} color="#2a6fb5" />} titulo="Cálculos" direita={<>
        <BotaoLink icone={<Settings2 size={18} color="#8a5aa5" />} texto="Opções" aoClicar={() => void dialogo("calculos:opcoes", { colunas: (res?.colunas ?? []).slice(PRIMEIRA_CALC).map((c) => c.nome) })} />
        <BotaoLink icone={<Filter size={18} color="#2e9b2e" />} texto="Filtros" aoClicar={() => setPop(pop ? null : "filtros")} />
        <BotaoLink icone={<FileOutput size={18} color="#2a8a8a" />} texto="Exportar" desabilitado={!funcionarios.length} aoClicar={() => janela.abrir("exportar-calculos", relacao())} />
        <BotaoLink icone={<Printer size={18} color="#555" />} texto="Imprimir" desabilitado={!funcionarios.length} aoClicar={() => janela.abrir("rel-cartao-ponto", relacao())} />
      </>} />
      <BarraFuncionario funcionarios={funcionarios} funcId={funcId} trocarFuncionario={(id) => void carregar(id, ini, fim)}
        ini={ini} fim={fim} setIni={setIni} setFim={setFim} aoAtualizar={() => void carregar(funcId, ini, fim)} aoCadastroFechado={() => void aplicarFiltro(filtro)} />

      <div className="mov-grade" style={{ overflow: "scroll" }} tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(dias.length - 1, s + 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
        }}>
        <table>
          <colgroup><col style={{ width: 100 }} />{visiveis.map((i) => <col key={i} style={{ width: 50 }} />)}</colgroup>
          <thead>
            <tr>
              <th className="mv-rot">Data</th>
              {visiveis.map((i) => (
                <th key={i} title={i >= PRIMEIRA_CALC ? "Duplo clique para renomear" : undefined} onDoubleClick={() => void renomear(i)}>
                  {nomes.get(nomesCol[i]) ?? nomesCol[i]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="mv-totais">
              <td className="mv-rot" />
              {visiveis.map((i) => <td key={i} style={totalVermelho(nomesCol[i]) ? { color: "#e00000" } : undefined}>{total(i)}</td>)}
            </tr>
            {dias.map((d, k) => {
              const rot = String(d.valores[0] ?? "");
              const verm = /- (dom|fer)/.test(rot);
              const arq = arquivados(d.data);
              return (
                <tr key={d.data} onMouseDown={() => setSel(k)} onContextMenu={(e) => { setSel(k); void abrirMenu(e, d.data); }}>
                  <td className={"mv-rot" + (k === sel ? " mv-sel" : "")} style={verm ? { color: "#e00000" } : undefined}>{rot}</td>
                  {visiveis.map((i) => {
                    const v = d.valores[i] ?? "";
                    const cls = [k === sel ? "mv-sel" : "", arq ? "mv-arq" : ""];
                    if (i < PRIMEIRA_CALC && (v === "Folga" || v === "Feriado" || v.endsWith("¨"))) cls.push("mv-azul");
                    if (v.startsWith("Re. H.") || (i === iSaldo && foraDoLimite(v, opc))) cls.push("mv-alt");
                    if (i < PRIMEIRA_CALC && negrito.get(d.data)?.[i - 1]) cls.push("mv-neg");
                    return <td key={i} className={cls.join(" ")}>{v === "00:00" && i >= PRIMEIRA_CALC ? "" : v}</td>;
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {menu && (
        <div style={{ position: "fixed", inset: 0, zIndex: 14999 }} onMouseDown={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null); }}>
          <div className="mov-menu" style={{ left: menu.x, top: menu.y }} onMouseDown={(e) => e.stopPropagation()}>
            {itens.map((it, i) => it === null ? <div key={i} className="sep" /> : (
              <div key={i} className={"item" + (editavel ? "" : " des")} onClick={() => { if (!editavel) return; setMenu(null); it.acao(); }}>{it.texto}</div>
            ))}
          </div>
        </div>
      )}

      <Popover titulo="Filtros" aberto={pop === "filtros"} aoFechar={() => setPop(null)} largura={420}
        rodape={<Botao aoClicar={() => { setPop(null); void carregar(); }}>Atualizar</Botao>}>
        <CamposFiltroFunc filtro={filtro} ordenacao aoMudar={(f) => void aplicarFiltro(f)} />
        <Linha rotulo="Funcionários">
          <CampoTexto valor={nomesEscolhidos} somenteLeitura largura={200} aoMudar={() => {}} />
          <Botao aoClicar={() => void escolherFuncionarios()}>Lista</Botao>
        </Linha>
        {([0, 1] as const).map((k) => (
          <div key={k} style={{ marginTop: 6 }}>
            <b>Consistência {k + 1}</b>
            <Linha>
              <Selecao valor={cons[k].coluna} largura={170} vazio="(Sem filtro)" opcoes={colunasCalc} aoMudar={(v) => setC(k, { coluna: v })} />
              <Selecao valor={cons[k].modo} largura={120} desabilitado={!cons[k].coluna} opcoes={[["branco", "Em branco"], ["valor", "Com valor"]]} aoMudar={(v) => v && setC(k, { modo: v })} />
            </Linha>
            <Linha>
              <Selecao valor={cons[k].comparacao} largura={170} desabilitado={!cons[k].coluna || cons[k].modo !== "valor"}
                opcoes={[["qualquer", "Qualquer"], ["maior", "Valor maior que"], ["menor", "Valor menor que"]]} aoMudar={(v) => v && setC(k, { comparacao: v })} />
              <CampoHora valor={cons[k].limite} desabilitado={!cons[k].coluna || cons[k].modo !== "valor" || cons[k].comparacao === "qualquer"} aoMudar={(v) => setC(k, { limite: v })} />
            </Linha>
          </div>
        ))}
      </Popover>
    </div>
  );
}

function foraDoLimite(v: string | null | undefined, o: Opcoes): boolean {
  const s = minutos(v), mi = minutos(o.min), ma = minutos(o.max);
  return s !== null && ((mi !== null && s < mi) || (ma !== null && s > ma));
}

// ---------- diálogos ----------

function Rodape(p: { ok: () => void; fechar: () => void; textoFechar?: string }) {
  return (
    <div className="rodape-botoes direita" style={{ padding: "8px 0 0", marginTop: "auto" }}>
      <Botao padrao aoClicar={p.ok}>OK</Botao>
      <Botao aoClicar={p.fechar}>{p.textoFechar ?? "Cancelar"}</Botao>
    </div>
  );
}

/** Renomear coluna (spec 06 §3.9): grava nomes_colunas (tela 0); vazio apaga. */
function Renomear() {
  const j = useJanela();
  const { nome, novo: inicial } = j.params as { nome: string; novo: string };
  const [novo, setNovo] = useState(inicial);
  async function ok() {
    try {
      if (novo.trim()) await dbSalvar("nomes_colunas", { tela: 0, nome_coluna: nome, novo_nome: novo.trim() });
      else await dbExcluir("nomes_colunas", { tela: 0, nome_coluna: nome });
      j.fechar(true);
    } catch (e) { await mostrarErro(e); }
  }
  return (
    <div className="mov-dialogo" onKeyDown={(e) => e.key === "Enter" && void ok()}>
      <Linha rotulo="Nome original"><CampoTexto valor={nome} somenteLeitura aoMudar={() => {}} largura={180} /></Linha>
      <Linha rotulo="Novo nome"><CampoTexto valor={novo} autoFocus tamanho={50} aoMudar={setNovo} largura={180} /></Linha>
      <Rodape ok={() => void ok()} fechar={() => j.fechar()} />
    </div>
  );
}

/** Ajuste do banco de horas (spec 06 §3.5 itens 4 e 5): upsert em `calculos`. */
function AjusteBanco() {
  const j = useJanela();
  const { funcionario_id, dia, zerar } = j.params as { funcionario_id: number; dia: string; zerar?: string };
  const [ajuste, setAjuste] = useState(zerar ?? "");
  const [usarExtras, setUsarExtras] = useState(false);
  const [horas, setHoras] = useState("");
  const [obs, setObs] = useState(zerar ? "Encerramento do Banco de Horas" : "");
  const [atual, setAtual] = useState<Record<string, unknown> | null>(null);
  useEffect(() => {
    void dbListar("calculos", { funcionario_id, data: diaParaBanco(dia) }).then(([c]) => {
      if (!c) return;
      setAtual(c);
      if (!zerar) {
        if (c.bajuste) setAjuste(fmtHhmm(Number(c.bajuste)));
        setObs(String(c.bajuste_obs ?? ""));
      }
      if (c.extras_banco !== null && c.extras_banco !== undefined) { setUsarExtras(true); setHoras(fmtHhmm(Number(c.extras_banco))); }
    }).catch(mostrarErro);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function ok() {
    const a = normalizarQuantidade(ajuste, true);
    if (a === undefined) return void (await avisar("Ajuste: valor de horas inválido."));
    const h = usarExtras ? normalizarQuantidade(horas, false) : null;
    if (h === undefined) return void (await avisar("Horas: valor inválido."));
    try {
      const chave = { funcionario_id, data: diaParaBanco(dia) };
      if (a === null && !usarExtras) { if (atual) await dbExcluir("calculos", chave); }
      else await dbSalvar("calculos", { ...chave, id: atual?.id ?? (await proximoId("calculos")), bajuste: minutos(a ?? "00:00"), bajuste_obs: obs || null, extras_banco: h ? minutos(h) : null });
      j.fechar(true);
    } catch (e) { await mostrarErro(e); }
  }
  return (
    <div className="mov-dialogo">
      <div className="titulo-dlg">Ajuste do banco de horas</div>
      <Linha rotulo="Data"><CampoTexto valor={diaParaBr(dia)} somenteLeitura aoMudar={() => {}} largura={90} /></Linha>
      <Linha rotulo="Ajuste"><CampoTexto valor={ajuste} autoFocus aoMudar={setAjuste} largura={100} /></Linha>
      <Linha><Caixa marcado={usarExtras} aoMudar={setUsarExtras}>Retirar quantidade específica de extras para o banco de horas</Caixa></Linha>
      <Linha rotulo="Horas"><CampoHora valor={horas} desabilitado={!usarExtras} aoMudar={setHoras} /></Linha>
      <span>Observações</span>
      <textarea className="campo" rows={4} maxLength={255} value={obs} onChange={(e) => setObs(e.target.value)} />
      <Rodape ok={() => void ok()} fechar={() => j.fechar()} textoFechar="Fechar" />
    </div>
  );
}

/** Lançar ajuste de cálculo (spec 06 §3.5 item 7): grava batidas.ajuste do dia. */
function AjusteCalculo() {
  const j = useJanela();
  const { funcionario_id, dia, ajuste: inicial } = j.params as { funcionario_id: number; dia: string; ajuste: string };
  const [ajuste, setAjuste] = useState(String(inicial ?? ""));
  async function ok() {
    const a = normalizarQuantidade(ajuste, true);
    if (a === undefined) return void (await avisar("Ajuste: valor de horas inválido."));
    try {
      await chamar("afd", "salvar_dia", { funcionario_id, data: dia, valores: { ajuste: a } });
      await registrarLog(86, `FUNCIONÁRIO_ID ${funcionario_id}, DATA ${diaParaBr(dia)}`);
      j.fechar(true);
    } catch (e) { await mostrarErro(e); }
  }
  return (
    <div className="mov-dialogo" onKeyDown={(e) => e.key === "Enter" && void ok()}>
      <div className="titulo-dlg">Ajuste</div>
      <Linha rotulo="Data"><CampoTexto valor={diaParaBr(dia)} somenteLeitura aoMudar={() => {}} largura={90} /></Linha>
      <Linha rotulo="Ajuste"><CampoTexto valor={ajuste} autoFocus aoMudar={setAjuste} largura={100} /></Linha>
      <Rodape ok={() => void ok()} fechar={() => j.fechar()} />
    </div>
  );
}

/** Opções (spec 06 §3.6): totais decimais, limites do saldo BH e colunas (ocultar / ordem). */
function OpcoesCalculos() {
  const j = useJanela();
  const colunas = (j.params.colunas as string[]) ?? [];
  const [o, setO] = useState<Opcoes | null>(null);
  const [limite, setLimite] = useState(false);
  const [aba, setAba] = useState<"geral" | "ocultar" | "ordem">("geral");
  const [ordem, setOrdem] = useState<string[]>([]);
  const [sel, setSel] = useState(0);
  const [ordemAlterada, setOrdemAlterada] = useState(false);
  useEffect(() => {
    void Promise.all([lerOpcoes(), dbListar("colunas_sequencia", undefined, "ordem")]).then(([x, seq]) => {
      setO(x); setLimite(!!(x.min || x.max));
      const s = seq.map((r) => String(r.nome));
      setOrdem(ordenarColunas(colunas.map((_, i) => i), colunas, s).map((i) => colunas[i]).filter((n, i, a) => a.indexOf(n) === i));
    }).catch(mostrarErro);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!o) return null;

  async function ok() {
    if (!o) return;
    for (const v of [o.min, o.max]) if (limite && v && normalizarQuantidade(v, true) === undefined) return void (await avisar("Limite do banco de horas inválido."));
    try {
      await Promise.all([
        gravarConfig("CalculosTotaisDecimais", o.decimal ? "True" : "False"),
        gravarConfig("CalculosDestacarTolerancia", o.destacar ? "True" : "False"),
        gravarConfig("CalculosColunasOcultas", o.ocultas.join(";")),
        gravarConfig("BH_Aviso_Min", limite ? normalizarQuantidade(o.min, true) ?? "" : ""),
        gravarConfig("BH_Aviso_Max", limite ? normalizarQuantidade(o.max, true) ?? "" : ""),
      ]);
      // colunas_sequencia: apaga tudo e grava na nova ordem (ordem = autoincremento).
      if (ordemAlterada) {
        for (const r of await dbListar("colunas_sequencia")) await dbExcluir("colunas_sequencia", { ordem: r.ordem });
        for (const nome of ordem) await dbSalvar("colunas_sequencia", { nome });
      }
      j.fechar(true);
    } catch (e) { await mostrarErro(e); }
  }
  const unicas = colunas.filter((n, i, a) => a.indexOf(n) === i);
  const moverSel = (d: -1 | 1) => {
    const k = sel + d;
    if (k < 0 || k >= ordem.length) return;
    const n = [...ordem];
    [n[sel], n[k]] = [n[k], n[sel]];
    setOrdem(n); setSel(k); setOrdemAlterada(true);
  };
  return (
    <div className="mov-dialogo">
      {aba === "geral" && <>
        <div className="titulo-dlg">Outras opções</div>
        <Linha><Caixa marcado={o.decimal} aoMudar={(v) => setO({ ...o, decimal: v })}>Totais de cálculos em formato decimal</Caixa></Linha>
        <Linha><Caixa marcado={limite} aoMudar={setLimite}>Aplicar limite no saldo do banco de horas</Caixa></Linha>
        <Linha rotulo="Mínimo"><CampoTexto valor={o.min} desabilitado={!limite} largura={80} aoMudar={(v) => setO({ ...o, min: v })} /></Linha>
        <Linha rotulo="Máximo"><CampoTexto valor={o.max} desabilitado={!limite} largura={80} aoMudar={(v) => setO({ ...o, max: v })} /></Linha>
        <Linha><Caixa marcado={o.destacar} aoMudar={(v) => setO({ ...o, destacar: v })}>Destacar batidas fora da tolerância</Caixa></Linha>
        <div style={{ marginTop: 10 }}>
          <b>Colunas</b>
          <div style={{ padding: "4px 0" }}><span className="link" onClick={() => setAba("ocultar")}>Ocultar/Exibir colunas</span></div>
          <div style={{ padding: "4px 0" }}><span className="link" onClick={() => setAba("ordem")}>Alterar ordem</span></div>
        </div>
      </>}
      {aba === "ocultar" && <>
        <div className="titulo-dlg">Marque as colunas que deseja ocultar</div>
        <ListaSimples itens={unicas} sel={sel} aoSelecionar={setSel} altura={190} marcados={unicas.map((n) => o.ocultas.includes(n))}
          aoMarcar={(i) => setO({ ...o, ocultas: o.ocultas.includes(unicas[i]) ? o.ocultas.filter((x) => x !== unicas[i]) : [...o.ocultas, unicas[i]] })} />
        <Linha>
          <button className="mov-seta" title="Marcar todas" onClick={() => setO({ ...o, ocultas: unicas })}><Check size={16} /></button>
          <button className="mov-seta" style={{ color: "#c33" }} title="Desmarcar todas" onClick={() => setO({ ...o, ocultas: [] })}><X size={16} /></button>
          <span className="link" onClick={() => setAba("geral")}>Voltar</span>
        </Linha>
      </>}
      {aba === "ordem" && <>
        <div className="titulo-dlg">Esta é a sequência das colunas exibidas depois das colunas de registro de ponto</div>
        <div style={{ display: "flex", gap: 6 }}>
          <div style={{ flex: 1 }}><ListaSimples itens={ordem} sel={sel} aoSelecionar={setSel} altura={190} /></div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <button className="mov-seta" title="Subir" onClick={() => moverSel(-1)}><ArrowUp size={18} /></button>
            <button className="mov-seta" title="Descer" onClick={() => moverSel(1)}><ArrowDown size={18} /></button>
          </div>
        </div>
        <Linha><span className="link" onClick={() => setAba("geral")}>Voltar</span></Linha>
      </>}
      <Rodape ok={() => void ok()} fechar={() => j.fechar()} textoFechar="Fechar" />
    </div>
  );
}

/** Seleção múltipla de funcionários do filtro (spec 06 §3.7). Devolve os ids escolhidos (vazio = todos). */
function SelecionarFuncionarios() {
  const j = useJanela();
  const { filtro, selecionados } = j.params as { filtro: FiltroFunc; selecionados: number[] };
  const [itens, setItens] = useState<[number, string][]>([]);
  const [sel, setSel] = useState(selecionados);
  useEffect(() => { void listarFuncionarios(filtro).then((fs) => setItens(fs.map((f) => [f.id, f.nome]))).catch(mostrarErro); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="mov-dialogo">
      <ListaDupla itens={itens} selecionados={sel} aoMudar={setSel} altura={250} largura={220} />
      <Rodape ok={() => j.fechar(sel)} fechar={() => j.fechar()} />
    </div>
  );
}

const ic = <FileSearch size={16} />;
export const telas: DefTela[] = [
  { id: "calculos", titulo: "Cálculos", icone: ic, largura: 840, altura: 650, redimensionavel: true, componente: Calculos },
  { id: "calculos:renomear", titulo: "Renomear coluna", icone: ic, largura: 330, altura: 150, componente: Renomear },
  { id: "calculos:ajuste-bh", titulo: "Ajuste do banco de horas", icone: ic, largura: 360, altura: 330, componente: AjusteBanco },
  { id: "calculos:ajuste", titulo: "Ajuste", icone: ic, largura: 300, altura: 170, componente: AjusteCalculo },
  { id: "calculos:opcoes", titulo: "Opções", icone: ic, largura: 390, altura: 390, componente: OpcoesCalculos },
  { id: "calculos:funcionarios", titulo: "Funcionários", icone: ic, largura: 560, altura: 360, componente: SelecionarFuncionarios },
];
