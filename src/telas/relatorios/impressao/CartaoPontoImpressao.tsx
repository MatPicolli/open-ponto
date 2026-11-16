// Relatórios impressos do cálculo (spec 08 §3): Cartão Ponto, Espelho de Ponto (Portaria 1510) e
// Extrato de Totais. Reutilizável por outras telas:
//   <CartaoPontoImpressao tipo="cartao" funcionarioIds={[1]} inicio="2026-10-01" fim="2026-10-31" aoFechar={...} />
// ou  const modelo = await gerarImpressao("cartao", ids, inicio, fim);  abrir("rel-visualizar", { modelo })
import { useEffect, useState } from "react";
import { dbListar, type Registro, type ResultadoCalculo } from "../../../api";
import { mostrarErro } from "../../../shell/dialogos";
import { calcularVarios, carregarCadastros, COLUNAS_BATIDA, descricao, diasDoHorario, indiceColuna, type Cadastros, type Func, type LinhaHorario } from "./dados";
import { montarListagem, type ColunaRel, type GrupoRel } from "./Listagem";
import {
  alturaLinhaDia, alturaTexto, dataBr, diaSemana, diasEntre, fmtDecimal, fmtDocumento, fmtHHMM, larguraColunasCartao,
  LETRA_TRATAMENTO, linhasEspelho, minutos, SIGLA_DIA, type Marcacao,
} from "./regras";
import { Caixa, Cel, larguraUtil, LinhaH, MSG_VAZIO, Visualizador, type Bloco, type Modelo } from "./Relatorio";

export type TipoImpressao = "cartao" | "espelho" | "extrato";

export type OpcoesCartao = {
  /** Nomes das colunas do cálculo, na ordem de impressão. */
  colunas: string[];
  miniatura: boolean;
  termosMtb: boolean;
  paisagem: boolean;
  totaisRodape: boolean;
  decimais: boolean;
  /** Texto de Manutenção > Rodapé do Cartão Ponto. */
  rodape: string;
  /** Extrato de totais: um grupo por departamento. */
  agruparDepartamento: boolean;
};

export const COLUNAS_PADRAO = ["Ent. 1", "Saí. 1", "Ent. 2", "Saí. 2", "Ent. 3", "Saí. 3", "Normais", "Faltas", "Extras"];

/** Colunas oferecidas para seleção (as visíveis da tela Cálculos). */
export const COLUNAS_DISPONIVEIS = [
  ...COLUNAS_BATIDA, "Normais", "Faltas", "Extras", "DSR", "DSR.Deb", "Not.", "ExNot", "Ajuste", "Abono2", "Abono3", "Abono4",
  "Adian.", "Atras.", "Carga", "JustPa.", "T+/-", "Refeição", "Not.Tot.",
];

/** Opções gravadas (ultimo_acesso, selecao_impressao lista padrão, configs.TotaisRodape). */
export async function opcoesSalvas(): Promise<OpcoesCartao> {
  const [ua, sel, cfg] = await Promise.all([
    dbListar("ultimo_acesso", undefined, "id"),
    dbListar("selecao_impressao", { tipo: 0 }, "id"),
    dbListar("configs", { nome: "TotaisRodape" }),
  ]);
  const u: Registro = ua[0] ?? {};
  const lista = sel.filter((s) => !s.lista).map((s) => String(s.coluna));
  return {
    colunas: lista.length ? lista : COLUNAS_PADRAO,
    miniatura: !!u.miniatura,
    termosMtb: !!u.incluir_mtb,
    paisagem: !!u.relatorio_paisagem,
    totaisRodape: cfg[0]?.valor === "1",
    decimais: !!u.calculos_decimais,
    rodape: String(u.cartao_rodape ?? ""),
    agruparDepartamento: false,
  };
}

