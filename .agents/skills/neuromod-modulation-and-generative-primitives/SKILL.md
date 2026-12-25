---
name: neuromod-modulation-and-generative-primitives
description: >-
  Engineering runbook for designing and implementing in-signal-path modulation sources
  (chaotic attractors, envelopes, audio-rate modulation, neural/probabilistic streams)
  and inspectable, seed-freezable generative primitives across NeuroMod's C++17 JUCE 8
  engine and React/TypeScript UI. Use when extending ModulationMatrix, adding generative
  sequencers or MIDI rules, or building live modulation/probability inspection UIs.
---

# Neuromodular & Generative Primitives Runbook

In NeuroMod GDAW, **modulation and generation are core synthesis primitives** inside the signal path—not bolted-on post-processors. Everything can modulate anything across `Source/DSP/`, `Source/Modules/Synth/`, and `Frontend/Web/src/`.

---

## 1. Core Codebase Anchors

- **C++ Modulation & Generative DSP**:
  - `Source/DSP/ModulationMatrix.h` — cross-routing matrix for envelopes, LFOs, macros, and dynamic sources.
  - `Source/DSP/EuclideanGenerator.h` — deterministic procedural rhythm primitive.
  - `Source/DSP/FormantPad2D.h` & `Source/DSP/ChebyshevWavefolder.h` — expressive timbre destinations.
  - `Source/Core/AutomationTimelineEngine.*` — timeline curve evaluation.
  - `Source/PluginProcessor.{h,cpp}` & `Source/WebPluginEditor.h` — APVTS gesture hooks and JSON-RPC bridge.
- **Frontend Reactive State & Visualization**:
  - `Frontend/Web/src/types/ModulationMatrixTypes.ts` & `ModulationMatrixTab` — source/destination routing UI.
  - `Frontend/Web/src/services/TelemetryService.ts` — zero-alloc binary telemetry (`telemetry_bin` `Float32Array`) for live modulation scopes.
  - `Frontend/Web/src/core/StemCopilotEngine.ts` & `CommandHistory.ts` — undoable generative steering.

---

## 2. Real-Time Modulation Source Standards (C++17)

When adding new modulation sources (e.g., **Chaotic Attractors** like Lorenz/Rössler/Henon, **Audio-Rate Modulators**, **Envelope Followers**, **Harmonic Tension**, or **Probabilistic Step Streams**):

1. **Strictly Zero-Alloc & Zero-Lock in `processBlock()`**:
   - Pre-allocate fixed-size arrays or ring buffers in `prepareToPlay()`.
   - Exchange parameters and seeds from the message thread via `std::atomic<float>` / `std::atomic<uint64_t>` or wait-free triple buffers.
2. **Numerical Stability & NaN/Inf Guards**:
   - Chaotic ODE integrators (RK4 / Euler) MUST clamp state variables and sanitize outputs with `std::isfinite()` so divergence can never corrupt audio buses.
   - Normalize modulation outputs consistently to `[-1.0f, +1.0f]` (bipolar) or `[0.0f, 1.0f]` (unipolar) before matrix depth scaling.
3. **Anti-Zipper & Audio-Rate Smoothing**:
   - Control-rate destinations (filter cutoff, pan, gain) MUST use per-sample linear/one-pole smoothing or `juce::SmoothedValue` to prevent zipper noise.
   - Audio-rate destinations (FM index, wavefold drive, phase mod) MUST run per-sample inside the inner render loop with oversampling where non-linearities exist.

---

## 3. Inspectable Generative Primitive Contract

Every generative module (MIDI rule engine, BreakMutator, Stem Co-Pilot, Markov/neural pattern generator) MUST implement this contract:

1. **Deterministic Seed & Freeze**:
   - Use an explicit, serializable PRNG (`uint64_t seed`, e.g., SplitMix64/Xoshiro256**) rather than `std::rand()` or `Math.random()`.
   - Expose **Freeze Seed** (locks exact output), **Mutate %** (perturbs a bounded fraction of events), and **Re-Seed** controls.
2. **Live Rule & Probability Visibility**:
   - Surface per-step probability (`note.probability`), active scale/harmonic constraints (`HarmonicContainer`), and rule weights directly in the UI so the musician can see *why* an event occurred.
3. **Human Override Precedence**:
   - Manual user edits (locked notes, pinned velocities, muted hits) MUST take precedence over subsequent generative mutations unless explicitly unlocked.
4. **Live Telemetry Scopes**:
   - Stream modulation values through the packed binary telemetry frame (`telemetry_bin`) rather than JSON string polling so React scopes stay 60 fps with zero GC spikes.

---

## 4. Verification Checklist

Run the verification harness after adding or modifying any modulation or generative primitive:

1. **C++ DSP & RT-Safety**:
   ```powershell
   .\harness.bat cpp
   ```
   - Add a unit test in `Tests/Verification/` verifying: finite outputs (no NaN/Inf across 10,000+ samples), deterministic replay with identical seed, and zero allocations during `processBlock()`.
2. **Frontend & Full Check**:
   ```powershell
   .\harness.bat check
   ```
   - Confirm `npm run lint`, `npm run type-check`, and `npx vitest run` pass with 0 errors and 0 warnings.
