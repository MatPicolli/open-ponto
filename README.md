# Ponto Livre

Controle de ponto eletrônico **livre e de código aberto** para Windows: cadastros, cartão ponto,
cálculo de horas (extras, adicional noturno, DSR, banco de horas), relatórios, importação de AFD,
comunicação com relógio REP Henry Prisma e exportação para folha de pagamento.

Sem licença, ativação, assinatura ou telemetria. Funciona offline, num único computador.

Feito para substituir um sistema de ponto antigo (VB + Access) mantendo a mesma forma de trabalhar:
as telas seguem o mesmo layout e o banco usa os mesmos nomes de tabelas e colunas, então os dados
antigos podem ser importados.

## Stack

- [Tauri 2](https://tauri.app) + React/TypeScript (interface no estilo clássico do Windows)
- Rust (regras de negócio), SQLite (banco local)

## Estrutura

| Pasta | O quê |
|---|---|
| `src/` | interface: `shell/` (janela principal, menus, janelas MDI, diálogos), `componentes/` (grid, campos, cadastro genérico), `telas/**/*.tela.tsx` (cada tela; registro automático) |
| `src-tauri/` | app Tauri: comandos `db_*` (CRUD genérico) e `chamar(modulo, acao, args)` |
| `crates/ponto-core` | banco (schema, abertura, CRUD), migração do sistema antigo, contratos entre módulos |
| `crates/ponto-calculo` | motor de cálculo |
| `crates/ponto-afd` | importação de AFD/arquivos de coleta e edição de marcações |
| `crates/ponto-rep` | comunicação TCP com o relógio REP |
| `crates/ponto-exportacao` | exportação para folha de pagamento e arquivos fiscais |
| `crates/ponto-manutencao` | backup, compactação, importação do sistema antigo |
| `tools/exportar-access.ps1` | exporta um banco Access antigo para JSON (usado na importação) |

## Desenvolvimento

Requisitos: Rust (stable), Node.js 20+, WebView2 (já vem no Windows 10/11).

```bash
npm install
npm run tauri dev
```

Testes:

```bash
cargo test --workspace
npx tsc --noEmit
```

A variável `PONTO_DB` aponta o app para outro arquivo de banco (útil para testar com uma cópia).

### Importar dados do sistema antigo

```bash
powershell -ExecutionPolicy Bypass -File tools/exportar-access.ps1 -Banco C:\caminho\psec.dat -Destino C:\temp\export
cargo run -p ponto-core --bin ponto-importar -- C:\temp\export C:\caminho\novo\ponto.db
```

## Licença

MIT ou Apache-2.0, à sua escolha.
