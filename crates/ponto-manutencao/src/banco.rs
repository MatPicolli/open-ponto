//! Banco de dados: cópia de segurança, restauração, compactação e importação do sistema antigo
//! (spec 06 §14).

use crate::util::{self, data};
use chrono::{Datelike, NaiveDate};
use ponto_core::modulo::{arg, arg_opc, Contexto};
use rusqlite::{Connection, OpenFlags};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

const DIAS: [&str; 7] = ["segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado", "domingo"];

/// Tabelas filtradas no backup por período e a coluna de data de cada uma.
const TABELAS_PERIODO: [(&str, &str); 10] = [
    ("batidas", "data"),
    ("fonte_dados", "data"),
    ("abonos_parciais", "data"),
    ("eventos_registros", "data"),
    ("calculos", "data"),
    ("observacoes", "data"),
    ("sobre_aviso", "data"),
    ("horas_espera", "data"),
    ("registros_funcoes", "data"),
    ("logs", "data_hora"),
];

fn erro(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn pasta_backups(ctx: &Contexto) -> PathBuf {
    ctx.pasta_dados.join("Backups")
}

/// Tamanho do banco em disco, incluindo o arquivo de log WAL.
fn tamanho(caminho: &Path) -> u64 {
    let wal = PathBuf::from(format!("{}-wal", caminho.display()));
    [caminho, wal.as_path()].iter().filter_map(|p| std::fs::metadata(p).ok()).map(|m| m.len()).sum()
}

/// `{caminho_db, pasta_dados, pasta_backups, tamanho_bytes}` para as telas.
pub fn info(ctx: &Contexto) -> Result<Value, String> {
    Ok(json!({
        "caminho_db": ctx.caminho_db.display().to_string(),
        "pasta_dados": ctx.pasta_dados.display().to_string(),
        "pasta_backups": pasta_backups(ctx).display().to_string(),
        "tamanho_bytes": tamanho(ctx.caminho_db),
    }))
}

/// Cópia consistente do banco aberto (VACUUM INTO), sobrescrevendo `destino` se pedido.
pub(crate) fn copiar(cn: &Connection, destino: &Path) -> Result<(), String> {
    let tmp = PathBuf::from(format!("{}.tmp", destino.display()));
    let _ = std::fs::remove_file(&tmp);
    cn.execute("VACUUM INTO ?1", [tmp.display().to_string()]).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        erro(e)
    })?;
    std::fs::rename(&tmp, destino).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("não foi possível gravar {}: {e}", destino.display())
    })
}

/// Apaga, na cópia, os registros com data fora do período e compacta.
fn filtrar_periodo(copia: &Path, ini: NaiveDate, fim: NaiveDate) -> Result<(), String> {
    let cn = Connection::open(copia).map_err(erro)?;
    let (a, b) = (ini.format("%Y-%m-%d").to_string(), fim.format("%Y-%m-%d").to_string());
    for (t, c) in TABELAS_PERIODO {
        if ponto_core::db::colunas(&cn, t).is_ok_and(|cols| cols.iter().any(|(n, _)| n == c)) {
            cn.execute(&format!("DELETE FROM \"{t}\" WHERE substr(\"{c}\", 1, 10) < ?1 OR substr(\"{c}\", 1, 10) > ?2"), [&a, &b])
                .map_err(erro)?;
        }
    }
    if ponto_core::db::colunas(&cn, "justificativas_lancadas").is_ok() {
        cn.execute("DELETE FROM justificativas_lancadas WHERE substr(data_fim, 1, 10) < ?1 OR substr(data_inicio, 1, 10) > ?2", [&a, &b])
            .map_err(erro)?;
    }
    cn.execute_batch("VACUUM").map_err(erro)
}

