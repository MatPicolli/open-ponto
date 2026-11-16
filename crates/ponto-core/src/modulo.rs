//! Contratos compartilhados entre os módulos (crates `ponto-*`) e o app.
//!
//! Cada módulo expõe uma única função `despachar(ctx, acao, args) -> Result<Value, String>`.
//! O app Tauri tem um só comando, `chamar(modulo, acao, args)`, que encaminha para ela.
//! Assim um módulo novo não precisa mexer em arquivo central nenhum além do `match` do app.

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::atomic::{AtomicBool, Ordering};

/// Resultado do cálculo de um funcionário num período — mesmo formato da tela "Cálculos"
/// do sistema antigo (e do JSON produzido pelo oráculo em `oraculo/`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ResultadoCalculo {
    pub funcionario_id: i64,
    /// "AAAA-MM-DD"
    pub inicio: String,
    pub fim: String,
    /// Todas as colunas, inclusive as invisíveis, na ordem do sistema antigo.
    pub colunas: Vec<ColunaCalculo>,
    /// Linha de totais, alinhada com `colunas` (`None` = célula vazia).
    pub totais: Vec<Option<String>>,
    pub dias: Vec<DiaCalculo>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ColunaCalculo {
    pub nome: String,
    pub invisivel: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DiaCalculo {
    /// "AAAA-MM-DD"
    pub data: String,
    /// false para os dias antes do início (o grid começa na segunda-feira da semana, por causa do DSR).
    pub no_periodo: bool,
    /// Texto de cada célula, alinhado com `colunas` (`None` = vazia).
    pub valores: Vec<Option<String>>,
}

/// Função de cálculo disponibilizada aos módulos que precisam de resultados
/// (exportação para folha, relatórios) sem depender do crate de cálculo.
pub type Calcular<'a> = dyn Fn(&Connection, i64, &str, &str) -> Result<ResultadoCalculo, String> + 'a;

/// O que cada `despachar` recebe.
pub struct Contexto<'a> {
    pub db: &'a Connection,
    /// Caminho do arquivo do banco (backup, compactação).
    pub caminho_db: &'a std::path::Path,
    /// Pasta de dados do app (Recebidos/, Rejeitados/, backups...).
    pub pasta_dados: &'a std::path::Path,
    pub calcular: &'a Calcular<'a>,
    /// Avisa o andamento de uma operação longa à interface, por exemplo
    /// `{"texto": "Recebendo NSR 120, 15 registro(s)...", "atual": 15}`.
    pub progresso: &'a (dyn Fn(Value) + 'a),
    /// Ligado quando o usuário clica em Cancelar; operações longas conferem entre um passo e outro.
    pub cancelado: &'a AtomicBool,
}

/// `progresso` que não faz nada (testes, chamadas sem interface).
pub fn sem_progresso(_: Value) {}

/// `cancelado` que nunca liga (testes, chamadas sem interface).
pub static NUNCA_CANCELADO: AtomicBool = AtomicBool::new(false);

impl Contexto<'_> {
    pub fn foi_cancelado(&self) -> bool {
        self.cancelado.load(Ordering::Relaxed)
    }
}

/// Lê um argumento obrigatório de `args`.
pub fn arg<T: serde::de::DeserializeOwned>(args: &Value, nome: &str) -> Result<T, String> {
    let v = args.get(nome).ok_or_else(|| format!("argumento ausente: {nome}"))?;
    serde_json::from_value(v.clone()).map_err(|e| format!("argumento {nome} inválido: {e}"))
}

/// Lê um argumento opcional (ausente ou null → None).
pub fn arg_opc<T: serde::de::DeserializeOwned>(args: &Value, nome: &str) -> Result<Option<T>, String> {
    match args.get(nome) {
        None | Some(Value::Null) => Ok(None),
        Some(v) => serde_json::from_value(v.clone()).map(Some).map_err(|e| format!("argumento {nome} inválido: {e}")),
    }
}

/// Converte qualquer resultado serializável em `Value` para devolver à interface.
pub fn json<T: Serialize>(v: T) -> Result<Value, String> {
    serde_json::to_value(v).map_err(|e| e.to_string())
}
