# Comprehensive Architectural Survey: Rhythm Generation Engines, Testing Infrastructure & Real-Time Safety Certification

**Author**: Explorer 3 (Rhythm & Testing Surveyor)  
**Date**: 2026-11-07  
**Scope**: DSGNRG DNB MIDI VST3 DAW & Plugin Codebase  
**Target Requirements**: R3 (Recursive Bjorklund Euclidean Polyrhythm Generator) & R6 (Verification & Real-Time Safety Certification)  

---

## 1. Executive Summary & Problem Boundary

The DSGNRG Raiden Alien DNB DAW is a hybrid digital audio workstation combining a high-performance C++ JUCE 8 DSP core with an embedded React 18 / TypeScript Webview frontend. As the system enters **Phase 4 (Creative DSP Modules & High-Performance UX Telemetry)**, the rhythm generation engines and quality assurance testing frameworks require significant upgrades to meet modern professional Drum & Bass production standards.

### Core Survey Findings:
1. **Rhythm Generation Architecture**:
   - **C++ Core (`Source/MidiComposer/PatternGenerator.cpp`)**: Contains legacy static pattern templates for DNB, Jungle, and Liquid rhythms, plus prototype methods (`generateBreakMutator`, `generateReeseMorph`, `generateSubLockedBass`). However, it lacks a generalized Euclidean rhythm generator and cannot dynamically compute maximal evenness distributions across arbitrary polyrhythmic grids.
   - **Frontend Core (`Frontend/Web/src/core/DnbEngine.ts`)**: Implements rich `GrooveDNA` profiles (Amen, Think, TightenUp, FunkyDrummer) and a procedural `BreakMutator` with ghost snare "Funk Entropy". However, it is restricted to a rigid 16-step grid and lacks recursive Bjorklund distribution ($E(k, n)$).
   - **Prototype Discovery (`build/test_euclidean.cpp`)**: A standalone prototype of an authentic recursive Bjorklund generator was discovered in the `build/` directory, confirming that recursive subdivision outperforms naive Bresenham integer line accumulators. However, it relies on heap-allocated vectors (`std::vector<std::vector<bool>>`), rendering it unsuitable for direct audio-thread evaluation without an allocation-free real-time adapter.

2. **Testing & Verification Architecture**:
   - **C++ Standalone Verification Framework (`Tests/Verification/`)**: The codebase features an ultra-fast, highly resilient standalone test architecture using `Tests/Verification/mock_juce/JuceHeader.h`. It compiles in ~5–8 seconds with MSYS2 `g++ -std=c++17 -O2` without requiring full JUCE GUI or WebView2 static linkers.
   - **Real-Time Safety Instrumentation**: Existing harnesses (`test_phase3_modmatrix.cpp`, `test_phase3_adversarial_challenger2.cpp`, `test_engine_refinements.cpp`) intercept `operator new` and `operator delete` using a thread-local flag (`t_isAudioThread`) and atomic counter (`g_audioThreadAllocCount`). They empirically prove **zero heap allocations** over 50,000+ continuous audio blocks and stress SPSC lock-free queues up to 30.4 million events/sec.
   - **Frontend Vitest Infrastructure (`Frontend/Web`)**: Powered by Vitest v0.34.4 (`npm test`). While modern test suites (`ModulationMatrix.spec.ts`, `JuceBridgeAdversarial.spec.ts`, `JuceBridgeAdversarial.test.ts`) pass cleanly (38 passing tests), three legacy files (`MidiArrangeView2.test.ts`, `MidiEngine.test.ts`, `MidiIntegration.test.ts`) fail because they use a non-standard `runTest()` function without declaring Vitest `describe`/`it` blocks.

This document establishes the exhaustive architectural blueprint and production specifications for **R3** (Recursive Bjorklund Euclidean Polyrhythm Generator) and **R6** (Verification & Real-Time Safety Certification).

---

