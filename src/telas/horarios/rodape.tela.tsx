// Rodapé do Cartão Ponto (spec 06 §17, spec 08 §3.1.6): texto impresso no fim do cartão de cada funcionário.
// Fica em `ultimo_acesso.cartao_rodape` (linha única), que é o que o relatório do Cartão Ponto lê.
import { FileText } from "lucide-react";
import { useEffect, useState } from "react";
import { dbListar, dbSalvar, type Registro } from "../../api";
import { Botao } from "../../componentes/Campos";
import { mostrarErro, useOcupado } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import type { DefTela } from "../registro";

function Rodape() {
  const janela = useJanela();
  const [linha, setLinha] = useState<Registro | null>(null);
  const [texto, setTexto] = useState("");
  const { ocupado, executar } = useOcupado();
  useEffect(() => {
    dbListar("ultimo_acesso", undefined, "id")
      .then((rs) => { setLinha(rs[0] ?? {}); setTexto(String(rs[0]?.cartao_rodape ?? "")); })
      .catch(mostrarErro);
  }, []);
  async function ok() {
    await executar(async () => {
      const valor = texto.trim() ? texto : null;
      await dbSalvar("ultimo_acesso", linha?.id != null ? { id: linha.id, cartao_rodape: valor } : { cartao_rodape: valor });
      janela.fechar();
    });
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: "8px 10px" }}>
      <div style={{ marginBottom: 4 }}>Insira abaixo o rodapé do cartão ponto</div>
      <textarea className="campo" style={{ flex: 1, userSelect: "text" }} maxLength={1000} value={texto} disabled={!linha} autoFocus
        onChange={(e) => setTexto(e.target.value)} />
      <div className="rodape-botoes direita" style={{ padding: "8px 0 0" }}>
        <Botao padrao desabilitado={ocupado || !linha} aoClicar={() => void ok()}>OK</Botao>
      </div>
    </div>
  );
}

export const telas: DefTela[] = [
  { id: "rodape-cartao", titulo: "Rodapé do Cartão Ponto", icone: <FileText size={16} />, largura: 375, altura: 230, componente: Rodape },
];
