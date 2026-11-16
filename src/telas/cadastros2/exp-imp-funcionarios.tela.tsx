// Exportar funcionários e Importação de Funcionários (spec 07 §8, §9; spec 06 §15).
// O arquivo é gerado/lido pelo módulo exportacao; aqui ficam a tela e a edição dos layouts.
import { useEffect, useState } from "react";
import { chamar, dbExcluir, dbListar, dbSalvar, type Registro } from "../../api";
import { Botao, Caixa, CampoNumero, CampoTexto, Linha, Selecao } from "../../componentes/Campos";
import { CabecalhoTela, Grid } from "../../componentes/Grid";
import { avisar, informar, mostrarErro, useOcupado } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import type { DefTela } from "../registro";
import { coluna, txt } from "./comum";
import { IconeExportar, IconeImportar } from "./icones";

// Códigos dos campos (spec 07 §8.2 e §9.2).
const CAMPOS_EXP = ["Nº Folha", "Nome", "Nº Identificador", "CTPS", "CNPJ Empresa", "Cód. Empresa", "Horário", "Estado", "Função", "Departamento",
  "Cód. Departamento", "Nº PIS/PASEP", "Admissão", "Demissão", "CPF", "RG", "Endereço", "Bairro", "Cidade", "UF", "CEP", "Telefone", "Celular", "E-mail",
  "Nascimento", "Nº Provisório", "Texto Fixo"];
const CAMPOS_IMP = ["Nº Folha", "Nome", "Nº Identificador", "Nº PIS/PASEP", "CTPS", "Empresa", "Horário", "Função", "Departamento", "Admissão", "Demissão",
  "Estado", "Filtro 1", "Filtro 2", "Centro de custos", "CPF", "RG", "Endereço", "Bairro", "Cidade", "UF", "CEP", "Telefone", "Celular", "E-mail", "Nascimento",
  "Nº Provisório", "Observação"];

/** Texto curto do retorno do módulo (mensagem, contagens ou JSON). */
function resumo(r: unknown): string {
  if (typeof r === "string") return r;
  if (r && typeof r === "object" && "mensagem" in r) return String((r as { mensagem: unknown }).mensagem);
  return JSON.stringify(r, null, 1);
}

function CampoArquivo(p: { valor: string; aoMudar: (v: string) => void }) {
  return <CampoTexto largura={370} valor={p.valor} aoMudar={p.aoMudar} autoFocus />;
}

// ---------------------------------------------------------------- Exportar
function Exportar() {
  const janela = useJanela();
  const { ocupado, executar } = useOcupado();
  const [caminho, setCaminho] = useState("");
  const gerar = () => executar(async () => {
    if (!caminho.trim()) return void (await avisar("Informe o caminho do arquivo a gerar (ex.: C:\\Exportacao\\funcionarios.txt)."));
    if ((await dbListar("layout_exportacao_func")).length === 0) return void (await avisar("Configure o layout do arquivo antes de gerar."));
    const r = await chamar("exportacao", "exportar_funcionarios", { caminho: caminho.trim() });
    await informar(r ? `Arquivo gerado com êxito.\n${resumo(r)}` : "Arquivo gerado com êxito.");
  });

  return (
    <>
      <CabecalhoTela icone={<IconeExportar />} titulo="Exportar Funcionários" />
      <div style={{ padding: "8px 12px", flex: 1 }}>
        <div>Arquivo a gerar</div>
        <CampoArquivo valor={caminho} aoMudar={setCaminho} />
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}><Botao aoClicar={() => void janela.abrirModal("mnu2EXPORTAR_FUNCIONARIOS:layout")}>Configurar</Botao></div>
      </div>
      <div className="rodape-botoes direita">
        <Botao padrao desabilitado={ocupado} aoClicar={() => void gerar()}>Gerar</Botao>
        <Botao aoClicar={() => janela.fechar()}>Fechar</Botao>
      </div>
    </>
  );
}

