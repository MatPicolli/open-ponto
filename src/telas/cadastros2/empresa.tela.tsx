// Cadastro de Empresas (spec 05 §5.1).
import { useEffect, useState } from "react";
import { chamar, dbContar, dbExcluir, dbListar, type Registro } from "../../api";
import { Caixa, CampoMascara, CampoTexto, Linha, Selecao } from "../../componentes/Campos";
import { normalizar } from "../../componentes/formato";
import { avisar, mostrarErro } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { registrarLog } from "../../sessao";
import type { DefTela } from "../registro";
import {
  AvisoPortaria, Checklist, coluna, FormCadastro, gravarImagem, lerConfigs, lerImagem, ligada, Link, ListaCadastro, nulo, Painel, podeExcluir,
  porNome, QuadroImagem, salvarComLog, Secao, txt, txtMascara, type ImagemPendente,
} from "./comum";
import { IconeEmpresa } from "./icones";
import { cnpjValido, cpfValido, emailValido, gravarEtiqueta, lerEtiqueta, UFS } from "./regras";

const ICONE = <IconeEmpresa />;
const logo = (id: unknown) => `logos/empresa_${id}.png`;

function Lista() {
  async function excluir(r: Registro) {
    if ((await dbContar("empresas")) <= 1) return void (await avisar("Não é possível excluir a única empresa cadastrada.")), false;
    if (!(await podeExcluir(r.id, [["funcionarios", "empresa_id", "funcionários"], ["equipamentos", "empresa_id", "equipamentos"],
      ["equips_empresas", "empresa_id", "equipamentos"], ["feriados_empresas", "empresa_id", "feriados"], ["usuarios_empresas", "empresa_id", "usuários"]]))) return false;
    await dbExcluir("empresas", { id: r.id });
    await chamar("manutencao", "imagem_excluir", { nome: logo(r.id) }).catch(() => undefined);
    await registrarLog(5, `ID ${r.id}`);
    return true;
  }
  return (
    <ListaCadastro icone={ICONE} titulo="Empresas" form="mnu2EMPRESA:form" excluir={excluir}
      carregar={async () => porNome(await dbListar("empresas"), "nome")}
      pesquisaRapida={(r, t) => normalizar(r.nome).includes(t) || normalizar(r.cnpj).includes(t)}
      colunas={[coluna("Nome", "nome", 340), coluna("CNPJ", "cnpj", 130), coluna("Inscrição", "inscricao", 100)]} />
  );
}

const CAMPOS = ["nome", "cnpj", "inscricao", "cartao_responsavel", "cartao_cargo", "responsavel_email", "endereco", "bairro", "cidade", "cep", "estado", "pais",
  "telefone", "fax", "cnae", "n_folha"];

