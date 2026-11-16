// Restrições aos menus (spec 05 §6.3): marca os menus desabilitados por usuário na tabela `menus` (ids legados).
import { useEffect, useMemo, useState } from "react";
import { dbListar, dbLote, type Registro } from "../../api";
import { Botao, Linha, Selecao } from "../../componentes/Campos";
import { CabecalhoTela } from "../../componentes/Grid";
import { avisar, informar, mostrarErro } from "../../shell/dialogos";
import { useJanela } from "../../shell/mdi";
import { MENUS, type ItemMenu } from "../../shell/menus";
import { registrarLog, sessao } from "../../sessao";
import type { DefTela } from "../registro";
import { bit, opcoes, opExcluir, opSalvar, txt } from "./comum";
import { IconeMenus } from "./icones";
import { menusParaGravar } from "./regras";

const ICONE = <IconeMenus />;
type No = { id: string; texto: string; nivel: number; filhos: string[] };

/** Árvore de menus achatada (só itens com id legado), com os ids de todos os descendentes. */
function achatar(itens: ItemMenu[], nivel: number, saida: No[]): string[] {
  const ids: string[] = [];
  for (const it of itens) {
    if ("sep" in it) continue;
    const no = it.id ? { id: it.id, texto: it.texto.replace("&", ""), nivel, filhos: [] as string[] } : null;
    if (no) saida.push(no);
    const desc = achatar(it.filhos ?? [], nivel + 1, saida);
    if (no) { no.filhos = desc; ids.push(no.id); }
    ids.push(...desc);
  }
  return ids;
}

function Restricoes() {
  const janela = useJanela();
  const nos = useMemo(() => { const s: No[] = []; achatar(MENUS, 0, s); return s; }, []);
  const conhecidos = useMemo(() => new Set(nos.map((n) => n.id)), [nos]);
  const [usuarios, setUsuarios] = useState<Registro[]>([]);
  const [usuario, setUsuario] = useState<number | "">("");
  const [existentes, setExistentes] = useState<string[]>([]);
  const [marcados, setMarcados] = useState(new Set<string>());
  const [sel, setSel] = useState<string | null>(null);

  useEffect(() => {
    dbListar("usuarios", undefined, "id").then(async (us) => {
      if (!bit(us.find((u) => u.id === sessao.usuarioId)?.administrador)) {
        await avisar("Somente administradores podem alterar as restrições aos menus.");
        return janela.fechar();
      }
      setUsuarios(us.filter((u) => u.id !== sessao.usuarioId));
    }, mostrarErro);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function escolher(id: number | "") {
    setUsuario(id);
    const ex = id === "" ? [] : (await dbListar("menus", { usuario_id: id })).map((r) => txt(r.nome_menu));
    setExistentes(ex);
    setMarcados(new Set(ex.filter((m) => conhecidos.has(m))));
  }

  function alternar(n: No) {
    const m = new Set(marcados);
    const marcar = !m.has(n.id);
    for (const id of [n.id, ...n.filhos]) marcar ? m.add(id) : m.delete(id);
    setMarcados(m);
  }

  async function salvar() {
    if (usuario === "") return void (await avisar("Selecione o usuário."));
    try {
      const novos = new Set(menusParaGravar([...marcados], existentes, conhecidos));
      await dbLote([...existentes.filter((m) => !novos.has(m)).map((m) => opExcluir("menus", { usuario_id: usuario, nome_menu: m })),
        ...[...novos].filter((m) => !existentes.includes(m)).map((m) => opSalvar("menus", { usuario_id: usuario, nome_menu: m }))]);
      setExistentes([...novos]);
      await registrarLog(84, `ID ${usuario}`);
      await informar("Restrições gravadas. Elas valem a partir do próximo acesso do usuário.");
    } catch (e) {
      await mostrarErro(e);
    }
  }

  return (
    <>
      <CabecalhoTela icone={ICONE} titulo="Menus" sub="Dados Gerais" />
      <div style={{ padding: "0 12px", display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
        <div>Usuário</div>
        <Linha><Selecao largura={282} valor={usuario} vazio="" opcoes={opcoes(usuarios, (u) => txt(u.nome))} aoMudar={(x) => void escolher(x)} /></Linha>
        <div style={{ margin: "6px 0 2px" }}>Selecione os menus que serão desabilitados</div>
        <div className="grid" tabIndex={0} style={{ flex: 1, opacity: usuario === "" ? 0.6 : 1 }}
          onKeyDown={(e) => { const n = nos.find((x) => x.id === sel); if (e.key === " " && n && usuario !== "") { e.preventDefault(); alternar(n); } }}>
          {nos.map((n) => (
            <label key={n.id} onMouseDown={() => setSel(n.id)}
              style={{ display: "flex", alignItems: "center", gap: 4, height: 16, paddingLeft: 2 + n.nivel * 16, whiteSpace: "nowrap",
                background: sel === n.id ? "var(--sel-lista-foco)" : undefined, color: sel === n.id ? "#fff" : undefined }}>
              <input type="checkbox" disabled={usuario === ""} checked={marcados.has(n.id)} onChange={() => alternar(n)} />
              {n.texto}
            </label>
          ))}
        </div>
      </div>
      <div className="rodape-botoes">
        <Botao padrao aoClicar={() => void salvar()}>Salvar</Botao>
        <Botao aoClicar={() => janela.fechar()}>Fechar</Botao>
      </div>
    </>
  );
}

export const telas: DefTela[] = [
  { id: "mnu3USU_MENUS", titulo: "Configuração de Menus", largura: 320, altura: 525, icone: ICONE, redimensionavel: true, componente: Restricoes },
];
