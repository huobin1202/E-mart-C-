param(
    [string]$Server = "",
    [string]$DatabaseScript = "..\backend\Data\store_management_full.sql",
    # Database trống: nạp dữ liệu mẫu đầy đủ. Database đã có dữ liệu: giữ nguyên dữ liệu,
    # chỉ sửa dữ liệu mẫu cũ bị lệch và bổ sung dữ liệu thống kê rải theo quý/năm (mỗi bước chạy lại an toàn).
    [switch]$SeedDemoData
)

$ErrorActionPreference = "Stop"
$baseDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$databaseScriptPath = [System.IO.Path]::GetFullPath((Join-Path $baseDir $DatabaseScript))
if (-not (Test-Path -LiteralPath $databaseScriptPath)) {
    throw "SQL script not found: $databaseScriptPath"
}
$demoScripts = @("demo-data-repair.sql", "seed-statistics.sql") | ForEach-Object { Join-Path $baseDir $_ }
foreach ($path in $demoScripts) {
    if ($SeedDemoData -and -not (Test-Path -LiteralPath $path)) { throw "SQL script not found: $path" }
}

if ([string]::IsNullOrWhiteSpace($Server)) {
    foreach ($candidate in @('localhost', 'localhost\SQLEXPRESS', '.')) {
        $probe = [System.Data.SqlClient.SqlConnection]::new("Server=$candidate;Database=master;Integrated Security=True;TrustServerCertificate=True;Encrypt=False;Connect Timeout=2")
        try {
            $probe.Open()
            $Server = $candidate
            break
        } catch {
            # Try the next local instance.
        } finally {
            $probe.Dispose()
        }
    }
    if ([string]::IsNullOrWhiteSpace($Server)) { throw "No local SQL Server found. Specify -Server." }
}

function Invoke-SqlFile([string]$Database, [string]$Path, [bool]$SeedSession = $false) {
    $connection = [System.Data.SqlClient.SqlConnection]::new("Server=$Server;Database=$Database;Integrated Security=True;TrustServerCertificate=True;Encrypt=False;")
    $connection.add_InfoMessage({ param($sender, $e) Write-Host "  $($e.Message)" })
    try {
        $connection.Open()
        if ($SeedSession) {
            $seedCommand = $connection.CreateCommand()
            try {
                $seedCommand.CommandText = "EXEC sys.sp_set_session_context @key=N'emart_seed_demo', @value=1;"
                [void]$seedCommand.ExecuteNonQuery()
            } finally { $seedCommand.Dispose() }
        }
        $scriptText = Get-Content -LiteralPath $Path -Raw -Encoding UTF8
        foreach ($batch in [regex]::Split($scriptText, '(?im)^\s*GO\s*;?\s*$')) {
            if ([string]::IsNullOrWhiteSpace($batch)) { continue }
            $command = $connection.CreateCommand()
            try {
                $command.CommandTimeout = 600
                $command.CommandText = $batch
                [void]$command.ExecuteNonQuery()
            } finally { $command.Dispose() }
        }
    } catch {
        if ($connection.State -eq [System.Data.ConnectionState]::Open) {
            $rollback = $connection.CreateCommand()
            try {
                $rollback.CommandText = 'IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;'
                [void]$rollback.ExecuteNonQuery()
            } finally { $rollback.Dispose() }
        }
        throw
    } finally {
        $connection.Dispose()
    }
}

# Dữ liệu mẫu ban đầu chỉ nạp vào database trống; database đã dùng thì bỏ qua thay vì báo lỗi.
$seedEmptyDatabase = $false
if ($SeedDemoData) {
    $probe = [System.Data.SqlClient.SqlConnection]::new("Server=$Server;Database=master;Integrated Security=True;TrustServerCertificate=True;Encrypt=False;")
    try {
        $probe.Open()
        $command = $probe.CreateCommand()
        $command.CommandText = "SELECT CASE WHEN DB_ID(N'store_management') IS NULL THEN 1 WHEN OBJECT_ID(N'store_management.dbo.users', N'U') IS NULL THEN 1 ELSE 0 END"
        $seedEmptyDatabase = [int]$command.ExecuteScalar() -eq 1
        if (-not $seedEmptyDatabase) {
            $command.CommandText = "SELECT CASE WHEN EXISTS (SELECT 1 FROM store_management.dbo.users) THEN 0 ELSE 1 END"
            $seedEmptyDatabase = [int]$command.ExecuteScalar() -eq 1
        }
    } finally { $probe.Dispose() }
}

Write-Host "Applying canonical schema to SQL Server: $Server"
Invoke-SqlFile "master" $databaseScriptPath $seedEmptyDatabase
Write-Host "Database schema is up to date. Existing business data was preserved."

if ($SeedDemoData) {
    if ($seedEmptyDatabase) { Write-Host "Loaded base demo data into the empty database." }
    else { Write-Host "Database already has data: base demo data skipped." }
    Write-Host "Repairing inconsistent demo data..."
    Invoke-SqlFile "store_management" $demoScripts[0]
    Write-Host "Seeding quarterly/yearly statistics demo data..."
    Invoke-SqlFile "store_management" $demoScripts[1]
    Write-Host "Demo login: admin / admin123"
}