/// `backup {destino_pasta?, nome?, inicio?, fim?, substituir?, automatico?, agora?}`
/// → `{arquivo}` ou `{existe: true, arquivo}` quando o arquivo existe e `substituir` não veio.
/// Nome padrão `Ponto_AAAA-MM-DD.bak`; `automatico` usa o rodízio `Ponto_<dia-da-semana>.bak` e sobrescreve.
pub fn backup(ctx: &Contexto, args: &Value) -> Result<Value, String> {
    let agora = util::agora(args)?;
    let pasta = arg_opc::<String>(args, "destino_pasta")?.filter(|s| !s.trim().is_empty()).map(PathBuf::from).unwrap_or_else(|| pasta_backups(ctx));
    let automatico = arg_opc::<bool>(args, "automatico")?.unwrap_or(false);
    let nome = match arg_opc::<String>(args, "nome")?.filter(|s| !s.trim().is_empty()) {
        Some(n) => n,
        None if automatico => format!("Ponto_{}.bak", DIAS[agora.weekday().num_days_from_monday() as usize]),
        None => format!("Ponto_{}.bak", agora.format("%Y-%m-%d")),
    };
    if nome.contains(['/', '\\', ':']) {
        return Err(format!("Nome de arquivo inválido: {nome}"));
    }
    let periodo = match (arg_opc::<String>(args, "inicio")?, arg_opc::<String>(args, "fim")?) {
        (Some(i), Some(f)) if !i.is_empty() && !f.is_empty() => {
            let (i, f) = (data(&i)?, data(&f)?);
            if i > f {
                return Err("Período inválido: a data inicial é maior que a final.".into());
            }
            Some((i, f))
        }
        (Some(i), _) | (_, Some(i)) if !i.is_empty() => return Err("Preencha as duas datas do período ou nenhuma.".into()),
        _ => None,
    };
    std::fs::create_dir_all(&pasta).map_err(|e| format!("não foi possível criar a pasta {}: {e}", pasta.display()))?;
    let arquivo = pasta.join(&nome);
    if arquivo.exists() && !automatico && !arg_opc::<bool>(args, "substituir")?.unwrap_or(false) {
        return Ok(json!({ "existe": true, "arquivo": arquivo.display().to_string() }));
    }
    match periodo {
        None => copiar(ctx.db, &arquivo)?,
        Some((i, f)) => {
            // Filtra numa cópia temporária para nunca deixar um backup pela metade no lugar do bom.
            let tmp = pasta.join(format!("{nome}.parcial"));
            copiar(ctx.db, &tmp)?;
            if let Err(e) = filtrar_periodo(&tmp, i, f) {
                let _ = std::fs::remove_file(&tmp);
                return Err(e);
            }
            std::fs::rename(&tmp, &arquivo).map_err(erro)?;
        }
    }
    gravar_config(ctx.db, "Bac_Data", &util::br(agora.date()))?;
    Ok(json!({ "arquivo": arquivo.display().to_string() }))
}

pub(crate) fn gravar_config(cn: &Connection, nome: &str, valor: &str) -> Result<(), String> {
    if cn.execute("UPDATE configs SET valor = ?2 WHERE nome = ?1", [nome, valor]).map_err(erro)? == 0 {
        cn.execute("INSERT INTO configs (nome, valor) VALUES (?1, ?2)", [nome, valor]).map_err(erro)?;
    }
    Ok(())
}

/// Confere se o arquivo é um banco deste sistema (SQLite íntegro com as tabelas principais).
fn validar_banco(arquivo: &Path) -> Result<Connection, String> {
    let invalido = || format!("{} não é um banco de dados deste sistema.", arquivo.display());
    if !arquivo.is_file() {
        return Err(format!("Arquivo não encontrado: {}", arquivo.display()));
    }
    let cn = Connection::open_with_flags(arquivo, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|_| invalido())?;
    let n: i64 = cn
        .query_row(
            "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name IN ('configs', 'funcionarios', 'horarios', 'batidas', 'fonte_dados')",
            [],
            |r| r.get(0),
        )
        .map_err(|_| invalido())?;
    if n != 5 {
        return Err(invalido());
    }
    let ok: String = cn.query_row("PRAGMA quick_check", [], |r| r.get(0)).map_err(erro)?;
    if ok != "ok" {
        return Err(format!("O arquivo {} está danificado: {ok}", arquivo.display()));
    }
    Ok(cn)
}