## 2. Architectural Map of Rhythm & Pattern Generation

### 2.1 C++ Audio Core Inventory

| Module / Class | File Location | Lines | Current Capability | Limitations / Gaps |
|---|---|---|---|---|
| `PatternGenerator` | `Source/MidiComposer/PatternGenerator.h`, `.cpp` | 103 / 458 | Static binary drum templates (Kick, Snare, Hi-hat on 16th grid); `generateBreakMutator` with Amen swing offsets; `generateReeseMorph`; `generateSubLockedBass`. | Hardcoded 16th grids; static arrays; lacks Euclidean $E(k, n)$ algorithm; uses heap allocations (`std::vector`). |
| `ComposerEngine` | `Source/MidiComposer/ComposerEngine.h`, `.cpp` | 61 / 178 | Orchestrates `MusicTheory` and `PatternGenerator`; generates bars of MIDI events; buffers output in `pendingMidi`. | Only generates basic 4/4 bars; no multi-meter polyrhythm support; isolated from main playback graph. |
| `DrumSamplerVoice` | `Source/Modules/Synth/DrumSamplerVoice.h` | 434 | 16-voice real-time sample playback on MIDI Ch 10; 4 choke groups; 64-sample click-free micro-fades; discrete 8-bus multi-output routing. | Real-time safe (zero heap allocations in `renderNextBlock`), but requires pre-sliced sample pointers. |
| `TransportController` | `Source/Core/TransportController.h` | 312 | Sample-accurate autonomous clock; lock-free atomic transport state; `advanceBlockSlices` decomposes loop-wrapping blocks into sub-slices. | Fully real-time safe; ready to drive sample-accurate Euclidean trigger clocks. |
| `DSGNRGAudioProcessor` | `Source/PluginProcessor.h`, `.cpp` | 150 / 600 | Double-buffered MIDI sequence buffers (`sequenceBuffers[2]`) flipped atomically via `activeSequenceIndex`; sample-accurate event extraction; lock-free queues. | Provides the standard decoupled architecture: UI/worker thread builds sequence, audio thread evaluates lock-free. |

### 2.2 TypeScript / React Frontend Inventory

| Module / Component | File Location | Lines | Current Capability | Limitations / Gaps |
|---|---|---|---|---|
| `DnbEngine.ts` | `Frontend/Web/src/core/DnbEngine.ts` | 1,443 | 5 `GrooveDNA` profiles (`Amen`, `Think`, `TightenUp`, `FunkyDrummer`, `Straight`); `BreakMutator` with 16th swing offsets and Funk Entropy; `ReeseMorph`; `SubLock`; `LiquidWeaver`; `TensionGrid`. | Lacks recursive Bjorklund distribution; cannot generate polyrhythms across non-16 grids (e.g. 5, 7, 9, 11, 13 steps). |
| `MidiEngine.ts` | `Frontend/Web/src/core/MidiEngine.ts` | 680 | Multi-track timeline, note scheduling, transport control, audio engine synthesis fallback. | Lacks procedural rhythm generators; relies on manual note insertion. |
| `TrackerEngine.ts` | `Frontend/Web/src/core/TrackerEngine.ts` | 120 | Step tracker data model (rows, note, instrument, volume, pan, delay, effect). | Ready for micro-timing delay column integration (`DLY`), but lacks automated Euclidean pattern population. |
| `MidiArrangeView2.tsx` | `Frontend/Web/src/components/MidiArrangeView2.tsx` | 2,400 | Canvas/DOM arrangement view; drag-and-drop clip layout; velocity lane. | Heavyweight component; requires integration with Euclidean polyrhythm lanes. |

---

## 3. Requirement R3 Specification: Recursive Bjorklund Euclidean Polyrhythm Generator

### 3.1 Mathematical Foundation: Bjorklund vs. Bresenham Failure Modes

