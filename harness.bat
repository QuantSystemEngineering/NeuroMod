@echo off
setlocal enabledelayedexpansion

set "CMD=%~1"
if "%CMD%"=="" set "CMD=check"

where pwsh >nul 2>nul
if %errorlevel%==0 (
    set "PS=pwsh"
) else (
    set "PS=powershell"
)

if /i "%CMD%"=="check" (
    echo [harness.bat] Running fast verification check...
    %PS% -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\run-harness.ps1" -SkipBuild -SkipPluginval
    exit /b !errorlevel!
)

if /i "%CMD%"=="cpp" (
    echo [harness.bat] Running C++ DSP + CTest + CLI verification...
    %PS% -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\run-harness.ps1" -SkipFrontend -SkipPluginval
    exit /b !errorlevel!
)

if /i "%CMD%"=="full" (
    echo [harness.bat] Running full verification harness...
    %PS% -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\run-harness.ps1"
    exit /b !errorlevel!
)

if /i "%CMD%"=="build" (
    echo [harness.bat] Building Frontend dist + Standalone + VST3 + CLI...
    %PS% -NoProfile -ExecutionPolicy Bypass -Command "Push-Location '%~dp0Frontend\Web'; npm run build; $ec=$LASTEXITCODE; Pop-Location; if ($ec -ne 0) { exit $ec }; foreach ($d in @('%~dp0build\DSGNRGMidiComposer_artefacts\Debug\Standalone\dist','%~dp0build\DSGNRGMidiComposer_artefacts\Debug\VST3\dist')) { if (Test-Path $d) { Remove-Item -Recurse -Force $d }; Copy-Item -Recurse -Force '%~dp0Frontend\Web\dist' $d }; cmake --build '%~dp0build' --target DSGNRGMidiComposer_Standalone DSGNRGMidiComposer_VST3 dsgnrg-cli --config Debug -- /m"
    exit /b !errorlevel!
)

if /i "%CMD%"=="v3" (
    echo [harness.bat] Running NeuroMod v3 Tracktion Engine verification...
    %PS% -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\run-v3-harness.ps1" -SkipBuild
    exit /b !errorlevel!
)

if /i "%CMD%"=="v3-build" (
    echo [harness.bat] Building NeuroMod v3 + syncing Frontend dist...
    %PS% -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\run-v3-harness.ps1" -SyncDist
    exit /b !errorlevel!
)

echo Usage: harness.bat [check^|cpp^|full^|build^|v3^|v3-build]
exit /b 1
