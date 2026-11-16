// Acionamentos de Sirene (spec 05 §5.15).
import { useState } from "react";
import { dbExcluir, dbListar, type Registro } from "../../api";
import { CampoHora, CampoNumero, Linha } from "../../componentes/Campos";
import { horaValida } from "../../componentes/formato";
import { avisar } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { registrarLog } from "../../sessao";
import type { DefTela } from "../registro";
import { Checklist, coluna, FormCadastro, ListaCadastro, podeExcluir, salvarComLog, Secao, txt } from "./comum";
import { IconeSirene } from "./icones";
import { DIAS_SIRENE, diasSirene } from "./regras";

const ICONE = <IconeSirene />;

function Lista() {
  async function excluir(r: Registro) {
    if (!(await podeExcluir(r.id, []))) return false;
    await dbExcluir("acionamentos", { id: r.id });
    await registrarLog(44, `ID ${r.id}`);
    return true;
  }
  return (
    <ListaCadastro icone={ICONE} titulo="Acionamentos de Sirene" form="mnu2SIRENE:form" excluir={excluir}
      carregar={() => dbListar("acionamentos", undefined, "batida")}
      colunas={[coluna("Horário", "batida", 75), coluna("Dias", "id", undefined, (_, r) => diasSirene(r))]} />
  );
}

function Formulario() {
  const o = useJanela().params.registro as Registro | undefined;
  const [hora, setHora] = useState(txt(o?.batida));
  const [duracao, setDuracao] = useState(txt(o?.duracao));
  const [dias, setDias] = useState<number[]>(() => DIAS_SIRENE.flatMap(([c], i) => (o?.[c] === 1 ? [i] : [])));

  async function concluir() {
    if (!hora) return void (await avisar('O campo "Horário" é obrigatório.'));
    if (!horaValida(hora)) return void (await avisar("Hora inválida."));
    const d = Number(duracao);
    if (!duracao || d < 1 || d > 99) return void (await avisar("Duração: informe de 1 a 99 segundos."));
    if (!dias.length) return void (await avisar("Marque pelo menos um dia."));
    const r: Registro = { batida: hora, duracao: d };
    DIAS_SIRENE.forEach(([c], i) => (r[c] = dias.includes(i) ? 1 : 0));
    return salvarComLog("acionamentos", r, o, [42, 43]);
  }

  return (
    <FormCadastro icone={ICONE} titulo="Acionamentos de Sirene" concluir={concluir}>
      <div style={{ display: "flex", gap: 40 }}>
        <div style={{ width: 280 }}>
          <Secao>Dados de Identificação</Secao>
          <Linha rotulo="Horário" largura={80}><CampoHora valor={hora} aoMudar={setHora} autoFocus /></Linha>
          <Linha rotulo="Duração" largura={80}><CampoNumero largura={50} tamanho={2} valor={duracao} aoMudar={setDuracao} /><span>segundos</span></Linha>
        </div>
        <div>
          <div style={{ margin: "4px 0 2px" }}>Dias</div>
          <Checklist itens={DIAS_SIRENE.map(([, , nome], i) => [i, nome])} marcados={dias} aoMudar={setDias} />
        </div>
      </div>
    </FormCadastro>
  );
}

export const telas: DefTela[] = [
  { id: "mnu2SIRENE", titulo: "Acionamentos de Sirene", largura: 728, altura: 480, icone: ICONE, redimensionavel: true, componente: Lista },
  { id: "mnu2SIRENE:form", titulo: "Acionamentos de Sirene", largura: 725, altura: 305, icone: ICONE, componente: Formulario },
];