fn pendente(caminho_db: &Path) -> PathBuf {
    PathBuf::from(format!("{}.restaurar", caminho_db.display()))
}

/// `restaurar {arquivo, agora?}` → `{ok, reiniciar: true, backup_anterior, pendente}`.
/// O banco aberto não pode ser trocado em uso: a cópia validada fica em `<banco>.restaurar`
/// e é aplicada por [`aplicar_restauracao_pendente`] na próxima abertura do app.
pub fn restaurar(ctx: &Contexto, args: &Value) -> Result<Value, String> {
    let arquivo = PathBuf::from(arg::<String>(args, "arquivo")?);
    let origem = validar_banco(&arquivo)?;
    let agora = util::agora(args)?;
    let pasta = pasta_backups(ctx);
    std::fs::create_dir_all(&pasta).map_err(erro)?;
    let anterior = pasta.join(format!("Ponto_antes_restauracao_{}.bak", agora.format("%Y%m%d-%H%M%S")));
    copiar(ctx.db, &anterior)?;
    let destino = pendente(ctx.caminho_db);
    copiar(&origem, &destino)?;
    Ok(json!({
        "ok": true,
        "reiniciar": true,
        "backup_anterior": anterior.display().to_string(),
        "pendente": destino.display().to_string(),
    }))
}

/// Para o app chamar na inicialização, ANTES de abrir o banco: se existe `<banco>.restaurar`,
/// ele substitui o banco (descartando os arquivos -wal/-shm antigos). Devolve true se trocou.
pub fn aplicar_restauracao_pendente(caminho_db: &Path) -> std::io::Result<bool> {
    let p = pendente(caminho_db);
    if !p.is_file() {
        return Ok(false);
    }
    for ext in ["-wal", "-shm"] {
        match std::fs::remove_file(format!("{}{ext}", caminho_db.display())) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e),
            _ => {}
        }
    }
    std::fs::rename(&p, caminho_db)?;
    Ok(true)
}

/// `compactar {}` → `{antes_bytes, depois_bytes}`. Verifica a integridade antes.
pub fn compactar(ctx: &Contexto) -> Result<Value, String> {
    let antes = tamanho(ctx.caminho_db);
    let ok: String = ctx.db.query_row("PRAGMA integrity_check", [], |r| r.get(0)).map_err(erro)?;
    if ok != "ok" {
        return Err(format!("O banco de dados tem problemas de integridade; a compactação foi cancelada.\n{ok}"));
    }
    ctx.db.execute_batch("VACUUM; PRAGMA optimize;").map_err(erro)?;
    // Esvazia o WAL para o tamanho refletir o arquivo compactado.
    ctx.db.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(())).map_err(erro)?;
    Ok(json!({ "antes_bytes": antes, "depois_bytes": tamanho(ctx.caminho_db) }))
}

/// Procura `tools/exportar-access.ps1` a partir do executável e da pasta atual (instalado como
/// recurso ou rodando do repositório).
fn localizar_script() -> Option<PathBuf> {
    let mut bases: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        bases.extend(exe.ancestors().skip(1).map(Path::to_path_buf));
    }
    if let Ok(cwd) = std::env::current_dir() {
        bases.extend(cwd.ancestors().map(Path::to_path_buf));
    }
    bases.into_iter().flat_map(|b| [b.join("tools/exportar-access.ps1"), b.join("resources/tools/exportar-access.ps1")]).find(|p| p.is_file())
}

fn pasta_temporaria() -> PathBuf {
    let n = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or_default();
    std::env::temp_dir().join(format!("ponto-livre-importacao-{}-{n}", std::process::id()))
}

