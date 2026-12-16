---
name: daw-verification-harness
description: Unified C++ DSP, RT-safety, Headless CLI, Frontend Vitest/ESLint, and VST3 pluginval verification harness workflows for NeuroMod.
---

# NeuroMod Verification Harness Skill

## Purpose
Use `scripts/run-harness.ps1` to validate C++ real-time invariants, DSP math, headless CLI exports, Frontend type/lint/unit tests, and VST3 compliance in a single command.

## Quick Commands (PowerShell)

### Full Verification Pass
```powershell
pwsh -File scripts/run-harness.ps1
```

### Fast C++ Only (Skip Frontend)
```powershell
pwsh -File scripts/run-harness.ps1 -SkipFrontend
```

### Fast Re-run Without Rebuilding CMake
```powershell
pwsh -File scripts/run-harness.ps1 -SkipBuild
```

## Suites Included
1. **Phase 4 C++ DSP** (`Tests/Verification/test_phase4_creative_dsp_verification.cpp`): Euclidean generator, 3-band crossover, Chebyshev wavefolder, FormantPad2D, NaN/Inf guards, zero-alloc synth voices.
2. **CTest Core/RT/Headless** (`Tests/Verification/test_module_manager_and_headless.cpp`):
   - Suite 1–3: `ModuleManager` DAG, zero-allocation RT loop, lock-free event bus.
   - Suite 4: `BreakSlicerPro` streaming WAV decode & zero-alloc rendering.
   - Suite 5: Headless C99 ABI, `HeadlessDaemon` JSON-RPC 2.0, MIDI export, Zero-UI mode.
   - Suite 6: Play/Stop anti-click micro-fade verification.
   - Suite 7+: Per-track VST3 hosting, Audio Tracks, and Recording Engine verification.
3. **Headless CLI Smoke**: Runs `dsgnrg-cli.exe --generate --export-midi` and verifies non-empty Type-1 SMF output.
4. **Frontend Quality Gate**: `npm run lint` (`--max-warnings 0`), `npm run type-check`, and `npx vitest run`.
5. **VST3 `pluginval` (Optional)**: Automatically runs `pluginval --strictness-level 5` on `NeuroMod.vst3` if `pluginval` is on `PATH`.
