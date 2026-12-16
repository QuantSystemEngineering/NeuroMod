# Project: DSGNRG Phase 4 — Creative DSP Modules & High-Performance UX Telemetry

## Architecture

The DSGNRG DNB MIDI VST3 DAW is a hybrid C++ (JUCE 8) / TypeScript (React 18 + Vite) digital audio workstation and VST3 plugin tailored for Drum & Bass music production.

```
┌────────────────────────────────────────────────────────────────────────┐
│                        React Frontend (WebView2)                       │
│  ┌──────────────────────┬──────────────────────┬────────────────────┐  │
│  │ Left Dock: Library   │ Center: Arrangement  │ Right Dock: Matrix │  │
│  │ Browser & Samples    │ Mixer, Canvas Meters │ Inspector & Macros │  │
│  └──────────────────────┴──────────────────────┴────────────────────┘  │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │ High-Performance Canvas Visualizers (60fps requestAnimationFrame)│  │
│  │ [CanvasAudioMeter] [Oscilloscope] [StereoMeter] [512-bin FFT]    │  │
│  └──────────────────────────────────────────────────────────────────┘  │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │ Euclidean Rhythm Engine (TypeScript Bjorklund + Groove Swing DNA)│  │
│  └──────────────────────────────────────────────────────────────────┘  │
└───────────────────────────────────▲────────────────────────────────────┘
                                    │ WebBrowserComponent Bridge (Native IPC)
                                    ▼
┌────────────────────────────────────────────────────────────────────────┐
│                      C++ Audio Engine (JUCE / DSP)                     │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │ Lock-Free SPSC Queues: LockFreeMidiQueue, TelemetryFifo          │  │
│  └──────────────────────────────────────────────────────────────────┘  │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │ 8-Bus Stem Graph: Master(0), Kick(1), Snare(2), Breaks(3),       │  │
│  │                   Sub(4), Reese(5), Pads(6), Leads(7)            │  │
│  └──────────────────────────────────────────────────────────────────┘  │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │ DSP Modules (Zero Heap Allocation on Audio Thread):              │  │
│  │ • LinkwitzRileyCrossover3Band (LR4 + AP_f_high 0.00 dB flatness) │  │
│  │ • ChebyshevWavefolder (T_3(x) = 4x^3 - 3x + triangle fold)       │  │
│  │ • FormantPad2D (Bilinear vocal morphing U, O, A, E)              │  │
│  │ • SpectralBreakSlicer (Spectral flux onsets + zero-crossing snap)│  │
│  │ • EuclideanGenerator (C++ Bjorklund + FixedEuclideanPattern<64>) │  │
│  └──────────────────────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────┘
```

