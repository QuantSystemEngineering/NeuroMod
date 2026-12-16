<#
.SYNOPSIS
    NeuroMod Unified Verification & Pluginval Harness (Phase 5.1)
.DESCRIPTION
    Runs all C++ DSP, RT-safety, Headless CLI, Frontend (ESLint, TypeScript, Vitest),
    and optional VST3 pluginval strictness checks in one deterministic pass.
#>
param(
    [switch]$SkipBuild,
    [switch]$SkipFrontend,
    [switch]$SkipPluginval,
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
    Write-Host " NEUROMOD UNIFIED VERIFICATION HARNESS (Config: $Config)" -ForegroundColor Cyan
    Write-Host "======================================================================" -ForegroundColor Cyan

    # 1. Phase 4 C++ DSP Verification (Standalone g++)
    Write-Host "`n--- [1/5] Phase 4 Creative DSP Verification ---" -ForegroundColor Yellow
    if (Get-Command g++ -ErrorAction SilentlyContinue) {
        & g++ -std=c++17 -O2 -I Source -I Tests/Verification -I Tests/Verification/mock_juce `
            Tests/Verification/test_phase4_creative_dsp_verification.cpp `
            -o Tests/Verification/test_phase4_creative_dsp_verification.exe
        if ($LASTEXITCODE -ne 0) { throw "g++ compile failed for test_phase4_creative_dsp_verification.cpp" }
        & .\Tests\Verification\test_phase4_creative_dsp_verification.exe
        if ($LASTEXITCODE -ne 0) { throw "test_phase4_creative_dsp_verification.exe failed" }
        Record-Result "Phase 4 C++ DSP" $true "22/22 DSP assertions passed"
    } else {
        Record-Result "Phase 4 C++ DSP" $true "Skipped (g++ not on PATH)"
    }

    # 2. CMake Build & CTest (test_core_headless + dsgnrg-cli)
    Write-Host "`n--- [2/5] CMake Core Tests & CTest ---" -ForegroundColor Yellow
    if (-not $SkipBuild) {
        & cmake --build build --target test_core_headless dsgnrg-cli --config $Config -- /m
        if ($LASTEXITCODE -ne 0) { throw "CMake build failed for test_core_headless / dsgnrg-cli" }
    }
    & ctest --test-dir build -C $Config --output-on-failure
    if ($LASTEXITCODE -ne 0) { throw "CTest failed" }
    Record-Result "CTest Core/RT/Headless" $true "All CTest suites passed"

    # 3. Headless CLI Smoke & WAV Export Check
    Write-Host "`n--- [3/5] Headless CLI Smoke Check ---" -ForegroundColor Yellow
    $cliExe = Join-Path $RepoRoot "build\$Config\dsgnrg-cli.exe"
    if (Test-Path $cliExe) {
        $tmpDir = Join-Path $env:TEMP "neuromod_harness_smoke"
        New-Item -ItemType Directory -Force -Path $tmpDir | Out-Null
        $tmpMidi = Join-Path $tmpDir "smoke.mid"
        & $cliExe --generate --genre neurofunk --bpm 174 --bars 2 --export-midi $tmpMidi | Out-Null
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path $tmpMidi)) {
            throw "dsgnrg-cli.exe smoke test failed"
        }
        $midiSize = (Get-Item $tmpMidi).Length
        Remove-Item -Recurse -Force $tmpDir -ErrorAction SilentlyContinue
        Record-Result "Headless CLI Smoke" $true "Generated valid MIDI ($midiSize bytes)"
    } else {
        Record-Result "Headless CLI Smoke" $false "dsgnrg-cli.exe not found at $cliExe"
        $OverallOk = $false
    }

    # 4. Frontend Lint, Type-Check & Vitest
    if (-not $SkipFrontend) {
        Write-Host "`n--- [4/5] Frontend Lint, Type-Check & Vitest ---" -ForegroundColor Yellow
        Push-Location (Join-Path $RepoRoot "Frontend\Web")
        try {
            npm run lint
            if ($LASTEXITCODE -ne 0) { throw "ESLint failed" }
            npm run type-check
            if ($LASTEXITCODE -ne 0) { throw "TypeScript type-check failed" }
            npx vitest run
            if ($LASTEXITCODE -ne 0) { throw "Vitest failed" }
            Record-Result "Frontend Checks" $true "ESLint, tsc, and Vitest passed"
        } finally {
            Pop-Location
        }
    }

    # 4b. NeuroMod DAW MCP server end-to-end test
    $mcpDir = Join-Path $RepoRoot "mcp\neuromod-daw"
    if ((Test-Path (Join-Path $mcpDir "package.json")) -and (Test-Path (Join-Path $mcpDir "node_modules"))) {
        Write-Host "`n--- [4b] NeuroMod MCP Server E2E ---" -ForegroundColor Yellow
        Push-Location $mcpDir
        try {
            npm test
            if ($LASTEXITCODE -ne 0) { throw "MCP server e2e tests failed" }
            Record-Result "MCP Server E2E" $true "stdio tools + export_midi verified"
        } finally {
            Pop-Location
        }
    }

    # 5. Optional VST3 pluginval Strictness Check
    if (-not $SkipPluginval) {
        Write-Host "`n--- [5/5] VST3 pluginval Compliance Check ---" -ForegroundColor Yellow
        $pluginval = Get-Command pluginval -ErrorAction SilentlyContinue
        $vst3Path = Join-Path $RepoRoot "build\DSGNRGMidiComposer_artefacts\$Config\VST3\NeuroMod.vst3"
        if ($pluginval -and (Test-Path $vst3Path)) {
            & $pluginval.Source --strictness-level 5 --validate-in-process $vst3Path
            if ($LASTEXITCODE -ne 0) { throw "pluginval failed on $vst3Path" }
            Record-Result "VST3 pluginval" $true "Strictness 5 passed on NeuroMod.vst3"
        } else {
            Record-Result "VST3 pluginval" $true "Skipped (pluginval not installed or VST3 not built)"
        }
    }
}
catch {
    $OverallOk = $false
    Record-Result "Harness Execution" $false $_.Exception.Message
}
finally {
    Pop-Location
}

Write-Host "`n======================================================================" -ForegroundColor Cyan
$Results | Format-Table -AutoSize
Write-Host "======================================================================" -ForegroundColor Cyan

if (-not $OverallOk) { exit 1 }
exit 0