function LayoutExportacao() {
  const janela = useJanela();
  const [linhas, setLinhas] = useState<Registro[]>([]);
  const [sel, setSel] = useState(0); // linhas.length = "<Clique aqui para incluir nova linha>"
  const [campo, setCampo] = useState<number | "">("");
  const [formato, setFormato] = useState("");

  const carregar = async () => setLinhas(await dbListar("layout_exportacao_func", undefined, "posicao"));
  useEffect(() => { carregar().catch(mostrarErro); }, []);
  useEffect(() => {
    const r = linhas[sel];
    setCampo(r ? Number(r.campo) : "");
    setFormato(r ? txt(r.formato) : "");
  }, [sel, linhas]);

  async function salvar() {
    if (campo === "") return void (await avisar("Selecione o campo corretamente."));
    if (!formato) return void (await avisar("Preencha a configuração do campo corretamente."));
    try {
      const r = linhas[sel];
      await dbSalvar("layout_exportacao_func", { ...(r ? { id: r.id } : {}), campo, formato, tamanho: formato.length, posicao: r ? r.posicao : linhas.length + 1 });
      await carregar();
      setSel(r ? sel : linhas.length + 1);
    } catch (e) {
      await mostrarErro(e);
    }
  }
  async function excluir() {
    const r = linhas[sel];
    if (!r) return;
    try {
      await dbExcluir("layout_exportacao_func", { id: r.id });
      const resto = linhas.filter((x) => x !== r);
      for (const [i, x] of resto.entries()) if (Number(x.posicao) !== i + 1) await dbSalvar("layout_exportacao_func", { id: x.id, posicao: i + 1 });
      await carregar();
    } catch (e) {
      await mostrarErro(e);
    }
  }

  const itens = [...linhas.map((r) => (CAMPOS_EXP[Number(r.campo)] ?? `Campo ${r.campo}`).padEnd(30, " ") + txt(r.formato)), "<Clique aqui para incluir nova linha>"];
  return (
    <>
      <CabecalhoTela icone={<IconeExportar />} titulo="Exportar Funcionários" />
      <div style={{ padding: "0 12px", flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
      <div>Configurações do arquivo</div>
      <div className="grid" tabIndex={0} style={{ flex: 1, fontFamily: "monospace", whiteSpace: "pre" }}
        onKeyDown={(e) => { if (e.key === "ArrowDown") setSel(Math.min(itens.length - 1, sel + 1)); if (e.key === "ArrowUp") setSel(Math.max(0, sel - 1)); }}>
        {itens.map((t, i) => (
          <div key={i} onMouseDown={() => setSel(i)} style={{ padding: "0 4px", background: i === sel ? "var(--sel-lista-foco)" : undefined, color: i === sel ? "#fff" : undefined }}>{t}</div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 16, marginTop: 10 }}>
        <div><div>Campo</div><Selecao largura={160} valor={campo} vazio="" opcoes={CAMPOS_EXP.map((c, i) => [i, c])} aoMudar={setCampo} /></div>
        <div style={{ flex: 1 }}><div>Configuração</div><CampoTexto largura={680} tamanho={50} valor={formato} aoMudar={setFormato} estilo={{ fontFamily: "monospace" }} /></div>
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 4, marginTop: 6 }}>
        <Botao aoClicar={() => void salvar()}>Salvar</Botao>
        <Botao desabilitado={!linhas[sel]} aoClicar={() => void excluir()}>Excluir</Botao>
      </div>
      <div style={{ marginTop: 6, color: "var(--texto-subtitulo)" }}>
        A configuração é a máscara do campo: o tamanho dela é a largura no arquivo (ex.: 000000 = número com zeros à esquerda; aaaaaaaaaa = texto completado com espaços).
      </div>
      </div>
      <div className="rodape-botoes direita"><Botao aoClicar={() => janela.fechar()}>Fechar</Botao></div>
    </>
  );
}

// ---------------------------------------------------------------- Importar
function Importar() {
  const janela = useJanela();
  const { ocupado, executar } = useOcupado();
  const [caminho, setCaminho] = useState("");
  const [sobrescrever, setSobrescrever] = useState(true);
  const importar = () => executar(async () => {
    if (!caminho.trim()) return void (await avisar("Informe o caminho do arquivo a importar."));
    if ((await dbListar("layout_importacao_func")).length === 0) return void (await avisar("Configure o layout do arquivo antes de importar."));
    // A tabela de layout guarda um único layout; layout_id fica nulo (= o layout configurado).
    const r = await chamar("exportacao", "importar_funcionarios", { layout_id: null, caminho: caminho.trim(), sobrescrever });
    await informar(resumo(r) || "Importação concluída.");
  });

  return (
    <>
      <CabecalhoTela icone={<IconeImportar />} titulo="Importar Funcionários" />
      <div style={{ padding: "8px 12px", flex: 1 }}>
        <div>Arquivo</div>
        <CampoArquivo valor={caminho} aoMudar={setCaminho} />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 6 }}>
          <Caixa marcado={sobrescrever} aoMudar={setSobrescrever}>Atualizar funcionários já cadastrados</Caixa>
          <Botao aoClicar={() => void janela.abrirModal("mnu2IMP_FUNCIONARIO:layout")}>Configurar</Botao>
        </div>
      </div>
      <div className="rodape-botoes direita">
        <Botao padrao desabilitado={ocupado} aoClicar={() => void importar()}>Importar</Botao>
        <Botao aoClicar={() => janela.fechar()}>Fechar</Botao>
      </div>
    </>
  );
}

