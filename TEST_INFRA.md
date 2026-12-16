# E2E Test Infra: DSGNRG Phase 4 Creative DSP & Telemetry

## Test Philosophy
- Opaque-box, requirement-driven. Derives from user requirements and acceptance criteria in `ORIGINAL_REQUEST.md`.
- Methodology: Category-Partition + Boundary Value Analysis (BVA) + Pairwise Combinatorial + Real-World Workload Testing across Tiers 1-4.
- Real-time safety validation: Intercepts `operator new` / `operator delete` to certify zero heap allocations on audio threads.

## Feature Inventory & Test Mapping
| # | Feature | Source (Requirement) | Tier 1 (Feature) | Tier 2 (Boundary) | Tier 3 (Cross-Feature) | Tier 4 (Workload) |
|---|---------|----------------------|:----------------:|:-----------------:|:----------------------:|:-----------------:|
| 1 | 3-Band LR4 Crossover ($AP_{f_{high}}$) | ORIGINAL_REQUEST §R1 | 5 | 5 | ✓ | ✓ |
| 2 | Chebyshev 3rd-Order Wavefolder | ORIGINAL_REQUEST §R1 | 5 | 5 | ✓ | ✓ |
| 3 | Continuous 2D Formant Pad | ORIGINAL_REQUEST §R1 | 5 | 5 | ✓ | ✓ |
| 4 | Spectral Flux Transient Detection | ORIGINAL_REQUEST §R2 | 5 | 5 | ✓ | ✓ |
| 5 | Zero-Crossing Transient Snapping | ORIGINAL_REQUEST §R2 | 5 | 5 | ✓ | ✓ |
| 6 | Automatic 16-Slice Chromatic Mapping | ORIGINAL_REQUEST §R2 | 5 | 5 | ✓ | ✓ |
| 7 | Transient Pitch Envelope & Reverse Playback | ORIGINAL_REQUEST §R2 | 5 | 5 | ✓ | ✓ |
| 8 | Recursive Bjorklund Euclidean Generator | ORIGINAL_REQUEST §R3 | 5 | 5 | ✓ | ✓ |
| 9 | Groove Swing DNA Integration | ORIGINAL_REQUEST §R3 | 5 | 5 | ✓ | ✓ |
| 10 | Decoupled HTML5 Canvas Telemetry | ORIGINAL_REQUEST §R4 | 5 | 5 | ✓ | ✓ |
| 11 | GPU-Accelerated Canvas Visualizer Suite | ORIGINAL_REQUEST §R4 | 5 | 5 | ✓ | ✓ |
| 12 | Bitwig/Ableton Modern Docked 3-Pane UI | ORIGINAL_REQUEST §R5 | 5 | 5 | ✓ | ✓ |
| 13 | Rotary Knob Physics (Linear/Log/Bipolar) | ORIGINAL_REQUEST §R5 | 5 | 5 | ✓ | ✓ |
| 14 | Performance Macro Scene Morphing Engine | ORIGINAL_REQUEST §R5 | 5 | 5 | ✓ | ✓ |
| 15 | Audio Thread Zero Allocation Certification| ORIGINAL_REQUEST §R6 | 5 | 5 | ✓ | ✓ |
| 16 | Standalone C++ Test Executable Verification| ORIGINAL_REQUEST §R6 | 5 | 5 | ✓ | ✓ |
| 17 | Frontend Vitest Test Modernization | ORIGINAL_REQUEST §R6 | 5 | 5 | ✓ | ✓ |

## Test Architecture
1. **C++ Real-Time Safety & DSP Test Runner**:
   - Source: `Tests/Verification/test_phase4_creative_dsp_verification.cpp`
   - Command: `g++ -std=c++17 -O2 -I Source -I Tests/Verification -I Tests/Verification/mock_juce Tests/Verification/test_phase4_creative_dsp_verification.cpp -o Tests/Verification/test_phase4_creative_dsp_verification.exe && .\Tests\Verification\test_phase4_creative_dsp_verification.exe`
   - Validates:
     - 0.00 dB flatness of 3-band LR4 crossover ($AP_{f_{high}}$) across 20 Hz to 20 kHz
     - Chebyshev polynomial $T_3(x) = 4x^3 - 3x$ output and fold boundedness
     - Formant pad bilinear interpolation across vowels U, O, A, E
     - Break slicer spectral flux onsets, zero-crossing snapping, and reverse slice playback
     - Bjorklund Euclidean algorithm maximal evenness across (5,8), (7,16), and arbitrary $(k, n)$
     - Zero heap allocations over 50,000 continuous audio sub-blocks
2. **Frontend Vitest Test Runner**:
   - Location: `Frontend/Web`
   - Command: `npx vitest run`
   - Validates:
     - `src/__tests__/EuclideanEngine.spec.ts`: Bjorklund recursion, non-negative rotation modulo, Groove DNA swing offsets
     - `src/__tests__/CanvasAudioMeter.spec.ts`: Canvas rendering, DPI scaling, peak hold decay, zero DOM re-renders
     - Modernized test suites with 100% green pass rate

## Real-World Application Scenarios (Tier 4)
| # | Scenario | Features Exercised | Target BPM / Scale | Complexity |
|---|----------|--------------------|--------------------|------------|
| 1 | Heavy Neurofunk Drop | F1, F2, F3, F10, F11, F14 | 174 BPM / F Minor | High |
| 2 | Roller Amen Chop & Pitch Dive | F4, F5, F6, F7, F9, F11 | 174 BPM / Break Chop | High |
| 3 | Syncopated Euclidean Polyrhythm Matrix | F8, F9, F12, F13 | 174 BPM / Poly (5,8)/(7,16) | High |
| 4 | Live Performance Macro Snapshot Morphing | F10, F11, F12, F13, F14 | 174 BPM / Scene A->B->C->D | High |
| 5 | Steady-State Audio Thread Stress Test (50,000 blocks)| F1, F2, F3, F4, F7, F8, F15 | 174 BPM / Continuous | Critical |
