// Relatórios > Ponto Diário (spec 06 §2): todos os funcionários num dia, batidas editáveis + 4 colunas de cálculo.
import { ArrowLeft, ArrowRight, CalendarDays, Filter, Printer, Save, Settings2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { chamar, dbListar, type ResultadoCalculo } from "../../api";
import { Botao, Caixa, CampoHora, Linha, Selecao } from "../../componentes/Campos";
import { CheckList } from "../relatorios/impressao/Dialogo";
import { CabecalhoTela } from "../../componentes/Grid";
import { avisar, mostrarErro } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import type { DefTela } from "../registro";
import {
  FILTRO_VAZIO, type FiltroFunc, type LinhaBatida, type Opcao, carregarArquivados, configLigada, gravarConfig, lerBatidas, lerConfig,
  listarFuncionarios, nomesJustificativas, opcoes, renomes,
} from "./dados";
import { type ColunaGrade, GradeBatidas, colunasBatida, temDezBatidas, useEdicao } from "./GradeBatidas";
import { type FiltroEspecial, POSICOES, bancoParaDia, colunaDiario, minutos, passaFiltroEspecial, somarDias } from "./regras";
import { BotaoLink, CampoDia, CamposFiltroFunc, Popover } from "./ui";

type Filtros = {
  func: FiltroFunc;
  colunas: ("todos" | "valor" | "branco")[];
  condicao: "todos" | "qualquer";
  especial: FiltroEspecial;
  limite: string;
  /** Horários marcados; null = todos (padrão). */
  horarios: number[] | null;
  /** "Filtrar justificativas selecionadas": só quem tem uma delas em alguma célula do dia. */
  justAtivo: boolean;
  justs: string[];
};
const FILTROS_INICIAIS: Filtros = {
  func: FILTRO_VAZIO, colunas: ["todos", "todos", "todos", "todos"], condicao: "todos", especial: "todos", limite: "", horarios: null, justAtivo: false, justs: [],
};

const ESPECIAIS: [FiltroEspecial, string][] = [
  ["todos", "Todos"], ["branco", "Dia em branco"], ["incompleta", "Carga Horária Incompleta"], ["movimento", "Com Movimento"],
  ["refeicao", "Refeição"], ["branco_incompleta", "Em Branco + Carga Horária Incompleta"], ["fora_carga", "Fora da Carga Horária Normal"],
  ["falta_marcacoes", "Dia com Falta de Marcações"], ["intervalo_maior", "Intervalo maior que"], ["intervalo_menor", "Intervalo menor que"],
];

/** Valor de uma coluna (pelo nome original) no dia `dia` do resultado do cálculo. */
function valorCalc(r: ResultadoCalculo | undefined, dia: string, nome: string): string | null {
  if (!r) return null;
  const i = r.colunas.findIndex((c) => c.nome === nome);
  return i < 0 ? null : r.dias.find((d) => d.data === dia)?.valores[i] ?? null;
}

function PontoDiario() {
  const janela = useJanela();
  const somenteLeitura = !!janela.params.somenteLeitura;
  const [empresa, setEmpresa] = useState<number | "">("");
  const [departamento, setDepartamento] = useState<number | "">("");
  const [listas, setListas] = useState<{ emp: Opcao[]; dep: Opcao[]; hor: Opcao[] }>({ emp: [], dep: [], hor: [] });
  const [verJust, setVerJust] = useState(false);
  const [dia, setDia] = useState(new Date().toISOString().slice(0, 10));
  const [linhas, setLinhas] = useState<LinhaBatida[]>([]);
  const [colunas, setColunas] = useState<ColunaGrade[]>([]);
  const [colDiario, setColDiario] = useState<string[]>([]);
  const [nomesCalc, setNomesCalc] = useState<string[]>([]);
  const [justificativas, setJustificativas] = useState<string[]>([]);
  const [filtros, setFiltros] = useState(FILTROS_INICIAIS);
  const [pop, setPop] = useState<"filtros" | "opcoes" | null>(null);
  const estado = useRef({ empresa, departamento, dia, filtros, colDiario });
  estado.current = { empresa, departamento, dia, filtros, colDiario };
  const ed = useEdicao(linhas, () => carregar());

  useEffect(() => {
    if (somenteLeitura) janela.definirTitulo("Ponto Diário - Somente Leitura");
    void (async () => {
      try {
        const [emp, dep, cfg, hs] = await Promise.all([opcoes("empresas", "nome"), opcoes("departamentos"), Promise.all([0, 1, 2, 3].map((i) => lerConfig(`DiarioColuna${i}`))), dbListar("horarios", undefined, "numero")]);
        const hor = new Map(hs.map((h) => [Number(h.numero), `${h.numero} - ${h.nome ?? ""}`]));
        setListas({ emp, dep, hor: [...hor] });
        const cols = cfg.map((v, i) => colunaDiario(v, i));
        setColDiario(cols);
        await carregar({ colDiario: cols });
      } catch (e) { await mostrarErro(e); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function carregar(mud: Partial<typeof estado.current> = {}) {
    const s = { ...estado.current, ...mud };
    estado.current = s;
    setEmpresa(s.empresa); setDepartamento(s.departamento); setDia(s.dia); setFiltros(s.filtros); setColDiario(s.colDiario);
    if (!s.dia) return void (await avisar("Data inválida"));
    try {
      const funcs = await listarFuncionarios({ ...s.filtros.func, empresa: s.empresa, departamento: s.departamento, ordem: "nome" });
      const [arquivado, js, nomes, dezCfg] = await Promise.all([carregarArquivados(), nomesJustificativas(), renomes(), lerConfig("Ponto10Batidas")]);
      setJustificativas(js);
      const { registros, fonte } = await lerBatidas(funcs.map((f) => ({ funcionario_id: f.id, dia: s.dia })));
      let calcs: ResultadoCalculo[] = [];
      if (funcs.length) {
        try {
          calcs = await chamar<ResultadoCalculo[]>("calculo", "calcular_varios", { funcionario_ids: funcs.map((f) => f.id), inicio: s.dia, fim: s.dia });
        } catch (e) { await mostrarErro(e); }
      }
      if (calcs[0]) setNomesCalc([...new Set(calcs[0].colunas.slice(11).filter((c) => !c.invisivel).map((c) => c.nome))]);
      const todas = funcs.map((f, k) => {
        const r = calcs.find((c) => c.funcionario_id === f.id);
        const adm = bancoParaDia(f.admissao), dem = bancoParaDia(f.demissao);
        const linha: LinhaBatida = {
          chave: `${f.id}|${s.dia}`, funcionario_id: f.id, dia: s.dia, rotulo: f.nome, arquivado: arquivado(s.dia),
          fora: (!!adm && s.dia < adm) || (!!dem && s.dia > dem), registro: registros[k], fonte,
          calc: s.colDiario.map((n) => { const v = valorCalc(r, s.dia, n); return v === "00:00" ? "" : v; }),
        };
        const reg = registros[k];
        const especialOk = passaFiltroEspecial(s.filtros.especial, {
          batidas: POSICOES.map((p) => (reg?.[p] as string | null) ?? null),
          memoria: POSICOES.map((p) => (reg?.[`mem_${p}`] as string | null) ?? null),
          refeicao: !!reg?.reserva_refeicao,
          normais: minutos(valorCalc(r, s.dia, "Normais")) ?? 0,
          carga: minutos(valorCalc(r, s.dia, "Carga")) ?? 0,
        }, s.filtros.limite);
        const conds = s.filtros.colunas.map((m, i) => (m === "todos" ? null : (m === "valor") === !!linha.calc?.[i])).filter((x) => x !== null);
        const colOk = !conds.length || (s.filtros.condicao === "todos" ? conds.every(Boolean) : conds.some(Boolean));
        const hor = Number(reg?.horario_num ?? f.horario_num) || null;
        const horOk = s.filtros.horarios === null || (hor !== null && s.filtros.horarios.includes(hor));
        const justOk = !s.filtros.justAtivo || POSICOES.some((p) => s.filtros.justs.includes(String(reg?.[p] ?? "")));
        return especialOk && colOk && horOk && justOk ? linha : null;
      });
      setLinhas(todas.filter((x): x is LinhaBatida => x !== null));
      const nome = (n: string) => nomes.get(n) ?? n;
      setColunas([
        ...colunasBatida(configLigada(dezCfg) || temDezBatidas(registros)),
        { chave: "compensado", titulo: "Comp", largura: 53, tipo: "check" },
        { chave: "reserva_refeicao", titulo: "Ref.", largura: 53, tipo: "check" },
        { chave: "ajuste", titulo: nome("Ajuste"), largura: 60, tipo: "qtdSinal" },
        ...s.colDiario.map((n, i): ColunaGrade => ({ chave: `calc${i}`, titulo: nome(n), largura: 60, tipo: "calc" })),
      ]);
    } catch (e) { await mostrarErro(e); }
  }

  async function trocar(mud: Partial<typeof estado.current>) {
    if (await ed.podeProsseguir()) await carregar(mud);
  }

  async function mudarColuna(i: number, nome: string) {
    const cols = colDiario.map((c, k) => (k === i ? nome : c));
    try { await gravarConfig(`DiarioColuna${i}`, nome); } catch (e) { await mostrarErro(e); }
    await trocar({ colDiario: cols });
  }

  const setF = (f: Partial<Filtros>) => setFiltros((a) => ({ ...a, ...f }));
  const opcoesCol: [string, string][] = [...new Set([...nomesCalc, ...colDiario])].map((n) => [n, n]);

  return (
    <div className="mov">
      <CabecalhoTela icone={<CalendarDays size={30} color="#2e9b2e" />} titulo="Ponto Diário" direita={<>
        <BotaoLink icone={<Settings2 size={18} color="#8a5aa5" />} texto="Opções" aoClicar={() => setPop(pop === "opcoes" ? null : "opcoes")} />
        <BotaoLink icone={<Filter size={18} color="#2e9b2e" />} texto="Filtros" aoClicar={() => setPop(pop === "filtros" ? null : "filtros")} />
        <BotaoLink icone={<Save size={18} color="#3a6ea5" />} texto="Salvar" desabilitado={somenteLeitura || !ed.pendente} aoClicar={() => void ed.salvar()} />
        <BotaoLink icone={<Printer size={18} color="#555" />} texto="Imprimir" desabilitado titulo="A impressão do Ponto Diário fica no módulo de relatórios." aoClicar={() => {}} />
      </>} />
      <div className="mov-painel">
        <label className="topo">Empresa<Selecao valor={empresa} largura={235} vazio="Todas" opcoes={listas.emp} aoMudar={(v) => void trocar({ empresa: v })} /></label>
        <label className="topo" style={{ flex: 1 }}>Departamento<Selecao valor={departamento} estilo={{ width: "100%" }} vazio="Todos" opcoes={listas.dep} aoMudar={(v) => void trocar({ departamento: v })} /></label>
        <label className="topo">Data
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <CampoDia dia={dia} aoMudar={setDia} />
            <button className="mov-seta" title="Dia anterior" onClick={() => void trocar({ dia: somarDias(dia, -1) })}><ArrowLeft size={14} /></button>
            <button className="mov-seta" title="Dia seguinte" onClick={() => void trocar({ dia: somarDias(dia, 1) })}><ArrowRight size={14} /></button>
          </span>
        </label>
        <Botao aoClicar={() => void trocar({ dia, filtros })}>Atualizar</Botao>
      </div>
      <GradeBatidas linhas={linhas} colunas={colunas} tituloRotulo="Nome" larguraRotulo={165} somenteLeitura={somenteLeitura}
        justificativas={justificativas} pend={ed.pend} setPend={ed.setPend} aoRecarregar={() => void carregar()} />

      <Popover titulo="Opções" aberto={pop === "opcoes"} aoFechar={() => setPop(null)} largura={300}>
        {colDiario.map((c, i) => (
          <Linha key={i} rotulo={`Coluna ${i + 1}`}><Selecao valor={c} largura={160} opcoes={opcoesCol} aoMudar={(v) => v && void mudarColuna(i, v)} /></Linha>
        ))}
      </Popover>
      <Popover titulo="Filtros" aberto={pop === "filtros"} aoFechar={() => setPop(null)} largura={640}
        rodape={<Botao aoClicar={() => { setPop(null); void trocar({ filtros }); }}>Atualizar</Botao>}>
        <div style={{ display: "flex", gap: 16 }}>
          <div style={{ flex: 1 }}>
            <b>Funcionários</b>
            <CamposFiltroFunc filtro={filtros.func} semEmpresa aoMudar={(f) => setF({ func: f })} />
            <div>Horários</div>
            <CheckList itens={listas.hor} marcados={filtros.horarios ?? listas.hor.map(([n]) => n)} largura={260} altura={110}
              aoMudar={(m) => setF({ horarios: m.length === listas.hor.length ? null : m })} />
          </div>
          <div style={{ flex: 1 }}>
            <b>Registros</b>
            {filtros.colunas.map((m, i) => (
              <Linha key={i} rotulo={colDiario[i] ?? `Coluna ${i + 1}`}>
                <Selecao valor={m} largura={150} opcoes={[["todos", "Todos"], ["valor", "Com valor"], ["branco", "Em branco"]]}
                  aoMudar={(v) => v && setF({ colunas: filtros.colunas.map((x, k) => (k === i ? v : x)) })} />
              </Linha>
            ))}
            <Linha rotulo="Condição do filtro"><Selecao valor={filtros.condicao} largura={150} opcoes={[["todos", "Todos"], ["qualquer", "Qualquer"]]} aoMudar={(v) => v && setF({ condicao: v })} /></Linha>
            <Linha rotulo="Filtros especiais">
              <Selecao valor={filtros.especial} largura={190} opcoes={ESPECIAIS} aoMudar={(v) => v && setF({ especial: v })} />
              <CampoHora valor={filtros.limite} desabilitado={!filtros.especial.startsWith("intervalo")} aoMudar={(v) => setF({ limite: v })} />
            </Linha>
            <Botao aoClicar={() => setVerJust(!verJust)}>Justificativas</Botao>
            {verJust && <>
              <Linha><Caixa marcado={filtros.justAtivo} aoMudar={(v) => setF({ justAtivo: v })}>Filtrar justificativas selecionadas</Caixa></Linha>
              <CheckList itens={justificativas.map((j) => [j, j] as [string, string])} marcados={filtros.justs} largura={260} altura={110}
                desabilitado={!filtros.justAtivo} aoMudar={(m) => setF({ justs: m })} />
            </>}
          </div>
        </div>
      </Popover>
    </div>
  );
}

export const telas: DefTela[] = [
  { id: "ponto-diario", titulo: "Ponto Diário", icone: <CalendarDays size={16} />, largura: 1000, altura: 500, redimensionavel: true, escFecha: false, componente: PontoDiario },
];