function Formulario() {
  const janela = useJanela();
  const o = janela.params.registro as Registro | undefined;
  const [v, setV] = useState<Record<string, string>>(() => {
    const x = Object.fromEntries(CAMPOS.map((c) => [c, txt(o?.[c])]));
    x.cep = txtMascara(o?.cep);
    if (!o) x.pais = "Brasil";
    return x;
  });
  const [usaCpf, setUsaCpf] = useState(o?.usa_cpf === 1);
  const [etq, setEtq] = useState(() => lerEtiqueta(o?.config_etiqueta));
  const [semFormato, setSemFormato] = useState(false);
  const [paisLivre, setPaisLivre] = useState(false);
  const [painel, setPainel] = useState(false);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [logoNovo, setLogoNovo] = useState<ImagemPendente>(undefined);
  const [nomes, setNomes] = useState<Registro[]>([]);

  useEffect(() => {
    lerConfigs().then((c) => setSemFormato(ligada(c, "DesabilitarFormatoCNPJ")), mostrarErro);
    dbListar("empresas").then(setNomes, mostrarErro);
    if (o) void lerImagem(logo(o.id)).then(setLogoUrl);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (c: string) => (x: string) => setV((a) => ({ ...a, [c]: x }));
  const t = (c: string, largura: number, tamanho: number, autoFocus = false) =>
    <CampoTexto largura={largura} tamanho={tamanho} valor={v[c]} aoMudar={set(c)} autoFocus={autoFocus} maiusculas={c === "estado"} />;

  async function concluir() {
    const erro = (() => {
      if (!v.nome.trim()) return 'O campo "Empresa" é obrigatório.';
      if (nomes.some((e) => e.id !== o?.id && normalizar(e.nome) === normalizar(v.nome))) return "Já existe um registro com este Nome.";
      if (!v.cnpj.trim()) return `O campo "${usaCpf ? "CPF" : "CNPJ"}" é obrigatório.`;
      if (!semFormato && !(usaCpf ? cpfValido(v.cnpj) : cnpjValido(v.cnpj))) return `${usaCpf ? "CPF" : "CNPJ"} inválido.`;
      if (v.estado.trim() && !UFS.includes(v.estado.trim())) return "Estado (UF) inválido.";
      if (v.responsavel_email.trim() && !emailValido(v.responsavel_email)) return "E-mail inválido.";
      return null;
    })();
    if (erro) return void (await avisar(erro));
    const r: Registro = Object.fromEntries(CAMPOS.map((c) => [c, nulo(v[c])]));
    r.usa_cpf = usaCpf ? 1 : 0;
    r.config_etiqueta = gravarEtiqueta(etq.manual, etq.flags);
    const salvo = await salvarComLog("empresas", r, o, [3, 4]);
    await gravarImagem(logo(salvo.id), logoNovo);
    return salvo;
  }

  const L = 85;
  return (
    <>
      <FormCadastro icone={ICONE} titulo="Empresas" concluir={concluir}>
        <div style={{ display: "flex" }}>
          <div style={{ flex: 1 }}>
            <Secao>Dados de Identificação</Secao>
            <Linha rotulo="Empresa" portaria largura={L}>{t("nome", 315, 150, true)}</Linha>
            <Linha rotulo={<Selecao largura={60} valor={usaCpf ? "CPF" : "CNPJ"} opcoes={[["CNPJ", "CNPJ"], ["CPF", "CPF"]]}
              aoMudar={(x) => { setUsaCpf(x === "CPF"); set("cnpj")(""); }} estilo={{ color: "var(--texto-portaria)" }} />} largura={L}>
              {semFormato ? t("cnpj", 130, 20)
                : <CampoMascara largura={130} mascara={usaCpf ? "999.999.999-99" : "99.999.999/9999-99"} valor={v.cnpj} aoMudar={set("cnpj")} />}
            </Linha>
            <Linha rotulo="Inscrição" largura={L}>{t("inscricao", 130, 20)}</Linha>
          </div>
          <div style={{ width: 200 }}>
            <Secao>Logotipo</Secao>
            <QuadroImagem url={logoNovo === undefined ? logoUrl : logoNovo} lado={300} png aoMudar={setLogoNovo} />
          </div>
        </div>
        <Secao estilo={{ marginTop: 8 }}>Responsável</Secao>
        <Linha rotulo="Nome" largura={L}>{t("cartao_responsavel", 315, 100)}</Linha>
        <Linha rotulo="Cargo" largura={L}>{t("cartao_cargo", 315, 100)}</Linha>
        <Linha rotulo="E-mail" largura={L}>{t("responsavel_email", 315, 255)}</Linha>
        <Secao estilo={{ marginTop: 8 }}>Dados Genéricos</Secao>
        <div style={{ display: "flex", gap: 16 }}>
          <div>
            <Linha rotulo="Endereço" portaria largura={L}>{t("endereco", 315, 100)}</Linha>
            <Linha rotulo="Bairro" portaria largura={L}>{t("bairro", 180, 50)}</Linha>
            <Linha rotulo="Cidade" portaria largura={L}>{t("cidade", 180, 50)}</Linha>
            <Linha rotulo="CEP" largura={L}><CampoMascara largura={75} mascara="99999-999" valor={v.cep} aoMudar={set("cep")} /></Linha>
            <Linha rotulo="Estado" portaria largura={L}>{t("estado", 75, 2)}</Linha>
            <Linha rotulo="País" largura={L}>
              <CampoTexto largura={275} tamanho={50} valor={v.pais} aoMudar={set("pais")} desabilitado={!paisLivre} />
              <Link aoClicar={() => setPaisLivre(true)}>Alterar</Link>
            </Linha>
          </div>
          <div>
            <Linha rotulo="Telefone" largura={80}>{t("telefone", 130, 20)}</Linha>
            <Linha rotulo="Fax" largura={80}>{t("fax", 130, 20)}</Linha>
            <Linha rotulo="CEI" portaria largura={80}>{t("cnae", 130, 50)}</Linha>
            <Linha rotulo="Nº Folha" largura={80}>{t("n_folha", 165, 20)}</Linha>
            <div style={{ padding: "4px 0" }}><Link aoClicar={() => setPainel(true)}>Configuração do comprovante</Link></div>
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}><AvisoPortaria largura={380} /></div>
      </FormCadastro>
      {painel && (
        <Painel titulo="Configuração do comprovante" largura={290} altura={210} aoFechar={() => setPainel(false)}>
          <Caixa marcado={etq.manual} aoMudar={(m) => setEtq({ ...etq, manual: m })}>Selecionar manualmente os campos de endereço para o ticket</Caixa>
          <div style={{ marginTop: 6 }}>
            <Checklist largura={235} altura={90} desabilitado={!etq.manual} itens={[[0, "Endereço"], [1, "Bairro"], [2, "Cidade"], [3, "Estado"]]}
              marcados={etq.flags.flatMap((f, i) => (f ? [i] : []))} aoMudar={(ids) => setEtq({ ...etq, flags: [0, 1, 2, 3].map((i) => ids.includes(i)) })} />
          </div>
        </Painel>
      )}
    </>
  );
}

export const telas: DefTela[] = [
  { id: "mnu2EMPRESA", titulo: "Cadastro de Empresas", largura: 737, altura: 488, icone: ICONE, redimensionavel: true, componente: Lista },
  { id: "mnu2EMPRESA:form", titulo: "Empresas", largura: 730, altura: 620, icone: ICONE, componente: Formulario },
];
