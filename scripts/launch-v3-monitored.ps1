<#
.SYNOPSIS
    Launches the latest NeuroMod v3 binary with unbuffered live runtime logging to runtime.log
    for real-time Antigravity agent troubleshooting (via background task or @runtime.log).
#>
param(
    [string]$Config = "Debug",
    [string]$LogFile = ""
)

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
if ([string]::IsNullOrWhiteSpace($LogFile)) {
    $LogFile = Join-Path $RepoRoot "daw_debug.log"
}

$v3Dir = Join-Path $RepoRoot "build_v3\NeuroModV3_Tracktion_artefacts\$Config"
$exe = Get-ChildItem -Path $v3Dir -Filter "NeuroMod v3*.exe" -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1

if (-not $exe) {
    Write-Error "No NeuroMod v3*.exe found in $v3Dir. Run .\harness.bat v3-build first."
    exit 1
}

$env:NEUROMOD_RUNTIME_LOG = $LogFile
Write-Host "[launch-v3-monitored] Starting $($exe.Name)" -ForegroundColor Cyan
Write-Host "[launch-v3-monitored] Live runtime log: $LogFile" -ForegroundColor Green

& $exe.FullName 2>&1 | ForEach-Object {
    $line = "$_"
    Write-Host $line
}
