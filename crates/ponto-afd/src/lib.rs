//! Módulo afd do Ponto Livre: importação de AFD (Portarias 1510/671) e de arquivos texto com layout,
//! pipeline de alocação de batidas e edição de marcações do Cartão Ponto / Ponto Diário.

mod afd;
mod comum;
mod edicao;
mod importacao;
pub mod pipeline;

pub use afd::{crc16_kermit, crc16_modbus};
pub use importacao::atualizar_ultimo_nsr;
pub use pipeline::{processar, Registro, Resumo, TipoDoc};

use comum::{config, config_bool, ler_data};
use ponto_core::modulo::{arg, arg_opc, json, Contexto};
use serde_json::{Map, Value};

/// Porta de entrada do módulo (ver `ponto_core::modulo`).
pub fn despachar(ctx: &Contexto, acao: &str, args: Value) -> Result<Value, String> {
    let cn = ctx.db;
    let opc_bool = |nome: &str, chave_config: &str| -> Result<bool, String> {
        Ok(arg_opc::<bool>(&args, nome)?.unwrap_or_else(|| config_bool(cn, chave_config)))
    };
    match acao {
        "importar_afd" => {
            let op = importacao::OpcoesAfd {
                equipamento_id: arg_opc(&args, "equipamento_id")?,
                verificar_crc: arg_opc(&args, "verificar_crc")?
                    .unwrap_or_else(|| !config_bool(cn, "Desativar_Verificacao_AFD_CRC")),
                alocar: opc_bool("alocar", "Alocar_Batidas")?,
                nao_renomear: opc_bool("nao_renomear", "ImpNaoArquivoAFDRenomear")?,
                filtro: arg_opc(&args, "filtro")?.unwrap_or_default(),
            };
            json(importacao::importar_afd(cn, ctx.pasta_dados, &arg::<String>(&args, "caminho")?, op)?)
        }
        "importar_texto" => {
            let op = importacao::OpcoesTexto {
                equipamento_id: arg_opc(&args, "equipamento_id")?,
                alocar: opc_bool("alocar", "Alocar_Batidas")?,
                nao_renomear: opc_bool("nao_renomear", "ImpNaoArquivoRenomear")?,
            };
            // layout: modelo cadastrado, ou o JSON da tela (configs.LayoutArquivoTexto, spec 04 B4.1)
            let layout = match (arg_opc::<i64>(&args, "modelo_id")?, args.get("layout").filter(|v| v.is_object())) {
                (Some(id), _) => importacao::LayoutTexto::do_modelo(cn, id)?,
                (None, Some(l)) => importacao::LayoutTexto::do_json(l),
                (None, None) => {
                    let cfg = config(cn, "LayoutArquivoTexto").and_then(|t| serde_json::from_str::<Value>(&t).ok());
                    importacao::LayoutTexto::do_json(&cfg.ok_or("Você deve configurar o layout do arquivo primeiramente")?)
                }
            };
            let caminho = arg::<String>(&args, "caminho")?;
            json(importacao::importar_texto(cn, ctx.pasta_dados, &caminho, &layout, op)?)
        }
        "rejeitadas_datas" => json(pipeline::rejeitadas_datas(ctx.pasta_dados)),
        "rejeitadas_linhas" => json(pipeline::rejeitadas_linhas(ctx.pasta_dados, &arg::<String>(&args, "data")?)?),
        "previa_afd" => importacao::previa_afd(&arg::<String>(&args, "caminho")?),
        "dia" => edicao::dia(cn, arg(&args, "funcionario_id")?, data(&args, "data")?),
        "salvar_dia" => {
            let valores: Map<String, Value> = arg(&args, "valores")?;
            let motivo: Option<String> = arg_opc(&args, "motivo")?;
            json(edicao::salvar_dia(cn, arg(&args, "funcionario_id")?, data(&args, "data")?, &valores, motivo.as_deref())?)
        }
        "incluir_batida" => json(edicao::incluir_batida(
            cn,
            arg(&args, "funcionario_id")?,
            data(&args, "data")?,
            &arg::<String>(&args, "hora")?,
            &arg::<String>(&args, "motivo")?,
        )?),
        "desconsiderar_batida" => edicao::desconsiderar_batida(cn, arg(&args, "fonte_dados_id")?, &arg::<String>(&args, "motivo")?),
        "realocar" => {
            let n = edicao::realocar(cn, arg(&args, "funcionario_id")?, data(&args, "inicio")?, data(&args, "fim")?)?;
            Ok(serde_json::json!({ "dias_alterados": n }))
        }
        _ => Err(format!("afd: ação desconhecida: {acao}")),
    }
}

fn data(args: &Value, nome: &str) -> Result<chrono::NaiveDate, String> {
    ler_data(&arg::<String>(args, nome)?)
}
