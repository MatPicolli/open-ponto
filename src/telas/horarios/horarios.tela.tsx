// Cadastro de Horários (spec 05 §5.2): lista, formulário com grid dos 7 dias e os diálogos
// Opções Avançadas, Descanso (DSR), Extras e Tipo.
import { ArrowDownToLine, CalendarClock, Calculator, ClipboardList, House, Palette } from "lucide-react";
import { useEffect, useState } from "react";
import { Botao, CampoNumero, CampoTexto } from "../../componentes/Campos";
import { isoParaData } from "../../componentes/formato";
import { CabecalhoTela } from "../../componentes/Grid";
import { avisar, mostrarErro, perguntar, useOcupado } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import type { DefTela } from "../registro";
import { BotaoIcone, GradeEdit, ListaPadrao, lerConfigs, listarHorarios, tentar, type Celula, type HorarioResumo } from "./comum";
import { carregarHorario, excluirHorario, horarioNovo, referenciasHorario, salvarHorario, type DadosHorario } from "./dados";
import { DialogoDescanso } from "./descanso";
import { DialogoExtras, type ResultadoExtras } from "./extras";
import { PainelOpcoes } from "./opcoes";
import { PainelTipo, PainelTolerancia } from "./tipo";
import {
  BATIDAS, DIAS, TITULOS_BATIDA, acrescimoValido, cargaDia, cfgNum, copiarSegunda, corTipo, horaRelogio, minParaHora,
  proximoEstadoDia, proximoNumero, sim, type Linha,
} from "./util";

const ID = "mnu2HORARIOS";
const icone = <CalendarClock size={30} color="#2a6fb5" />;

function Lista() {
  const janela = useJanela();
  const [linhas, setLinhas] = useState<HorarioResumo[]>([]);
  const [sel, setSel] = useState(0);
  async function recarregar(numero?: number) {
    const hs = await listarHorarios();
    setLinhas(hs);
    setSel(Math.max(0, numero === undefined ? 0 : hs.findIndex((h) => h.numero === numero)));
  }
  useEffect(() => { recarregar().catch(mostrarErro); }, []);
  async function editar(h?: HorarioResumo) {
    const r = await janela.abrirModal<{ numero: number }>(ID + ":form", { numero: h?.numero });
    if (r) await recarregar(r.numero);
  }
  async function excluir() {
    const h = linhas[sel];
    if (!h || !(await perguntar("Deseja realmente excluir o registro selecionado?", true))) return;
    const ref = await referenciasHorario(h.numero);
    if (ref) return void (await avisar(`Não é possível excluir. ${ref}`));
    await excluirHorario(h.numero);
    await recarregar();
  }
  return (
    <ListaPadrao icone={icone} titulo="Horários" linhas={linhas} sel={sel} aoSelecionar={setSel}
      colunas={[{ titulo: "Horário", largura: 65, valor: (h) => String(h.numero) }, { titulo: "Descrição", valor: (h) => h.nome }]}
      aoIncluir={() => void tentar(() => editar())} aoAlterar={() => void tentar(() => editar(linhas[sel]))}
      aoExcluir={() => void tentar(excluir)} aoFechar={() => janela.fechar()} />
  );
}

const MODO_CHAVE = "horarios.tabelaAvancada";
function lerModo() {
  try { return localStorage.getItem(MODO_CHAVE) === "1"; } catch { return false; }
}

type Coluna = { titulo: string; largura: number; celula: (d: Linha, i: number) => Celula };

