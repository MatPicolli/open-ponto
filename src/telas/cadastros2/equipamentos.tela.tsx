// Equipamentos — Cadastro (spec 05 §6.5). A comunicação em si é do módulo rep.
import { useEffect, useState } from "react";
import { dbListar, dbLote, type Registro } from "../../api";
import { Caixa, CampoNumero, CampoTexto, Linha, Selecao } from "../../componentes/Campos";
import { normalizar } from "../../componentes/formato";
import { avisar, mostrarErro } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { registrarLog } from "../../sessao";
import type { DefTela } from "../registro";
import { apagarOnde, AvisoPortaria, bit, BotaoMais, Checklist, coluna, FormCadastro, Link, ListaCadastro, nulo, opcoes, opExcluir, Painel, podeExcluir, porNome, regravarLigacao, salvarComLog, Secao, txt } from "./comum";
import { IconeEquipamento } from "./icones";

const ICONE = <IconeEquipamento />;
const REP = 32; // código do modelo REP em uso (spec 05 §6.5)
const MODELOS: [number, string][] = [[REP, "Henry - Prisma SF (REP)"], [15, "Modelo antigo (código 15)"]];
const COMUNICACAO: [number, string][] = [[0, "TCP/IP"], [1, "Serial"]];
const enderecoValido = (s: string) => /^(\d{1,3})(\.\d{1,3}){3}$/.test(s) ? s.split(".").every((x) => Number(x) <= 255) : /^[a-zA-Z0-9]([a-zA-Z0-9.-]*[a-zA-Z0-9])?$/.test(s);

function Lista() {
  async function excluir(r: Registro) {
    if (!(await podeExcluir(r.id, [["fonte_dados", "equipamento_id", "registros do relógio"]]))) return false;
    const filhas = await Promise.all([
      apagarOnde("equips_empresas", "equipamento_id", r.id, ["empresa_id", "equipamento_id"]),
      apagarOnde("niveis_itens", "equipamento_id", r.id, ["nivel_id", "equipamento_id"]),
      apagarOnde("equipamentos_horarios", "equipamento_id", r.id, ["equipamento_id", "horario_num"]),
      apagarOnde("agenda_comunicacao_equips", "equipamento_id", r.id, ["agenda_id", "equipamento_id"]),
      apagarOnde("ultimo_envio_rep", "equipamento_id", r.id, ["funcionario_pis", "equipamento_id"]),
    ]);
    await dbLote([...filhas.flat(), opExcluir("equipamentos", { id: r.id })]);
    await registrarLog(50, `ID ${r.id}`);
    return true;
  }
  return (
    <ListaCadastro icone={ICONE} titulo="Equipamentos" form="mnu3RELOGIOS:form" excluir={excluir}
      carregar={async () => (await dbListar("equipamentos")).sort((a, b) => txt(a.codigo).localeCompare(txt(b.codigo), undefined, { numeric: true }))}
      colunas={[coluna("Código", "codigo", 75), coluna("Descrição", "descricao")]} />
  );
}

