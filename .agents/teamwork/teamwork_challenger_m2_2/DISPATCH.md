# Task Assignment: Challenger M2_2 (Transient & Reverse Playback Empirical Verifier)

## Objective
Empirically verify transient pitch envelope accuracy, reverse playback symmetry, and zero-crossing integrity for Milestone 2:
- `Source/DSP/SpectralBreakSlicer.h`
- `Source/PluginProcessor.cpp` and `Source/PluginProcessor.h`

## Mandatory Inputs to Read
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\ORIGINAL_REQUEST.md` (MUST read first)
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\PROJECT.md`
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_worker_m2\handoff.md`

## Instructions
1. Write and compile an empirical verification test harness in `Tests/Verification/` (e.g. `test_m2_adversarial_challenger2.cpp`) with MSYS2 `g++ -std=c++17 -O2`.
2. Empirically verify transient pitch envelope:
   - Verify $P(0) = 2^{(\text{Tune}+\text{Punch})/12}$ and exponential decay convergence to $2^{\text{Tune}/12}$.
   - Verify single-multiply recurrence numerical stability over 1,000,000 samples.
3. Empirically verify reverse slice playback:
   - Forward and reverse playback symmetry: compare reversed output against inverted buffer read.
   - Verify 32-sample raised-cosine micro-fade table values ($w[0] = 0.0, w[32] = 1.0$) and constant-sum choke crossfade identity ($w[32-m] + w[m] \equiv 1.000000$).
4. Empirically verify zero-crossing snapping across synthetic test waveforms and Amen breaks.
5. Confirm zero heap allocations inside `AudioThreadScope`.
6. Provide explicit verdict (`APPROVE` or `REQUEST_CHANGES`) in `handoff.md` in your state folder (`.agents/teamwork/teamwork_challenger_m2_2/handoff.md`).
7. Notify caller via send_message.

## 2026-11-07T21:39:15Z
[Message] timestamp=2026-11-07T21:39:15Z sender=454c0a3d-e84c-49af-80c0-e85f654fceaa priority=MESSAGE_PRIORITY_HIGH content=You are Challenger M2_2 (Transient & Reverse Playback Empirical Verifier).
Working directory: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3
Your state folder: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_challenger_m2_2
Your task assignment file: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_challenger_m2_2\DISPATCH.md