function Formulario() {
  const janela = useJanela();
  const original = janela.params.numero as number | undefined;
  const [d, setD] = useState<DadosHorario | null>(null);
  const [numero, setNumero] = useState("");
  const [horarios, setHorarios] = useState<HorarioResumo[]>([]);
  const [cfg, setCfg] = useState({ ponto10: false, legislacao: 0 });
  const [avancado, setAvancado] = useState(lerModo);
  const [painel, setPainel] = useState<"opcoes" | "tipo" | "tolesp" | null>(null);
  const [pincel, setPincel] = useState<number | null>(null);
  const [alterado, setAlterado] = useState({ descanso: false, extras: false });
  const { ocupado, executar } = useOcupado();

  useEffect(() => {
    (async () => {
      const [c, hs] = await Promise.all([lerConfigs(), listarHorarios()]);
      setHorarios(hs);
      // shortcut: a chave do "ponto 10 batidas" é INCERTA (Ponto10Batidas nova / Hora_completo legada); lê as duas.
      setCfg({ ponto10: sim(c.Ponto10Batidas ?? c.Hora_completo), legislacao: cfgNum(c.Legislacao, 0) });
      if (original !== undefined) {
        setD(await carregarHorario(original));
        setNumero(String(original));
      } else {
        setD(horarioNovo());
        setNumero(String(proximoNumero(hs.map((h) => h.numero))));
      }
    })().catch(mostrarErro);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!d) return <CabecalhoTela icone={icone} titulo="Horários" sub="Incluir - Editar" />;
  const mudar = (f: (d: DadosHorario) => DadosHorario) => setD((x) => (x ? f(x) : x));
  const setDia = (i: number, m: Linha) => mudar((x) => ({ ...x, dias: x.dias.map((l, j) => (j === i ? { ...l, ...m } : l)) }));
  const numAtual = Number(numero) || 0;

  function alternarModo() {
    const novo = !avancado;
    setAvancado(novo);
    try { localStorage.setItem(MODO_CHAVE, novo ? "1" : "0"); } catch { /* sem armazenamento local: só não lembra */ }
  }

  // ----- colunas do grid -----
  const nBatidas = avancado && cfg.ponto10 ? 10 : 6;
  const colBatida = (b: string, t: string): Coluna => ({
    titulo: t, largura: 63,
    celula: (l, i) => {
      if (sim(l.extra) || sim(l.folga)) return { tipo: "fixo", valor: sim(l.extra) ? "Extra" : "Folga" };
      return {
        tipo: "hora", valor: String(l[b] ?? ""), estilo: { color: corTipo(l["tipo_" + b], cfg.legislacao) },
        aoMudar: (v) => setDia(i, { [b]: v || null }),
        aoClicar: pincel !== null ? () => { setDia(i, { ["tipo_" + b]: pincel }); return true; } : undefined,
        aoBotaoDireito: painel === "tipo" ? () => setDia(i, { ["tipo_" + b]: 1 }) : undefined,
      };
    },
  });
  const colNum = (col: string, titulo: string, largura: number): Coluna => ({
    titulo, largura, celula: (l, i) => ({ tipo: "num", valor: l[col] == null ? "" : String(l[col]), aoMudar: (v) => setDia(i, { [col]: v === "" ? null : col.startsWith("t_") ? v : Number(v) }) }),
  });
  const colX = (col: string, titulo: string, largura: number): Coluna => ({
    titulo, largura, celula: (l, i) => ({ tipo: "x", valor: sim(l[col]) ? "X" : "", aoMudar: (v) => setDia(i, { [col]: v ? 1 : 0 }) }),
  });
  const colCarga = (titulo: string, largura: number): Coluna => ({
    titulo, largura, celula: (l) => { const c = cargaDia(l); return { tipo: "fixo", classe: "carga", valor: c === null ? "" : minParaHora(c) }; },
  });
  const batidas = BATIDAS.slice(0, nBatidas).map((b, i) => colBatida(b, TITULOS_BATIDA[i]));
  const colunas: Coluna[] = avancado
    ? [
      ...batidas,
      { titulo: "Tempo +/-", largura: 52, celula: (l, i) => ({ valor: String(l.Acrescimo ?? ""), aoMudar: (v) => /^[+-]?[\d:]{0,5}$/.test(v) && setDia(i, { Acrescimo: v || null }) }) },
      colNum("t_extra", "Tol. de Extra", 48), colNum("t_falta", "Tol. de Falta", 48),
      colX("almoco_livre", "Almoço Livre", 47), colX("compensado", "Compen-sado", 57), colX("neutro", "Neutro", 47),
      colNum("fechamento", "Fecha-mento", 45), colNum("grupo_extras", "Grupo Extra", 43), colX("somar_t", "SomarT", 50),
      colCarga("Carga", 48),
    ]
    : [...batidas, colNum("t_extra", "Tolerância de Extras", 72), colNum("t_falta", "Tolerância de Faltas", 72), colCarga("Carga horária", 100)];

  async function validar(): Promise<string | null> {
    const n = Number(numero);
    if (!numero.trim()) return 'O campo "Número" é obrigatório.';
    if (!Number.isInteger(n) || n < 1 || n > 9999) return "Número inválido (1 a 9999).";
    if (n !== original && (await listarHorarios()).some((h) => h.numero === n)) return "Já existe um registro com este Número.";
    if (!d!.nome.trim()) return 'O campo "Descrição" é obrigatório.';
    for (let i = 0; i < 7; i++) {
      const l = d!.dias[i];
      for (const b of BATIDAS) if (l[b] && !horaRelogio(String(l[b]))) return `${DIAS[i]}: Hora inválida (${l[b]}).`;
      for (const t of ["t_extra", "t_falta"]) if (l[t] != null && l[t] !== "" && Number(l[t]) > 59) return `${DIAS[i]}: tolerância deve ser de 0 a 59 minutos.`;
      if (l.Acrescimo && !acrescimoValido(String(l.Acrescimo))) return `${DIAS[i]}: Tempo +/- inválido (use hh:mm ou -hh:mm).`;
      if (l.fechamento != null && Number(l.fechamento) > 23) return `${DIAS[i]}: fechamento deve ser de 0 a 23.`;
      if (l.grupo_extras != null && (Number(l.grupo_extras) < 1 || Number(l.grupo_extras) > 3)) return `${DIAS[i]}: grupo extra deve ser 1, 2 ou 3.`;
    }
    if (original !== undefined && n !== original) {
      const ref = await referenciasHorario(original);
      if (ref) return `Não é possível alterar o número. ${ref}`;
    }
    return null;
  }

  async function concluir() {
    await executar(async () => {
      const erro = await validar();
      if (erro) return void (await avisar(erro));
      await salvarHorario(Number(numero), original, d!, alterado);
      janela.fechar({ numero: Number(numero) });
    });
  }

  async function abrirDescanso() {
    const r = await janela.abrirModal<Linha>(ID + ":descanso", { descansos: d!.descansos, faltaInteira: sim(d!.opc.falta_inteira), numero: numAtual, horarios });
    if (r) { mudar((x) => ({ ...x, descansos: r })); setAlterado((a) => ({ ...a, descanso: true })); }
  }
  async function abrirExtras() {
    const r = await janela.abrirModal<ResultadoExtras>(ID + ":extras", {
      valores: d!.valores, faixas: d!.faixas, bhDias: d!.dias.map((l) => ({ bh_valor: l.bh_valor, bh_percentual: l.bh_percentual })), numero: numAtual, horarios,
    });
    if (r) {
      mudar((x) => ({ ...x, valores: r.valores, faixas: r.faixas, dias: x.dias.map((l, i) => ({ ...l, ...r.bhDias[i] })) }));
      setAlterado((a) => ({ ...a, extras: true }));
    }
  }

  return (
    <>
      <CabecalhoTela icone={icone} titulo="Horários" sub="Incluir - Editar" direita={<>
        <BotaoIcone icone={<ClipboardList size={24} color="#1f6fc5" />} texto="Opções" aoClicar={() => setPainel("opcoes")} />
        <BotaoIcone icone={<House size={24} color="#e07020" />} texto="Descanso" aoClicar={() => void tentar(abrirDescanso)} />
        <BotaoIcone icone={<Calculator size={24} color="#2e9b2e" />} texto="Extras" aoClicar={() => void tentar(abrirExtras)} />
        <BotaoIcone icone={<Palette size={24} color="#c08020" />} texto="Tipo" aoClicar={() => setPainel("tipo")} />
      </>} />
      <div className="painel" style={{ display: "flex", gap: 24, padding: "6px 20px 10px", flex: "none" }}>
        <div>
          <div style={{ marginBottom: 3 }}>Número</div>
          <CampoNumero largura={90} valor={numero} tamanho={4} aoMudar={setNumero} />
        </div>
        <div>
          <div style={{ marginBottom: 3 }}>Descrição</div>
          <CampoTexto autoFocus largura={465} tamanho={50} valor={d.nome} aoMudar={(v) => mudar((x) => ({ ...x, nome: v }))} />
        </div>
        <span style={{ flex: 1 }} />
        {d.alt && (
          <div>
            <div style={{ marginBottom: 6 }}>Última alteração</div>
            <b>{d.alt.usuario} - {isoParaData(d.alt.data)}</b>
          </div>
        )}
      </div>
      <div className="painel" style={{ flex: 1, minHeight: 0, overflow: "auto", marginTop: 4, padding: "0 0 4px", position: "relative" }}>
        <GradeEdit largRotulo={100} colunas={colunas.map((c) => ({ titulo: c.titulo, largura: c.largura }))}
          linhas={d.dias.map((l, i) => ({
            rotulo: DIAS[i],
            aoClicarRotulo: () => setDia(i, proximoEstadoDia(l)),
            celulas: colunas.map((c) => c.celula(l, i)),
          }))} />
      </div>
      <div className="rodape-botoes" style={{ alignItems: "center" }}>
        <Botao padrao desabilitado={ocupado} aoClicar={() => void concluir()}>Concluir</Botao>
        <Botao aoClicar={() => janela.fechar()}>Cancelar</Botao>
        <span style={{ flex: 1 }} />
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4, cursor: "default" }} onClick={() => mudar((x) => ({ ...x, dias: copiarSegunda(x.dias) }))}>
          <ArrowDownToLine size={16} color="#2e9b2e" />Copiar de Segunda até Domingo
        </span>
      </div>
      {painel === "opcoes" && (
        <PainelOpcoes d={d} mudar={mudar} numero={numAtual} legislacao={cfg.legislacao} horarios={horarios}
          avancado={avancado} alternarModo={alternarModo} aoFechar={() => setPainel(null)} />
      )}
      {painel === "tipo" && (
        <PainelTipo legislacao={cfg.legislacao} pincel={pincel} aoEscolher={setPincel}
          aoTolerancia={() => { setPincel(null); setPainel("tolesp"); }} aoFechar={() => { setPincel(null); setPainel(null); }} />
      )}
      {painel === "tolesp" && <PainelTolerancia d={d} mudar={mudar} aoFechar={() => setPainel("tipo")} />}
    </>
  );
}

export const telas: DefTela[] = [
  { id: ID, titulo: "Horários", icone, largura: 728, altura: 480, redimensionavel: true, componente: Lista },
  { id: ID + ":form", titulo: "Horários", icone, largura: 985, altura: 405, redimensionavel: true, componente: Formulario },
  { id: ID + ":descanso", titulo: "Configuração de DSR", icone: <House size={16} color="#e07020" />, largura: 320, altura: 540, componente: DialogoDescanso },
  { id: ID + ":extras", titulo: "Configuração de Horas Extras", icone: <Calculator size={16} color="#2e9b2e" />, largura: 650, altura: 440, componente: DialogoExtras },
];
