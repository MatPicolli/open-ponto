// Menu Ajuda: Sobre o sistema, Licença e Projeto e suporte (spec 05 §2.3, §8.2). Textos próprios do projeto.
import { getVersion } from "@tauri-apps/api/app";
import { Clock } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Botao } from "../../componentes/Campos";
import { CabecalhoTela } from "../../componentes/Grid";
import { useJanela } from "../../shell/mdi";
import { NOME_APP } from "../../shell/menus";
import type { DefTela } from "../registro";
import { IconeLicenca, IconeSobre, IconeSuporte } from "./icones";

function Moldura(p: { icone: ReactNode; titulo: string; children: ReactNode }) {
  const janela = useJanela();
  return (
    <>
      <CabecalhoTela icone={p.icone} titulo={p.titulo} />
      <div className="painel" style={{ flex: 1, margin: "0 12px", padding: "10px 14px", overflow: "auto", lineHeight: 1.5, userSelect: "text" }}>{p.children}</div>
      <div className="rodape-botoes direita"><Botao padrao aoClicar={() => janela.fechar()}>Fechar</Botao></div>
    </>
  );
}

function Sobre() {
  const [versao, setVersao] = useState("");
  useEffect(() => { getVersion().then(setVersao, () => setVersao("desenvolvimento")); }, []);
  return (
    <Moldura icone={<IconeSobre />} titulo="Sobre o sistema">
      <div style={{ display: "flex", gap: 18, alignItems: "center" }}>
        <div style={{ width: 120, height: 120, borderRadius: 16, background: "linear-gradient(135deg,#2a7f8f,#1f4f6b)", display: "grid", placeItems: "center", flex: "none" }}>
          <Clock size={72} color="#fff" />
        </div>
        <div>
          <div style={{ font: "bold 21px var(--fonte)", color: "var(--texto-titulo)" }}>{NOME_APP}</div>
          <div>Controle de ponto eletrônico livre e de código aberto.</div>
          <div style={{ marginTop: 8 }}>Versão: <b>{versao}</b></div>
          <div style={{ marginTop: 8 }}>Projeto open-source, distribuído sob a licença MIT ou Apache-2.0, à sua escolha.</div>
          <div>Sem licenciamento, ativação, assinatura ou telemetria: funciona offline, num único computador.</div>
        </div>
      </div>
    </Moldura>
  );
}

function Licenca() {
  return (
    <Moldura icone={<IconeLicenca />} titulo="Licença">
      <p><b>{NOME_APP}</b> é software livre. Você pode escolher qualquer uma destas duas licenças:</p>
      <p><b>Licença MIT</b> — permite usar, copiar, modificar, mesclar, publicar, distribuir, sublicenciar e vender cópias do programa,
        desde que o aviso de direitos autorais e o texto da licença acompanhem as cópias.</p>
      <p><b>Licença Apache, versão 2.0</b> — dá as mesmas liberdades e ainda uma concessão explícita de patentes dos contribuidores;
        quem distribuir versões modificadas deve indicar o que foi alterado e manter os avisos.</p>
      <p>Nos dois casos o programa é fornecido <b>"como está", sem garantia de qualquer tipo</b>; os autores não respondem por danos
        decorrentes do uso. O texto completo das licenças está nos arquivos LICENSE-MIT e LICENSE-APACHE que acompanham o programa.</p>
    </Moldura>
  );
}

function Suporte() {
  return (
    <Moldura icone={<IconeSuporte />} titulo="Projeto e suporte">
      <p><b>{NOME_APP}</b> é um projeto comunitário: não há central de atendimento nem contrato de suporte.</p>
      <p><b>Encontrou um problema ou tem uma sugestão?</b> Abra um chamado (issue) no repositório do projeto, descrevendo o que fez,
        o que esperava e o que aconteceu. Se possível, anexe a mensagem de erro e o trecho do Log de Informações (Manutenção › Usuários › Logs de Informações).</p>
      <p><b>Antes de atualizar ou testar mudanças</b>, faça uma Cópia de Segurança (Manutenção › Banco de Dados).</p>
      <p><b>Quer contribuir?</b> O código-fonte está no repositório; correções e melhorias são bem-vindas por pull request.</p>
    </Moldura>
  );
}

export const telas: DefTela[] = [
  { id: "mnu2SOBRE", titulo: "Sobre o sistema", largura: 560, altura: 300, icone: <IconeSobre />, componente: Sobre },
  { id: "mnu2SCONTRATO_LICENCIAMENTO", titulo: "Licença", largura: 600, altura: 400, icone: <IconeLicenca />, componente: Licenca },
  { id: "mnu2OBTER_SUPORTE", titulo: "Projeto e suporte", largura: 600, altura: 360, icone: <IconeSuporte />, componente: Suporte },
];
