<#
.SYNOPSIS
    NeuroMod v3 (Tracktion Engine) Verification & Build Harness
.DESCRIPTION
    Verifies Tracktion Engine submodule, builds NeuroModV3_Tracktion, syncs Frontend dist,
    checks V3 C++/DSP invariants, and runs Frontend lint/type-check/Vitest.
#>
param(
    [switch]$SkipBuild,
    [switch]$SkipFrontend,
    [switch]$SyncDist,
    [string]$Config = "Debug"
)

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
Push-Location $RepoRoot

$Results = [System.Collections.ArrayList]::new()
function Record-Result([string]$Name, [bool]$Passed, [string]$Detail) {
    [void]$Results.Add([PSCustomObject]@{ Step = $Name; Status = $(if ($Passed) { "PASS" } else { "FAIL" }); Detail = $Detail })
    $color = if ($Passed) { "Green" } else { "Red" }
    Write-Host ("[{0}] {1} - {2}" -f $(if ($Passed) { "PASS" } else { "FAIL" }), $Name, $Detail) -ForegroundColor $color
}

$OverallOk = $true
try {
    Write-Host "======================================================================" -ForegroundColor Cyan
    Write-Host " NEUROMOD V3 (TRACKTION ENGINE) VERIFICATION HARNESS ($Config)" -ForegroundColor Cyan
    Write-Host "======================================================================" -ForegroundColor Cyan

    # 1. Verify Tracktion Engine dependency & V3 source tree
    Write-Host "`n--- [1/4] Tracktion Engine Submodule & V3 Tree Check ---" -ForegroundColor Yellow
    $teRoot = Join-Path $RepoRoot "third_party\tracktion_engine\modules\tracktion_engine"
    if (-not (Test-Path $teRoot)) {
        throw "Tracktion Engine not found at $teRoot"
    }
    Record-Result "Tracktion Engine Tree" $true "Found tracktion_engine modules"

    # 2. Configure & Build NeuroModV3_Tracktion
    Write-Host "`n--- [2/4] CMake Build (NeuroModV3_Tracktion) ---" -ForegroundColor Yellow
    $buildV3 = Join-Path $RepoRoot "build_v3"
    if (-not $SkipBuild) {
        if (-not (Test-Path (Join-Path $buildV3 "CMakeCache.txt"))) {
            & cmake -S (Join-Path $RepoRoot "Source\TracktionV3") -B $buildV3
            if ($LASTEXITCODE -ne 0) { throw "CMake configure failed for Source/TracktionV3" }
        }
        & cmake --build $buildV3 --target NeuroModV3_Tracktion test_v3_headless_contract --config $Config -- /m
        if ($LASTEXITCODE -ne 0) { throw "CMake build failed for NeuroModV3_Tracktion / test_v3_headless_contract" }
    }
    $v3Dir = Join-Path $buildV3 "NeuroModV3_Tracktion_artefacts\$Config"
    $v3ExeItem = Get-ChildItem -Path $v3Dir -Filter "NeuroMod v3*.exe" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    $v3Exe = if ($v3ExeItem) { $v3ExeItem.FullName } else { Join-Path $v3Dir "NeuroMod v3.13.exe" }
    if (Test-Path $v3Exe) {
        $exeSizeMb = [math]::Round((Get-Item $v3Exe).Length / 1MB, 2)
        Record-Result "NeuroMod v3 Binary" $true "Verified $(Split-Path $v3Exe -Leaf) ($exeSizeMb MB)"
    } else {
        Record-Result "NeuroMod v3 Binary" $false "Missing $v3Exe (run without -SkipBuild)"
        $OverallOk = $false
    }

    # 2b. Headless V3 4-Second Audio & MAGDA-Style DSL Contract Test
    $contractExe = Join-Path $buildV3 "test_v3_headless_contract_artefacts\$Config\test_v3_headless_contract.exe"
    if (Test-Path $contractExe) {
        Write-Host "`n--- [2b/4] Headless V3 4s Audio & DSL Contract Test ---" -ForegroundColor Yellow
        & $contractExe
        if ($LASTEXITCODE -eq 0) {
            Record-Result "V3 Headless Contract" $true "Headless Tracktion + DSL + Undo/Redo + 4s Render passed"
        } else {
            Record-Result "V3 Headless Contract" $false "test_v3_headless_contract exited with $LASTEXITCODE"
            $OverallOk = $false
        }
    }

    # 3. Frontend Build / Lint / Type-Check / Vitest + Optional Dist Sync
    if (-not $SkipFrontend) {
        Write-Host "`n--- [3/4] Frontend Lint, Type-Check & Vitest ---" -ForegroundColor Yellow
        Push-Location (Join-Path $RepoRoot "Frontend\Web")
        try {
            npm run lint
            if ($LASTEXITCODE -ne 0) { throw "ESLint failed" }
            npm run type-check
            if ($LASTEXITCODE -ne 0) { throw "TypeScript type-check failed" }
            npx vitest run
            if ($LASTEXITCODE -ne 0) { throw "Vitest failed" }
            if ($SyncDist) {
                npm run build
                if ($LASTEXITCODE -ne 0) { throw "Frontend npm run build failed" }
                $v3Dist = Join-Path $buildV3 "NeuroModV3_Tracktion_artefacts\$Config\dist"
                if (Test-Path $v3Dist) { Remove-Item -Recurse -Force $v3Dist }
                Copy-Item -Recurse -Force (Join-Path $RepoRoot "Frontend\Web\dist") $v3Dist
                Record-Result "V3 Dist Sync" $true "Synced Frontend/Web/dist -> $v3Dist"
            }
            Record-Result "Frontend Checks" $true "ESLint, tsc, and Vitest passed"
        } finally {
            Pop-Location
        }
    }

    # 4. V3 Static Architecture & RT-Safety Audit Checks
    Write-Host "`n--- [4/4] V3 Architecture & RT-Safety Smoke Audit ---" -ForegroundColor Yellow
    $v3Main = Get-Content (Join-Path $RepoRoot "Source\TracktionV3\NeuroModV3Main.cpp") -Raw
    $v3Plugins = Get-Content (Join-Path $RepoRoot "Source\TracktionV3\Plugins\NeuroModSynthPlugins.h") -Raw
    $warnings = @()
    if ($v3Plugins -match "juce::MidiBuffer\s+midi;") {
        $warnings += "RT-alloc risk: stack juce::MidiBuffer inside applyToBuffer() in NeuroModSynthPlugins.h"
    }
    if ($v3Main -notmatch 'withNativeFunction\("looper') {
        $warnings += "Missing RPC bridge: LiveLooperTracktionPlugin is on master bus but looper RPCs are not wired in NeuroModV3Main.cpp"
    }
    if ($v3Main -notmatch 'loadTracktionEdit') {
        $warnings += "Missing feature: loadTracktionEdit RPC not implemented in NeuroModV3Main.cpp"
    }
    if ($warnings.Count -gt 0) {
        foreach ($w in $warnings) { Write-Host "  [WARN] $w" -ForegroundColor DarkYellow }
        Record-Result "V3 Static Audit" $true "$($warnings.Count) known upgrade warning(s) reported"
    } else {
        Record-Result "V3 Static Audit" $true "Zero V3 audit warnings"
    }
}
catch {
    $OverallOk = $false
    Record-Result "Harness Error" $false $_.Exception.Message
}
finally {
    Pop-Location
}

Write-Host "`n======================================================================" -ForegroundColor Cyan
Write-Host " NEUROMOD V3 HARNESS SUMMARY" -ForegroundColor Cyan
Write-Host "======================================================================" -ForegroundColor Cyan
$Results | Format-Table -AutoSize

if (-not $OverallOk) {
    Write-Host "V3 HARNESS FAILED" -ForegroundColor Red
    exit 1
}
Write-Host "V3 HARNESS PASSED" -ForegroundColor Green
exit 0
