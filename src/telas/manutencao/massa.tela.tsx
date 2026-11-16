// Manutenção > Alterações em massa (spec 06 §9): assistente em 3 passos.
import { DatabaseZap } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { chamar, dbListar, type Registro } from "../../api";
import { Botao, Caixa, CampoData, CampoHora, CampoNumero, CampoTexto, Linha, Opcao, Selecao } from "../../componentes/Campos";
import { agoraIso, dataParaIso, horaValida, normalizar } from "../../componentes/formato";
import { CabecalhoTela } from "../../componentes/Grid";
import { sessao } from "../../sessao";
import { avisar, informar, perguntar, useOcupado } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import type { DefTela } from "../registro";
import { lerHora } from "./calculadora";
import { Painel } from "./comum";

const ACOES: [string, string][] = [
  ["recalcular_horarios", "Recalcular horários"],
  ["alterar_batidas", "Alterar dados de batidas"],
  ["alterar_horarios", "Alterar horários"],
  ["zerar_banco", "Zerar saldo do banco de horas"],
  ["ajustes_parciais", "Lançar ajustes parciais"],
  ["realocar_batidas", "Realocar batidas"],
  ["apagar_memoria", "Apagar memória de cálculo"],
  ["alterar_extras", "Alterar configurações de extras"],
  ["apagar_afastamentos", "Apagar afastamentos"],
];

const EXPLICACAO: Record<string, string> = {
  recalcular_horarios: "Regrava, em cada dia já existente no período, o horário previsto (memória de cálculo) a partir do horário vigente do funcionário.",
  zerar_banco: "Lança na data informada um ajuste no banco de horas igual ao saldo do dia com o sinal invertido (\"Encerramento do Banco de Horas\").",
  realocar_batidas: "Junta as marcações de cada dia, ordena e redistribui pelas posições conforme o horário previsto. Justificativas não são movidas.",
  apagar_memoria: "Apaga o horário previsto gravado nos dias do período. Todo o tempo trabalhado nesses dias passa a ser calculado como extra.",
  apagar_afastamentos: "Exclui os afastamentos lançados no período. Afastamentos que passam das datas do período são recortados.",
};

const FLAGS: [string, string][] = [["compensado", "Comp"], ["almoco_livre", "Alm Liv"], ["neutro", "Neutro"], ["folga", "Folga"], ["nbanco", "N Banco"], ["reserva_refeicao", "Ref."]];
const VALORES: [string, string][] = [["ajuste", "Ajuste"], ["abono2", "Abono 2"], ["abono3", "Abono 3"], ["abono4", "Abono 4"]];

type Func = { id: number; nome: string; empresa_id: number | null; departamento_id: number | null; funcao_id: number | null; horario_num: number | null };
type Opc = [number, string][];
type Resumo = { funcionarios: number; alterados: number; pulados_arquivados: number; sem_horario: number; erros: string[] };

const opcoes = (l: Registro[], id: string, texto: string): Opc => l.map((r) => [Number(r[id]), String(r[texto] ?? "")]);