export const termosMtb = (de: string, ate: string) =>
  `Declaro que as horas registradas neste cartão conferem com a minha frequência no período de ${dataBr(de)} a ${dataBr(ate)}. ` +
  "Conforme a Portaria MTb nº 3.626, de 13/11/1991, art. 13, este cartão ponto substitui o quadro de horário de trabalho, " +
  "inclusive a ficha de horário de trabalho externo.";

const ehBatida = (nome: string) => COLUNAS_BATIDA.includes(nome);
const periodo = (de: string, ate: string) => `De ${dataBr(de)} até ${dataBr(ate)}`;

/** Célula formatada: horas em decimal quando pedido (colunas de batida ficam como estão). */
function celula(v: string | null | undefined, coluna: string, decimais: boolean): string {
  const s = v ?? "";
  if (!decimais || ehBatida(coluna)) return s;
  const m = minutos(s);
  return m === null ? s : fmtDecimal(m);
}

// ---------- Bloco do funcionário (identificação + miniatura) ----------

const ROTULOS_MINI = ["ENT1", "SAI1", "ENT2", "SAI2", "ENT3", "SAI3"];

/** Células ENT1..SAI3 da miniatura para um dia do horário (§3.1.2). */
function celulasMiniatura(h: LinhaHorario | undefined): string[] {
  if (!h) return [];
  if (h.folga) return ["Folga"];
  if (h.extra) return ["Extra"];
  return ["entrada1", "saida1", "entrada2", "saida2", "entrada3", "saida3"].map((c) => String(h[c] ?? ""));
}

export function Miniatura({ cad, horario, x }: { cad: Cadastros; horario: unknown; x: number }) {
  const dias = diasDoHorario(cad, horario);
  return (
    <>
      <Cel x={x} w={66} y={2} h={4} classe="rel-negrito">Horário de Trabalho</Cel>
      <LinhaH x1={x} x2={x + 66} y={6} />
      {ROTULOS_MINI.map((r, i) => <Cel key={r} x={x + 8 + 10 * i} w={10} y={7} h={4} estilo={{ fontSize: "7pt" }}>{r}</Cel>)}
      <LinhaH x1={x} x2={x + 66} y={11} />
      {[1, 2, 3, 4, 5, 6, 7].map((d, k) => (
        <span key={d}>
          <Cel x={x} w={8} y={12 + 6 * k} h={4}>{SIGLA_DIA[d]}</Cel>
          {celulasMiniatura(dias[d]).map((v, i) => <Cel key={i} x={x + 8 + 10 * i} w={10} y={12 + 6 * k} h={4}>{v}</Cel>)}
        </span>
      ))}
    </>
  );
}

/** Identificação do funcionário (58 mm) com a miniatura do horário à direita (opcional). */
export function IdentificacaoFuncionario(p: { cad: Cadastros; func: Func; largura: number; miniatura: boolean; semObs?: boolean }) {
  const { cad, func: f } = p;
  const emp = cad.empresas.find((e) => e.id === f.empresa_id);
  const R = (t: string, y: number, x = 4, w = 28) => <Cel x={x} w={w} y={y} h={4} classe="rel-negrito">{t}</Cel>;
  const V = (t: unknown, y: number, x = 32, w = 88, negrito = false) => <Cel x={x} w={w} y={y} h={4} classe={negrito ? "rel-negrito" : undefined}>{String(t ?? "")}</Cel>;
  return (
    <>
      {R("EMPRESA", 2)}{V(emp?.nome, 2, 32, 88, true)}
      {R(emp?.usa_cpf ? "CPF" : "CNPJ", 8)}{V(fmtDocumento(emp?.cnpj, !!emp?.usa_cpf), 8, 32, 32)}
      {R("INSCRIÇÃO", 8, 66, 30)}{V(emp?.inscricao, 8, 96, 24)}
      {R("Nº PIS", 14)}{V(f.n_pis, 14, 32, 32)}
      {R("NOME", 20)}{V(f.nome, 20, 32, 88, true)}
      {R("Nº FOLHA", 26)}{V(f.n_folha, 26, 32, 32)}
      {R("Nº IDENTIFICADOR", 26, 66, 30)}{V(f.n_identificador, 26, 96, 24)}
      {R("C.T.P.S.", 32)}{V(f.carteira, 32, 32, 32)}
      {R("ADMISSÃO", 32, 66, 30)}{V(dataBr(f.admissao), 32, 96, 24)}
      {R("FUNÇÃO", 38)}{V(descricao(cad.funcoes, f.funcao_id), 38)}
      {R("DEPARTAMENTO", 44)}{V(descricao(cad.departamentos, f.departamento_id), 44)}
      {!p.semObs && <>{R("OBSERVAÇÃO", 51)}{V(f.obs, 51, 32, 156)}</>}
      {[6, 12, 18, 24, 30, 36, 42, 48].map((y) => <LinhaH key={y} x1={4} x2={120} y={y} />)}
      {p.miniatura && <Miniatura cad={cad} horario={f.horario_num} x={p.largura - 68} />}
    </>
  );
}

