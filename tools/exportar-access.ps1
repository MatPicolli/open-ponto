# Exporta um banco Access (.mdb / psec.dat) para uma pasta com:
#   schema.json        - tabelas, colunas (nome, tipo, tamanho, nulo) e indices
#   <tabela>.jsonl     - uma linha JSON por registro (UTF-8)
# Somente leitura: o banco de origem nunca e alterado.
#
# Os drivers do Access (ODBC e OLE DB Jet 4.0) so existem em 32 bits, por isso
# o script se reabre sozinho no PowerShell 32 bits quando necessario.
#
# Uso: powershell -ExecutionPolicy Bypass -File exportar-access.ps1 -Banco C:\Ponto4\psec.dat -Destino C:\temp\export
param(
  [Parameter(Mandatory = $true)][string]$Banco,
  [Parameter(Mandatory = $true)][string]$Destino
)
$ErrorActionPreference = 'Stop'

if ([Environment]::Is64BitProcess) {
  $ps32 = Join-Path $env:windir 'SysWOW64\WindowsPowerShell\v1.0\powershell.exe'
  & $ps32 -NoProfile -ExecutionPolicy Bypass -File $PSCommandPath -Banco $Banco -Destino $Destino
  exit $LASTEXITCODE
}
if (-not (Test-Path -LiteralPath $Banco)) { throw "Banco nao encontrado: $Banco" }
New-Item -ItemType Directory -Force -Path $Destino | Out-Null

# O laco por registro roda em C# compilado: em PowerShell puro 600 mil linhas levam muitos minutos.
Add-Type -ReferencedAssemblies System.Data, System.Xml, System.Core -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Data;
using System.Data.Odbc;
using System.Data.OleDb;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;

public static class ExportadorAccess {
    static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

    static void Str(StringBuilder sb, string s) {
        sb.Append('"');
        foreach (char c in s) {
            switch (c) {
                case '"': sb.Append("\\\""); break;
                case '\\': sb.Append("\\\\"); break;
                case '\n': sb.Append("\\n"); break;
                case '\r': sb.Append("\\r"); break;
                case '\t': sb.Append("\\t"); break;
                default:
                    if (c < 32) sb.Append("\\u").Append(((int)c).ToString("x4")); else sb.Append(c);
                    break;
            }
        }
        sb.Append('"');
    }

    static void Val(StringBuilder sb, object v) {
        if (v == null || v is DBNull) sb.Append("null");
        else if (v is bool) sb.Append((bool)v ? "true" : "false");
        else if (v is DateTime) sb.Append('"').Append(((DateTime)v).ToString("yyyy-MM-ddTHH:mm:ss", Inv)).Append('"');
        else if (v is byte[]) sb.Append("\"base64:").Append(Convert.ToBase64String((byte[])v)).Append('"');
        else if (v is string) Str(sb, (string)v);
        else if (v is double || v is float || v is decimal) sb.Append(Convert.ToDouble(v).ToString("R", Inv));
        else sb.Append(Convert.ToString(v, Inv));
    }

    public static void Exportar(string banco, string destino, Action<string> log) {
        var utf8 = new UTF8Encoding(false);
        using (var cn = new OdbcConnection("Driver={Microsoft Access Driver (*.mdb)};Dbq=" + banco + ";ReadOnly=1;Exclusive=0"))
        using (var ole = new OleDbConnection("Provider=Microsoft.Jet.OLEDB.4.0;Data Source=" + banco + ";Mode=Read")) {
            cn.Open();
            ole.Open();
            var tabelas = cn.GetSchema("Tables").Rows.Cast<DataRow>()
                .Where(r => (string)r["TABLE_TYPE"] == "TABLE").Select(r => (string)r["TABLE_NAME"]).OrderBy(t => t).ToList();
            var colunas = cn.GetSchema("Columns").Rows.Cast<DataRow>().ToList();
            // O driver ODBC do Access nao lista indices; o OLE DB Jet 4.0 lista.
            var indices = ole.GetOleDbSchemaTable(OleDbSchemaGuid.Indexes, null).Rows.Cast<DataRow>().ToList();
            var schema = new List<string>();

            foreach (var t in tabelas) {
                var sb = new StringBuilder();
                sb.Append("{\"tabela\":"); Str(sb, t);
                var cols = colunas.Where(c => (string)c["TABLE_NAME"] == t).OrderBy(c => Convert.ToInt32(c["ORDINAL_POSITION"])).ToList();
                var colsJson = cols.Select(c => {
                    var s = new StringBuilder("{\"nome\":"); Str(s, (string)c["COLUMN_NAME"]);
                    s.Append(",\"tipo\":"); Str(s, (string)c["TYPE_NAME"]);
                    s.Append(",\"tamanho\":").Append(Convert.ToInt32(c["COLUMN_SIZE"]));
                    s.Append(",\"nulo\":").Append((string)c["IS_NULLABLE"] == "YES" ? "true" : "false").Append('}');
                    return s.ToString();
                });
                var idxJson = indices.Where(i => (string)i["TABLE_NAME"] == t && !(i["INDEX_NAME"] is DBNull))
                    .GroupBy(i => (string)i["INDEX_NAME"]).Select(g => {
                        var first = g.First();
                        var s = new StringBuilder("{\"nome\":"); Str(s, g.Key);
                        s.Append(",\"primaria\":").Append(Convert.ToBoolean(first["PRIMARY_KEY"]) ? "true" : "false");
                        s.Append(",\"unico\":").Append(Convert.ToBoolean(first["UNIQUE"]) ? "true" : "false");
                        s.Append(",\"colunas\":[");
                        s.Append(string.Join(",", g.OrderBy(i => Convert.ToInt32(i["ORDINAL_POSITION"])).Select(i => { var x = new StringBuilder(); Str(x, (string)i["COLUMN_NAME"]); return x.ToString(); })));
                        s.Append("]}");
                        return s.ToString();
                    });

                long n = 0;
                using (var w = new StreamWriter(Path.Combine(destino, t + ".jsonl"), false, utf8))
                using (var cmd = cn.CreateCommand()) {
                    cmd.CommandText = "SELECT * FROM [" + t + "]";
                    using (var r = cmd.ExecuteReader()) {
                        var nomes = new string[r.FieldCount];
                        for (int i = 0; i < r.FieldCount; i++) { var x = new StringBuilder(); Str(x, r.GetName(i)); nomes[i] = x.ToString(); }
                        var linha = new StringBuilder();
                        while (r.Read()) {
                            linha.Clear().Append('{');
                            for (int i = 0; i < r.FieldCount; i++) {
                                if (i > 0) linha.Append(',');
                                linha.Append(nomes[i]).Append(':');
                                Val(linha, r.GetValue(i));
                            }
                            linha.Append('}');
                            w.WriteLine(linha.ToString());
                            n++;
                        }
                    }
                }
                sb.Append(",\"linhas\":").Append(n);
                sb.Append(",\"colunas\":[").Append(string.Join(",", colsJson)).Append(']');
                sb.Append(",\"indices\":[").Append(string.Join(",", idxJson)).Append("]}");
                schema.Add(sb.ToString());
                log(string.Format("{0,-40} {1,10} linhas", t, n));
            }
            File.WriteAllText(Path.Combine(destino, "schema.json"), "[" + string.Join(",\n", schema) + "]", utf8);
        }
    }
}
'@

[ExportadorAccess]::Exportar((Resolve-Path -LiteralPath $Banco).Path, (Resolve-Path -LiteralPath $Destino).Path, [Action[string]] { param($m) Write-Host $m })
Write-Host "Exportacao concluida em $Destino"