function AlteracoesEmMassa() {
  const j = useJanela();
  const [passo, setPasso] = useState(1);
  const [acao, setAcao] = useState("recalcular_horarios");
  const umDia = acao === "zerar_banco" || acao === "ajustes_parciais";
  // Passo 2
  const [ini, setIni] = useState("");
  const [fim, setFim] = useState("");
  const [funcs, setFuncs] = useState<Func[]>([]);
  const [cad, setCad] = useState<{ empresas: Opc; departamentos: Opc; funcoes: Opc; horarios: Opc; justificativas: Opc }>({ empresas: [], departamentos: [], funcoes: [], horarios: [], justificativas: [] });
  const [filtro, setFiltro] = useState<Record<string, number | "">>({ empresa_id: "", departamento_id: "", funcao_id: "", horario_num: "" });
  const [selecionados, setSelecionados] = useState<number[]>([]);
  const [marcDisp, setMarcDisp] = useState<number[]>([]);
  const [marcSel, setMarcSel] = useState<number[]>([]);
  // Passo 3
  const [p, setP] = useState<Record<string, string | boolean>>({ somente_vazias: false, positivo: true, n_faixas: "1" });
  const set = (k: string, v: string | boolean) => setP((x) => ({ ...x, [k]: v }));
  const { ocupado, executar } = useOcupado();

  useEffect(() => {
    void (async () => {
      const [f, e, d, fu, h, ju] = await Promise.all([
        dbListar<Func>("funcionarios", undefined, "nome"), dbListar("empresas", undefined, "nome"), dbListar("departamentos", undefined, "descricao"),
        dbListar("funcoes", undefined, "descricao"), dbListar("horarios", { dia_semana: 1 }, "numero"), dbListar("justificativas", undefined, "nome"),
      ]);
      setFuncs(f);
      setCad({
        empresas: opcoes(e, "id", "nome"), departamentos: opcoes(d, "id", "descricao"), funcoes: opcoes(fu, "id", "descricao"),
        horarios: h.map((r) => [Number(r.numero), `${r.numero} - ${r.nome ?? ""}`]), justificativas: opcoes(ju, "id", "nome"),
      });
    })().catch(console.error);
  }, []);

  const disponiveis = useMemo(
    () => funcs.filter((f) => !selecionados.includes(f.id) && Object.entries(filtro).every(([k, v]) => v === "" || f[k as keyof Func] === v)),
    [funcs, filtro, selecionados],
  );
  const nomeFunc = (id: number) => funcs.find((f) => f.id === id)?.nome ?? String(id);
  const mover = (ids: number[], incluir: boolean) => {
    setSelecionados((s) => (incluir ? [...s, ...ids] : s.filter((x) => !ids.includes(x))));
    setMarcDisp([]);
    setMarcSel([]);
  };

  async function validarPasso2(): Promise<boolean> {
    const a = dataParaIso(ini), b = umDia ? a : dataParaIso(fim);
    const erro = !a || !b ? "Data inválida."
      : a > b ? "Período inválido: a data inicial é maior que a final."
      : !selecionados.length ? "Selecione ao menos um funcionário." : null;
    if (erro) await avisar(erro);
    return !erro;
  }

  /** Parâmetros da ação para o backend, ou texto de erro. */
  function parametros(): Registro | string {
    switch (acao) {
      case "recalcular_horarios": return { redefinir_flags: !!p.redefinir_flags };
      case "alterar_horarios": return p.horario_num ? { horario_num: Number(p.horario_num) } : "Selecione o horário.";
      case "ajustes_parciais": {
        if (!p.justificativa_id) return "Selecione a justificativa.";
        const hi = String(p.hora_inicio ?? ""), hf = String(p.hora_fim ?? "");
        if (!horaValida(hi) || !horaValida(hf)) return "Hora inválida.";
        if (hi === hf) return "A hora final deve ser diferente da inicial.";
        return { justificativa_id: Number(p.justificativa_id), hora_inicio: hi, hora_fim: hf, positivo: !!p.positivo, nao_alterar_ajuste: !!p.nao_alterar_ajuste };
      }
      case "alterar_batidas": {
        const r: Registro = {};
        if (p.alt_justificativa) {
          if (!p.justificativa_id) return "Selecione a justificativa.";
          r.justificativa_id = Number(p.justificativa_id);
          r.somente_vazias = !!p.somente_vazias;
        }
        for (const [c] of FLAGS) if (p[c] === "1" || p[c] === "0") r[c] = p[c] === "1";
        for (const [c, rot] of VALORES) {
          if (!p["alt_" + c]) continue;
          const v = String(p[c] ?? "").trim();
          if (v && lerHora(v) === null) return `${rot}: valor de horas inválido (ex.: 01:30 ou -01:30).`;
          r[c] = v;
        }
        if (p.alt_obs) r.obs = String(p.obs ?? "");
        return Object.keys(r).length ? r : "Marque ao menos um dado para alterar.";
      }
      case "alterar_extras": {
        const n = Number(p.n_faixas);
        if (!(n >= 1 && n <= 10)) return "Número de faixas deve ser de 1 a 10.";
        const faixas = [];
        for (let i = 0; i < n; i++) {
          const h = lerHora(String(p["fh" + i] ?? ""));
          const per = Number(String(p["fp" + i] ?? "").replace(",", "."));
          if (h === null || !String(p["fp" + i] ?? "").trim() || isNaN(per)) return `Faixa ${i + 1}: informe as horas (hh:mm) e o percentual.`;
          faixas.push({ horas: h / 60, percentual: per });
        }
        return { descricao: String(p.descricao ?? ""), faixas };
      }
      default: return {};
    }
  }

  async function concluir() {
    const params = parametros();
    if (typeof params === "string") return void (await avisar(params));
    const periodo = umDia ? `na data ${ini}` : `no período de ${ini} a ${fim}`;
    if (!(await perguntar(`Confirma a alteração de ${selecionados.length} funcionário(s) ${periodo}?\nEsta operação não pode ser desfeita.`, true))) return;
    const r = await executar(() => chamar<Resumo>("manutencao", "alteracoes_em_massa", {
      acao, funcionario_ids: selecionados, inicio: dataParaIso(ini), fim: dataParaIso(umDia ? ini : fim), params, usuario_id: sessao.usuarioId, agora: agoraIso(),
    }));
    if (!r) return;
    const linhas = [`Alteração concluída.`, `Funcionários: ${r.funcionarios}`, `Registros alterados: ${r.alterados}`];
    if (r.pulados_arquivados) linhas.push(`Dias em período arquivado (não alterados): ${r.pulados_arquivados}`);
    if (r.sem_horario) linhas.push(`Dias sem horário cadastrado (não alterados): ${r.sem_horario}`);
    if (r.erros.length) linhas.push("", "Erros:", ...r.erros.slice(0, 10));
    await informar(linhas.join("\n"));
    j.fechar(true);
  }

  async function proximo() {
    if (passo === 2 && !(await validarPasso2())) return;
    if (passo < 3) return setPasso(passo + 1);
    await concluir();
  }

  const filtroSel = (rot: string, k: string, ops: Opc) => (
    <Linha rotulo={rot} largura={80}>
      <Selecao valor={filtro[k]} vazio="(todos)" opcoes={ops} largura={170} aoMudar={(v) => setFiltro((f) => ({ ...f, [k]: v }))} />
    </Linha>
  );
  const flagSel = ([c, rot]: [string, string]) => (
    <Linha key={c} rotulo={rot} largura={60}>
      <Selecao valor={String(p[c] ?? "")} vazio="Não alterar" opcoes={[["1", "Marcar"], ["0", "Desmarcar"]]} largura={100} aoMudar={(v) => set(c, v)} />
    </Linha>
  );

  return (
    <>
      <CabecalhoTela icone={<DatabaseZap size={30} color="#2e9b2e" />} titulo="Alterações em massa" />
      {passo === 1 && (
        <Painel titulo="1º Passo - Selecionar uma ação">
          <div style={{ margin: "40px 0 0 60px" }}>
            <div>O que deseja fazer</div>
            <Selecao valor={acao} opcoes={ACOES} largura={350} aoMudar={(v) => v && setAcao(v)} autoFocus />
            <div style={{ marginTop: 6 }}>ATENÇÃO: As alterações feitas nesta tela são irreversíveis</div>
          </div>
        </Painel>
      )}
      {passo === 2 && (
        <Painel titulo="2º Passo - Selecionar funcionários e período">
          <div style={{ display: "flex", gap: 16 }}>
            <div>
              {umDia ? (
                <Linha rotulo="Data" largura={80}><CampoData valor={ini} aoMudar={setIni} autoFocus /></Linha>
              ) : (
                <Linha rotulo="Período" largura={80}>
                  <CampoData valor={ini} aoMudar={setIni} autoFocus /> até <CampoData valor={fim} aoMudar={setFim} />
                </Linha>
              )}
              {filtroSel("Empresa", "empresa_id", cad.empresas)}
              {filtroSel("Departamento", "departamento_id", cad.departamentos)}
            </div>
            <div>
              <div style={{ height: 26 }} />
              {filtroSel("Função", "funcao_id", cad.funcoes)}
              {filtroSel("Horário", "horario_num", cad.horarios)}
            </div>
          </div>
          <div className="man-listas" style={{ marginTop: 4 }}>
            <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
              <span>Disponíveis ({disponiveis.length})</span>
              <select multiple className="campo" style={{ flex: 1, height: "auto" }} value={marcDisp.map(String)}
                onChange={(e) => setMarcDisp([...e.target.selectedOptions].map((o) => Number(o.value)))}
                onDoubleClick={() => mover(marcDisp, true)}>
                {disponiveis.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
              </select>
            </div>
            <div className="man-setas">
              <Botao titulo="Incluir selecionados" aoClicar={() => mover(marcDisp, true)}>{">"}</Botao>
              <Botao titulo="Incluir todos" aoClicar={() => mover(disponiveis.map((f) => f.id), true)}>{">>"}</Botao>
              <Botao titulo="Retirar selecionados" aoClicar={() => mover(marcSel, false)}>{"<"}</Botao>
              <Botao titulo="Retirar todos" aoClicar={() => mover(selecionados, false)}>{"<<"}</Botao>
            </div>
            <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
              <span>Selecionados ({selecionados.length})</span>
              <select multiple className="campo" style={{ flex: 1, height: "auto" }} value={marcSel.map(String)}
                onChange={(e) => setMarcSel([...e.target.selectedOptions].map((o) => Number(o.value)))}
                onDoubleClick={() => mover(marcSel, false)}>
                {[...selecionados].sort((a, b) => normalizar(nomeFunc(a)).localeCompare(normalizar(nomeFunc(b)))).map((id) => <option key={id} value={id}>{nomeFunc(id)}</option>)}
              </select>
            </div>
          </div>
        </Painel>
      )}
      {passo === 3 && (
        <Painel titulo={`3º Passo - ${ACOES.find((a) => a[0] === acao)?.[1]}`}>
          {EXPLICACAO[acao] && <div className="man-texto" style={{ marginBottom: 8 }}>{EXPLICACAO[acao]}</div>}
          {acao === "recalcular_horarios" && (
            <Caixa marcado={!!p.redefinir_flags} aoMudar={(v) => set("redefinir_flags", v)}>Redefinir também Comp/Alm Liv/Neutro/Folga conforme o horário</Caixa>
          )}
          {acao === "alterar_horarios" && (
            <Linha rotulo="Horário" largura={80}>
              <Selecao valor={String(p.horario_num ?? "")} vazio="" opcoes={cad.horarios.map(([v, t]) => [String(v), t])} largura={300} aoMudar={(v) => set("horario_num", v)} />
            </Linha>
          )}
          {acao === "ajustes_parciais" && (
            <>
              <Linha rotulo="Justificativa" largura={110}>
                <Selecao valor={String(p.justificativa_id ?? "")} vazio="" opcoes={cad.justificativas.map(([v, t]) => [String(v), t])} aoMudar={(v) => set("justificativa_id", v)} />
              </Linha>
              <Linha rotulo="Hora Inicial" largura={110}><CampoHora valor={String(p.hora_inicio ?? "")} aoMudar={(v) => set("hora_inicio", v)} /></Linha>
              <Linha rotulo="Hora Fim" largura={110}><CampoHora valor={String(p.hora_fim ?? "")} aoMudar={(v) => set("hora_fim", v)} /></Linha>
              <Linha rotulo="Tipo" largura={110}>
                <Selecao valor={p.positivo ? "1" : "0"} opcoes={[["1", "Positivo"], ["0", "Negativo"]]} largura={100} aoMudar={(v) => set("positivo", v === "1")} />
              </Linha>
              <Linha><Caixa marcado={!!p.nao_alterar_ajuste} aoMudar={(v) => set("nao_alterar_ajuste", v)}>Não alterar horas em Ajuste</Caixa></Linha>
            </>
          )}
          {acao === "alterar_batidas" && (
            <>
              <Linha>
                <Caixa marcado={!!p.alt_justificativa} aoMudar={(v) => set("alt_justificativa", v)}>Justificativa</Caixa>
                <Selecao valor={String(p.justificativa_id ?? "")} vazio="" desabilitado={!p.alt_justificativa} largura={150}
                  opcoes={cad.justificativas.map(([v, t]) => [String(v), t])} aoMudar={(v) => set("justificativa_id", v)} />
              </Linha>
              <div style={{ paddingLeft: 20, display: "flex", gap: 12 }}>
                <Opcao nome="pos-just" marcado={!p.somente_vazias} desabilitado={!p.alt_justificativa} aoMarcar={() => set("somente_vazias", false)}>Todas as posições do horário do dia</Opcao>
                <Opcao nome="pos-just" marcado={!!p.somente_vazias} desabilitado={!p.alt_justificativa} aoMarcar={() => set("somente_vazias", true)}>Somente posições vazias</Opcao>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", marginTop: 4 }}>{FLAGS.map(flagSel)}</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", marginTop: 4 }}>
                {VALORES.map(([c, rot]) => (
                  <Linha key={c}>
                    <span style={{ minWidth: 80 }}><Caixa marcado={!!p["alt_" + c]} aoMudar={(v) => set("alt_" + c, v)}>{rot}</Caixa></span>
                    <CampoTexto valor={String(p[c] ?? "")} largura={70} desabilitado={!p["alt_" + c]} aoMudar={(v) => set(c, v)} />
                  </Linha>
                ))}
              </div>
              <Linha>
                <span style={{ minWidth: 80 }}><Caixa marcado={!!p.alt_obs} aoMudar={(v) => set("alt_obs", v)}>OBS</Caixa></span>
                <CampoTexto valor={String(p.obs ?? "")} tamanho={50} largura={380} desabilitado={!p.alt_obs} aoMudar={(v) => set("obs", v)} />
              </Linha>
            </>
          )}
          {acao === "alterar_extras" && (
            <>
              <Linha rotulo="Descrição" largura={110}><CampoTexto valor={String(p.descricao ?? "")} tamanho={50} largura={300} aoMudar={(v) => set("descricao", v)} /></Linha>
              <Linha rotulo="Número de faixas" largura={110}><CampoNumero valor={String(p.n_faixas ?? "")} tamanho={2} largura={40} aoMudar={(v) => set("n_faixas", v)} /></Linha>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr" }}>
                {Array.from({ length: Math.min(10, Math.max(0, Number(p.n_faixas) || 0)) }, (_, i) => (
                  <Linha key={i} rotulo={`Acima de`} largura={60}>
                    <CampoHora valor={String(p["fh" + i] ?? "")} aoMudar={(v) => set("fh" + i, v)} />
                    <CampoNumero decimal valor={String(p["fp" + i] ?? "")} largura={50} aoMudar={(v) => set("fp" + i, v)} />%
                  </Linha>
                ))}
              </div>
            </>
          )}
        </Painel>
      )}
      <div className="rodape-botoes direita">
        <span style={{ flex: 1, alignSelf: "center" }}>{ocupado ? "Processando, aguarde..." : ""}</span>
        <Botao desabilitado={ocupado} aoClicar={() => j.fechar()}>Cancelar</Botao>
        <Botao desabilitado={ocupado || passo === 1} aoClicar={() => setPasso(passo - 1)}>Anterior</Botao>
        <Botao padrao desabilitado={ocupado} aoClicar={() => void proximo()}>{passo === 3 ? "Concluir" : "Próximo"}</Botao>
      </div>
    </>
  );
}

export const telas: DefTela[] = [
  { id: "mnu2ABONO", titulo: "Alterações em massa", icone: <DatabaseZap size={16} />, largura: 640, altura: 440, componente: AlteracoesEmMassa },
];
