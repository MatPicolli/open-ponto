//! Exportação para a folha de pagamento e arquivos texto/fiscais (spec 07).
//!
//! Ações (`chamar("exportacao", acao, args)`):
//! - `exportar_calculos` {layout_id (nome ou id de uma linha), inicio, fim, funcionario_ids?, caminho,
//!   lista?, colunas?:[{coluna, evento}], incluir_eventos?, decimais?} → {arquivo, linhas, funcionarios, avisos}
//! - `previa_calculos` (mesmos args, sem caminho) → {linhas:[string]} (até 200)
//! - `exportar_batidas` {layout?:[{campo, formato}], inicio, fim, caminho, funcionario_ids?, empresa_id?,
//!   departamento_id?, horario?, hora_ini?, hora_fim?, somente_manuais?, ordenacao?, decrescente?,
//!   com_justificativas?, usar_separador?, separador?} → {arquivo, linhas}
//! - `exportar_funcionarios` {layout?:[{campo, formato}], funcionario_ids?, caminho} → {arquivo, linhas}
//! - `importar_funcionarios` {layout?:[{campo, posicao, tamanho}], caminho, sobrescrever, agora?}
//!   → {incluidos, alterados, ignorados, erros}
//! - `gerar_afdt` / `gerar_acjef` {empresa_id, inicio, fim, caminho, funcionario_ids?, departamento_id?, gerado_em?}
//!   → {arquivo, linhas, avisos}

pub mod batidas;
pub mod calculos;
pub mod dados;
pub mod fiscal;
pub mod funcionarios;
pub mod texto;

use ponto_core::modulo::{arg, json, Contexto};
use serde_json::{json, Value};

fn gravar(args: &Value, linhas: &[String]) -> Result<String, String> {
    texto::gravar(&arg::<String>(args, "caminho")?, linhas)
}

/// Porta de entrada do módulo (ver `ponto_core::modulo`).
pub fn despachar(ctx: &Contexto, acao: &str, args: Value) -> Result<Value, String> {
    let cn = ctx.db;
    match acao {
        "exportar_calculos" => {
            let (linhas, n, avisos) = calculos::preparar(ctx, &args, true)?;
            Ok(json!({ "arquivo": gravar(&args, &linhas)?, "linhas": linhas.len(), "funcionarios": n, "avisos": avisos }))
        }
        "previa_calculos" => {
            let (mut linhas, _, avisos) = calculos::preparar(ctx, &args, false)?;
            linhas.truncate(200);
            Ok(json!({ "linhas": linhas, "avisos": avisos }))
        }
        "exportar_batidas" => {
            let linhas = batidas::exportar(cn, &args)?;
            Ok(json!({ "arquivo": gravar(&args, &linhas)?, "linhas": linhas.len() }))
        }
        "exportar_funcionarios" => {
            let linhas = funcionarios::exportar(cn, &args)?;
            Ok(json!({ "arquivo": gravar(&args, &linhas)?, "linhas": linhas.len() }))
        }
        "importar_funcionarios" => json(funcionarios::importar(cn, &args)?),
        "gerar_afdt" | "gerar_acjef" => {
            let (linhas, avisos) = if acao == "gerar_afdt" { fiscal::afdt(cn, &args)? } else { fiscal::acjef(cn, ctx.calcular, &args)? };
            Ok(json!({ "arquivo": gravar(&args, &linhas)?, "linhas": linhas.len(), "avisos": avisos }))
        }
        _ => Err(format!("exportacao: ação desconhecida: {acao}")),
    }
}

#[cfg(test)]
mod testes;