## Feature Inventory
| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| 1 | 3-Band 4th-Order Linkwitz-Riley Crossover | Crossover with $AP_{f_{high}}$ all-pass network yielding 0.00 dB flat summation across 20Hz-20kHz | M1 | survey (R1) |
| 2 | Chebyshev 3rd-Order Polynomial Wavefolder | Polynomial $T_3(x) = 4x^3 - 3x$ with triangle reflection folding and drive/bias/morph controls | M1 | survey (R1) |
| 3 | Continuous 2D Formant Pad | Dual SVF vocal formant filter with bilinear interpolation over vowels U, O, A, E | M1 | survey (R1) |
| 4 | Spectral Flux Transient Detection in C++ | High-frequency content weighted spectral flux onset detection with adaptive thresholding | M2 | survey (R2) |
| 5 | Zero-Crossing Transient Snapping | Upward zero-crossing alignment ($x[n-1] \le 0 < x[n]$) for click-free slice boundaries | M2 | survey (R2) |
| 6 | Automatic 16-Slice Chromatic Mapping | Chronological 16-slice mapping to MIDI notes 36..51 on Channel 12 routing to Stem Bus 3 | M2 | survey (R2) |
| 7 | Transient Pitch Envelope & Reverse Playback | Exponential decay pitch drop and reverse slice playback pointer logic with 32-sample micro-fades | M2 | survey (R2) |
| 8 | Recursive Bjorklund Euclidean Generator | Exact recursive division algorithm delivering maximal evenness across DNB grids ((5,8), (7,16)) in C++ and TypeScript | M3 | survey (R3) |
| 9 | Groove Swing DNA Integration | Parameterized micro-timing offsets and velocity contour weighting from Amen, Think, TightenUp, FunkyDrummer profiles | M3 | survey (R3) |
| 10 | Decoupled HTML5 Canvas Telemetry Pipeline | High-speed telemetry subscriber in TypeScript pulling from C++ `TelemetryFifo` with zero React re-renders | M4 | survey (R4) |
| 11 | GPU-Accelerated Canvas Visualizer Suite | `CanvasAudioMeter.tsx`, oscilloscope, stereo meters, and 512-point FFT spectrum visualizer | M4 | survey (R4) |
| 12 | Bitwig/Ableton-Style Modern Docked 3-Pane Workspace | Responsive 3-pane layout with collapsible Library Browser (left), Center view, and Matrix/Inspector (right) | M5 | survey (R5) |
| 13 | Rotary Knob Physics | Linear, logarithmic ($20\text{ Hz}-20\text{ kHz}$), and bipolar center-detented drag physics with pointer capture | M5 | survey (R5) |
| 14 | Performance Macro Scene Morphing Engine | 4-scene snapshot morphing (A, B, C, D) with 2D bilinear interpolation pad and audio slew smoothing | M5 | survey (R5) |
| 15 | Audio Thread Zero Heap Allocation Certification | Intercepted memory management verifying zero heap allocations during steady-state `processBlock` | M6 | survey (R6) |
| 16 | Standalone C++ Test Harnesses | Complete C++ verification executable compiling via MSYS2 g++ testing crossover flatness, wavefolder, slicer, and real-time safety | M6 | survey (R6) |
| 17 | Frontend Unit / Integration Test Modernization | Vitest test modernization of legacy test suites and new test suites for Canvas visualizers and Euclidean generator | M6 | survey (R6) |

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| M1 | Linkwitz-Riley 3-Band Crossover & Chebyshev Neuro-Bass Matrix | Features 1, 2, 3: C++ classes `LinkwitzRileyCrossover3Band`, `ChebyshevWavefolder`, `FormantPad2D`, NeuroReese integration | none | DONE |
| M2 | Spectral Flux Break Slicer & Amen Recycler in C++ | Features 4, 5, 6, 7: C++ class `SpectralBreakSlicer`, zero-crossing snap, 16-slice mapper, pitch envelope, reverse playback | none | IN_PROGRESS |
| M3 | Recursive Bjorklund Euclidean Polyrhythm Generator & Groove DNA | Features 8, 9: C++ `EuclideanGenerator.h` (dynamic + fixed stack), TypeScript `EuclideanEngine.ts` + Groove DNA | none | PLANNED |
| M4 | High-Performance Canvas Telemetry & Visualizers | Features 10, 11: `TelemetryService.ts`, `CanvasAudioMeter.tsx`, `CanvasOscilloscope.tsx`, `CanvasStereoMeter.tsx`, `CanvasFftSpectrum.tsx` | none | PLANNED |
| M5 | Modern Docked 3-Pane Workspace, Rotary Knobs & Macro Scenes | Features 12, 13, 14: `DockedWorkspace.tsx`, `RotaryKnob.tsx`, `DeviceInspector.tsx`, `PerformanceMacroScenes.tsx` | M4 | PLANNED |
| M6 | Verification, Real-Time Audio Thread Safety Certification & Full Gate | Features 15, 16, 17: C++ standalone verification executable, Frontend Vitest suites, full gate certification | M1, M2, M3, M4, M5 | PLANNED |

## Interface Contracts