// ---------- Cartão Ponto (§3.1) ----------

function blocosCartao(cad: Cadastros, r: ResultadoCalculo, de: string, ate: string, op: OpcoesCartao, util: number): Bloco[] {
  const f = cad.funcionarios.find((x) => x.id === r.funcionario_id);
  if (!f) return [];
  const larg = larguraUtil(op.paisagem ? "paisagem" : "retrato");
  const lay = larguraColunasCartao(op.colunas.length, op.paisagem)!;
  const xs: number[] = [];
  lay.larguras.reduce((x, w) => (xs.push(x), x + w), 40);
  const fim = 40 + lay.larguras.reduce((a, b) => a + b, 0);
  const idx = op.colunas.map((c) => indiceColuna(r, c));
  const iData = indiceColuna(r, "Data");
  const dias = r.dias.filter((d) => d.no_periodo);
  const emp = cad.empresas.find((e) => e.id === f.empresa_id);

  const barra = (y: number) => (
    <span style={{ position: "absolute", left: 0, right: 0, top: `${y}mm`, height: "6mm", background: "var(--rel-barra-cartao)", color: "#fff", fontSize: "8.25pt" }}>
      <Cel x={4} w={36}>&nbsp;DATA</Cel>
      {op.colunas.map((c, i) => <Cel key={i} x={xs[i]} w={lay.larguras[i]}>{c}</Cel>)}
    </span>
  );

  // Rodapé do grupo: observação, rodapé do cartão, termos e assinaturas (§3.1.6).
  const termos = op.termosMtb ? termosMtb(de, ate) : "";
  const hRod = op.rodape ? alturaTexto(op.rodape, 182, 8) : 0;
  const hTer = termos ? alturaTexto(termos, 182, 9) : 0;
  const yAss = op.rodape || termos ? 11.5 + hRod + (termos ? 2 + hTer : 0) + 8 : 24;
  const altRodape = yAss + 12;

  const hLinha = alturaLinhaDia(dias.length, 64 + altRodape, util);
  const fonteDados = { fontFamily: "'Courier New', monospace", fontSize: `${lay.fonte}pt` };

  const linhaTotais = (): Bloco => ({
    altura: hLinha,
    render: () => (
      <Caixa altura={hLinha} classe="rel-faixa">
        <Cel x={4} w={36} classe="rel-negrito">TOTAIS</Cel>
        {idx.map((j, i) => <Cel key={i} x={xs[i] + 1} w={lay.larguras[i] - 1} classe="rel-negrito" estilo={fonteDados}>
          {j >= 0 && !ehBatida(op.colunas[i]) ? celula(r.totais[j], op.colunas[i], op.decimais) : ""}</Cel>)}
      </Caixa>
    ),
  });

  const cont: Bloco[] = [
    { altura: 6, render: () => <Caixa altura={6} classe="rel-faixa"><Cel x={4} w={180} classe="rel-negrito">NOME&nbsp;&nbsp;{f.nome}&nbsp;&nbsp;&nbsp;Nº FOLHA {f.n_folha ?? ""} (continuação)</Cel></Caixa> },
    { altura: 6, render: () => <Caixa altura={6}>{barra(0)}</Caixa> },
  ];

  const blocos: Bloco[] = [{
    altura: 64, quebra: true, manter: true,
    render: () => (
      <Caixa altura={64} classe="rel-faixa">
        <IdentificacaoFuncionario cad={cad} func={f} largura={larg} miniatura={op.miniatura} />
        {barra(58)}
      </Caixa>
    ),
  }];
  for (const d of dias) {
    blocos.push({
      altura: hLinha, continuacao: cont,
      render: () => (
        <Caixa altura={hLinha}>
          <span className="rel-hline" style={{ left: "4mm", width: `${fim - 4}mm`, bottom: 0, borderColor: "var(--rel-linha)" }} />
          <Cel x={4} w={36} estilo={{ fontFamily: "Verdana, sans-serif", fontSize: "8.25pt" }}>{iData >= 0 ? d.valores[iData] : dataBr(d.data)}</Cel>
          {idx.map((j, i) => <Cel key={i} x={xs[i] + 1} w={lay.larguras[i] - 1} estilo={fonteDados}>{j >= 0 ? celula(d.valores[j], op.colunas[i], op.decimais) : ""}</Cel>)}
        </Caixa>
      ),
    });
  }
  // shortcut: "Totais no rodapé" mantém os totais colados às assinaturas (mesmo bloco) em vez de ancorá-los no fim da página.
  const tot = linhaTotais();
  if (op.totaisRodape) blocos.push({ ...tot, manter: true, continuacao: cont });
  else blocos.push({ ...tot, continuacao: cont });
  blocos.push({
    altura: altRodape, continuacao: cont,
    render: () => (
      <Caixa altura={altRodape}>
        <span className="rel-faixa" style={{ position: "absolute", left: 0, right: 0, top: 0, height: "4mm" }} />
        {op.rodape && <Cel x={4} w={182} y={11.5} h={hRod} classe="quebra">{op.rodape}</Cel>}
        {termos && <Cel x={4} w={182} y={11.5 + hRod + 2} h={hTer} classe="quebra rel-mono" estilo={{ fontSize: "9pt" }}>{termos}</Cel>}
        <span style={{ position: "absolute", left: "4mm", width: "88mm", top: `${yAss}mm`, height: "4mm", borderBottom: "0.5pt solid #000" }} />
        <span style={{ position: "absolute", left: "98mm", width: "88mm", top: `${yAss}mm`, height: "4mm", borderBottom: "0.5pt solid #000" }} />
        <Cel x={4} w={82} y={yAss + 4.5} h={4} alinhar="centro">{f.nome}</Cel>
        <Cel x={104} w={82} y={yAss + 4.5} h={4} alinhar="centro">{String(emp?.cartao_responsavel ?? "")}</Cel>
        <Cel x={104} w={82} y={yAss + 8.5} h={4} alinhar="centro">{String(emp?.cartao_cargo ?? "")}</Cel>
      </Caixa>
    ),
  });
  return blocos;
}