The goal of a Euclidean rhythm generator is to distribute $k$ pulses (hits) across $n$ steps ($k \le n$) with **maximal evenness**.

#### Why Naive Bresenham Accumulators Fail:
Many rudimentary implementations use a Bresenham integer line accumulator:
```cpp
// Flawed Bresenham approximation
int acc = 0;
for (int i = 0; i < n; ++i) {
    acc += k;
    if (acc >= n) {
        acc -= n;
        pattern[i] = true;
    } else {
        pattern[i] = false;
    }
}
```
For standard syncopated Drum & Bass patterns, Bresenham accumulators produce **pulse clustering**:
- In $E(7, 16)$, Bresenham generates intervals between hits of: `[2, 2, 3, 2, 2, 2, 3]`.
  *Notice that four intervals of 2 are clustered consecutively, destroying the syncopated balance.*
- In contrast, the **authentic Bjorklund recursive division algorithm** partitions remainders symmetrically:
  $$E(7, 16) \longrightarrow \text{Intervals: } [2, 2, 3, 2, 2, 3, 2]$$
  *Notice that the long intervals of 3 are separated with maximal symmetry by pairs of 2s, yielding the true Brazilian Samba / West African bell roller groove foundational to Neurofunk.*

#### Formal Recursive Bjorklund Algorithm:
1. Initialize $k$ sequences containing `[true]` and $(n - k)$ sequences containing `[false]`.
2. At each recursive step, distribute the smaller group of sequences into the larger group by appending one remainder sequence to each primary sequence.
3. Replace the remainder with any leftover primary sequences if the remainder was smaller, or continue with the reduced remainder.
4. Terminate when the remainder contains 0 or 1 sequence.
5. Concatenate all sequences in order.

### 3.2 Safe Non-Negative Circular Modulo Rotation

In musical sequencers, users frequently rotate patterns backwards (negative rotation) to align downbeats or shift accents. In C/C++ and JavaScript, the `%` operator can return negative values for negative dividends (e.g. `-1 % 8 == -1`), causing out-of-bounds array access.

The generator must strictly implement non-negative circular modulo:
$$\text{stepIdx} = ((i + \text{rotation}) \pmod n + n) \pmod n$$

### 3.3 Groove Swing DNA Integration

Rhythmic perfection in Drum & Bass requires human micro-timing offsets derived from classic breakbeats. The Euclidean generator integrates with the repository's established `GrooveDNA` profiles:

$$\text{GrooveDNA Profiles}: \begin{cases}
\textbf{Amen}: & [0.00, 0.04, -0.02, 0.06, 0.01, 0.05, -0.03, 0.08, 0.00, 0.03, -0.01, 0.07, 0.02, 0.04, -0.02, 0.05] \\
\textbf{Think}: & [0.00, 0.06, -0.01, 0.08, 0.00, 0.07, -0.02, 0.09, 0.01, 0.05, 0.00, 0.08, 0.00, 0.06, -0.01, 0.07] \\
\textbf{TightenUp}: & [0.00, 0.02, 0.00, 0.03, 0.01, 0.03, 0.00, 0.04, 0.00, 0.02, 0.00, 0.03, 0.01, 0.04, 0.00, 0.03] \\
\textbf{FunkyDrummer}: & [0.00, 0.08, -0.03, 0.05, 0.02, 0.07, -0.02, 0.06, 0.00, 0.08, -0.02, 0.05, 0.01, 0.07, -0.03, 0.04]
\end{cases}$$

For each step $i \in [0, n-1]$:
1. **Micro-Timing Timing Offset**:
   $$\Delta t_i = \text{swingOffsets}[i \pmod{16}] \times \text{swingAmount} \times \text{stepDurationSamples}$$
   *Bounded by monotonic constraint: $t_i + \Delta t_i < t_{i+1} + \Delta t_{i+1}$ to guarantee chronological ordering.*