### 1. `LinkwitzRileyCrossover3Band` (C++)
- Header: `Source/DSP/LinkwitzRileyCrossover.h`
- Namespace: `DSGNRG::DSP`
- Methods:
  ```cpp
  void prepare(double sampleRate) noexcept;
  void reset() noexcept;
  void setCrossoverFrequencies(float fLow, float fHigh) noexcept;
  void processSample(float inL, float inR,
                     float& lowL, float& lowR,
                     float& midL, float& midR,
                     float& highL, float& highR) noexcept;
  ```
- Guarantee: Low band filtered through $AP_{f_{high}}$ produces $Sum(s) = AP_2(\omega_H) \cdot AP_2(\omega_L) \cdot X(s)$, with $|Sum(j\omega)| / |X(j\omega)| = 1.0000$ ($0.00\text{ dB}$) across all audible frequencies.

### 2. `ChebyshevWavefolder` (C++)
- Header: `Source/DSP/ChebyshevWavefolder.h`
- Namespace: `DSGNRG::DSP`
- Methods:
  ```cpp
  void setParameters(float drive, float morph, float bias = 0.0f) noexcept;
  float processSample(float in) const noexcept;
  ```
- Guarantee: Implements $T_3(u) = 4u^3 - 3u$ after symmetric triangle reflection into $[-1.0, 1.0]$. For pure sinusoidal input $\cos(\theta)$ at morph=1.0, output is exactly $\cos(3\theta)$.

### 3. `FormantPad2D` (C++)
- Header: `Source/DSP/FormantPad2D.h`
- Namespace: `DSGNRG::DSP`
- Methods:
  ```cpp
  void prepare(double sampleRate) noexcept;
  void reset() noexcept;
  void setCoordinates(float x, float y, float resonanceBoost = 1.0f) noexcept;
  void processSample(float inL, float inR, float& outL, float& outR) noexcept;
  ```
- Guarantee: Bilinear interpolation across vowels U(0,0), O(1,0), A(0,1), E(1,1) driving dual bandpass filters. Zero allocations on audio thread.

### 4. `SpectralBreakSlicer` (C++)
- Header: `Source/DSP/SpectralBreakSlicer.h`
- Namespace: `DSGNRG::DSP`
- Methods:
  ```cpp
  bool analyze(const float* const* channelData, int numChannels, int64_t numSamples, double sampleRate);
  const std::array<SliceInfo, 16>& getSlices() const noexcept;
  void setSliceReverse(int sliceIndex, bool reverse) noexcept;
  void setSlicePitchEnv(int sliceIndex, float amountSemitones, float decaySec) noexcept;
  ```
- Guarantee: Exactly 16 slices generated for any audio break input; all onsets snapped to upward zero-crossings ($x[n-1] \le 0 < x[n]$); reverse playback supported with 32-sample anti-pop micro-fades.

### 5. `EuclideanGenerator` (C++ & TypeScript)
- C++ Header: `Source/DSP/EuclideanGenerator.h`
  ```cpp
  std::vector<bool> generateBjorklund(int hits, int steps, int rotation = 0);
  template <size_t MaxSteps = 64>
  class FixedEuclideanPattern {
      void configure(int hits, int steps, int rotation = 0) noexcept;
      bool getStep(int stepIndex) const noexcept;
  };
  ```
- TypeScript: `Frontend/Web/src/core/EuclideanEngine.ts`
  ```ts
  export function generateBjorklund(hits: number, steps: number, rotation?: number): boolean[];
  export function applyGrooveDNA(pattern: boolean[], groove: GrooveDNA, swingAmount: number): EuclideanStep[];
  ```
- Guarantee: Exact recursive Bjorklund division ensuring maximal evenness ($\max(\text{interval}) - \min(\text{interval}) \le 1$). Verified for (5, 8) -> `[1, 0, 1, 1, 0, 1, 1, 0]` and (7, 16) -> `[1, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0]`.