/// Importa uma pasta exportada para um banco NOVO, gravando em `.tmp` e renomeando no fim.
pub fn importar_pasta(pasta: &Path, novo_banco: &Path) -> Result<Vec<ponto_core::migracao::TabelaImportada>, String> {
    if novo_banco.exists() {
        return Err(format!("{} já existe. Escolha um arquivo novo para não sobrescrever dados.", novo_banco.display()));
    }
    let tmp = PathBuf::from(format!("{}.tmp", novo_banco.display()));
    let _ = std::fs::remove_file(&tmp);
    let r = (|| {
        let mut cn = Connection::open(&tmp).map_err(erro)?;
        let t = ponto_core::migracao::importar(pasta, &mut cn).map_err(erro)?;
        cn.close().map_err(|(_, e)| e.to_string())?;
        Ok(t)
    })();
    match r {
        Ok(t) => {
            std::fs::rename(&tmp, novo_banco).map_err(erro)?;
            Ok(t)
        }
        Err(e) => {
            let _ = std::fs::remove_file(&tmp);
            Err(e)
        }
    }
}

/// `importar_legado {arquivo_access, novo_banco, script?}` → `{tabelas, registros, novo_banco, log}`.
/// Exporta o banco Access com o script PowerShell para uma pasta temporária (apagada no fim:
/// contém dados pessoais) e importa num SQLite novo. Nunca sobrescreve arquivo existente.
/// Depois traz o que o sistema antigo guardava fora do banco (ver `importar_arquivos_legado`).
pub fn importar_legado(ctx: &Contexto, args: &Value) -> Result<Value, String> {
    let access = PathBuf::from(arg::<String>(args, "arquivo_access")?);
    let novo = PathBuf::from(arg::<String>(args, "novo_banco")?);
    if !access.is_file() {
        return Err(format!("Arquivo não encontrado: {}", access.display()));
    }
    if novo.exists() {
        return Err(format!("{} já existe. Escolha um arquivo novo para não sobrescrever dados.", novo.display()));
    }
    let script = match arg_opc::<String>(args, "script")? {
        Some(s) => PathBuf::from(s),
        None => localizar_script().ok_or("Não foi encontrado o exportador tools/exportar-access.ps1.")?,
    };
    if let Some(p) = novo.parent().filter(|p| !p.as_os_str().is_empty()) {
        std::fs::create_dir_all(p).map_err(erro)?;
    }
    let tmp = pasta_temporaria();
    std::fs::create_dir_all(&tmp).map_err(erro)?;
    let r = exportar_e_importar(&script, &access, &tmp, &novo);
    let _ = std::fs::remove_dir_all(&tmp);
    let mut r = r?;
    let pasta_legado = access.parent().unwrap_or(Path::new("."));
    let extras = importar_arquivos_legado(pasta_legado, &novo, ctx.pasta_dados)?;
    if let Some(log) = r["log"].as_array_mut() {
        log.extend(extras.into_iter().map(Value::from));
    }
    Ok(r)
}

/// Configurações e históricos que o sistema antigo guardava fora do banco, ao lado do `.dat`:
/// - `Prisma/NNNNN.cfg` (NNNNN = código do equipamento): configuração da comunicação com o relógio
///   (porta, último NSR, usuário/senha quando houver), copiada para `equipamentos.config` se vazio;
/// - `Recebidos/` (AFDs coletados), `Rej-Seg/` e `Rej - *.txt` (batidas rejeitadas), copiados para
///   a pasta de dados sem sobrescrever nada.
fn importar_arquivos_legado(legado: &Path, novo_banco: &Path, pasta_dados: &Path) -> Result<Vec<String>, String> {
    let mut log = Vec::new();
    let cn = Connection::open(novo_banco).map_err(erro)?;
    let equips: Vec<(i64, String)> = {
        let mut st = cn.prepare("SELECT id, COALESCE(codigo, '') FROM equipamentos WHERE COALESCE(config, '') = ''").map_err(erro)?;
        let v = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(erro)?.collect::<Result<Vec<_>, _>>().map_err(erro)?;
        v
    };
    for (id, codigo) in equips {
        let Ok(n) = codigo.trim().parse::<u32>() else { continue };
        let arq = legado.join("Prisma").join(format!("{n:05}.cfg"));
        let Ok(bytes) = std::fs::read(&arq) else { continue };
        // Arquivo em ANSI (cp1252); os valores são ASCII, então Latin-1 basta para não perder nada.
        let texto: String = bytes.iter().map(|&b| b as char).collect();
        cn.execute("UPDATE equipamentos SET config = ?1 WHERE id = ?2", rusqlite::params![texto.trim_end(), id]).map_err(erro)?;
        log.push(format!("Configuração do equipamento código {codigo} importada de {}", arq.display()));
    }
    let mut copiados = 0usize;
    for pasta in ["Recebidos", "Rej-Seg"] {
        copiados += copiar_sem_sobrescrever(&legado.join(pasta), &pasta_dados.join(pasta), |_| true)?;
    }
    copiados += copiar_sem_sobrescrever(legado, pasta_dados, |nome| nome.starts_with("Rej - ") && nome.ends_with(".txt"))?;
    if copiados > 0 {
        log.push(format!("{copiados} arquivos de histórico (recebidos e rejeitados) copiados para {}", pasta_dados.display()));
    }
    Ok(log)
}

