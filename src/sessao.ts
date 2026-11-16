// Usuário da sessão e log de ações (spec de telas §2.4, §4.6).
// O login é opcional e começa desligado: sem login, a sessão é do Administrador (id 1).
import { dbSalvar } from "./api";
import { agoraIso } from "./componentes/formato";

export const sessao = { usuarioId: 1 };

/** Grava uma linha em `logs` (ação conforme `logs_acoes`). Falha de log nunca impede a operação. */
export async function registrarLog(acaoId: number, obs: string): Promise<void> {
  try {
    await dbSalvar("logs", { usuario_id: sessao.usuarioId, acao_id: acaoId, obs, data_hora: agoraIso() });
  } catch (e) {
    console.error("falha ao gravar log", e);
  }
}
