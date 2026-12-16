# Task Assignment: Explorer 1 (DSP Architecture & C++ Audio Engine)

## Objective
Survey the C++ DSP architecture and audio engine in the DSGNRG DNB MIDI VST3 DAW and plugin codebase. Map existing implementations, interfaces, audio graph integration points, and prepare detailed specifications for Requirements R1, R2, and R6:
- **R1**: 3-Band Linkwitz-Riley 4th-order crossover filter with phase-compensating all-pass network (AP_f_high) ensuring 0.00 dB flat summation across all frequencies, Chebyshev 3rd-order polynomial wavefolder (T_3(x) = 4x^3 - 3x), and 2D formant pad.
- **R2**: Spectral Flux Break Slicer & Amen Recycler in C++ featuring zero-crossing transient detection, automatic 16-slice chromatic mapping, transient pitch envelopes, and reverse slice playback.
- **R6 (DSP part)**: Real-time audio thread safety with zero heap allocations during steady-state processing.

## Mandatory Inputs to Read
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\ORIGINAL_REQUEST.md` (MUST read first)
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\skills\dnb-daw-engine\SKILL.md`

## Instructions
1. Inspect the C++ codebase (source directories, headers, CMakeLists.txt, audio processor, module manager, synth/DSP classes).
2. Document existing filter, wavefolder, sampler/slicer, and DSP module conventions.
3. Identify exact file paths, class hierarchies (`ModuleBase`, `IModule`, etc.), audio buffers, and thread-safety invariants.
4. Detail the mathematical and algorithmic design for the 3-band LR4 crossover + all-pass compensation, Chebyshev wavefolder, 2D formant pad, and spectral flux zero-crossing break slicer.
5. Provide a comprehensive survey report saved to your state folder:
   `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_survey_1\survey_dsp.md`
   and a summary in `handoff.md`.


## 2026-11-07T20:31:16Z
[Message] timestamp=2026-11-07T20:31:16Z sender=454c0a3d-e84c-49af-80c0-e85f654fceaa priority=MESSAGE_PRIORITY_HIGH content=You are Explorer 1 (DSP Codebase Surveyor).
Working directory: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3
Your state folder: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_survey_1
Your task assignment file: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_survey_1\DISPATCH.md
MANDATORY: Read g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\ORIGINAL_REQUEST.md and g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\skills\dnb-daw-engine\SKILL.md before starting work.

Survey the C++ DSP architecture and audio engine in the DSGNRG DNB MIDI VST3 DAW and plugin codebase. Map existing implementations, interfaces, audio graph integration points, and prepare detailed specifications for Requirements R1, R2, and R6:
- R1: 3-Band Linkwitz-Riley 4th-order crossover filter with phase-compensating all-pass network (AP_f_high) ensuring 0.00 dB flat summation across all frequencies, Chebyshev 3rd-order polynomial wavefolder (T_3(x) = 4x^3 - 3x), and 2D formant pad.
- R2: Spectral Flux Break Slicer & Amen Recycler in C++ featuring zero-crossing transient detection, automatic 16-slice chromatic mapping, transient pitch envelopes, and reverse slice playback.
- R6: Real-time audio thread safety with zero heap allocations during steady-state processing.

Do NOT modify any source code files. Write your comprehensive report to g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_survey_1\survey_dsp.md and write your handoff report to handoff.md in your state folder.
When complete, notify the caller via send_message.