/** Monta o Cartão Ponto de vários funcionários (um por página nova). */
export function montarCartaoPonto(cad: Cadastros, resultados: ResultadoCalculo[], de: string, ate: string, op: OpcoesCartao): Modelo {
  if (!larguraColunasCartao(op.colunas.length, op.paisagem)) throw new Error("Muitos campos selecionados para a largura da página. Use o modo paisagem ou remova campos.");
  if (!op.colunas.length) throw new Error("Selecione ao menos um campo para impressão.");
  const util = op.paisagem ? 170 : 257;
  return {
    titulo: "CARTÃO PONTO", subtitulo: periodo(de, ate), orientacao: op.paisagem ? "paisagem" : "retrato",
    blocos: resultados.flatMap((r) => blocosCartao(cad, r, de, ate, op, util)),
  };
}

// ---------- Extrato de Totais (§3.3) ----------

export function montarExtratoTotais(cad: Cadastros, resultados: ResultadoCalculo[], de: string, ate: string, op: OpcoesCartao): Modelo {
  const nomes = op.colunas.filter((c) => !ehBatida(c));
  if (!nomes.length) throw new Error("Selecione ao menos um campo para impressão.");
  const larg = larguraUtil(op.paisagem ? "paisagem" : "retrato");
  const w = Math.min(18, (op.paisagem ? 195 : 108) / nomes.length);
  const colunas: ColunaRel[] = [
    { titulo: "Nº FOLHA", x: 2, w: 18 }, { titulo: "NOME", x: 20, w: 62 },
    ...nomes.map((n, i): ColunaRel => ({ titulo: n.toUpperCase(), x: 82 + i * w, w, alinhar: "direita" })),
  ];
  const linhas = resultados.map((r) => {
    const f = cad.funcionarios.find((x) => x.id === r.funcionario_id);
    return { f, mins: nomes.map((n) => minutos(r.totais[indiceColuna(r, n)]) ?? 0), txt: nomes.map((n) => celula(r.totais[indiceColuna(r, n)] ?? "", n, op.decimais)) };
  }).filter((l) => l.f);
  const fmt = (m: number) => (op.decimais ? fmtDecimal(m) : fmtHHMM(m));
  const soma = (ls: typeof linhas) => ["", "", ...nomes.map((_, i) => fmt(ls.reduce((s, l) => s + l.mins[i], 0)))];
  const grupos = new Map<string, typeof linhas>();
  for (const l of linhas) {
    const k = op.agruparDepartamento ? descricao(cad.departamentos, l.f!.departamento_id) || "(Sem departamento)" : "";
    grupos.set(k, [...(grupos.get(k) ?? []), l]);
  }
  const lista: GrupoRel[] = [...grupos].sort(([a], [b]) => a.localeCompare(b)).map(([k, ls]) => ({
    titulo: op.agruparDepartamento ? k : undefined,
    linhas: ls.map((l) => [l.f!.n_folha ?? "", l.f!.nome, ...l.txt]),
    subtotal: op.agruparDepartamento ? soma(ls) : undefined,
  }));
  return {
    titulo: "EXTRATO DE TOTAIS", subtitulo: periodo(de, ate), orientacao: op.paisagem ? "paisagem" : "retrato",
    blocos: linhas.length ? montarListagem(colunas, lista, { total: soma(linhas), largura: larg }) : [],
  };
}

