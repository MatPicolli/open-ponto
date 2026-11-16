// Escalas Mensais (spec 05 §5.5): paleta de horários com cor e quadro funcionário × dia, pintado com o mouse.
// O horário do dia vai para `batidas.horario_num` + memória do dia (spec 01 §3.2/§3.3); a cor fica em `horarios.cor`.
import { ArrowDownToLine, CalendarDays, FileMinus, FilePen, FilePlus, Filter, Printer, Save } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { dbListar, dbLote, dbProximo, dbSalvar, type Operacao, type Registro } from "../../api";
import { Botao, CampoData, CampoTexto, Selecao } from "../../componentes/Campos";
import { dataParaIso, normalizar } from "../../componentes/formato";
import { CabecalhoTela } from "../../componentes/Grid";
import { avisar, informar, mostrarErro, perguntar, perguntarCancelar, useOcupado } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { registrarLog } from "../../sessao";
import type { DefTela } from "../registro";
import { BotaoIcone, Painel, Radio, pesquisarFuncionario, tentar, type FuncResumo } from "./comum";
import { BATIDAS, corVbParaCss, cssParaCorVb, diaSemana, diasDoPeriodo, mapaCopiaMes, sim, type Linha } from "./util";

const ID = "mnu3ESC_MEN";
const icone = <CalendarDays size={30} color="#d0402a" />;
const dd = (n: number) => String(n).padStart(2, "0");
const chave = (fid: number, dia: string) => `${fid}|${dia}`;
const isoDia = (dia: string) => `${dia}T00:00:00`;

// Cores básicas do diálogo de cor do Windows (6 × 8).
const CORES = [
  "#FF8080", "#FFFF80", "#80FF80", "#00FF80", "#80FFFF", "#0080FF", "#FF80C0", "#FF80FF",
  "#FF0000", "#FFFF00", "#80FF00", "#00FF40", "#00FFFF", "#0080C0", "#8080C0", "#FF00FF",
  "#804040", "#FF8040", "#00FF00", "#008080", "#004080", "#8080FF", "#800040", "#FF0080",
  "#800000", "#FF8000", "#008000", "#008040", "#0000FF", "#0000A0", "#800080", "#8000FF",
  "#400000", "#804000", "#004000", "#004040", "#000080", "#000040", "#400040", "#400080",
  "#000000", "#808000", "#808040", "#808080", "#408080", "#C0C0C0", "#400040", "#FFFFFF",
];

/** Colunas da memória do dia gravadas junto com o horário pintado (mesmas da criação da linha de batidas). */
function memoria(h: Linha | undefined): Registro {
  const vazio = !h || sim(h.extra) || sim(h.folga);
  return {
    ...Object.fromEntries(BATIDAS.map((b) => ["mem_" + b, vazio ? null : h![b] ?? null])),
    t_extra: h?.t_extra == null || h.t_extra === "" ? null : Number(h.t_extra),
    t_falta: h?.t_falta == null || h.t_falta === "" ? null : Number(h.t_falta),
    acrescimo: h?.Acrescimo ?? null,
    somar_t: sim(h?.somar_t) ? 1 : 0, almoco_livre: sim(h?.almoco_livre) ? 1 : 0, neutro: sim(h?.neutro) ? 1 : 0, compensado: sim(h?.compensado) ? 1 : 0,
  };
}

function mesAtual(): [string, string] {
  const d = new Date();
  const ult = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const m = `${dd(d.getMonth() + 1)}/${d.getFullYear()}`;
  return [`01/${m}`, `${ult}/${m}`];
}

