//! Motor de cálculo do Ponto Livre: reproduz a tela "Cálculos" do sistema antigo.
//!
//! carregar → horario (qual horário vale no dia) → dia (cálculo diário) → periodo (DSR, totais) → formatar.

pub mod carregar;
pub mod dia;
pub mod formatar;
pub mod horario;
pub mod periodo;

use ponto_core::modulo::{arg, json, Contexto};
use serde_json::Value;

/// Porta de entrada do módulo (ver `ponto_core::modulo`).
///
/// - `calcular` {funcionario_id, inicio, fim} → ResultadoCalculo
/// - `calcular_varios` {funcionario_ids: [..], inicio, fim} → [ResultadoCalculo]
pub fn despachar(ctx: &Contexto, acao: &str, args: Value) -> Result<Value, String> {
    if !matches!(acao, "calcular" | "calcular_varios") {
        return Err(format!("calculo: ação desconhecida: {acao}"));
    }
    let inicio: String = arg(&args, "inicio")?;
    let fim: String = arg(&args, "fim")?;
    match acao {
        "calcular" => json(calcular(ctx.db, arg(&args, "funcionario_id")?, &inicio, &fim)?),
        "calcular_varios" => {
            let ids: Vec<i64> = arg(&args, "funcionario_ids")?;
            json(ids.iter().map(|&f| calcular(ctx.db, f, &inicio, &fim)).collect::<Result<Vec<_>, _>>()?)
        }
        _ => unreachable!(),
    }
}

/// Calcula um funcionário no período (datas "AAAA-MM-DD"), no formato da tela Cálculos.
pub fn calcular(cn: &rusqlite::Connection, funcionario_id: i64, inicio: &str, fim: &str) -> Result<ponto_core::modulo::ResultadoCalculo, String> {
    periodo::calcular(cn, funcionario_id, inicio, fim)
}