// ---------- Espelho de Ponto (§3.2) ----------

const X_JORNADA = [62, 69.7, 77.4, 85.1, 92.8, 100.5];
const CAMPOS_JORNADA = ["entrada1", "saida1", "entrada2", "saida2", "entrada3", "saida3"];

/** Linha do horário do dia para o espelho; undefined = sem horário/folga/extra. */
function horarioDoDia(cad: Cadastros, numero: unknown, dia: string): LinhaHorario | undefined {
  const h = diasDoHorario(cad, numero)[diaSemana(dia)];
  return h && !h.folga && !h.extra && h.entrada1 ? h : undefined;
}

function blocosEspelho(cad: Cadastros, f: Func, fonte: Registro[], batidas: Registro[], de: string, ate: string): Bloco[] {
  const emp = cad.empresas.find((e) => e.id === f.empresa_id);
  const endereco = [emp?.endereco, emp?.bairro, emp?.cep, emp?.cidade, emp?.estado].map((s) => String(s ?? "").trim()).filter(Boolean).join(" - ");
  const dia = (v: unknown) => String(v ?? "").slice(0, 10);
  const porDia = new Map<string, Registro[]>();
  for (const r of fonte) { const d = dia(r.data); if (d >= de && d <= ate) porDia.set(d, [...(porDia.get(d) ?? []), r]); }
  const jornadas = new Map(batidas.map((b) => [dia(b.data), b]));

  const ident = (
    <Caixa altura={20} classe="rel-faixa">
      {[0, 6, 12].map((y, i) => (
        <span key={i}>
          <Cel x={2} w={16} y={y + 1} h={5} estilo={{ fontSize: "7pt" }}>{["Empregador", "Endereço", "Nome"][i]}</Cel>
          <LinhaH x1={0} x2={190} y={y + 6} />
        </span>
      ))}
      <Cel x={18} w={78} y={1} h={5} classe="rel-negrito" estilo={{ fontSize: "9pt" }}>{emp?.nome ?? ""}</Cel>
      <Cel x={97} w={16} y={1} h={5}>{emp?.usa_cpf ? "CPF" : "CNPJ"}</Cel>
      <Cel x={113} w={32} y={1} h={5}>{fmtDocumento(emp?.cnpj, !!emp?.usa_cpf)}</Cel>
      <Cel x={146} w={14} y={1} h={5}>CEI</Cel>
      <Cel x={160} w={30} y={1} h={5}>{String(emp?.cnae ?? "")}</Cel>
      <Cel x={18} w={170} y={7} h={5}>{endereco}</Cel>
      <Cel x={18} w={78} y={13} h={5} classe="rel-negrito" estilo={{ fontSize: "9pt" }}>{f.nome}</Cel>
      <Cel x={97} w={17} y={13} h={5} estilo={{ fontSize: "7pt" }}>Nº PIS/PASEP</Cel>
      <Cel x={114} w={31} y={13} h={5}>{f.n_pis ?? ""}</Cel>
      <Cel x={146} w={14} y={13} h={5}>Admissão</Cel>
      <Cel x={160} w={30} y={13} h={5}>{dataBr(f.admissao)}</Cel>
    </Caixa>
  );
  const cab = (
    <Caixa altura={9}>
      <span className="rel-espelho-cab" style={{ position: "absolute", left: 0, right: 0, top: "1mm", height: "8mm", background: "var(--rel-barra)", color: "#fff", font: "bold 6pt Arial, sans-serif" }}>
        <Cel x={1} w={8} y={0} h={8}>DIA</Cel>
        <Cel x={9} w={52.5} y={0} h={8}>MARCAÇÕES REGISTRADAS NO PONTO ELETRÔNICO</Cel>
        <Cel x={62} w={47} y={0.5} h={3.5}>JORNADA REALIZADA</Cel>
        {X_JORNADA.map((x, i) => <Cel key={i} x={x} w={7.7} y={4} h={3.5}>{i % 2 ? "SAÍDA" : "ENTRADA"}</Cel>)}
        <Cel x={109.7} w={7} y={0} h={8}>CH</Cel>
        <Cel x={117} w={73} y={0.5} h={3.5}>TRATAMENTOS EFETUADOS SOBRE OS DADOS ORIGINAIS</Cel>
        <Cel x={117} w={7.5} y={4} h={3.5}>HORÁRIO</Cel>
        <Cel x={124.5} w={8} y={4} h={3.5}>OCOR.</Cel>
        <Cel x={132.5} w={57.5} y={4} h={3.5}>MOTIVO</Cel>
      </span>
    </Caixa>
  );
  const blocoCab: Bloco = { altura: 9, render: () => cab };
  const blocos: Bloco[] = [{ altura: 20, quebra: true, manter: true, render: () => ident }, { ...blocoCab, manter: true }];
  const combos = new Map<string, { n: number; horas: string[] }>();

  for (const d of diasEntre(de, ate)) {
    const regs = porDia.get(d) ?? [];
    const originais = regs.filter((r) => (r.tipo_registro === 0 || r.tipo_registro === 3) && String(r.nsr ?? "").trim())
      .sort((a, b) => String(a.hora).localeCompare(String(b.hora)) || Number(a.nsr) - Number(b.nsr)).map((r) => String(r.hora ?? ""));
    const trat: Marcacao[] = regs.filter((r) => [1, 2, 3].includes(Number(r.tipo_registro)))
      .sort((a, b) => String(a.hora).localeCompare(String(b.hora)) || Number(a.id) - Number(b.id))
      .map((r) => ({ hora: String(r.hora ?? ""), tipo: Number(r.tipo_registro), motivo: String(r.motivo ?? "") }));
    const jb = jornadas.get(d);
    const jornada = CAMPOS_JORNADA.map((c) => String(jb?.[c] ?? ""));
    const numero = jb?.horario_num ?? f.horario_num;
    const h = jb?.folga ? undefined : horarioDoDia(cad, numero, d);
    if (h) {
      const horas = ["entrada1", "saida1", "entrada2", "saida2", "entrada3", "saida3"].map((c) => String(h[c] ?? "")).filter(Boolean);
      combos.set(`${numero}|${horas.join(" ")}`, { n: Number(numero), horas });
    }
    const linhas = linhasEspelho(`${d.slice(8, 10)}/${d.slice(5, 7)}`, originais, trat, jornada, h ? String(numero).padStart(4, "0") : "0000");
    if (!linhas.length) continue;
    const alt = linhas.length * 4;
    blocos.push({
      altura: alt, continuacao: [blocoCab],
      render: () => (
        <Caixa altura={alt} classe="rel-espelho">
          {linhas.map((l, k) => (
            <span key={k}>
              <span className="rel-hline" style={{ left: 0, width: "190mm", top: `${(k + 1) * 4}mm`, borderColor: "var(--rel-linha)" }} />
              <Cel x={1} w={8} y={k * 4} h={4} estilo={{ fontSize: "7pt" }}>{l.dia}</Cel>
              <Cel x={9} w={52.5} y={k * 4} h={4}>{l.marcacoes}</Cel>
              {l.jornada.map((v, i) => <Cel key={i} x={X_JORNADA[i]} w={i === 5 ? 9 : 7.7} y={k * 4} h={4}>{v}</Cel>)}
              <Cel x={109.7} w={7} y={k * 4} h={4}>{l.ch}</Cel>
              {l.trat && <>
                <Cel x={117} w={7.5} y={k * 4} h={4}>{l.trat.hora}</Cel>
                <Cel x={124.5} w={8} y={k * 4} h={4}>{LETRA_TRATAMENTO[l.trat.tipo] ?? ""}</Cel>
                <Cel x={132.5} w={57.5} y={k * 4} h={4}>{l.trat.motivo}</Cel>
              </>}
            </span>
          ))}
        </Caixa>
      ),
    });
  }
  if (blocos.length === 2) return [];

  // Horários contratuais (§3.2.5): duas combinações por linha; uma por linha se alguma usa o 3º par.
  const lista = [...combos.values()].sort((a, b) => a.n - b.n || a.horas[0].localeCompare(b.horas[0]));
  const tres = lista.some((c) => c.horas.length > 4);
  const porLinha = tres ? 1 : 2;
  const mono = { fontFamily: "'Courier New', monospace", fontSize: "7pt" };
  const rotPares = tres ? ["ENTRADA 1", "SAÍDA 1", "ENTRADA 2", "SAÍDA 2", "ENTRADA 3", "SAÍDA 3"] : ["ENTRADA 1", "SAÍDA 1", "ENTRADA 2", "SAÍDA 2"];
  const metade = (x0: number, codigo: string, horas: string[]) => (
    <>
      <Cel x={x0} w={35} estilo={mono}>{codigo}</Cel>
      {horas.map((v, i) => <Cel key={i} x={x0 + 35 + i * 14.5} w={14.5} estilo={mono}>{v}</Cel>)}
    </>
  );
  blocos.push({
    altura: 11, manter: true,
    render: () => (
      <Caixa altura={11}>
        <Cel x={0} w={190} y={1} h={5} alinhar="centro" estilo={{ ...mono, fontSize: "9pt" }}>HORÁRIOS CONTRATUAIS DO EMPREGADO</Cel>
        <span style={{ position: "absolute", left: 0, right: 0, top: "6mm", height: "5mm" }}>
          {Array.from({ length: porLinha }, (_, i) => <span key={i}>{metade(2 + i * 95, "CÓDIGO DO HORÁRIO (CH)", rotPares)}</span>)}
        </span>
      </Caixa>
    ),
  });
  for (let i = 0; i < lista.length; i += porLinha) {
    const par = lista.slice(i, i + porLinha);
    blocos.push({ altura: 4.5, render: () => <Caixa altura={4.5}>{par.map((c, k) => <span key={k}>{metade(2 + k * 95, String(c.n), c.horas)}</span>)}</Caixa> });
  }
  return blocos;
}