function EscalasMensais() {
  const janela = useJanela();
  const [empresas, setEmpresas] = useState<[number, string][]>([]);
  const [deptos, setDeptos] = useState<[number, string][]>([]);
  const [funcoes, setFuncoes] = useState<[number, string][]>([]);
  const [filtro, setFiltro] = useState<{ empresa: number | ""; depto: number | ""; funcao: number | ""; ordem: "nome" | "n_folha"; ini: string; fim: string }>(() => {
    const [ini, fim] = mesAtual();
    return { empresa: "", depto: "", funcao: "", ordem: "nome", ini, fim };
  });
  const [horarios, setHorarios] = useState<Linha[]>([]); // todas as linhas (7 por horário)
  const [funcs, setFuncs] = useState<FuncResumo[]>([]);
  const [dias, setDias] = useState<string[]>([]);
  const [gravado, setGravado] = useState<Map<string, number>>(new Map());
  const [pendente, setPendente] = useState<Map<string, number>>(new Map());
  const [selPaleta, setSelPaleta] = useState(-1);
  const [selFunc, setSelFunc] = useState(0);
  const [painel, setPainel] = useState<"filtros" | "imprimir" | "adicionar" | "cor" | "copiar" | null>(null);
  const [corPara, setCorPara] = useState<number | null>(null); // horário cuja cor está sendo escolhida
  const pintando = useRef<number | null>(null);
  const { ocupado, executar } = useOcupado();

  const segunda = (n: unknown) => horarios.find((h) => h.numero === n && h.dia_semana === 1);
  const paleta = horarios.filter((h) => h.dia_semana === 1 && Number(h.cor ?? 0) > 0);
  const nomeHorario = (n: unknown) => { const h = segunda(n); return h ? `${h.numero} - ${h.nome ?? ""}` : ""; };

  useEffect(() => {
    (async () => {
      const op = (rs: Registro[], col: string) => rs.map((r): [number, string] => [Number(r.id), String(r[col] ?? "")]).sort((a, b) => normalizar(a[1]).localeCompare(normalizar(b[1])));
      const [es, ds, fs] = await Promise.all([dbListar("empresas"), dbListar("departamentos"), dbListar("funcoes")]);
      setEmpresas(op(es, "nome")); setDeptos(op(ds, "descricao")); setFuncoes(op(fs, "descricao"));
      await atualizar();
    })().catch(mostrarErro);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function recarregarHorarios() {
    setHorarios(await dbListar("horarios", undefined, "numero"));
  }

  async function atualizar(f = filtro) {
    const ini = dataParaIso(f.ini), fim = dataParaIso(f.fim);
    if (!ini || !fim || fim < ini) return void (await avisar("Período inválido."));
    await recarregarHorarios();
    let fs = await dbListar<FuncResumo>("funcionarios", { escala_mensal: 1, invisivel: 0 });
    fs = fs.filter((x) => (f.empresa === "" || x.empresa_id === f.empresa) && (f.depto === "" || x.departamento_id === f.depto) && (f.funcao === "" || x.funcao_id === f.funcao));
    fs.sort((a, b) => normalizar(a[f.ordem]).localeCompare(normalizar(b[f.ordem]), undefined, { numeric: true }));
    const ds = diasDoPeriodo(ini.slice(0, 10), fim.slice(0, 10));
    const g = new Map<string, number>();
    for (const x of fs) {
      for (const b of await dbListar("batidas", { funcionario_id: x.id })) {
        const dia = String(b.data).slice(0, 10);
        if (dia >= ds[0] && dia <= ds[ds.length - 1] && Number(b.horario_num ?? 0) > 0) g.set(chave(x.id, dia), Number(b.horario_num));
      }
    }
    setFuncs(fs); setDias(ds); setGravado(g); setPendente(new Map()); setSelFunc(0);
  }

  /** Pergunta pelas alterações pendentes antes de recarregar/fechar; false = cancelar. */
  async function confirmarPendentes(): Promise<boolean> {
    if (!pendente.size) return true;
    const r = await perguntarCancelar("Existem alterações não salvas. Deseja salvar?");
    if (r === "cancelar") return false;
    return r === "nao" || (await salvar());
  }
  const refPendentes = useRef(confirmarPendentes);
  refPendentes.current = confirmarPendentes;
  useEffect(() => janela.aoFechar(() => refPendentes.current()), []); // eslint-disable-line react-hooks/exhaustive-deps

  async function salvar(): Promise<boolean> {
    const ok = await executar(async () => {
      const existentes = new Map<string, Registro>();
      for (const fid of new Set([...pendente.keys()].map((k) => Number(k.split("|")[0])))) {
        for (const b of await dbListar("batidas", { funcionario_id: fid })) existentes.set(chave(fid, String(b.data).slice(0, 10)), b);
      }
      const ops: Operacao[] = [];
      let proximoId: number | null = null; // batidas.id não é autoincremento: max+1 uma vez, depois sequencial
      for (const [k, hn] of pendente) {
        const [fid, dia] = [Number(k.split("|")[0]), k.split("|")[1]];
        const linha = existentes.get(k);
        if (!linha && hn === 0) continue;
        const f = funcs.find((x) => x.id === fid);
        const h = horarios.find((x) => x.numero === (hn || f?.horario_num) && x.dia_semana === diaSemana(dia));
        const reg: Registro = { funcionario_id: fid, data: linha ? linha.data : isoDia(dia), horario_num: hn, ...memoria(h) };
        if (!linha) reg.id = proximoId = proximoId === null ? await dbProximo("batidas", "id") : proximoId + 1;
        ops.push({ op: "salvar", tabela: "batidas", registro: reg });
      }
      await dbLote(ops);
      const g = new Map(gravado);
      for (const [k, hn] of pendente) { if (hn) g.set(k, hn); else g.delete(k); }
      setGravado(g); setPendente(new Map());
      return true;
    });
    return ok === true;
  }

  function pintar(fid: number, dia: string, hn: number) {
    const k = chave(fid, dia);
    if ((pendente.get(k) ?? gravado.get(k) ?? 0) === hn) return;
    setPendente((p) => new Map(p).set(k, hn));
  }

  async function adicionarFuncionario() {
    const f = await pesquisarFuncionario(janela.abrirModal);
    if (!f) return;
    if (sim(f.escala_mensal)) return void (await informar("Este funcionário já está na escala mensal."));
    await dbSalvar("funcionarios", { id: f.id, escala_mensal: 1 });
    await registrarLog(79, `ID ${f.id}`);
    if (await confirmarPendentes()) await atualizar();
  }
  async function removerFuncionario() {
    const f = funcs[selFunc];
    if (!f || !(await perguntar(`Deseja remover ${f.nome ?? ""} da escala mensal?`, true))) return;
    await dbSalvar("funcionarios", { id: f.id, escala_mensal: 0 });
    await registrarLog(80, `ID ${f.id}`);
    if (await confirmarPendentes()) await atualizar();
  }
  async function gravarCor(numero: number, cor: number, acao: number) {
    await dbLote(horarios.filter((x) => x.numero === numero).map((h): Operacao => ({ op: "salvar", tabela: "horarios", registro: { numero, dia_semana: h.dia_semana, cor } })));
    await registrarLog(acao, `ID ${numero}`);
    await recarregarHorarios();
  }
  async function removerDaPaleta() {
    const h = paleta[selPaleta];
    if (!h || !(await perguntar(`Deseja remover o horário ${nomeHorario(h.numero)} da escala?`, true))) return;
    await gravarCor(Number(h.numero), 0, 83);
    setSelPaleta(-1);
  }

  function copiarMes(de: string, para: string) {
    const mapa = mapaCopiaMes(de, para);
    if (!mapa) return void avisar("Informe os meses no formato mm/aa.");
    // shortcut: copia o que está carregado na tela; o mês de origem precisa estar dentro do período exibido.
    const p = new Map(pendente);
    for (const f of funcs) for (const [o, d] of mapa) {
      const v = pendente.get(chave(f.id, o)) ?? gravado.get(chave(f.id, o));
      if (v !== undefined && dias.includes(o)) p.set(chave(f.id, d), v);
    }
    setPendente(p);
    setPainel(null);
    void informar("Cópia preparada. Clique em Salvar para gravar.");
  }

  const corDe = (hn: number | undefined) => {
    const h = hn ? segunda(hn) : undefined;
    return h && Number(h.cor ?? 0) > 0 ? corVbParaCss(Number(h.cor)) : undefined;
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }} onMouseUp={() => { pintando.current = null; }}>
      <CabecalhoTela icone={icone} titulo="Escalas Mensais" direita={<>
        <BotaoIcone icone={<Filter size={20} color="#2e9b2e" />} texto="Filtros" aoClicar={() => setPainel("filtros")} />
        <BotaoIcone icone={<Save size={20} color="#4a4d5c" />} texto="Salvar" desabilitado={ocupado || !pendente.size} aoClicar={() => void salvar()} />
        <BotaoIcone icone={<Printer size={20} color="#1f6fc5" />} texto="Imprimir" aoClicar={() => setPainel("imprimir")} />
        <BotaoIcone icone={<FilePlus size={20} color="#2e9b2e" />} texto="Adicionar" aoClicar={() => void tentar(adicionarFuncionario)} />
        <BotaoIcone icone={<FileMinus size={20} color="#d32f2f" />} texto="Remover" desabilitado={!funcs.length} aoClicar={() => void tentar(removerFuncionario)} />
      </>} />
      <div className="painel" style={{ display: "flex", gap: 22, alignItems: "flex-end", padding: "4px 8px 8px", margin: "0 8px", flex: "none" }}>
        <div><div>Empresa</div><Selecao largura={260} vazio="Todas" valor={filtro.empresa} opcoes={empresas} aoMudar={(v) => setFiltro({ ...filtro, empresa: v })} /></div>
        <div><div>Departamento</div><Selecao largura={260} vazio="Todos" valor={filtro.depto} opcoes={deptos} aoMudar={(v) => setFiltro({ ...filtro, depto: v })} /></div>
        <div>
          <div>Período</div>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <CampoData valor={filtro.ini} aoMudar={(v) => setFiltro({ ...filtro, ini: v })} /><span>até</span>
            <CampoData valor={filtro.fim} aoMudar={(v) => setFiltro({ ...filtro, fim: v })} />
            <Botao aoClicar={() => void tentar(async () => { if (await confirmarPendentes()) await atualizar(); })}>Atualizar</Botao>
          </div>
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, margin: "8px 8px 0", height: 160, flex: "none" }}>
        <div className="grid" style={{ flex: 1 }}>
          <table>
            <colgroup><col style={{ width: 18 }} /><col style={{ width: 300 }} />{BATIDAS.slice(0, 6).map((b) => <col key={b} style={{ width: 75 }} />)}</colgroup>
            <thead><tr><th /><th>Horário</th>{["Entrada 1", "Saída 1", "Entrada 2", "Saída 2", "Entrada 3", "Saída 3"].map((t) => <th key={t}>{t}</th>)}</tr></thead>
            <tbody>
              {paleta.map((h, i) => (
                <tr key={String(h.numero)} className={i === selPaleta ? "sel" : undefined} onMouseDown={() => setSelPaleta(i)} onDoubleClick={() => { setCorPara(Number(h.numero)); setPainel("cor"); }}>
                  <td style={{ background: corVbParaCss(Number(h.cor)) }} />
                  <td>{nomeHorario(h.numero)}</td>
                  {BATIDAS.slice(0, 6).map((b) => <td key={b}>{sim(h.extra) ? "Extra" : sim(h.folga) ? "Folga" : String(h[b] ?? "")}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, width: 100, paddingTop: 4 }}>
          <BotaoIcone icone={<FilePlus size={16} color="#2e9b2e" />} texto="Incluir" aoClicar={() => setPainel("adicionar")} />
          <BotaoIcone icone={<FilePen size={16} color="#c0a040" />} texto="Alterar" desabilitado={selPaleta < 0} aoClicar={() => { setCorPara(Number(paleta[selPaleta]?.numero)); setPainel("cor"); }} />
          <BotaoIcone icone={<FileMinus size={16} color="#d32f2f" />} texto="Remover" desabilitado={selPaleta < 0} aoClicar={() => void tentar(removerDaPaleta)} />
        </div>
      </div>
      <div className="grid" style={{ flex: 1, margin: "8px 8px 0" }}>
        <table style={{ minWidth: 0, width: 410 + 40 * dias.length }}>
          <colgroup><col style={{ width: 80 }} /><col style={{ width: 165 }} /><col style={{ width: 165 }} />{dias.map((d) => <col key={d} style={{ width: 40 }} />)}</colgroup>
          <thead><tr><th>Nº Folha</th><th>Nome</th><th>Horário Pré-Definido</th>{dias.map((d) => <th key={d} style={{ padding: 0, textAlign: "center", fontSize: 10 }}>{d.slice(8, 10)}/{d.slice(5, 7)}</th>)}</tr></thead>
          <tbody>
            {funcs.map((f, i) => (
              <tr key={f.id} className={i === selFunc ? "sel" : undefined}>
                <td onMouseDown={() => setSelFunc(i)}>{f.n_folha}</td>
                <td onMouseDown={() => setSelFunc(i)}>{f.nome}</td>
                <td onMouseDown={() => setSelFunc(i)}>{nomeHorario(f.horario_num)}</td>
                {dias.map((d) => {
                  const k = chave(f.id, d);
                  const hn = pendente.get(k) ?? gravado.get(k);
                  return (
                    <td key={d} title={hn ? nomeHorario(hn) : undefined}
                      style={{ background: corDe(hn), borderRight: "1px solid var(--grid-linha)", outline: pendente.has(k) ? "1px dotted #000" : undefined, outlineOffset: -2 }}
                      onMouseDown={(e) => {
                        setSelFunc(i);
                        if (e.button === 2) return pintar(f.id, d, 0);
                        if (e.button !== 0 || selPaleta < 0) return;
                        e.preventDefault();
                        pintando.current = Number(paleta[selPaleta].numero);
                        pintar(f.id, d, pintando.current);
                      }}
                      onMouseEnter={() => pintando.current !== null && pintar(f.id, d, pintando.current)}
                      onContextMenu={(e) => e.preventDefault()} />
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="rodape-botoes direita">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4, cursor: "default" }} onClick={() => setPainel("copiar")}>
          <ArrowDownToLine size={16} color="#2e9b2e" />Copiar para outro mês
        </span>
      </div>

      {painel === "filtros" && (
        <Painel titulo="Filtros" largura={370} altura={205} aoFechar={() => setPainel(null)} rodape={<Botao aoClicar={() => setPainel(null)}>Fechar</Botao>}>
          <div className="linha-campo"><span style={{ width: 80 }}>Função</span>
            <Selecao largura={250} vazio="Todas" valor={filtro.funcao} opcoes={funcoes} aoMudar={(v) => setFiltro({ ...filtro, funcao: v })} /></div>
          <div style={{ height: 40 }} />
          <div className="linha-campo"><span style={{ width: 80 }}>Ordenação</span>
            <Selecao largura={125} valor={filtro.ordem} opcoes={[["nome", "Nome"], ["n_folha", "Nº Folha"]]} aoMudar={(v) => v && setFiltro({ ...filtro, ordem: v })} /></div>
        </Painel>
      )}
      {painel === "imprimir" && <PainelImprimir aoFechar={() => setPainel(null)} />}
      {painel === "adicionar" && (
        <PainelAdicionar horarios={horarios.filter((h) => h.dia_semana === 1 && !(Number(h.cor ?? 0) > 0))} aoFechar={() => setPainel(null)}
          aoOk={(n) => { setCorPara(n); setPainel("cor"); }} />
      )}
      {painel === "cor" && corPara !== null && (
        <PainelCor inicial={corDe(corPara)} aoFechar={() => setPainel(null)}
          aoOk={(c) => { const novo = !(Number(segunda(corPara)?.cor ?? 0) > 0); setPainel(null); void tentar(() => gravarCor(corPara, cssParaCorVb(c), novo ? 81 : 82)); }} />
      )}
      {painel === "copiar" && <PainelCopiar aoFechar={() => setPainel(null)} aoOk={copiarMes} />}
    </div>
  );
}

function PainelAdicionar(p: { horarios: Linha[]; aoOk: (n: number) => void; aoFechar: () => void }) {
  const [n, setN] = useState<number | "">(p.horarios.length ? Number(p.horarios[0].numero) : "");
  return (
    <Painel titulo="Adicionar Horário" largura={320} aoFechar={p.aoFechar}
      rodape={<><Botao padrao desabilitado={n === ""} aoClicar={() => n !== "" && p.aoOk(n)}>OK</Botao><Botao aoClicar={p.aoFechar}>Cancelar</Botao></>}>
      <div className="linha-campo" style={{ marginTop: 8 }}><span style={{ width: 70 }}>Horário</span>
        <Selecao largura={215} valor={n} opcoes={p.horarios.map((h): [number, string] => [Number(h.numero), `${h.numero} - ${h.nome ?? ""}`])} aoMudar={setN} /></div>
    </Painel>
  );
}

function PainelCor(p: { inicial?: string; aoOk: (cor: string) => void; aoFechar: () => void }) {
  const [cor, setCor] = useState((p.inicial ?? "#0000FF").toUpperCase());
  return (
    <Painel titulo="Cor" largura={232} aoFechar={p.aoFechar}
      rodape={<><Botao padrao aoClicar={() => p.aoOk(cor)}>OK</Botao><Botao aoClicar={p.aoFechar}>Cancelar</Botao></>}>
      <div>Cores básicas:</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(8, 22px)", gap: 4, margin: "6px 0 10px" }}>
        {CORES.map((c, i) => (
          <div key={i} title={c} onMouseDown={() => setCor(c)}
            style={{ width: 20, height: 16, background: c, border: "1px solid #808080", outline: c === cor ? "2px solid #000" : undefined }} />
        ))}
      </div>
      <label style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
        Personalizada <input type="color" value={cor.toLowerCase()} onChange={(e) => setCor(e.target.value.toUpperCase())} />
      </label>
    </Painel>
  );
}

function PainelCopiar(p: { aoOk: (de: string, para: string) => void; aoFechar: () => void }) {
  const [de, setDe] = useState("");
  const [para, setPara] = useState("");
  const mascara = (v: string) => { const d = v.replace(/\D/g, "").slice(0, 4); return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d; };
  return (
    <Painel titulo="Copiar" largura={232} aoFechar={p.aoFechar}
      rodape={<><Botao padrao aoClicar={() => p.aoOk(de, para)}>OK</Botao><Botao aoClicar={p.aoFechar}>Cancelar</Botao></>}>
      <div className="linha-campo" style={{ margin: "8px 0 14px 10px" }}>
        <span>Copiar de</span><CampoTexto largura={42} valor={de} aoMudar={(v) => setDe(mascara(v))} />
        <span>para</span><CampoTexto largura={42} valor={para} aoMudar={(v) => setPara(mascara(v))} />
      </div>
    </Painel>
  );
}

function PainelImprimir(p: { aoFechar: () => void }) {
  const [modo, setModo] = useState(0);
  const [exibir, setExibir] = useState(0);
  const [somenteSel, setSomenteSel] = useState(false);
  return (
    <Painel titulo="Imprimir" largura={410} altura={235} aoFechar={p.aoFechar}
      rodape={<><Botao padrao aoClicar={() => void avisar("O relatório da escala mensal ainda não está disponível nesta versão.")}>OK</Botao><Botao aoClicar={p.aoFechar}>Cancelar</Botao></>}>
      <div style={{ marginBottom: 10 }}>Selecione como deseja imprimir a escala</div>
      <div style={{ marginLeft: 14 }}>
        <Radio nome="em-imp" marcado={modo === 0} aoMarcar={() => setModo(0)}>Com horários preenchidos</Radio>
        <div className="linha-campo" style={{ marginLeft: 20, marginBottom: 6 }}><span style={{ width: 60 }}>Exibir</span>
          <Selecao largura={250} desabilitado={modo !== 0} valor={exibir} opcoes={[[0, "Número dos horários"], [1, "Primeiras letras dos nomes dos horários"]]} aoMudar={(v) => v !== "" && setExibir(v)} /></div>
        <Radio nome="em-imp" marcado={modo === 1} aoMarcar={() => setModo(1)}>Escala em branco</Radio>
        <Radio nome="em-imp" marcado={modo === 2} aoMarcar={() => setModo(2)}>Listagem de horários</Radio>
        <label style={{ display: "inline-flex", gap: 4, marginLeft: 20, color: modo === 2 ? undefined : "#a0a0a0" }}>
          <input type="checkbox" disabled={modo !== 2} checked={somenteSel} onChange={(e) => setSomenteSel(e.target.checked)} />Somente o funcionário selecionado
        </label>
      </div>
    </Painel>
  );
}

export const telas: DefTela[] = [
  { id: ID, titulo: "Escalas Mensais", icone, largura: 1010, altura: 595, redimensionavel: true, componente: EscalasMensais },
];