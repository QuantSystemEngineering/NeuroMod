# Task Assignment: Worker M2 (Spectral Flux Break Slicer & Amen Recycler in C++)

## Objective
Implement Milestone 2 Features (4, 5, 6, 7) in production C++:
1. `Source/DSP/SpectralBreakSlicer.h`:
   - STFT spectral flux with High-Frequency Content weighting ($SF_{HFC}$) and adaptive moving-average thresholding.
   - Upward zero-crossing transient snapping ($x[n-1] \le 0 < x[n]$) with progressive multi-tier search radius (64 -> 128 -> 256 samples).
   - Automatic 16-slice chromatic mapping to MIDI notes 36..51 on Channel 12 routing to Stem Bus 3 ("Breaks Out"), with guaranteed 16-slice subdivision/pruning.
   - Transient pitch envelope: $P(t) = 2^{(\text{Tune} + \text{Punch} \cdot e^{-t/\tau})/12}$.
   - Forward and reverse slice playback pointer logic with 32-sample raised-cosine micro-fades.
   - Zero heap allocations during steady-state slice rendering on the audio thread.
2. Integrate into `Source/PluginProcessor.cpp` / `.h` or voice manager for Channel 12 break slicing routing to Bus 3 ("Breaks Out").
3. Standalone verification test: `Tests/Verification/test_m2_spectral_slicer.cpp` compiled with MSYS2 `g++ -std=c++17 -O2`. Verify:
   - Zero-crossing snapping alignment for all 16 slices
   - Exactly 16 chromatic slices generated from break input
   - Pitch envelope transient drop
   - Reverse slice playback with micro-fade continuity
   - Zero heap allocations during steady-state rendering
   - Zero regressions across existing Phase 3 and Milestone 1 test suites

## Mandatory Inputs to Read
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\ORIGINAL_REQUEST.md` (MUST read first)
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\PROJECT.md`
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_m2_1\analysis.md`
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_m2_2\analysis.md`
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_m2_3\analysis.md`
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\skills\dnb-daw-engine\SKILL.md`

## Exclusive Write Ownership
You exclusively own and may write to:
- `Source/DSP/SpectralBreakSlicer.h`
- `Source/PluginProcessor.cpp`
- `Source/PluginProcessor.h`
- `Tests/Verification/test_m2_spectral_slicer.cpp` (and its compiled executable)
- Your state folder: `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_worker_m2\`

## Mandatory Integrity Warning
DO NOT CHEAT. All implementations must be genuine. DO NOT hardcode test results, create dummy/facade implementations, or circumvent the intended task. A teamwork_auditor will independently verify your work. Integrity violations WILL be detected and your work WILL be rejected.

## Completion Criteria
1. Header file `Source/DSP/SpectralBreakSlicer.h` implemented and syntactically correct standard C++17.
2. Verification test compiles and executes with all assertions passing.
3. Zero heap allocations confirmed on audio thread.
4. Detailed handoff report written to `handoff.md` in your state folder.
5. Notify caller via send_message when complete.

## 2026-11-07T21:25:45Z
Worker M2 dispatched to implement Spectral Flux Break Slicer & Amen Recycler in C++.
