## 2026-11-07T20:29:33Z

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