export async function montarEspelho(cad: Cadastros, ids: number[], de: string, ate: string): Promise<Modelo> {
  const blocos: Bloco[] = [];
  for (const id of ids) {
    const f = cad.funcionarios.find((x) => x.id === id);
    if (!f) continue;
    const [fonte, batidas] = await Promise.all([dbListar("fonte_dados", { funcionario_id: id }), dbListar("batidas", { funcionario_id: id })]);
    blocos.push(...blocosEspelho(cad, f, fonte, batidas, de, ate));
  }
  return { titulo: "ESPELHO DE PONTO ELETRÔNICO", subtitulo: `DE ${dataBr(de)} ATÉ ${dataBr(ate)}`, orientacao: "retrato", blocos };
}

// ---------- Ponto de entrada ----------

/** Gera o modelo de impressão. Datas "AAAA-MM-DD". Opções ausentes vêm do que está gravado. */
export async function gerarImpressao(tipo: TipoImpressao, funcionarioIds: number[], inicio: string, fim: string, opcoes?: Partial<OpcoesCartao>): Promise<Modelo> {
  const [cad, salvas] = await Promise.all([carregarCadastros(), opcoesSalvas()]);
  const op = { ...salvas, ...opcoes };
  if (tipo === "espelho") return montarEspelho(cad, funcionarioIds, inicio, fim);
  const resultados = funcionarioIds.length ? await calcularVarios(funcionarioIds, inicio, fim) : [];
  const ordem = new Map(funcionarioIds.map((id, i) => [id, i]));
  resultados.sort((a, b) => (ordem.get(a.funcionario_id) ?? 0) - (ordem.get(b.funcionario_id) ?? 0));
  return tipo === "extrato" ? montarExtratoTotais(cad, resultados, inicio, fim, op) : montarCartaoPonto(cad, resultados, inicio, fim, op);
}

/** Componente pronto: gera e mostra a pré-visualização (Imprimir/Fechar). */
export function CartaoPontoImpressao(p: { tipo?: TipoImpressao; funcionarioIds: number[]; inicio: string; fim: string; opcoes?: Partial<OpcoesCartao>; aoFechar: () => void }) {
  const [modelo, setModelo] = useState<Modelo | null>(null);
  const [erro, setErro] = useState("");
  const chave = JSON.stringify([p.tipo, p.funcionarioIds, p.inicio, p.fim, p.opcoes]);
  useEffect(() => {
    setModelo(null);
    gerarImpressao(p.tipo ?? "cartao", p.funcionarioIds, p.inicio, p.fim, p.opcoes).then(setModelo, (e) => { setErro(String(e)); void mostrarErro(e); });
  }, [chave]); // eslint-disable-line react-hooks/exhaustive-deps
  if (erro) return <div style={{ padding: 16 }}>{erro}</div>;
  if (!modelo) return <div style={{ padding: 16 }}>Gerando relatório...</div>;
  if (!modelo.blocos.length) return <div style={{ padding: 16 }}>{MSG_VAZIO}</div>;
  return <Visualizador modelo={modelo} aoFechar={p.aoFechar} />;
}