2. **Dynamic Velocity Contour**:
   $$V_i = \text{clamp}\left(\text{baseVelocity} \times \text{velocityWeights}[i \pmod{16}] + ((i \pmod 4 == 0) \ ? \ +15 \ : \ -15), 1, 127\right)$$

### 3.4 Dual-Mode Architecture (UI Dynamic vs Real-Time Audio Safe)

To guarantee the **zero heap allocation invariant** on audio threads:
- **Mode A: Dynamic Generator (UI & Headless Export)**:
  Uses vectors to support arbitrary lengths ($n \le 128$) when generating arrangement sequences on background/UI threads into `sequenceBuffers`.
- **Mode B: Real-Time Audio Thread Evaluator**:
  Uses fixed-capacity stack storage (`std::array<bool, 64>`, `std::array<float, 64>`, `std::array<uint8_t, 64>`). Never calls `malloc` or `new`.

```cpp
// Proposed C++ Specification: Source/DSP/EuclideanGenerator.h
#pragma once
#include <array>
#include <vector>
#include <cmath>
#include <algorithm>
#include <cstdint>

namespace DSGNRG::Generative {

struct EuclideanPattern {
    std::vector<bool> steps;
    std::vector<float> microTimingOffsets;
    std::vector<uint8_t> velocities;
};

template <size_t MaxSteps = 64>
struct FixedEuclideanPattern {
    std::array<bool, MaxSteps> steps{};
    std::array<float, MaxSteps> microTimingOffsets{};
    std::array<uint8_t, MaxSteps> velocities{};
    size_t numSteps = 0;
};

class EuclideanGenerator {
public:
    // Dynamic generation for UI, MIDI export, and background sequencer building
    static EuclideanPattern generate(int hits, int steps, int rotation, float swingAmount, const std::vector<float>& dnaProfile);

    // Real-time zero-allocation generation for audio thread execution
    template <size_t MaxSteps = 64>
    static FixedEuclideanPattern<MaxSteps> generateRealTime(int hits, int steps, int rotation, float swingAmount, const float* dnaProfile, size_t dnaSize) noexcept;
};

} // namespace DSGNRG::Generative
```

### 3.5 TypeScript Implementation Specification

```typescript
// Proposed TypeScript Specification: Frontend/Web/src/core/EuclideanEngine.ts
import { BREAK_DNA_PROFILES, GrooveDNA } from './DnbEngine';

export interface EuclideanConfig {
  hits: number;          // 0 to steps
  steps: number;         // 1 to 64
  rotation: number;      // -64 to +64
  swingAmount: number;   // 0.0 to 1.0
  grooveDNA: 'Amen' | 'Think' | 'TightenUp' | 'FunkyDrummer' | 'Straight';
  baseVelocity: number;  // 1 to 127
  pitch: number;         // MIDI Note Number
  channel: number;       // MIDI Channel (e.g. 10 for drums, 12 for break slices)
}

export interface EuclideanStep {
  stepIndex: number;
  active: boolean;
  microOffset: number;   // In fractions of step (-0.1 to +0.1)
  velocity: number;      // 1 to 127
  pitch: number;
}

export class EuclideanEngine {
  /**
   * Exact recursive Bjorklund distribution algorithm
   */
  static generateBjorklund(hits: number, steps: number, rotation: number = 0): boolean[] {
    if (steps <= 0) return [];
    if (hits <= 0) return new Array(steps).fill(false);
    hits = Math.min(hits, steps);

    let sequences: boolean[][] = Array.from({ length: hits }, () => [true]);
    let remainder: boolean[][] = Array.from({ length: steps - hits }, () => [false]);

    while (remainder.length > 0) {
      const count = Math.min(sequences.length, remainder.length);
      for (let i = 0; i < count; i++) {
        sequences[i] = sequences[i].concat(remainder[i]);
      }
      remainder = remainder.slice(count);
      if (sequences.length > count) {
        remainder = remainder.concat(sequences.slice(count));
        sequences = sequences.slice(0, count);
      }
    }

    const flat: boolean[] = [];
    for (const seq of sequences) {
      flat.push(...seq);
    }

    // Safe circular rotation
    const result: boolean[] = new Array(steps);
    for (let i = 0; i < steps; i++) {
      const rotatedIdx = ((i + rotation) % steps + steps) % steps;
      result[rotatedIdx] = flat[i];
    }
    return result;
  }

  /**
   * Generate complete rhythmic step lane with groove DNA integration
   */
  static generatePattern(config: EuclideanConfig): EuclideanStep[] {
    const rawSteps = this.generateBjorklund(config.hits, config.steps, config.rotation);
    const dna: GrooveDNA = BREAK_DNA_PROFILES[config.grooveDNA] || BREAK_DNA_PROFILES.Straight;

    return rawSteps.map((active, stepIdx) => {
      const dnaOffset = dna.swingOffsets[stepIdx % dna.swingOffsets.length] || 0.0;
      const dnaVelWeight = dna.velocityWeights[stepIdx % dna.velocityWeights.length] || 1.0;
      const accent = (stepIdx % 4 === 0) ? 1.15 : 0.88;
      const velocity = active ? Math.min(127, Math.max(1, Math.round(config.baseVelocity * dnaVelWeight * accent))) : 0;

      return {
        stepIndex: stepIdx,
        active,
        microOffset: dnaOffset * config.swingAmount,
        velocity,
        pitch: config.pitch
      };
    });
  }
}
```