function LayoutImportacao() {
  const janela = useJanela();
  const [linhas, setLinhas] = useState<Registro[]>([]);
  const [sel, setSel] = useState(0); // linhas.length = <Adicionar>
  const [campo, setCampo] = useState<number | "">("");
  const [inicio, setInicio] = useState("");
  const [tamanho, setTamanho] = useState("");

  const carregar = async () => setLinhas(await dbListar("layout_importacao_func", undefined, "posicao"));
  useEffect(() => { carregar().catch(mostrarErro); }, []);
  useEffect(() => {
    const r = linhas[sel];
    setCampo(r ? Number(r.campo) : "");
    setInicio(r ? txt(r.posicao) : "");
    setTamanho(r ? txt(r.tamanho) : "");
  }, [sel, linhas]);

  async function salvar() {
    if (campo === "") return void (await avisar("Selecione o campo corretamente."));
    if (!(Number(inicio) >= 1) || !(Number(tamanho) >= 1)) return void (await avisar("Informe o início (a partir de 1) e o tamanho do campo."));
    const r = linhas[sel];
    if (linhas.some((x) => x !== r && Number(x.campo) === campo)) return void (await avisar("Este campo já está no layout."));
    try {
      await dbSalvar("layout_importacao_func", { ...(r ? { id: r.id } : {}), campo, posicao: Number(inicio), tamanho: Number(tamanho) });
      await carregar();
    } catch (e) {
      await mostrarErro(e);
    }
  }
  async function excluir() {
    const r = linhas[sel];
    if (!r) return;
    try {
      await dbExcluir("layout_importacao_func", { id: r.id });
      await carregar();
    } catch (e) {
      await mostrarErro(e);
    }
  }

  const grade = [...linhas, { id: "novo" } as Registro];
  return (
    <>
      <CabecalhoTela icone={<IconeImportar />} titulo="Importar Funcionários" />
      <div style={{ padding: "0 12px", flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
      <div>Configurações do arquivo</div>
      <Grid linhas={grade} selecionada={sel} aoSelecionar={setSel} estilo={{ flex: 1 }}
        colunas={[coluna("Campo", "campo", 230, (v, r) => (r.id === "novo" ? "<Adicionar>" : CAMPOS_IMP[Number(v)] ?? `Campo ${v}`)), coluna("Início", "posicao", 65), coluna("Tamanho", "tamanho", 65)]} />
      <div style={{ display: "flex", gap: 8, marginTop: 10, alignItems: "flex-end" }}>
        <div><div>Campo</div><Selecao largura={230} valor={campo} vazio="" opcoes={CAMPOS_IMP.map((c, i) => [i, c])} aoMudar={setCampo} /></div>
        <div><div>Início</div><CampoNumero largura={65} tamanho={4} valor={inicio} aoMudar={setInicio} /></div>
        <div><div>Tamanho</div><CampoNumero largura={65} tamanho={4} valor={tamanho} aoMudar={setTamanho} /></div>
      </div>
      <Linha>
        <Botao aoClicar={() => void salvar()}>Salvar</Botao>
        <Botao desabilitado={!linhas[sel]} aoClicar={() => void excluir()}>Excluir</Botao>
      </Linha>
      </div>
      <div className="rodape-botoes direita"><Botao aoClicar={() => janela.fechar()}>Fechar</Botao></div>
    </>
  );
}

export const telas: DefTela[] = [
  { id: "mnu2EXPORTAR_FUNCIONARIOS", titulo: "Exportar Funcionários", largura: 410, altura: 230, icone: <IconeExportar />, componente: Exportar },
  { id: "mnu2EXPORTAR_FUNCIONARIOS:layout", titulo: "Exportar Funcionários", largura: 910, altura: 515, icone: <IconeExportar />, componente: LayoutExportacao },
  { id: "mnu2IMP_FUNCIONARIO", titulo: "Importar Funcionários", largura: 410, altura: 240, icone: <IconeImportar />, componente: Importar },
  { id: "mnu2IMP_FUNCIONARIO:layout", titulo: "Importar Funcionários", largura: 600, altura: 470, icone: <IconeImportar />, componente: LayoutImportacao },
];
