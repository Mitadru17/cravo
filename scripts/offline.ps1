# Cravo offline demo. Online preparation: .\scripts\offline.ps1 -Prepare
# Offline launch (no package installation): .\scripts\offline.ps1
[CmdletBinding()]
param(
    [switch]$Prepare,
    [switch]$Preflight
)
$ErrorActionPreference = "Stop"
if ($Prepare -and $Preflight) { throw "Choose -Prepare or -Preflight, not both." }

$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Api = Join-Path $Root "apps\api"
$Web = Join-Path $Root "apps\web"
$State = Join-Path $Root ".cravo-offline"
$Python = Join-Path $Api ".venv\Scripts\python.exe"
$Next = Join-Path $Web "node_modules\next\dist\bin\next"
$Build = Join-Path $Web ".next-offline"
$Marker = Join-Path $Build "cravo-offline-ready.txt"

# Explicit local-only mode; do not reuse the normal deployment's DB or secrets.
$env:CRAVO_OFFLINE = "1"
$env:CRAVO_OFFLINE_DB = Join-Path $State "cravo.db"
$env:CRAVO_ENV = "development"
$env:CRAVO_ORIGINS = "http://127.0.0.1:3000,http://localhost:3000"
$env:CRAVO_API_URL = "http://127.0.0.1:8000"
$env:CRAVO_NEXT_DIST_DIR = ".next-offline"
$env:NEXT_PUBLIC_CRAVO_OFFLINE = "1"
$env:NEXT_TELEMETRY_DISABLED = "1"
$env:PYTHONUTF8 = "1"
$env:PIP_DISABLE_PIP_VERSION_CHECK = "1"
$env:npm_config_update_notifier = "false"
# A hosted deployment must never run offline; leave the app's stricter guard in place.
if ($env:VERCEL -eq "1" -or $env:VERCEL_ENV -in @("production", "preview")) {
    throw "Use this script on your local computer, not a Vercel deployment."
}

function Require-Command($Name, $Hint) {
    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
        throw "Missing $Name. $Hint"
    }
}
function Run-Native($Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program failed (exit $LASTEXITCODE)." }
}
function Test-FreePort([int]$Port) {
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Port)
    try { $listener.Start() }
    catch { throw "Port $Port is already in use. Close the existing local server, then retry." }
    finally { $listener.Stop() }
}

Require-Command "node" "Install Node.js 22 or newer tonight."
$NodeMajor = (& node -p "process.versions.node.split('.')[0]")
if ([int]$NodeMajor -lt 22) { throw "Node.js 22 or newer is required." }
New-Item -ItemType Directory -Force -Path $State | Out-Null

if ($Prepare) {
    Require-Command "uv" "Install uv before preparation: https://docs.astral.sh/uv/getting-started/installation/"
    Require-Command "npm.cmd" "Install Node.js with npm."
    Write-Host "Preparing locked dependencies and the offline build (internet required for this step)..."
    Remove-Item Env:UV_OFFLINE -ErrorAction SilentlyContinue
    Remove-Item Env:npm_config_offline -ErrorAction SilentlyContinue
    Push-Location $Api
    try { Run-Native "uv" @("sync", "--locked") } finally { Pop-Location }
    Push-Location $Web
    try {
        Run-Native "npm.cmd" @("ci", "--include=dev", "--no-audit", "--no-fund")
        if (Test-Path $Marker) { Remove-Item $Marker -Force }
        Run-Native "npm.cmd" @("run", "build")
        Set-Content -LiteralPath $Marker -Value "Offline production build ready" -Encoding ASCII
    } finally { Pop-Location }
}

if (-not (Test-Path -LiteralPath $Python) -or -not (Test-Path -LiteralPath $Next) -or
    -not (Test-Path -LiteralPath (Join-Path $Build "BUILD_ID")) -or -not (Test-Path -LiteralPath $Marker)) {
    throw "Offline environment is not prepared. While online, run .\scripts\offline.ps1 -Prepare."
}
$env:UV_OFFLINE = "1"
$env:npm_config_offline = "true"

# Run the already-installed interpreter directly. uv/pip/npm never resolve or
# install dependencies during preflight or launch.
Push-Location $Api
try {
    Run-Native $Python @("-c", "from zoneinfo import ZoneInfo; from cravo.config import OFFLINE, engine; assert OFFLINE and engine.dialect.name == 'sqlite'; ZoneInfo('Asia/Kolkata'); print('Offline SQLite and IST ready')")
    Run-Native $Python @("-m", "alembic", "upgrade", "head")
    Run-Native $Python @("-m", "cravo.seed")
} finally { Pop-Location }

if ($Prepare -or $Preflight) {
    Write-Host "Ready. Run .\scripts\offline.ps1 to start both local servers."
    Write-Host "Test it tonight with Wi-Fi switched off."
    exit 0
}

Test-FreePort 8000
Test-FreePort 3000
$backend = Start-Process -FilePath $Python -ArgumentList @("-m","uvicorn","cravo.main:app","--host","127.0.0.1","--port","8000") -WorkingDirectory $Api -NoNewWindow -PassThru
try {
    $healthy = $false
    for ($attempt = 0; $attempt -lt 45; $attempt++) {
        if ($backend.HasExited) { throw "Cravo's local API exited. Review its terminal output." }
        try {
            $health = Invoke-RestMethod -Uri "http://127.0.0.1:8000/health" -TimeoutSec 2
            if ($health.status -eq "ok" -and $health.offline -eq $true) { $healthy = $true; break }
        } catch { Start-Sleep -Milliseconds 500 }
    }
    if (-not $healthy) { throw "The offline API did not become ready." }
    Write-Host "Offline Cravo is ready at http://127.0.0.1:3000 (open in your browser)."
    Write-Host "Choose Try the demo. No internet or Supabase is used. Ctrl+C stops the servers."
    Push-Location $Web
    try { Run-Native "node" @($Next, "start", "--hostname", "127.0.0.1", "--port", "3000") }
    finally { Pop-Location }
} finally {
    if (-not $backend.HasExited) { Stop-Process -Id $backend.Id -ErrorAction SilentlyContinue }
}