fn copiar_sem_sobrescrever(de: &Path, para: &Path, filtro: impl Fn(&str) -> bool) -> Result<usize, String> {
    let Ok(itens) = std::fs::read_dir(de) else { return Ok(0) };
    let mut n = 0;
    for item in itens.flatten() {
        let nome = item.file_name().to_string_lossy().to_string();
        if !item.path().is_file() || !filtro(&nome) {
            continue;
        }
        let destino = para.join(&nome);
        if destino.exists() {
            continue;
        }
        std::fs::create_dir_all(para).map_err(erro)?;
        std::fs::copy(item.path(), &destino).map_err(erro)?;
        n += 1;
    }
    Ok(n)
}

fn exportar_e_importar(script: &Path, access: &Path, tmp: &Path, novo: &Path) -> Result<Value, String> {
    let mut cmd = std::process::Command::new("powershell.exe");
    cmd.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"]).arg(script).arg("-Banco").arg(access).arg("-Destino").arg(tmp);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: sem janela de console piscando
    }
    let saida = cmd.output().map_err(|e| format!("não foi possível executar o PowerShell: {e}"))?;
    let texto = |b: &[u8]| String::from_utf8_lossy(b).lines().map(str::trim_end).filter(|l| !l.is_empty()).map(String::from).collect::<Vec<_>>();
    let mut log = texto(&saida.stdout);
    if !saida.status.success() {
        let mut msg = texto(&saida.stderr);
        msg.append(&mut log);
        let ultimas = &msg[msg.len().saturating_sub(15)..];
        return Err(format!("Falha ao ler o banco do sistema antigo:\n{}", ultimas.join("\n")));
    }
    let tabelas = importar_pasta(tmp, novo)?;
    let registros: u64 = tabelas.iter().map(|t| t.linhas).sum();
    log.push(format!("{} tabelas, {registros} registros importados em {}", tabelas.len(), novo.display()));
    Ok(json!({ "tabelas": tabelas.len(), "registros": registros, "novo_banco": novo.display().to_string(), "log": log }))
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::testes_comum::{ctx_teste, Temp};

    #[test]
    fn traz_config_do_relogio_e_historicos_do_sistema_antigo() {
        let t = Temp::novo();
        let legado = t.0.join("legado");
        std::fs::create_dir_all(legado.join("Prisma")).unwrap();
        std::fs::create_dir_all(legado.join("Recebidos")).unwrap();
        std::fs::write(legado.join("Prisma").join("00001.cfg"), "UltimoNSR=46859\r\nPortaTCP=3000\r\n").unwrap();
        std::fs::write(legado.join("Recebidos").join("01-07-2026 10-23-46.txt"), "afd").unwrap();
        std::fs::write(legado.join("Rej - 19-08-2025.txt"), "rej").unwrap();
        std::fs::write(legado.join("outro.txt"), "x").unwrap();
        let banco = t.caminho_db();
        t.banco().execute_batch("INSERT INTO equipamentos (id, codigo) VALUES (2, '1'), (1, '2');").unwrap();
        let dados = t.0.join("dados");
        let log = importar_arquivos_legado(&legado, &banco, &dados).unwrap();
        let cn = Connection::open(&banco).unwrap();
        let cfg: String = cn.query_row("SELECT config FROM equipamentos WHERE id = 2", [], |r| r.get(0)).unwrap();
        assert!(cfg.contains("UltimoNSR=46859"), "o cfg do código 1 vai para o equipamento de código 1");
        let vazio: Option<String> = cn.query_row("SELECT config FROM equipamentos WHERE id = 1", [], |r| r.get(0)).unwrap();
        assert!(vazio.is_none(), "sem 00002.cfg nada muda");
        assert!(dados.join("Recebidos").join("01-07-2026 10-23-46.txt").is_file());
        assert!(dados.join("Rej - 19-08-2025.txt").is_file());
        assert!(!dados.join("outro.txt").exists());
        assert_eq!(log.len(), 2);
        // repetir não sobrescreve nem duplica
        std::fs::write(dados.join("Rej - 19-08-2025.txt"), "editado").unwrap();
        importar_arquivos_legado(&legado, &banco, &dados).unwrap();
        assert_eq!(std::fs::read_to_string(dados.join("Rej - 19-08-2025.txt")).unwrap(), "editado");
    }

    #[test]
    fn backup_completo_e_por_periodo() {
        let t = Temp::novo();
        let cn = t.banco();
        cn.execute_batch(
            "INSERT INTO batidas (id, funcionario_id, data) VALUES (1, 1, '2026-01-10T00:00:00'), (2, 1, '2026-02-10T00:00:00');
             INSERT INTO justificativas_lancadas (id, funcionario_id, data_inicio, data_fim, justificativa_id)
               VALUES (1, 1, '2025-12-01T00:00:00', '2025-12-31T00:00:00', 1), (2, 1, '2026-01-30T00:00:00', '2026-02-05T00:00:00', 1);",
        )
        .unwrap();
        let calc = |_: &Connection, _: i64, _: &str, _: &str| Err("sem cálculo".to_string());
        let ctx = ctx_teste(&cn, &t, &calc);
        let r = backup(&ctx, &json!({"agora": "2026-03-02T10:00:00"})).unwrap();
        let arq = r["arquivo"].as_str().unwrap();
        assert!(arq.ends_with("Ponto_2026-03-02.bak"));
        assert_eq!(validar_banco(Path::new(arq)).unwrap().query_row("SELECT count(*) FROM batidas", [], |r| r.get::<_, i64>(0)).unwrap(), 2);
        // segundo backup com o mesmo nome: pergunta antes de substituir
        assert_eq!(backup(&ctx, &json!({"agora": "2026-03-02T11:00:00"})).unwrap()["existe"], true);
        let r = backup(&ctx, &json!({"agora": "2026-03-02T11:00:00", "nome": "parcial.bak", "inicio": "2026-01-01", "fim": "2026-01-31"})).unwrap();
        let p = Connection::open(r["arquivo"].as_str().unwrap()).unwrap();
        assert_eq!(p.query_row("SELECT count(*) FROM batidas", [], |r| r.get::<_, i64>(0)).unwrap(), 1);
        assert_eq!(p.query_row("SELECT count(*) FROM justificativas_lancadas", [], |r| r.get::<_, i64>(0)).unwrap(), 1);
        // automático: rodízio por dia da semana (02/03/2026 é segunda-feira)
        let r = backup(&ctx, &json!({"agora": "2026-03-02T18:00:00", "automatico": true})).unwrap();
        assert!(r["arquivo"].as_str().unwrap().ends_with("Ponto_segunda-feira.bak"));
        let bac: String = cn.query_row("SELECT valor FROM configs WHERE nome = 'Bac_Data'", [], |r| r.get(0)).unwrap();
        assert_eq!(bac, "02/03/2026");
        assert!(backup(&ctx, &json!({"nome": "..\\x.bak"})).is_err());
    }

    #[test]
    fn restaurar_valida_e_deixa_pendente() {
        let t = Temp::novo();
        let cn = t.banco();
        let calc = |_: &Connection, _: i64, _: &str, _: &str| Err("sem cálculo".to_string());
        let ctx = ctx_teste(&cn, &t, &calc);
        let lixo = t.0.join("lixo.bak");
        std::fs::write(&lixo, b"nao sou um banco").unwrap();
        assert!(restaurar(&ctx, &json!({"arquivo": lixo.display().to_string()})).is_err());
        let outro = t.0.join("outro.db");
        Connection::open(&outro).unwrap().execute_batch("CREATE TABLE x (a)").unwrap();
        assert!(restaurar(&ctx, &json!({"arquivo": outro.display().to_string()})).unwrap_err().contains("não é um banco"));

        cn.execute("INSERT INTO funcionarios (id, nome) VALUES (1, 'Pessoa Teste')", []).unwrap();
        let bak = backup(&ctx, &json!({"agora": "2026-03-02T10:00:00"})).unwrap()["arquivo"].as_str().unwrap().to_string();
        cn.execute("DELETE FROM funcionarios", []).unwrap();
        let r = restaurar(&ctx, &json!({"arquivo": bak, "agora": "2026-03-02T10:05:00"})).unwrap();
        assert_eq!(r["reiniciar"], true);
        assert!(Path::new(r["backup_anterior"].as_str().unwrap()).is_file());
        drop(cn);
        assert!(aplicar_restauracao_pendente(&t.caminho_db()).unwrap());
        assert!(!aplicar_restauracao_pendente(&t.caminho_db()).unwrap());
        let cn = Connection::open(t.caminho_db()).unwrap();
        assert_eq!(cn.query_row("SELECT count(*) FROM funcionarios", [], |r| r.get::<_, i64>(0)).unwrap(), 1);
    }

    #[test]
    fn compactar_informa_tamanhos() {
        let t = Temp::novo();
        let cn = t.banco();
        cn.execute_batch("CREATE TABLE lixo (x); WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 5000) INSERT INTO lixo SELECT randomblob(200) FROM n; DROP TABLE lixo;").unwrap();
        let calc = |_: &Connection, _: i64, _: &str, _: &str| Err("sem cálculo".to_string());
        let ctx = ctx_teste(&cn, &t, &calc);
        let r = compactar(&ctx).unwrap();
        assert!(r["depois_bytes"].as_u64().unwrap() < r["antes_bytes"].as_u64().unwrap());
    }

    #[test]
    fn importar_pasta_nunca_sobrescreve() {
        let t = Temp::novo();
        let pasta = t.0.join("export");
        std::fs::create_dir_all(&pasta).unwrap();
        std::fs::write(
            pasta.join("schema.json"),
            r#"[{"tabela":"departamentos","linhas":1,"colunas":[{"nome":"id","tipo":"COUNTER","tamanho":10,"nulo":false},{"nome":"descricao","tipo":"VARCHAR","tamanho":50,"nulo":true}],"indices":[{"nome":"PrimaryKey","primaria":true,"unico":true,"colunas":["id"]}]}]"#,
        )
        .unwrap();
        std::fs::write(pasta.join("departamentos.jsonl"), "{\"id\":3,\"descricao\":\"Loja\"}\n").unwrap();
        let novo = t.0.join("novo.db");
        let r = importar_pasta(&pasta, &novo).unwrap();
        assert_eq!(r[0].linhas, 1);
        assert!(novo.is_file() && !t.0.join("novo.db.tmp").exists());
        assert!(importar_pasta(&pasta, &novo).unwrap_err().contains("já existe"));
        // falha na importação não deixa arquivo para trás
        std::fs::write(pasta.join("departamentos.jsonl"), "").unwrap();
        let outro = t.0.join("outro.db");
        assert!(importar_pasta(&pasta, &outro).is_err());
        assert!(!outro.exists() && !t.0.join("outro.db.tmp").exists());
        let cn = t.banco();
        let calc = |_: &Connection, _: i64, _: &str, _: &str| Err("x".to_string());
        let ctx = ctx_teste(&cn, &t, &calc);
        assert!(importar_legado(&ctx, &json!({"arquivo_access": t.0.join("nao-existe.dat").display().to_string(), "novo_banco": "x.db"})).is_err());
    }
}
