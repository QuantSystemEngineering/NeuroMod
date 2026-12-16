# Task Assignment: Forensic Auditor M2 (Milestone 2 Integrity Auditor)

## Objective
Perform forensic integrity verification on Milestone 2 Break Slicer implementation:
- `Source/DSP/SpectralBreakSlicer.h`
- `Source/PluginProcessor.cpp` and `Source/PluginProcessor.h`
- `Tests/Verification/test_m2_spectral_slicer.cpp`

## Mandatory Inputs to Read
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\ORIGINAL_REQUEST.md` (MUST read first)
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\PROJECT.md`
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_worker_m2\handoff.md`

## Instructions
1. Perform static analysis and AST / code inspection of all newly created/modified code:
   - Verify that there are NO hardcoded slice tables, mocked transient detection outputs, dummy facades, or shortcuts.
   - Verify that Cooley-Tukey 512-point FFT is genuine bit-reversal and butterfly arithmetic.
   - Verify that $SF_{HFC} = \sum k \cdot \mathcal{H}(\Delta |X|)$ is genuine spectral flux calculation.
   - Verify that zero-crossing snapping checks genuine sample data ($x[n-1] \le 0 < x[n]$).
   - Verify that 16-slice chromatic mapping (notes 36..51 on Channel 12, Bus 3) executes real voice rendering.
   - Verify that pitch envelope and reverse playback perform real arithmetic.
2. Verify execution traces:
   - Confirm that `test_m2_spectral_slicer.cpp` executes genuine algorithmic math and assertions.
3. Check memory safety:
   - Confirm STRICTLY ZERO heap allocations on the audio processing thread during steady-state processing.
4. Check regressions:
   - Verify that M1 and Phase 3 modules continue to function with zero regressions.
5. Provide explicit binary verdict (`CLEAN` or `INTEGRITY VIOLATION`) in `handoff.md` in your state folder (`.agents/teamwork/teamwork_auditor_m2/handoff.md`).
6. Notify caller via send_message.


## 2026-11-07T21:39:25Z
You are Forensic Auditor M2 (Milestone 2 Integrity Auditor).
Working directory: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3
Your state folder: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_auditor_m2
Your task assignment file: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_auditor_m2\DISPATCH.md

MANDATORY INPUTS:
- g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\ORIGINAL_REQUEST.md
- g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\PROJECT.md
- g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_worker_m2\handoff.md

Perform forensic integrity verification on Milestone 2:
- Source/DSP/SpectralBreakSlicer.h
- Source/PluginProcessor.cpp and Source/PluginProcessor.h
- Tests/Verification/test_m2_spectral_slicer.cpp

Check for hardcoded slice tables, mocked transient detection outputs, dummy facades, or shortcuts.
Verify genuine Cooley-Tukey 512-point FFT bit-reversal and butterfly arithmetic, genuine HFC spectral flux math, genuine zero-crossing checks (x[n-1] <= 0 < x[n]), real 16-slice chromatic voice rendering, and strictly zero heap allocations on the audio processing thread during steady-state processing.
Verify zero regressions on M1 and Phase 3 suites.
Write your audit report and explicit binary verdict (CLEAN or INTEGRITY VIOLATION) in handoff.md in your state folder.
Notify caller via send_message.
