# Task Assignment: Explorer M1_2 (Chebyshev 3rd-Order Wavefolder)

## Objective
Investigate and provide an exact implementation strategy for Feature 2 in Milestone 1:
- **Feature 2**: Chebyshev 3rd-order polynomial wavefolder implementing $T_3(x) = 4x^3 - 3x$ with symmetric triangle reflection folding into $[-1.0, 1.0]$, drive gain, DC bias, morph blend, and zero heap allocations.

## Mandatory Inputs to Read
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\ORIGINAL_REQUEST.md` (MUST read first)
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\PROJECT.md`
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_survey_1\survey_dsp.md`
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\skills\dnb-daw-engine\SKILL.md`

## Instructions
1. Specify the exact header file `Source/DSP/ChebyshevWavefolder.h` within `namespace DSGNRG::DSP`.
2. Confirm the folding logic (triangle reflection avoiding cubic divergence) and polynomial evaluation ($4u^3 - 3u$).
3. Specify methods: `setParameters(float drive, float morph, float bias = 0.0f) noexcept` and `processSample(float in) const noexcept`.
4. Confirm zero heap allocation and real-time safety invariants.
5. Provide implementation report to `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_m1_2\analysis.md` and handoff report in your state folder.


## 2026-11-07T20:42:37Z
[Message] sender=454c0a3d-e84c-49af-80c0-e85f654fceaa priority=MESSAGE_PRIORITY_HIGH
You are Explorer M1_2 (Chebyshev Wavefolder Specialist).
Working directory: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3
Your state folder: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_m1_2
Your task assignment file: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_m1_2\DISPATCH.md
MANDATORY: Read g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\ORIGINAL_REQUEST.md, g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\PROJECT.md, and g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_survey_1\survey_dsp.md before starting work.

Investigate and provide an exact implementation strategy for Feature 2 in Milestone 1:
- Chebyshev 3rd-order polynomial wavefolder implementing T_3(x) = 4x^3 - 3x with symmetric triangle reflection folding into [-1.0, 1.0], drive gain, DC bias, morph blend, and zero heap allocations.

Do NOT modify any source code files. Write your analysis report to g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_m1_2\analysis.md and write your handoff report to handoff.md in your state folder.
When complete, notify the caller via send_message.
