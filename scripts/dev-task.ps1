# Runs the Team Management dev stack for the TeamManagement-Dev autostart.
# Kept as a script so the task action stays short and path-quoting is reliable.
$ErrorActionPreference = 'Continue'

$repo = Split-Path -Parent $PSScriptRoot
$bun = Join-Path $env:USERPROFILE '.bun\bin\bun.exe'
$logDir = Join-Path $env:LOCALAPPDATA 'TeamManagement'
$log = Join-Path $logDir 'dev.log'

New-Item -ItemType Directory -Force -Path $logDir | Out-Null
Set-Location $repo

# Keep the log from growing without bound across logons.
if (Test-Path $log) {
    if ((Get-Item $log).Length -gt 5MB) {
        Move-Item $log "$log.1" -Force
    }
}

function Write-Log([string]$message) {
    "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $message" | Out-File -Append -Encoding utf8 -FilePath $log
}

Write-Log "starting dev stack in $repo"

if (-not (Test-Path $bun)) {
    Write-Log "bun not found at $bun"
    exit 1
}

# dev:restart frees ports 3000-3002 first, so a stale instance can't block startup.
# Piped through Out-File so the log stays UTF-8 text (PowerShell 5.1's *>> writes UTF-16).
& $bun run dev:restart 2>&1 | Out-File -Append -Encoding utf8 -FilePath $log
Write-Log "dev stack exited with code $LASTEXITCODE"
