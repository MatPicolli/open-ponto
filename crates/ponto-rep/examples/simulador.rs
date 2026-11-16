//! Relógio REP simulado (modelo Hexa) para testar a interface sem equipamento real.
//!
//!     cargo run -p ponto-rep --example simulador --features simulador -- [porta=3000] [registros=200] [atraso_ms=40] [ultimo_nsr_coletado=0]
//!
//! Cadastre um equipamento com IP 127.0.0.1, a mesma porta e tipo 32 e use Enviar e Receber.
//! As marcações geradas usam PIS fictícios: na importação elas aparecem como "não encontrado".
use ponto_rep::simulador::{iniciar_na_porta, linha_afd, Estado};
use std::sync::{Arc, Mutex};

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let num = |i: usize, padrao: u64| a.get(i).and_then(|v| v.parse().ok()).unwrap_or(padrao);
    let (porta, total, atraso, ja) = (num(1, 3000) as u16, num(2, 200) as u32, num(3, 40), num(4, 0) as u32);
    // O relógio guarda tudo desde o NSR 1; `ja` simula as marcações já coletadas antes.
    let registros = (1..=ja + total)
        .map(|n| {
            let (h, m) = (8 + n / 60 % 10, n % 60);
            linha_afd(n, '3', &format!("01112026{h:02}{m:02}{:012}", 900_000_000_000u64 + n as u64))
        })
        .collect();
    let estado = Estado { registros, codigo_fim: 28, papel: ("D".into(), "D".into(), "8000".into()), atraso_ms: atraso, ..Default::default() };
    let porta = iniciar_na_porta(Arc::new(Mutex::new(estado)), porta);
    println!("Relógio simulado em 127.0.0.1:{porta}: {total} marcações novas após o NSR {ja} (atraso {atraso} ms). Ctrl+C para sair.");
    loop {
        std::thread::sleep(std::time::Duration::from_secs(3600));
    }
}