---

## 4. Requirement R6 Specification: Verification & Real-Time Safety Certification

### 4.1 C++ Verification Architecture: Standalone Test Harness

The existing repository architecture relies on headless test binaries located in `Tests/Verification/`. This avoids heavyweight MSVC / Windows SDK link steps while providing 100% ABI and DSP parity.

#### C++ Test Harness Target: `Tests/Verification/test_phase4_creative_dsp_verification.cpp`
Build command (using MSYS2 g++):
```powershell
g++ -std=c++17 -O2 -I Source -I Tests/Verification -I Tests/Verification/mock_juce Tests/Verification/test_phase4_creative_dsp_verification.cpp -o Tests/Verification/test_phase4_creative_dsp_verification.exe
.\Tests\Verification\test_phase4_creative_dsp_verification.exe
```

#### Test Suite Structure:
1. **SUITE 1: Linkwitz-Riley 3-Band Crossover Magnitude Flatness (R1)**:
   - Construct LR4 low-pass, band-pass, and high-pass filters with phase-compensating all-pass network ($AP_{f_{\text{high}}}$).
   - Evaluate combined complex transfer function $H_{\text{total}}(\omega) = H_{\text{low}}(\omega) + H_{\text{mid}}(\omega) + H_{\text{high}}(\omega)$ at 100 log-spaced frequencies from 20 Hz to 20,000 Hz.
   - Assert: $\left| 20 \log_{10} |H_{\text{total}}(\omega)| \right| \le 0.01\text{ dB}$ across the full range (zero crossover dip).
2. **SUITE 2: Chebyshev 3rd-Order Wavefolder Polynomial Output (R1)**:
   - Evaluate $T_3(x) = 4x^3 - 3x$ across test vectors:
     - $T_3(0.0) = 0.0$
     - $T_3(0.5) = 4(0.125) - 3(0.5) = 0.5 - 1.5 = -1.0$
     - $T_3(1.0) = 4(1) - 3(1) = 1.0$
     - $T_3(-1.0) = 4(-1) - 3(-1) = -1.0$
     - $T_3(\sqrt{3}/2) \approx 0.0$
   - Assert odd symmetry: $T_3(-x) == -T_3(x)$.
   - Assert saturation limiting under extreme inputs ($|x| > 10.0$ does not produce NaN/Inf).
