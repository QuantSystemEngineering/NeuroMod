# Task Assignment: Worker M1 (Linkwitz-Riley Crossover, Chebyshev Wavefolder & 2D Formant Pad Implementation)

## Objective
Implement Feature 1, Feature 2, and Feature 3 of Milestone 1 in production C++ within `Source/DSP/`:
1. `Source/DSP/LinkwitzRileyCrossover.h`: 3-band 4th-order Linkwitz-Riley crossover filter with phase-compensating all-pass network ($AP_{f_{high}}$) ensuring 0.00 dB flat summation across all frequencies ($20\text{ Hz} - 20\text{ kHz}$) and zero heap allocations.
2. `Source/DSP/ChebyshevWavefolder.h`: Chebyshev 3rd-order polynomial wavefolder implementing $T_3(x) = 4x^3 - 3x$ with symmetric triangle reflection folding into $[-1.0, 1.0]$, drive gain, DC bias, morph blend, and zero heap allocations.
3. `Source/DSP/FormantPad2D.h`: Continuous 2D Formant Pad modulating vocal formant characteristics across vowels U(0,0), O(1,0), A(0,1), E(1,1) using dual SVF/biquad bandpass resonators, bilinear interpolation, and zero heap allocations.
4. Integrate the crossover, wavefolder, and formant pad into `Source/Modules/Synth/NeuroReeseVoice.h`.
5. Compile and run a standalone verification test in `Tests/Verification/` using MSYS2 `g++ -std=c++17 -O2` verifying:
   - 0.00 dB flat magnitude summation across all frequencies ($20\text{ Hz} - 20\text{ kHz}$)
   - Chebyshev polynomial output $T_3(x) = 4x^3 - 3x$ and pure 3rd harmonic $\cos(3\theta)$
   - Formant pad bilinear vowel interpolation
   - Zero heap allocations during steady-state processing

## Mandatory Inputs to Read
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\ORIGINAL_REQUEST.md` (MUST read first)
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\PROJECT.md`
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_m1_1\analysis.md`
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_m1_2\analysis.md`
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_m1_3\analysis.md`
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\skills\dnb-daw-engine\SKILL.md`

## Exclusive Write Ownership
You exclusively own and may write to:
- `Source/DSP/LinkwitzRileyCrossover.h`
- `Source/DSP/ChebyshevWavefolder.h`
- `Source/DSP/FormantPad2D.h`
- `Source/Modules/Synth/NeuroReeseVoice.h`
- `Tests/Verification/test_m1_crossover_wavefolder.cpp` (and its compiled executable)
- Your state folder: `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_worker_m1\`

## Mandatory Integrity Warning
DO NOT CHEAT. All implementations must be genuine. DO NOT hardcode test results, create dummy/facade implementations, or circumvent the intended task. A teamwork_auditor will independently verify your work. Integrity violations WILL be detected and your work WILL be rejected.

## Completion Criteria
1. Header files created and syntactically correct C++17/20.
2. Verification test compiles and executes with all assertions passing.
3. Zero heap allocations confirmed on audio thread.
4. Detailed handoff report written to `handoff.md` in your state folder.
5. Notify caller via send_message when complete.


## 2026-11-07T20:51:17Z
You are Worker M1 (DSP Implementation Worker).
Working directory: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3
Your state folder: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_worker_m1
Your task assignment file: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_worker_m1\DISPATCH.md

MANDATORY INPUTS TO READ FIRST:
- g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\ORIGINAL_REQUEST.md
- g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\PROJECT.md
- g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_m1_1\analysis.md
- g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_m1_2\analysis.md
- g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_m1_3\analysis.md
- g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\skills\dnb-daw-engine\SKILL.md

MANDATORY INTEGRITY WARNING:
DO NOT CHEAT. All implementations must be genuine. DO NOT hardcode test results, create dummy/facade implementations, or circumvent the intended task. A teamwork_auditor will independently verify your work. Integrity violations WILL be detected and your work WILL be rejected.

EXCLUSIVE WRITE OWNERSHIP:
You exclusively own and may write to:
- Source/DSP/LinkwitzRileyCrossover.h
- Source/DSP/ChebyshevWavefolder.h
- Source/DSP/FormantPad2D.h
- Source/Modules/Synth/NeuroReeseVoice.h
- Tests/Verification/test_m1_crossover_wavefolder.cpp (and its binary)
- Your state folder: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_worker_m1\

Implement the 3 C++ headers, integrate into NeuroReeseVoice.h, compile and run the verification test with MSYS2 g++, verify zero heap allocations on the audio thread, and write your handoff report to handoff.md in your state folder.
When complete, notify the caller via send_message.
