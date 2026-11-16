// Visualizar Funcionários (spec 05 §6.10 / 06 §16): move funcionários entre Ativos e Desligados/Bloqueados (`invisivel`).
import { ArrowLeft, ArrowRight, Binoculars, ChevronsLeft, ChevronsRight } from "lucide-react";
import { useEffect, useState } from "react";
import { dbListar, dbSalvar, type Registro } from "../../api";
import { Botao } from "../../componentes/Campos";
import { agoraIso, isoParaData, normalizar } from "../../componentes/formato";
import { CabecalhoTela } from "../../componentes/Grid";
import { informar, mostrarErro, perguntarCancelar, useOcupado } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { registrarLog } from "../../sessao";
import type { DefTela } from "../registro";
import { BotaoIcone, imprimirTabela, ListaSimples, porNome, txt } from "./comum";
import { IconeVisualizar } from "./icones";

const ICONE = <IconeVisualizar />;

function Coluna(p: { titulo: string; itens: Registro[]; sel: number | null; aoSelecionar: (id: number) => void; aoAbrir: (id: number) => void }) {
  const [busca, setBusca] = useState<string | null>(null);
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 4, height: 22 }}>
        <span style={{ flex: 1 }}>{p.titulo}</span>
        {busca !== null && (
          <input className="campo" autoFocus style={{ width: 160 }} value={busca} placeholder="Nome..." onKeyDown={(e) => e.key === "Escape" && (e.preventDefault(), setBusca(null))}
            onChange={(e) => {
              setBusca(e.target.value);
              const achou = p.itens.find((f) => normalizar(f.nome).startsWith(normalizar(e.target.value)));
              if (achou) p.aoSelecionar(Number(achou.id));
            }} />
        )}
        <BotaoIcone titulo="Procurar por nome" aoClicar={() => setBusca(busca === null ? "" : null)}><Binoculars size={16} color="#3a3a3a" /></BotaoIcone>
      </div>
      <ListaSimples itens={p.itens.map((f) => [Number(f.id), txt(f.nome)])} sel={p.sel} aoSelecionar={p.aoSelecionar} aoAbrir={p.aoAbrir} estilo={{ flex: 1 }} />
    </div>
  );
}

function Visualizar() {
  const janela = useJanela();
  const { ocupado, executar } = useOcupado();
  const [funcs, setFuncs] = useState<Registro[]>([]);
  const [invisivel, setInvisivel] = useState(new Map<number, boolean>()); // estado na tela
  const [selA, setSelA] = useState<number | null>(null);
  const [selD, setSelD] = useState<number | null>(null);

  async function carregar() {
    const fs = porNome(await dbListar("funcionarios"), "nome");
    setFuncs(fs);
    setInvisivel(new Map(fs.map((f) => [Number(f.id), f.invisivel === 1])));
  }
  useEffect(() => { carregar().catch(mostrarErro); }, []);

  const ativos = funcs.filter((f) => !invisivel.get(Number(f.id)));
  const desligados = funcs.filter((f) => invisivel.get(Number(f.id)));
  const mover = (ids: number[], inv: boolean) => {
    const m = new Map(invisivel);
    ids.forEach((id) => m.set(id, inv));
    setInvisivel(m);
  };
  const vizinho = (lista: Registro[], id: number | null) => {
    const i = lista.findIndex((f) => f.id === id);
    const n = lista[i + 1] ?? lista[i - 1];
    return n ? Number(n.id) : null;
  };
  const paraDesligados = (id = selA) => { if (id === null) return; setSelA(vizinho(ativos, id)); setSelD(id); mover([id], true); };
  const paraAtivos = (id = selD) => { if (id === null) return; setSelD(vizinho(desligados, id)); setSelA(id); mover([id], false); };

  const concluir = () => executar(async () => {
    let n = 0;
    for (const f of funcs) {
      const inv = invisivel.get(Number(f.id))!;
      if (inv === (f.invisivel === 1)) continue;
      await dbSalvar("funcionarios", { id: f.id, invisivel: inv ? 1 : 0, data_alteracao_portaria: agoraIso() });
      await registrarLog(inv ? 92 : 91, `ID ${f.id}`);
      n++;
    }
    await carregar();
    await informar(n ? `${n} funcionário(s) alterado(s).` : "Nenhuma alteração para gravar.");
  });

  async function imprimir() {
    const r = await perguntarCancelar("Imprimir em paisagem (inclui Admissão e Demissão)?\nSim = Paisagem, Não = Retrato.");
    if (r === "cancelar") return;
    const paisagem = r === "sim";
    imprimirTabela("Funcionários Desligados/Bloqueados", paisagem ? ["Nome", "Nº Folha", "Admissão", "Demissão"] : ["Nome", "Nº Folha"],
      desligados.map((f) => (paisagem ? [txt(f.nome), txt(f.n_folha), isoParaData(f.admissao), isoParaData(f.demissao)] : [txt(f.nome), txt(f.n_folha)])), paisagem);
  }

  const seta = (titulo: string, Icone: typeof ArrowRight, f: () => void) => (
    <BotaoIcone titulo={titulo} aoClicar={f}><Icone size={18} color="#2e9b2e" strokeWidth={3} /></BotaoIcone>
  );
  return (
    <>
      <CabecalhoTela icone={ICONE} titulo="Visualizar Funcionários" />
      <div style={{ flex: 1, display: "flex", gap: 8, padding: "0 12px", minHeight: 0 }}>
        <Coluna titulo="Ativos" itens={ativos} sel={selA} aoSelecionar={setSelA} aoAbrir={paraDesligados} />
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", gap: 6 }}>
          {seta("Passar para Desligados", ArrowRight, () => paraDesligados())}
          {seta("Passar todos para Desligados", ChevronsRight, () => mover(ativos.map((f) => Number(f.id)), true))}
          <div style={{ height: 14 }} />
          {seta("Passar para Ativos", ArrowLeft, () => paraAtivos())}
          {seta("Passar todos para Ativos", ChevronsLeft, () => mover(desligados.map((f) => Number(f.id)), false))}
        </div>
        <Coluna titulo="Desligados/Bloqueados" itens={desligados} sel={selD} aoSelecionar={setSelD} aoAbrir={paraAtivos} />
      </div>
      <div className="rodape-botoes">
        <Botao padrao desabilitado={ocupado} aoClicar={() => void concluir()}>Concluir</Botao>
        <Botao aoClicar={() => janela.fechar()}>Fechar</Botao>
        <span style={{ flex: 1 }} />
        <Botao aoClicar={() => void imprimir()}>Imprimir</Botao>
      </div>
    </>
  );
}

export const telas: DefTela[] = [
  { id: "mnu2VISU_FUN", titulo: "Visualizar Funcionários", largura: 760, altura: 385, icone: ICONE, redimensionavel: true, componente: Visualizar },
];