### 6. Telemetry & Visualizer Architecture (TypeScript & JUCE Bridge)
- TypeScript Service: `Frontend/Web/src/services/TelemetryService.ts`
  ```ts
  export interface TelemetryFrame {
      peakMasterL: number; peakMasterR: number;
      rmsMasterL: number; rmsMasterR: number;
      peakKick: number; peakSub: number; peakReese: number;
      playheadPos: number;
      spectrumBins: Float32Array; // 512 bins
  }
  export const telemetryService: TelemetryService;
  ```
- Visualizers: Render via direct canvas 2D contexts inside `requestAnimationFrame` loop, reading from `telemetryService.getCurrentFrame()` without invoking React `useState` or `useReducer`.

### 7. Modern Docked Workspace & Macro Scene Morphing (TypeScript)
- `DockedWorkspace.tsx`: Responsive 3-pane flex/grid container supporting docked or collapsed state for Left Dock (`LibraryBrowser`), Center (`Mixer`/`Arranger`/`Visualizers`), and Right Dock (`ModulationMatrix`/`DeviceInspector`/`PerformanceMacroScenes`).
- `RotaryKnob.tsx`: Pointer-captured drag physics with linear, logarithmic ($20\text{ Hz}-20\text{ kHz}$), and bipolar center-detented value transforms.
- `PerformanceMacroScenes.tsx`: 4 snapshot scenes (A, B, C, D) interpolated via 2D XY morphing vector $(X, Y) \in [0, 1] \times [0, 1]$.

## Code Layout
```
Source/
├── DSP/
│   ├── LinkwitzRileyCrossover.h    # M1: 3-band LR4 crossover with AP_f_high
│   ├── ChebyshevWavefolder.h       # M1: Chebyshev 3rd-order wavefolder
│   ├── FormantPad2D.h              # M1: 2D bilinear vocal formant pad
│   ├── SpectralBreakSlicer.h       # M2: Spectral flux zero-crossing break slicer
│   └── EuclideanGenerator.h        # M3: C++ Bjorklund polyrhythm generator
├── WebPluginEditor.h               # M4: Telemetry native function bridge
Frontend/Web/
├── src/
│   ├── core/
│   │   └── EuclideanEngine.ts      # M3: TypeScript Bjorklund + Groove DNA
│   ├── types/
│   │   └── EuclideanTypes.ts       # M3: TypeScript Euclidean type definitions
│   ├── services/
│   │   └── TelemetryService.ts     # M4: Zero-re-render high-frequency telemetry service
│   ├── components/
│   │   ├── visualizers/
│   │   │   ├── CanvasAudioMeter.tsx  # M4: HTML5 canvas peak & RMS meter
│   │   │   ├── CanvasOscilloscope.tsx# M4: HTML5 canvas stereo oscilloscope
│   │   │   ├── CanvasStereoMeter.tsx # M4: HTML5 canvas stereo meter
│   │   │   └── CanvasFftSpectrum.tsx # M4: HTML5 canvas 512-bin FFT visualizer
│   │   ├── controls/
│   │   │   └── RotaryKnob.tsx        # M5: Linear, log, and bipolar knob physics
│   │   ├── layout/
│   │   │   ├── DockedWorkspace.tsx   # M5: Bitwig/Ableton docked 3-pane layout
│   │   │   └── DeviceInspector.tsx   # M5: Module device parameter inspector
│   │   └── scenes/
│   │       └── PerformanceMacroScenes.tsx # M5: 4-scene snapshot morphing pad
│   └── __tests__/
│       ├── EuclideanEngine.spec.ts   # M6: Bjorklund algorithm & Groove DNA tests
│       └── CanvasAudioMeter.spec.ts  # M6: Canvas visualizer tests
Tests/
└── Verification/
    └── test_phase4_creative_dsp_verification.cpp # M6: Standalone C++ verification harness
```
