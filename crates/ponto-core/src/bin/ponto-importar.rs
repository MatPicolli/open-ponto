//! Linha de comando: importa uma exportação do sistema antigo para um SQLite novo.
//! Uso: ponto-importar <pasta-exportada> <arquivo.db>
use std::path::Path;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() != 3 {
        eprintln!("uso: ponto-importar <pasta-exportada> <arquivo.db>");
        std::process::exit(2);
    }
    let destino = Path::new(&args[2]);
    if destino.exists() {
        eprintln!("{} já existe; escolha um arquivo novo para não sobrescrever dados", destino.display());
        std::process::exit(1);
    }
    let mut cn = rusqlite::Connection::open(destino).expect("abrir banco de destino");
    match ponto_core::migracao::importar(Path::new(&args[1]), &mut cn) {
        Ok(t) => println!("{} tabelas, {} registros importados", t.len(), t.iter().map(|x| x.linhas).sum::<u64>()),
        Err(e) => {
            drop(cn);
            let _ = std::fs::remove_file(destino);
            eprintln!("falha: {e}");
            std::process::exit(1);
        }
    }
}
