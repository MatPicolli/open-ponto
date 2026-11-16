// Colunas Mix (spec 06 §18, spec 02 §9): colunas de Cálculos formadas pela soma/subtração de outras.
// Tabela `colunas_mix`: uma linha por (mix, coluna de origem); `nome` e `tipo_formato` repetidos em todas.
import { Calculator, FilePlus } from "lucide-react";
import { useEffect, useState } from "react";
import { dbListar, dbLote, dbProximo, type Operacao } from "../../api";
import { Botao, CampoTexto } from "../../componentes/Campos";
import { CabecalhoTela } from "../../componentes/Grid";
import { avisar, mostrarErro, perguntar, useOcupado } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { registrarLog } from "../../sessao";
import type { DefTela } from "../registro";
import { ListaPadrao, PedirTexto, Radio, tentar } from "./comum";
import { COLUNAS_MIXAVEIS, erroNomeMix, sim } from "./util";

const ID = "mnu2MIX";
const icone = <Calculator size={30} color="#2a6fb5" />;
type Componente = { coluna: string; subtrai: boolean };
type Mix = { numero: number; nome: string; dias: boolean; colunas: Componente[] };

async function listarMix(): Promise<Mix[]> {
  const rs = await dbListar("colunas_mix", undefined, "numero");
  const mapa = new Map<number, Mix>();
  for (const r of rs) {
    const n = Number(r.numero);
    const m = mapa.get(n) ?? { numero: n, nome: String(r.nome ?? ""), dias: sim(r.tipo_formato), colunas: [] };
    m.colunas.push({ coluna: String(r.coluna), subtrai: Number(r.operacao) === 1 });
    mapa.set(n, m);
  }
  return [...mapa.values()];
}

async function apagarMix(numero: number): Promise<Operacao[]> {
  return (await dbListar("colunas_mix", { numero })).map((r) => ({ op: "excluir", tabela: "colunas_mix", chave: { numero, coluna: r.coluna } }));
}

function Lista() {
  const janela = useJanela();
  const [linhas, setLinhas] = useState<Mix[]>([]);
  const [sel, setSel] = useState(0);
  async function recarregar(numero?: number) {
    const ms = await listarMix();
    setLinhas(ms);
    setSel(Math.max(0, numero === undefined ? 0 : ms.findIndex((m) => m.numero === numero)));
  }
  useEffect(() => { recarregar().catch(mostrarErro); }, []);
  async function editar(m?: Mix) {
    const r = await janela.abrirModal<number>(ID + ":form", { mix: m, outros: linhas.filter((x) => x !== m).map((x) => x.nome) });
    if (r !== undefined) await recarregar(r);
  }
  async function excluir() {
    const m = linhas[sel];
    if (!m || !(await perguntar("Deseja realmente excluir o registro selecionado?", true))) return;
    await dbLote(await apagarMix(m.numero));
    await registrarLog(75, `ID ${m.numero}`);
    await recarregar();
  }
  return (
    <ListaPadrao icone={icone} titulo="Colunas Mix" linhas={linhas} sel={sel} aoSelecionar={setSel}
      colunas={[{ titulo: "Nome", valor: (m) => m.nome }]}
      aoIncluir={() => void tentar(() => editar())} aoAlterar={() => void tentar(() => editar(linhas[sel]))}
      aoExcluir={() => void tentar(excluir)} aoFechar={() => janela.fechar()} />
  );
}

