// Geração de Arquivos Fiscais (AFDT/ACJEF, gerados pelo módulo de exportação) e Batidas Rejeitadas
// (spec 08 §0.1, §4.5).
import { Filter } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { chamar, dbListar, type Registro } from "../../api";
import { Botao, CampoHora, CampoTexto, Linha, Selecao } from "../../componentes/Campos";
import { CabecalhoTela, Grid } from "../../componentes/Grid";
import { avisar, informar, mostrarErro } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import type { DefTela } from "../registro";
import { carregarCadastros, type Cadastros } from "./impressao/dados";
import { ComboCadastro, ICONE_REL, JanelaRelatorio, Periodo, useCadastros } from "./impressao/Dialogo";
import { montarListagem, type ColunaRel } from "./impressao/Listagem";
import { brParaDia, compararNatural, lerRejeitada, validarPeriodo, type Rejeitada } from "./impressao/regras";
import { useAbrirRelatorio } from "./impressao/Relatorio";

// ---------- Geração de Arquivos Fiscais ----------

function DialogoArquivosFiscais() {
  const cad = useCadastros();
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [empresa, setEmpresa] = useState<number | "">("");
  const [tipo, setTipo] = useState<"afdt" | "acjef">("afdt");
  const [caminho, setCaminho] = useState("");
  useEffect(() => { if (cad?.empresas[0] && empresa === "") setEmpresa(cad.empresas[0].id); }, [cad]); // eslint-disable-line react-hooks/exhaustive-deps

  async function ok() {
    const p = validarPeriodo(de, ate);
    if ("erro" in p) return avisar(p.erro);
    if (empresa === "") return avisar("Selecione a empresa.");
    if (!caminho.trim()) return avisar("Informe o arquivo de destino.");
    await chamar("exportacao", tipo === "afdt" ? "gerar_afdt" : "gerar_acjef", { empresa_id: empresa, inicio: p.de, fim: p.ate, caminho: caminho.trim() });
    await informar(`Arquivo gerado com sucesso:\n${caminho.trim()}`);
  }
  return (
    <JanelaRelatorio titulo="Geração de Arquivos Fiscais" aoOk={ok}>
      <Periodo de={de} ate={ate} aoMudar={(a, b) => { setDe(a); setAte(b); }} />
      <ComboCadastro tipo="empresa" semTodos cad={cad} valor={empresa} aoMudar={setEmpresa} largura={270} />
      <Linha rotulo="Tipo de Arquivo" largura={110}>
        <Selecao largura={270} valor={tipo} aoMudar={(v) => setTipo(v || "afdt")} opcoes={[["afdt", "Fonte de Dados Tratados (AFDT)"], ["acjef", "Controle de Jornada (ACJEF)"]]} />
      </Linha>
      <Linha rotulo="Salvar em" largura={110}><CampoTexto largura={270} valor={caminho} aoMudar={setCaminho} /></Linha>
      <div style={{ marginLeft: 116, color: "var(--texto-subtitulo)" }}>Caminho completo do arquivo, ex.: C:\Fiscal\AFDT.txt</div>
    </JanelaRelatorio>
  );
}

// ---------- Batidas Rejeitadas ----------

type LinhaRej = Rejeitada & { nome: string; equip: string };

/** Nome pelo PIS (só dígitos) ou pelo nº identificador; equipamento como "código - descrição" quando cadastrado. */
function completar(c: Cadastros, equips: Registro[], r: Rejeitada): LinhaRej {
  const id = r.identificador.trim();
  const dig = id.replace(/\D/g, "");
  const f = c.funcionarios.find((x) => dig && String(x.n_pis ?? "").replace(/\D/g, "") === dig) ?? c.funcionarios.find((x) => String(x.n_identificador ?? "").trim() === id);
  const e = equips.find((x) => String(x.codigo ?? "").trim() === r.equipamento);
  return { ...r, nome: f?.nome ?? "", equip: e ? `${r.equipamento} - ${e.descricao ?? ""}` : r.equipamento };
}

const dataIso = (d: string) => brParaDia(d) ?? "";
const vazioFiltro = { de: "", ate: "", hDe: "", hAte: "", ident: "", nome: "", equip: "", motivo: "" };