3. **SUITE 3: Spectral Flux Break Slicer & Recycler (R2)**:
   - Verify zero-crossing detection on synthesized breakbeat buffer.
   - Assert 16 slices are extracted with monotonically increasing start points.
   - Verify reverse slice playback correctly flips PCM buffer access without index out-of-bounds.
   - Verify transient pitch envelope decays smoothly over specified attack/decay window.
4. **SUITE 4: Recursive Bjorklund Euclidean Polyrhythm Generator (R3)**:
   - Exhaustive check for all $1 \le k \le n \le 64$: verify maximal evenness invariant $(\max(\text{interval}) - \min(\text{interval}) \le 1)$.
   - Pattern parity checks:
     - $(5, 8)$ generates `[1, 0, 1, 1, 0, 1, 1, 0]` (or valid circular shift).
     - $(7, 16)$ generates `[1, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0]` (or valid circular shift).
   - Non-negative modulo rotation test from $-128$ to $+128$.
   - Swing DNA offset calculations match Amen and Think profiles.
5. **SUITE 5: Real-Time Audio Thread Zero-Allocation Safety (R6)**:
   - Instrument `operator new` / `operator delete` with `t_isAudioThread` flag.
   - Enter `AudioThreadScope` and process 50,000 consecutive audio blocks through all Phase 4 modules (LR4 Crossover, Chebyshev Wavefolder, Break Slicer, Euclidean Evaluator).
   - Assert `g_audioThreadAllocCount.load() == 0` (strict zero allocation).
   - Concurrency stress on SPSC event buses: 1,000,000 events pushed and drained with zero drop.

### 4.2 Frontend Vitest Verification Architecture

#### Current Test Status & Resolution Plan:
Running `npx vitest run` in `Frontend/Web` currently yields:
- `src/__tests__/ModulationMatrix.spec.ts`: **6 passed**
- `src/tests/core/JuceBridgeAdversarial.test.ts`: **27 passed**
- `src/__tests__/JuceBridgeAdversarial.spec.ts`: **5 passed**
- **Failed Suites (3 files)**:
  - `src/tests/components/MidiArrangeView2.test.ts`
  - `src/tests/core/MidiEngine.test.ts`
  - `src/tests/core/MidiIntegration.test.ts`
  *Root Cause*: These three legacy files implement custom `runTest()` functions rather than Vitest `describe()` and `it()` blocks.

#### Test Modernization Specification:
1. **Modernize Legacy Files**:
   - Wrap test bodies in standard `describe('MidiEngine', () => { it('...', () => { ... }); });` so all 6 existing files pass.
2. **Add New Phase 4 Vitest Suites**:
   - `Frontend/Web/src/__tests__/EuclideanEngine.spec.ts`:
     - Test 1: Bjorklund algorithm yields exact (5,8) and (7,16) patterns.
     - Test 2: Negative rotation wraps cleanly without errors.
     - Test 3: Maximal evenness invariant holds for all $k \le n \le 32$.
     - Test 4: Groove DNA swing offsets and velocity scaling are computed correctly.
   - `Frontend/Web/src/__tests__/CanvasAudioMeter.spec.ts`:
     - Test 1: Canvas audio meter mounts and acquires 2D rendering context.
     - Test 2: Audio telemetry updates trigger canvas direct drawing without firing React re-renders.
   - `Frontend/Web/src/__tests__/ModernWorkspaceLayout.spec.ts`:
     - Test 1: 3-pane docked layout collapses and expands sidebars correctly.
     - Test 2: Knob drag physics dispatches linear, logarithmic, and bipolar values accurately.

---

## 5. Comprehensive Implementation Roadmap

