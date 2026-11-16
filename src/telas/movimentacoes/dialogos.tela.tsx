// Diálogos compartilhados: motivo de alteração de ponto (Portaria 1510, spec 06 §1.7) e pesquisa de funcionário (§0.9).
import { FileClock, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Botao, CampoTexto, Linha } from "../../componentes/Campos";
import { normalizar } from "../../componentes/formato";
import { Grid } from "../../componentes/Grid";
import { avisar } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import type { DefTela } from "../registro";
import { type Funcionario, opcoes } from "./dados";
import "./movimentacoes.css";

function Motivo() {
  const j = useJanela();
  const p = j.params as { titulo: string; registro: string; tipo: string; motivo?: string };
  const [motivo, setMotivo] = useState(p.motivo ?? "");
  const area = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => { area.current?.focus(); area.current?.select(); }, []);
  async function ok() {
    if (!motivo.trim()) return void (await avisar("Informe o motivo."));
    j.fechar(motivo.trim());
  }
  return (
    <div className="mov-dialogo" onKeyDown={(e) => { if (e.key === "Enter" && e.ctrlKey) void ok(); }}>
      <div className="titulo-dlg">{p.titulo}</div>
      <Linha rotulo="Registro">{p.registro}</Linha>
      <Linha rotulo="Tipo">{p.tipo}</Linha>
      <div style={{ display: "flex", gap: 6, flex: 1, marginTop: 4 }}>
        <span className="rotulo">Motivo</span>
        <textarea ref={area} className="campo" style={{ flex: 1 }} maxLength={255} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      </div>
      <div className="rodape-botoes direita" style={{ padding: "8px 0 0" }}>
        <Botao padrao aoClicar={() => void ok()}>OK</Botao>
        <Botao aoClicar={() => j.fechar()}>Cancelar</Botao>
      </div>
    </div>
  );
}

function Pesquisar() {
  const j = useJanela();
  const funcionarios = (j.params.funcionarios as Funcionario[]) ?? [];
  const [texto, setTexto] = useState("");
  const [sel, setSel] = useState(0);
  const [deps, setDeps] = useState(new Map<number, string>());
  useEffect(() => { void opcoes("departamentos").then((o) => setDeps(new Map(o))).catch(() => {}); }, []);
  const lista = useMemo(() => {
    const t = normalizar(texto);
    return funcionarios.filter((f) => !t || normalizar(f.nome).includes(t) || normalizar(f.n_folha).startsWith(t));
  }, [texto, funcionarios]);
  useEffect(() => setSel(0), [texto]);
  const escolher = (i: number) => lista[i] && j.fechar(lista[i].id);
  return (
    <div className="mov-dialogo" onKeyDown={(e) => {
      if (e.key === "Enter") { e.preventDefault(); escolher(sel); }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, Math.min(lista.length - 1, s + (e.key === "ArrowDown" ? 1 : -1)))); }
    }}>
      <Linha rotulo="Pesquisar"><CampoTexto autoFocus valor={texto} aoMudar={setTexto} largura={300} /></Linha>
      <Grid linhas={lista} selecionada={sel} aoSelecionar={setSel} aoAbrir={escolher} estilo={{ flex: 1, marginTop: 4 }} colunas={[
        { titulo: "Nº Folha", largura: 80, valor: (f) => String(f.n_folha ?? "") },
        { titulo: "Nome", valor: (f) => f.nome },
        { titulo: "Departamento", largura: 160, valor: (f) => deps.get(Number(f.departamento_id)) ?? "" },
      ]} />
      <div className="rodape-botoes direita" style={{ padding: "8px 0 0" }}>
        <Botao padrao aoClicar={() => escolher(sel)}>OK</Botao>
        <Botao aoClicar={() => j.fechar()}>Cancelar</Botao>
      </div>
    </div>
  );
}

export const telas: DefTela[] = [
  { id: "mov:motivo", titulo: "Justificativa de alteração de ponto", icone: <FileClock size={16} />, largura: 460, altura: 230, componente: Motivo },
  { id: "mov:pesquisar", titulo: "Pesquisar funcionário", icone: <Search size={16} />, largura: 520, altura: 380, componente: Pesquisar },
];