function Formulario() {
  const janela = useJanela();
  const original = janela.params.mix as Mix | undefined;
  const outros = (janela.params.outros as string[]) ?? [];
  const [nome, setNome] = useState(original?.nome ?? "");
  const [dias, setDias] = useState(original?.dias ?? false);
  // Linhas = colunas conhecidas + as já usadas pelo mix; marcadas = componentes do mix.
  const [linhas, setLinhas] = useState<(Componente & { marcada: boolean })[]>(() => {
    const usadas = original?.colunas ?? [];
    const nomes = [...COLUNAS_MIXAVEIS, ...usadas.map((c) => c.coluna).filter((c) => !COLUNAS_MIXAVEIS.includes(c))];
    return nomes.map((coluna) => {
      const u = usadas.find((c) => c.coluna === coluna);
      return { coluna, subtrai: u?.subtrai ?? false, marcada: !!u };
    });
  });
  const [pedir, setPedir] = useState(false);
  const { ocupado, executar } = useOcupado();
  const set = (i: number, m: Partial<Componente & { marcada: boolean }>) => setLinhas(linhas.map((l, j) => (j === i ? { ...l, ...m } : l)));

  async function concluir() {
    await executar(async () => {
      const erro = erroNomeMix(nome, outros);
      if (erro) return void (await avisar(erro));
      const marcadas = linhas.filter((l) => l.marcada);
      if (!marcadas.length) return void (await avisar("Marque pelo menos uma coluna a mixar."));
      const numero = original?.numero ?? (await dbProximo("colunas_mix", "numero"));
      await dbLote([
        ...(original ? await apagarMix(numero) : []),
        ...marcadas.map((l): Operacao => ({ op: "salvar", tabela: "colunas_mix", registro: { numero, coluna: l.coluna, nome: nome.trim(), tipo_formato: dias ? 1 : 0, operacao: l.subtrai ? 1 : null } })),
      ]);
      await registrarLog(original ? 74 : 73, `ID ${numero}`);
      janela.fechar(numero);
    });
  }

  function adicionarColuna(c: string) {
    setPedir(false);
    if (!c) return;
    if (c.length > 10) return void avisar("O nome da coluna deve ter no máximo 10 caracteres.");
    const i = linhas.findIndex((l) => l.coluna.toLowerCase() === c.toLowerCase());
    if (i >= 0) return set(i, { marcada: true });
    setLinhas([...linhas, { coluna: c, subtrai: false, marcada: true }]);
  }

  return (
    <>
      <CabecalhoTela icone={icone} titulo="Colunas Mix" sub="Incluir - Editar" />
      <div className="painel" style={{ flex: 1, margin: "0 12px", padding: "8px 16px", position: "relative" }}>
        <div className="secao-titulo">Dados de Identificação</div>
        <div style={{ display: "flex", gap: 54 }}>
          <div>
            <div style={{ margin: "8px 0 3px" }}>Nome</div>
            <CampoTexto autoFocus largura={172} tamanho={10} valor={nome} aoMudar={setNome} />
            <div className="hz-subtitulo" style={{ marginTop: 16 }}>Exibir resultado em</div>
            <div style={{ marginLeft: 16 }}>
              <Radio nome="mix-fmt" marcado={!dias} aoMarcar={() => setDias(false)}>Horas</Radio>
              <Radio nome="mix-fmt" marcado={dias} aoMarcar={() => setDias(true)}>Dias</Radio>
            </div>
          </div>
          <div>
            <div style={{ margin: "0 0 3px" }}>Colunas a mixar</div>
            <div style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
              <div className="grid" style={{ width: 225, height: 170 }}>
                <table>
                  <colgroup><col style={{ width: 22 }} /><col style={{ width: 70 }} /><col /></colgroup>
                  <thead><tr><th /><th>Coluna</th><th>Operação</th></tr></thead>
                  <tbody>
                    {linhas.map((l, i) => (
                      <tr key={l.coluna}>
                        <td style={{ textAlign: "center", cursor: "default" }} onClick={() => set(i, { marcada: !l.marcada })}>{l.marcada ? "X" : ""}</td>
                        <td onClick={() => set(i, { marcada: !l.marcada })}>{l.coluna}</td>
                        <td style={{ padding: 0 }}>
                          <select className="campo" style={{ width: "100%", border: "none", height: 19 }} value={l.subtrai ? "1" : "0"} onChange={(e) => set(i, { subtrai: e.target.value === "1" })}>
                            <option value="0">Soma</option><option value="1">Subtração</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button className="hz-icone" title="Incluir coluna pelo nome" onClick={() => setPedir(true)}><FilePlus size={16} color="#2e9b2e" /></button>
            </div>
          </div>
        </div>
      </div>
      <div className="rodape-botoes">
        <Botao padrao desabilitado={ocupado} aoClicar={() => void concluir()}>Concluir</Botao>
        <Botao aoClicar={() => janela.fechar()}>Cancelar</Botao>
      </div>
      {pedir && <PedirTexto pergunta="Informe o nome da coluna desejada" tamanho={10} aoConfirmar={adicionarColuna} aoFechar={() => setPedir(false)} />}
    </>
  );
}

export const telas: DefTela[] = [
  { id: ID, titulo: "Colunas Mix", icone, largura: 728, altura: 480, redimensionavel: true, componente: Lista },
  { id: ID + ":form", titulo: "Colunas Mix", icone, largura: 655, altura: 370, componente: Formulario },
];
