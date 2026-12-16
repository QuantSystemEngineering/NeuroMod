# Engineering, Build, IPC & Verification Pipelines

## 1. Hybrid C++ / React Build Pipeline
```mermaid
flowchart TD
    Web["Frontend/Web (npm run lint -> tsc -> vitest -> vite build)"] --> Sync["Sync Frontend/Web/dist -> Standalone/dist & VST3/dist"]
    Sync --> CMake["CMake / MSBuild (Visual Studio 17 2022)"]
    CMake --> Exe["NeuroMod.exe + NeuroModPluginScanner.exe"]
    CMake --> Vst3["NeuroMod.vst3 + NeuroModPluginScanner.exe"]
    CMake --> Cli["dsgnrg-cli.exe (DSGNRG_HEADLESS=1)"]
    CMake --> Tests["test_core_headless.exe (CTest Suites 1–9)"]
```

## 2. Unified Verification Harness (`scripts/run-harness.ps1`)
Run `pwsh -File scripts/run-harness.ps1` before every commit or release:
1. **Phase 4 C++ DSP (`g++`)**: Compiles and runs `test_phase4_creative_dsp_verification.cpp` (22 assertions covering Bjorklund Euclidean, 3-band crossover, Chebyshev wavefolder, FormantPad2D, NaN/Inf guards, zero-alloc voices).
2. **CMake + CTest (`test_core_headless.exe`)**: Runs Suites 1–9 (ModuleManager DAG & RT zero-alloc, LockFreeEventBus, BreakSlicerPro, Headless C99/JSON-RPC/MIDI export, Play/Stop anti-click micro-fades, Per-track VST3 PDC/state, AudioTrackEngine WAV import/RT render, RecordingEngine MIDI/Audio capture & metronome).
3. **Headless CLI Smoke**: Executes `dsgnrg-cli.exe --generate --genre neurofunk --bpm 174 --bars 2 --export-midi` and verifies valid Type-1 SMF output.
4. **Frontend Quality Gate**: Runs `npm run lint` (`--max-warnings 0`), `npm run type-check`, and `npx vitest run` (26 files, 169 tests).
5. **VST3 `pluginval` (Optional)**: Runs `pluginval --strictness-level 5` on `NeuroMod.vst3` when `pluginval` is on `PATH`.

## 3. Headless Automation & Server Pipeline
```powershell
# Batch generate MIDI + 24-bit WAV + 8 Stems in CI / server environments
.\build\Debug\dsgnrg-cli.exe --generate --genre neurofunk --bpm 174 --bars 16 --export-midi out.mid --export-wav out.wav --export-stems ./stems

# Start JSON-RPC 2.0 TCP daemon for external AI agents / web backends
.\build\Debug\dsgnrg-cli.exe --daemon --host 127.0.0.1 --port 7890
```