function Formulario() {
  const o = useJanela().params.registro as Registro | undefined;
  const [v, setV] = useState({ codigo: txt(o?.codigo), descricao: txt(o?.descricao), serial_rep: txt(o?.serial_rep), ip: txt(o?.ip), porta_com: txt(o?.porta_com),
    caminho_ip_dinamico: txt(o?.caminho_ip_dinamico) });
  const [tipo, setTipo] = useState<number | "">((o?.tipo as number) ?? REP);
  const [tipoCom, setTipoCom] = useState<number | "">((o?.tipo_com as number) ?? 0);
  const [empresa, setEmpresa] = useState<number | "">((o?.empresa_id as number) ?? "");
  const [cc, setCc] = useState<number | "">((o?.centro_custo_id as number) ?? "");
  const [somenteCc, setSomenteCc] = useState(bit(o?.enviar_somente_cc));
  const [relacionadas, setRelacionadas] = useState<number[]>([]);
  const [empresas, setEmpresas] = useState<Registro[]>([]);
  const [centros, setCentros] = useState<Registro[]>([]);
  const [outros, setOutros] = useState<Registro[]>([]);
  const [painel, setPainel] = useState<null | "ip" | "empresas">(null);

  const [modelosArquivo, setModelosArquivo] = useState<[number, string][]>([]);
  useEffect(() => {
    (async () => {
      const [es, cs, eqs, ms] = await Promise.all([dbListar("empresas"), dbListar("centro_custos"), dbListar("equipamentos"), dbListar("equipamentos_modelos")]);
      // Modelos de arquivo de coleta (Configurações Especiais): id >= 100 vira o tipo do equipamento (spec 05 §6.5).
      setModelosArquivo(ms.map((m) => [Number(m.id), `${m.marca ?? ""} - ${m.modelo ?? ""}`] as [number, string]));
      setEmpresas(porNome(es, "nome"));
      setCentros(porNome(cs, "descricao"));
      setOutros(eqs.filter((e) => e.id !== o?.id));
      if (!o && es.length === 1) setEmpresa(Number(es[0].id));
      if (o) setRelacionadas((await dbListar("equips_empresas", { equipamento_id: o.id })).map((r) => Number(r.empresa_id)));
    })().catch(mostrarErro);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (c: keyof typeof v) => (x: string) => setV({ ...v, [c]: x });
  const serial = tipoCom === 1;
  const conhecidos = [...MODELOS, ...modelosArquivo];
  const modelos = tipo !== "" && !conhecidos.some(([m]) => m === tipo) ? [...conhecidos, [tipo, `Modelo código ${tipo}`] as [number, string]] : conhecidos;

  async function concluir() {
    const erro = (() => {
      if (!v.codigo.trim()) return 'O campo "Código" é obrigatório.';
      if (outros.some((e) => normalizar(e.codigo) === normalizar(v.codigo))) return "Já existe um registro com este Código.";
      if (!v.descricao.trim()) return 'O campo "Descrição" é obrigatório.';
      if (tipo === "") return 'O campo "Marca / Modelo" é obrigatório.';
      if (tipo === REP && !v.serial_rep.trim()) return 'O campo "Nº Serial" é obrigatório para REP.';
      if (tipo === REP && empresa === "") return 'O campo "Empresa" é obrigatório para REP.';
      if (!serial && v.ip.trim() && !enderecoValido(v.ip.trim())) return "Endereço IP inválido.";
      if (serial && !v.porta_com) return 'O campo "Porta" é obrigatório para comunicação serial.';
      return null;
    })();
    if (erro) return void (await avisar(erro));
    const r: Registro = {
      codigo: v.codigo.trim(), descricao: v.descricao.trim(), serial_rep: nulo(v.serial_rep), tipo, tipo_com: tipoCom === "" ? null : tipoCom,
      ip: serial ? (o?.ip ?? null) : nulo(v.ip), porta_com: serial ? Number(v.porta_com) : (o?.porta_com ?? null), caminho_ip_dinamico: nulo(v.caminho_ip_dinamico),
      empresa_id: empresa === "" ? null : empresa,
    };
    if (centros.length) Object.assign(r, { centro_custo_id: cc === "" ? null : cc, enviar_somente_cc: cc !== "" && somenteCc ? 1 : 0 });
    return salvarComLog("equipamentos", r, o, [48, 49],
      async (id) => (empresas.length > 1 ? regravarLigacao("equips_empresas", "equipamento_id", id, "empresa_id", relacionadas) : []));
  }

  const L = 110;
  return (
    <>
      <FormCadastro icone={ICONE} titulo="Equipamentos" concluir={concluir}>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <div>
            <Secao>Dados de Identificação</Secao>
            <Linha rotulo="Código" largura={L}><CampoTexto largura={100} tamanho={10} valor={v.codigo} aoMudar={set("codigo")} autoFocus /></Linha>
            <Linha rotulo="Descrição" largura={L}><CampoTexto largura={315} tamanho={50} valor={v.descricao} aoMudar={set("descricao")} /></Linha>
            <Linha rotulo="Nº Serial" portaria largura={L}><CampoTexto largura={165} tamanho={50} valor={v.serial_rep} aoMudar={set("serial_rep")} /></Linha>
          </div>
          <div style={{ paddingTop: 30 }}><AvisoPortaria largura={200} /></div>
        </div>
        <Secao estilo={{ marginTop: 8 }}>Dados Genéricos</Secao>
        <Linha rotulo="Marca / Modelo" largura={L}><Selecao largura={315} valor={tipo} vazio="" opcoes={modelos} aoMudar={setTipo} /></Linha>
        <Linha rotulo="Versão" largura={L}><Selecao largura={110} valor={txt(o?.versao_epron)} opcoes={o?.versao_epron != null ? [[txt(o.versao_epron), txt(o.versao_epron)]] : []} vazio="" desabilitado aoMudar={() => undefined} /></Linha>
        <Linha rotulo="Comunicação" largura={L}><Selecao largura={110} valor={tipoCom} opcoes={COMUNICACAO} aoMudar={setTipoCom} /></Linha>
        <Linha rotulo="Porta" largura={L}><CampoNumero largura={75} tamanho={3} valor={v.porta_com} desabilitado={!serial} aoMudar={set("porta_com")} /></Linha>
        <Linha rotulo="Endereço IP" largura={L}>
          <CampoTexto largura={130} tamanho={30} valor={v.ip} desabilitado={serial} aoMudar={set("ip")} />
          <BotaoMais desabilitado={serial} aoClicar={() => setPainel("ip")} />
        </Linha>
        <Linha rotulo="Empresa" portaria largura={L}>
          <Selecao largura={200} valor={empresa} vazio="" opcoes={opcoes(empresas, (e) => txt(e.nome))} aoMudar={setEmpresa} />
          {empresas.length > 1 && <Link aoClicar={() => setPainel("empresas")}>Empresas relacionadas</Link>}
        </Linha>
        {centros.length > 0 && (
          <Linha rotulo="Centro de custo" largura={L}>
            <Selecao largura={200} valor={cc} vazio="" opcoes={opcoes(centros)} aoMudar={setCc} />
            <Caixa marcado={somenteCc} desabilitado={cc === ""} aoMudar={setSomenteCc}>Enviar somente funcionários deste centro de custo</Caixa>
          </Linha>
        )}
      </FormCadastro>
      {painel === "ip" && (
        <Painel titulo="IP dinâmico" largura={380} altura={110} aoFechar={() => setPainel(null)}>
          <Linha rotulo="Endereço de consulta" largura={140}><CampoTexto largura={210} tamanho={100} valor={v.caminho_ip_dinamico} aoMudar={set("caminho_ip_dinamico")} /></Linha>
        </Painel>
      )}
      {painel === "empresas" && (
        <Painel titulo="Empresas relacionadas" largura={300} altura={230} aoFechar={() => setPainel(null)}>
          <Checklist itens={opcoes(empresas, (e) => txt(e.nome))} marcados={relacionadas} aoMudar={setRelacionadas} largura={240} altura={150} />
        </Painel>
      )}
    </>
  );
}

export const telas: DefTela[] = [
  { id: "mnu3RELOGIOS", titulo: "Equipamentos", largura: 728, altura: 480, icone: ICONE, redimensionavel: true, componente: Lista },
  { id: "mnu3RELOGIOS:form", titulo: "Equipamentos", largura: 725, altura: 500, icone: ICONE, componente: Formulario },
];