```
┌───────────────────────────────────────────────────────────────────────────────────┐
│              PHASE 4 RHYTHM & VERIFICATION IMPLEMENTATION ROADMAP                 │
├───────────────────────────────────────────────────────────────────────────────────┤
│ STEP 1: C++ DSP & Generative Core                                                 │
│ ├── Implement Source/DSP/EuclideanGenerator.h (Dynamic & Fixed zero-alloc)        │
│ ├── Implement Source/DSP/LinkwitzRileyCrossover.h (LR4 + phase compensation)      │
│ ├── Implement Source/DSP/ChebyshevWavefolder.h (T3 polynomial + 2D formant)       │
│ └── Implement Source/DSP/BreakSlicer.h (Zero-crossing detection + 16 slices)      │
├───────────────────────────────────────────────────────────────────────────────────┤
│ STEP 2: TypeScript Frontend Engines & Types                                       │
│ ├── Create Frontend/Web/src/types/EuclideanTypes.ts                               │
│ ├── Implement Frontend/Web/src/core/EuclideanEngine.ts                            │
│ └── Integrate EuclideanEngine into DnbEngine.ts and TrackerEngine.ts              │
├───────────────────────────────────────────────────────────────────────────────────┤
│ STEP 3: Frontend Test Suite Modernization & Vitest Coverage                      │
│ ├── Refactor legacy test runners in MidiEngine/MidiIntegration/MidiArrangeView2   │
│ ├── Create Frontend/Web/src/__tests__/EuclideanEngine.spec.ts                     │
│ ├── Create Frontend/Web/src/__tests__/CanvasAudioMeter.spec.ts                    │
│ └── Run and confirm 100% pass on `cd Frontend/Web; npx vitest run`                │
├───────────────────────────────────────────────────────────────────────────────────┤
│ STEP 4: C++ Standalone Verification Executable & Gate Certification               │
│ ├── Write Tests/Verification/test_phase4_creative_dsp_verification.cpp            │
│ ├── Compile with g++ -O2 -std=c++17                                               │
│ ├── Run verification executable: confirm all 5 test suites pass                   │
│ └── Confirm 0 heap allocations on audio threads over 50,000 blocks                │
└───────────────────────────────────────────────────────────────────────────────────┘
```

---

## 6. Risk Matrix & Mitigation Strategies

| Risk | Impact | Likelihood | Mitigation Strategy |
|---|---|---|---|
| **Audio Thread Heap Allocation** | High (audio dropouts, xruns, glitching) | Low | Strict separation of Dynamic Generator (UI thread) vs Fixed-Capacity Evaluator (`std::array<bool, 64>`, stack memory); continuous automated enforcement via `operator new` test interceptor. |
| **Negative Modulo Array Underflow** | High (memory corruption, crashes) | Medium | Strict use of double modulo arithmetic: `((i + rotation) % steps + steps) % steps` everywhere rotation is computed. |
| **Bresenham Regression** | Medium (clumpy, uneven polyrhythms) | Low | Automated regression test asserting $\max(\text{interval}) - \min(\text{interval}) \le 1$ for all generated patterns. |
| **Vitest Watch-Mode Hang in CI** | Medium (build timeouts) | Medium | Ensure all npm / vitest test scripts pass `--run` flag explicitly (`vitest run`). |
| **Event Reordering under High Swing** | Low (rhythmic glitching) | Low | Clamp micro-timing swing offsets so that step $i$ never advances past step $i+1 - 1\text{ sample}$. |

---

## 7. Verification Commands Summary

### Frontend Test Verification:
```bash
cd Frontend/Web
npx vitest run
```
*Pass Criteria: All test suites pass with 0 errors.*

### C++ Standalone DSP & Real-Time Safety Verification:
```powershell
g++ -std=c++17 -O2 -I Source -I Tests/Verification -I Tests/Verification/mock_juce Tests/Verification/test_phase4_creative_dsp_verification.cpp -o Tests/Verification/test_phase4_creative_dsp_verification.exe
.\Tests\Verification\test_phase4_creative_dsp_verification.exe
```
*Pass Criteria: All 5 suites pass with 0 failures, and `allocCount == 0` on audio threads.*
