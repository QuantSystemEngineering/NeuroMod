# Task Assignment: Explorer M2_2 (16-Slice Chromatic Mapping & Stem Routing)

## Objective
Investigate and provide an exact implementation strategy for Feature 6 in Milestone 2:
- **Feature 6**: Automatic 16-Slice Chromatic Mapping in C++ (`Source/DSP/SpectralBreakSlicer.h`).
  - Chromatically mapping 16 slices to MIDI notes 36 through 51 (C1..D#2), Channel 12, routing into Bus 3 ("Breaks Out").
  - Onset pruning/subdivision rules guaranteeing exactly 16 slices for any audio input.

## Mandatory Inputs to Read
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\ORIGINAL_REQUEST.md` (MUST read first)
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\PROJECT.md`
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_survey_1\survey_dsp.md`
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\skills\dnb-daw-engine\SKILL.md`

## Instructions
1. Detail the `SliceInfo` / `BreakSlice` data structure (slice index 0..15, midi note 36..51, startSample, endSample, lengthSamples, peakEnergy, isReverse, pitchEnv).
2. Formulate the partition and subdivision logic when detected onsets $K \ne 16$ (keeping top 16 when $K > 16$, or subdividing longest slices at 16th-note boundaries when $K < 16$ with zero-crossing snapping).
3. Specify MIDI note trigger handling and voice allocation on Channel 12.
4. Detail audio output routing to Stem Bus 3 ("Breaks Out").
5. Write your analysis report to `analysis.md` and handoff report to `handoff.md` in your state folder.
6. Notify caller via send_message.


## 2026-11-07T21:15:30Z
You are Explorer M2_2 (16-Slice Chromatic Mapping & Stem Routing Specialist).
Working directory: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3
Your state folder: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_m2_2
Your task assignment file: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_m2_2\DISPATCH.md

MANDATORY INPUTS:
- g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\ORIGINAL_REQUEST.md
- g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\PROJECT.md
- g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_survey_1\survey_dsp.md

Investigate Feature 6 in Milestone 2:
- 16-Slice Chromatic Mapping in C++ (MIDI notes 36..51 on Channel 12, routing into Bus 3 "Breaks Out").
- Onset subdivision/pruning guaranteeing exactly 16 slices for any audio input.
Write your analysis to analysis.md and handoff report to handoff.md in your state folder.
Notify caller via send_message.
