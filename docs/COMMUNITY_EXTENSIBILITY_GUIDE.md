# NeuroMod GDAW — Community Extensibility Guide

NeuroMod GDAW is open-source under **GPL-3.0-or-later** and designed to be patched, scripted, and extended by musicians, sound designers, and DSP engineers.

---

## 1. Extending C++ DSP & Modulation Primitives

All real-time audio code under `Source/DSP/` and `Source/Modules/Synth/` MUST uphold two strict invariants:
1. **Zero-Alloc / Zero-Lock RT Audio Thread**: Never allocate heap memory (`new`, `malloc`, `std::vector::push_back`, `juce::var`) or acquire blocking mutexes in `processBlock()`. Use `std::atomic<T>`, lock-free FIFOs, or wait-free triple buffers.
2. **NaN/Inf & Anti-Click Hygiene**: Guard nonlinearities and ODE integrators with `std::isfinite()`, clamp outputs, and apply 24–32 sample micro-fades on abrupt transitions.

### Adding a New `ModSource`
1. Add the new enum value before `Count` in `Source/DSP/ModulationMatrix.h` (keeping `ModSource` as `uint8_t` so `sizeof(ModSlot) == 8` stays lock-free).
2. Feed values in `Source/PluginProcessor.cpp` via `modMatrix.setSourceValue(...)` or `modMatrix.pushAudioRateTap(...)`.
3. Mirror the exact enum ID in `Frontend/Web/src/types/ModulationMatrixTypes.ts` and add metadata to `MOD_SOURCES`.
4. Add unit tests in `Tests/Verification/test_phase3_adversarial_challenger.cpp` and `Frontend/Web/src/__tests__/ModulationMatrix.spec.ts`.

### Adding a New DSP Stage or Synth Voice
- Place reusable header-only DSP primitives in `Source/DSP/` (see `ChaoticAttractorBank.h`, `VintageHardwareColoration.h`, `ChebyshevWavefolder.h`).
- Place multi-voice instruments in `Source/Modules/Synth/` (see `NeuroReeseVoice.h`, `SubLock808Voice.h`, `BreakSlicerPro.h`).
- Expose parameters over JSON-RPC in `Source/WebPluginEditor.h` and mirror them with simulation fallbacks in `Frontend/Web/src/services/JuceBridge.ts`.

---

## 2. Building Steerable Generative Modules

Every generative extension MUST follow the Manifesto's co-creation boundaries:
- Use `SeededPrng` (`Frontend/Web/src/core/SeededPrng.ts`) or a deterministic C++ PRNG (`uint64_t` seed) so identical seeds produce identical output.
- Expose **Freeze Seed**, **Mutate %**, visible active rules/probabilities, and **Locked Note** human-override precedence.
- Route timeline mutations through `CommandHistory` so every action is undoable (`Ctrl+Z`).

---

## 3. Offline Resilience & Local-First Guarantee

NeuroMod GDAW must remain 100% usable offline without cloud API keys:
- Native C++ synthesis, breakbeat slicing, modulation, mixing, and offline WAV/MIDI rendering require zero network access.
- Optional ML/AI helpers (e.g., `LocalOnnxSidecarService.ts`, `MagentaService.ts`) MUST degrade gracefully to deterministic local DSP fallbacks when offline.

---

## 4. Verification Workflow

Run the unified verification harness before submitting a pull request:
```powershell
# Fast C++ DSP + CTest + Headless CLI + MCP check:
.\harness.bat cpp

# Full C++ + Frontend (ESLint, TypeScript, Vitest) + MCP check:
.\harness.bat check
```
