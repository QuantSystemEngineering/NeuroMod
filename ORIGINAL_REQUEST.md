# Original User Request

## Initial Request — 2026-11-07T20:29:33Z

Implement Phase 4: Creative DSP Modules & High-Performance UX Telemetry as production features integrated into the DSGNRG DNB MIDI VST3 DAW and plugin codebase.

Working directory: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3
Integrity mode: development

## Verification Resources
- Use and extend the existing repository build systems, C++ test runners (CTest/CMake), and frontend test suites (`npm test`).

## Requirements

### R1. 3-Band Linkwitz-Riley Neuro-Bass Morphing Matrix
Implement a 3-band 4th-order Linkwitz-Riley crossover filter with a phase-compensating all-pass network (AP_f_high) ensuring 0.00 dB flat summation across all frequencies, a Chebyshev 3rd-order polynomial wavefolder (T_3(x) = 4x^3 - 3x), and a 2D formant pad.

### R2. Spectral Flux Break Slicer & Amen Recycler in C++
Implement a C++ break slicer and recycler featuring zero-crossing transient detection, automatic 16-slice chromatic mapping, transient pitch envelopes, and reverse slice playback.

### R3. Recursive Bjorklund Euclidean Polyrhythm Generator in TypeScript/C++
Implement an exact recursive Bjorklund Euclidean distribution algorithm delivering maximal evenness across syncopated DNB grids (including (5, 8) and (7, 16)) with groove swing DNA integration.

### R4. High-Performance UX Telemetry & Canvas Visualizers
Replace DOM-meter React components with GPU-accelerated HTML5 Canvas components (CanvasAudioMeter.tsx, oscilloscope, stereo meters, 512-point FFT spectrum visualizer) rendering continuously without triggering React DOM re-renders.

### R5. Modern Docked 3-Pane Responsive Workspace & Performance Macro Scenes
Implement a Bitwig/Ableton-style docked workspace layout with collapsible sidebars (Library Browser, Modulation Matrix, Inspector), linear/log/bipolar knob drag physics, and real-time performance macro scene snapshot morphing.

### R6. Verification & Real-Time Safety Certification
Build standalone C++ test executables and frontend test suites validating zero regressions, real-time audio thread safety with zero heap allocations on audio threads, and full gate certification.

## Acceptance Criteria

### Audio DSP & Real-Time Safety
- [x] 3-band 4th-order Linkwitz-Riley crossover with phase-compensating all-pass network (AP_f_high) yields 0.00 dB flat summation across the audible spectrum.
- [x] Chebyshev 3rd-order wavefolder implements T_3(x) = 4x^3 - 3x with 2D formant pad modulation.
- [x] C++ break slicer detects transients at zero-crossings, automatically maps 16 chromatic slices, applies transient pitch envelopes, and supports reverse slice playback.
- [x] Zero heap allocations occur on the audio processing threads during steady-state processing.

### Rhythm Generation & Sync
- [x] Recursive Bjorklund Euclidean algorithm generates maximally even distributions across DNB grids, including (5, 8) and (7, 16) patterns.
- [x] Groove swing DNA integration applies parameterized timing offsets to rhythmic output.

### UX Telemetry & Responsive Interface
- [x] HTML5 Canvas visualizers (CanvasAudioMeter.tsx, oscilloscope, stereo meters, 512-point FFT spectrum visualizer) update and render without triggering React component re-renders.
- [x] Docked 3-pane layout provides responsive, collapsible sidebars for Library Browser, Modulation Matrix, and Inspector.
- [x] Rotary knobs support linear, logarithmic, and bipolar drag interactions.
- [x] Performance macro scenes support real-time snapshot interpolation and morphing.

### Test Verification
- [x] Standalone C++ test executables compile and pass all test assertions for crossover flatness, wavefolder polynomial output, slicer transients, and real-time safety.
- [x] Frontend test suites compile and pass all unit/integration tests for Canvas meters, layout switching, and Euclidean rhythm generation.
