use ponto_core::db::{self, Filtro};
use ponto_core::modulo::Contexto;
use rusqlite::Connection;
use serde_json::{Map, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{Emitter, Manager};

/// Estado global: uma única conexão (o sistema roda em um único computador).
pub struct Estado {
    pub db: Mutex<Connection>,
    pub caminho_db: PathBuf,
    pub pasta_dados: PathBuf,
    /// Pedido de cancelamento da operação longa em andamento (ex.: coleta do relógio).
    pub cancelado: AtomicBool,
}

/// Erros chegam à interface como texto em português.
type Res<T> = Result<T, String>;

fn erro(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[tauri::command]
fn db_listar(estado: tauri::State<Estado>, tabela: String, filtro: Option<Filtro>, ordem: Option<String>) -> Res<Vec<Map<String, Value>>> {
    let cn = estado.db.lock().map_err(erro)?;
    db::listar(&cn, &tabela, &filtro.unwrap_or_default(), ordem.as_deref()).map_err(erro)
}

#[tauri::command]
fn db_contar(estado: tauri::State<Estado>, tabela: String, filtro: Option<Filtro>) -> Res<i64> {
    let cn = estado.db.lock().map_err(erro)?;
    db::contar(&cn, &tabela, &filtro.unwrap_or_default()).map_err(erro)
}

#[tauri::command]
fn db_salvar(estado: tauri::State<Estado>, tabela: String, registro: Map<String, Value>) -> Res<Map<String, Value>> {
    let cn = estado.db.lock().map_err(erro)?;
    db::salvar(&cn, &tabela, &registro).map_err(erro)
}

#[tauri::command]
fn db_excluir(estado: tauri::State<Estado>, tabela: String, chave: Filtro) -> Res<usize> {
    let cn = estado.db.lock().map_err(erro)?;
    db::excluir(&cn, &tabela, &chave).map_err(erro)
}

#[tauri::command]
fn db_lote(estado: tauri::State<Estado>, operacoes: Vec<db::Operacao>) -> Res<Vec<Value>> {
    let cn = estado.db.lock().map_err(erro)?;
    db::lote(&cn, &operacoes).map_err(erro)
}

#[tauri::command]
fn db_proximo(estado: tauri::State<Estado>, tabela: String, coluna: String) -> Res<i64> {
    let cn = estado.db.lock().map_err(erro)?;
    db::proximo(&cn, &tabela, &coluna).map_err(erro)
}

/// Pede o cancelamento da operação longa em andamento (não espera o banco: a operação está com ele).
#[tauri::command]
fn cancelar(estado: tauri::State<Estado>) {
    estado.cancelado.store(true, Ordering::Relaxed);
}

#[tauri::command]
fn sistema_caminho_banco(estado: tauri::State<Estado>) -> String {
    estado.caminho_db.display().to_string()
}

/// Porta única para as ações dos módulos: `chamar("calculo", "calcular", {...})`.
/// Roda fora da thread da interface (comunicação com relógio e importações podem demorar).
#[tauri::command]
async fn chamar(app: tauri::AppHandle, modulo: String, acao: String, args: Option<Value>) -> Res<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        let estado = app.state::<Estado>();
        let cn = estado.db.lock().map_err(erro)?;
        estado.cancelado.store(false, Ordering::Relaxed);
        let calcular = |c: &Connection, f: i64, i: &str, fim: &str| ponto_calculo::calcular(c, f, i, fim);
        // Andamento para a interface: evento "progresso" com {modulo, acao, ...dados do módulo}.
        let progresso = |mut dados: Value| {
            if let Some(m) = dados.as_object_mut() {
                m.insert("modulo".into(), Value::from(modulo.as_str()));
                m.insert("acao".into(), Value::from(acao.as_str()));
            }
            let _ = app.emit("progresso", dados);
        };
        let ctx = Contexto {
            db: &cn,
            caminho_db: &estado.caminho_db,
            pasta_dados: &estado.pasta_dados,
            calcular: &calcular,
            progresso: &progresso,
            cancelado: &estado.cancelado,
        };
        let args = args.unwrap_or(Value::Null);
        match modulo.as_str() {
            "calculo" => ponto_calculo::despachar(&ctx, &acao, args),
            "afd" => ponto_afd::despachar(&ctx, &acao, args),
            "rep" => ponto_rep::despachar(&ctx, &acao, args),
            "exportacao" => ponto_exportacao::despachar(&ctx, &acao, args),
            "manutencao" => ponto_manutencao::despachar(&ctx, &acao, args),
            outro => Err(format!("módulo desconhecido: {outro}")),
        }
    })
    .await
    .map_err(erro)?
}

/// Backup automático (Manutenção › Cópia de Segurança › Agendar): confere a cada minuto, a primeira
/// vez 30 s após abrir (um backup atrasado com o app fechado sai nessa primeira conferência).
fn agendar_backup_automatico(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(30));
        loop {
            let mut espera = 60;
            // try_lock: se uma operação longa está com o banco, tenta de novo na próxima volta.
            // O guard é solto no fim do `if let`, nunca durante o sleep.
            if let Ok(cn) = app.state::<Estado>().db.try_lock() {
                // Um pânico aqui envenenaria o Mutex e travaria o banco do app inteiro: vira erro.
                let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| ponto_manutencao::backup_automatico_se_devido(&cn)))
                    .unwrap_or_else(|_| Err("pânico no backup automático".into()));
                if let Err(e) = r {
                    eprintln!("backup automático: {e}");
                    // shortcut: pausa fixa após falha (fica em BackupAutoErro); trocar por backoff se incomodar.
                    espera = 15 * 60;
                }
            }
            std::thread::sleep(Duration::from_secs(espera));
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let pasta = app.path().app_data_dir()?;
            std::fs::create_dir_all(&pasta)?;
            // PONTO_DB permite apontar para outro banco (desenvolvimento, testes).
            let caminho = std::env::var_os("PONTO_DB").map(PathBuf::from).unwrap_or_else(|| pasta.join("ponto.db"));
            // Uma restauração de backup (ou "usar este banco" após importar o sistema antigo)
            // deixa <banco>.restaurar; ela só pode ser trocada antes de o banco ser aberto.
            ponto_manutencao::aplicar_restauracao_pendente(&caminho)?;
            let cn = db::abrir(&caminho)?;
            app.manage(Estado { db: Mutex::new(cn), caminho_db: caminho, pasta_dados: pasta, cancelado: AtomicBool::new(false) });
            agendar_backup_automatico(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![db_listar, db_contar, db_salvar, db_excluir, db_lote, db_proximo, sistema_caminho_banco, chamar, cancelar])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Ponto Livre");
}