function TelaRejeitadas() {
  const { fechar } = useJanela();
  const abrir = useAbrirRelatorio();
  const [datas, setDatas] = useState<string[]>([]);
  const [data, setData] = useState("");
  const [linhas, setLinhas] = useState<LinhaRej[]>([]);
  const [sel, setSel] = useState(0);
  const [painel, setPainel] = useState(false);
  const [f, setF] = useState(vazioFiltro);

  useEffect(() => {
    chamar<string[]>("afd", "rejeitadas_datas").then((ds) => {
      const ord = [...ds].sort((a, b) => dataIso(b.replace(/-/g, "/")).localeCompare(dataIso(a.replace(/-/g, "/"))));
      setDatas(ord);
      setData(ord[0] ?? "");
    }, mostrarErro);
  }, []);
  useEffect(() => {
    if (!data) return;
    Promise.all([chamar<string[]>("afd", "rejeitadas_linhas", { data }), carregarCadastros(), dbListar<Registro>("equipamentos")]).then(([ls, c, eq]) => {
      const vistas = new Set<string>();
      const r: LinhaRej[] = [];
      for (const l of ls) {
        const x = lerRejeitada(l);
        if (!x) { console.warn("linha de rejeitadas ignorada:", l); continue; }
        if (vistas.has(l)) continue; // mesma linha em Rej-Seg e no arquivo salvo pelo usuário
        vistas.add(l);
        r.push(completar(c, eq, x));
      }
      setLinhas(r);
      setSel(0);
    }, mostrarErro);
  }, [data]);

  const filtradas = useMemo(() => linhas.filter((l) => {
    const d = dataIso(l.data);
    return (!dataIso(f.de) || d >= dataIso(f.de)) && (!dataIso(f.ate) || d <= dataIso(f.ate)) &&
      (f.hDe.length < 5 || l.hora >= f.hDe) && (f.hAte.length < 5 || l.hora <= f.hAte) &&
      (!f.ident || l.identificador === f.ident) && (!f.nome || l.nome === f.nome) && (!f.equip || l.equip === f.equip) && (!f.motivo || l.motivo === f.motivo);
  }), [linhas, f]);
  const distintos = (k: keyof LinhaRej): [string, string][] => [...new Set(linhas.map((l) => l[k]).filter(Boolean))].sort(compararNatural).map((v) => [v, v]);
  const set = (m: Partial<typeof f>) => setF((x) => ({ ...x, ...m }));

  async function imprimir() {
    const cols: ColunaRel[] = [{ titulo: "DATA", x: 2, w: 20 }, { titulo: "HORA", x: 22, w: 12 }, { titulo: "Nº IDENTIFICADOR", x: 34, w: 28 },
      { titulo: "NOME", x: 62, w: 60 }, { titulo: "EQUIP.", x: 122, w: 14 }, { titulo: "MOTIVO", x: 136, w: 54 }];
    await abrir({
      titulo: "BATIDAS REJEITADAS", subtitulo: data ? `Arquivo de ${data.replace(/-/g, "/")}` : undefined,
      blocos: filtradas.length ? montarListagem(cols, [{ linhas: filtradas.map((l) => [l.data, l.hora, l.identificador, l.nome, l.equip, l.motivo]) }], { total: filtradas.length }) : [],
    });
  }

  const combo = (rotulo: string, k: "ident" | "nome" | "equip" | "motivo", campo: keyof LinhaRej) => (
    <Linha rotulo={rotulo} largura={100}><Selecao largura={200} valor={f[k]} aoMudar={(v) => set({ [k]: v } as Partial<typeof f>)} opcoes={distintos(campo)} vazio="Todos" /></Linha>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      <CabecalhoTela icone={ICONE_REL} titulo="Relatórios" sub="Batidas Rejeitadas" />
      <div className="linha-campo" style={{ padding: "0 12px" }}>
        <span style={{ width: 70 }}>Data</span>
        <Selecao largura={130} valor={data} aoMudar={(v) => setData(v)} opcoes={datas.map((d) => [d, d])} />
        <span style={{ flex: 1 }} />
        <button className="botao" style={{ display: "inline-flex", alignItems: "center", gap: 4 }} onClick={() => setPainel((x) => !x)}><Filter size={13} color="#2e9b2e" />Filtros</button>
      </div>
      <div style={{ display: "flex", flex: 1, minHeight: 0, gap: 8, margin: "6px 12px 0" }}>
        <Grid estilo={{ flex: 1 }} linhas={filtradas} selecionada={sel} aoSelecionar={setSel}
          colunas={[
            { titulo: "Data", largura: 80, valor: (l) => l.data }, { titulo: "Hora", largura: 48, valor: (l) => l.hora },
            { titulo: "Nº Identificador", largura: 110, valor: (l) => l.identificador }, { titulo: "Nome", largura: 260, valor: (l) => l.nome },
            { titulo: "Equipamento", largura: 90, valor: (l) => l.equip }, { titulo: "Motivo", valor: (l) => l.motivo },
          ]} />
        {painel && (
          <div className="painel" style={{ width: 330, padding: 8, overflow: "auto" }}>
            <div className="secao-titulo">Filtros</div>
            <Periodo rotulo="Data" de={f.de} ate={f.ate} aoMudar={(de, ate) => set({ de, ate })} />
            <Linha rotulo="Hora" largura={100}>
              <CampoHora valor={f.hDe} aoMudar={(hDe) => set({ hDe })} /><span>até</span><CampoHora valor={f.hAte} aoMudar={(hAte) => set({ hAte })} />
            </Linha>
            {combo("Nº Identificador", "ident", "identificador")}
            {combo("Nome", "nome", "nome")}
            {combo("Equipamento", "equip", "equip")}
            {combo("Motivo", "motivo", "motivo")}
            <div className="rodape-botoes" style={{ padding: "8px 0 0" }}>
              <Botao aoClicar={() => setF(vazioFiltro)}>Limpar</Botao>
              <Botao aoClicar={() => setPainel(false)}>Fechar</Botao>
            </div>
          </div>
        )}
      </div>
      <div className="rodape-botoes">
        <Botao padrao aoClicar={() => void imprimir()}>Imprimir</Botao>
        <Botao aoClicar={() => fechar()}>Fechar</Botao>
      </div>
    </div>
  );
}

export const telas: DefTela[] = [
  { id: "mnu2AR_FISCAIS", titulo: "Geração de Arquivos Fiscais", icone: ICONE_REL, largura: 480, altura: 300, componente: DialogoArquivosFiscais },
  { id: "mnu2REJ", titulo: "Batidas Rejeitadas", icone: ICONE_REL, largura: 910, altura: 540, redimensionavel: true, componente: TelaRejeitadas },
];
