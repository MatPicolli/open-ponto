//! Ferramenta de desenvolvimento: gera `src/schema.sql` a partir do `schema.json`
//! de uma exportação. Só a estrutura (nomes de tabelas, colunas, índices) vai
//! para o schema; nenhum dado.
//! Uso: ponto-gerar-schema <pasta-exportada>/schema.json > crates/ponto-core/src/schema.sql
fn main() {
    let caminho = std::env::args().nth(1).expect("uso: ponto-gerar-schema <schema.json>");
    let txt = std::fs::read_to_string(caminho).expect("ler schema.json");
    let tabelas: Vec<ponto_core::migracao::TabelaExportada> =
        serde_json::from_str(txt.trim_start_matches('\u{feff}')).expect("schema.json válido");
    println!("-- Schema do Ponto Livre (gerado por ponto-gerar-schema; não editar à mão)");
    for t in &tabelas {
        for sql in ponto_core::migracao::ddl(t) {
            println!("{sql};");
        }
        println!();
    }
}
