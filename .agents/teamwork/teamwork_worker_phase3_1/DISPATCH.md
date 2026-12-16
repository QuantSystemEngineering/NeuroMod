## 2026-11-07T18:55:50Z

You are Worker 1 for Phase 3 Implementation of the DSGNRG VST3 plugin codebase.

Working directory: G:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3
Your state folder: G:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_worker_phase3_1

MANDATORY FIRST ACTIONS:
1. Read ORIGINAL_REQUEST.md at:
   G:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\ORIGINAL_REQUEST.md
2. Read PROJECT.md at:
   G:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\PROJECT.md
3. Read SCOPE.md at:
   G:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\orchestrator_phase3\SCOPE.md
4. Read Explorer 1's report at:
   G:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_phase3_1\handoff.md
5. Read Explorer 2's report at:
   G:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_phase3_2\handoff.md
6. Read Explorer 3's report at:
   G:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_phase3_3\handoff.md
7. Read domain skill at:
   G:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\skills\dnb-daw-engine\SKILL.md

MANDATORY INTEGRITY WARNING:
DO NOT CHEAT. All implementations must be genuine. DO NOT hardcode test results, create dummy/facade implementations, or circumvent the intended task. A teamwork_auditor will independently verify your work. Integrity violations WILL be detected and your work WILL be rejected.

PHASE 3 IMPLEMENTATION OBJECTIVES:

1. 64-Slot Dynamic Modulation Matrix (`Source/DSP/ModulationMatrix.h`):
   - Implement `Source/DSP/ModulationMatrix.h` providing 64 independent modulation routing slots (`ModSlot`), supporting 17 sources (LFO 1..4, MSEG 1..2, EnvFollowers 1..2, Macros 1..8) and 14 destinations (synth cutoff, resonance, pitch, drive, wavetable pos, sub levels, master filter cutoff, distortion).
   - Implement sub-block anti-zipper linear interpolation (32 samples per sub-block) ensuring smooth continuous parameter updates without CPU spikes.
   - Enforce real-time audio thread safety: zero heap allocations (`g_audioThreadAllocCount == 0`) and zero locks in `processSubBlock()` and `getModulation()`.

2. Complete 32-Parameter APVTS Layout Expansion (`Source/PluginProcessor.h`, `Source/PluginProcessor.cpp`):
   - Expand `createParameterLayout()` in `Source/PluginProcessor.cpp` to incorporate all 32 parameters across:
     - Reese Synth (12): `reese_cutoff`, `reese_res`, `reese_detune`, `reese_drive`, `reese_sub_level`, `reese_spread`, `reese_morph`, `reese_octave`, `reese_attack`, `reese_decay`, `reese_sustain`, `reese_release`
     - 808 Sub Synth (8): `sub808_decay`, `sub808_pitch_decay`, `sub808_drive`, `sub808_glide`, `sub808_snap`, `sub808_punch`, `sub808_sub_level`, `sub808_tune`
     - Liquid Verve Synth (8): `verve_wt_pos`, `verve_cutoff`, `verve_resonance`, `verve_warp`, `verve_lfo_rate`, `verve_lfo_depth`, `verve_attack`, `verve_release`
     - Master & Macros (4): `master_cutoff`, `master_resonance`, `macro_1`, `macro_2`
   - CRITICAL: Retain the existing 6 composition parameters (`tempo`, `complexity`, `genre`, `rootKey`, `swing`, `syncReaper`) so timeline sync (`syncArrangeSequence()`) continues to function without null pointers.
   - Wire parameter reads into `processBlock()` and synth voices, connecting modulated parameters to `setParameters()` or voice render blocks.
   - Verify XML preset persistence in `getStateInformation()` and `setStateInformation()`.

3. Synth Voice Modulation Hooks & Fixes:
   - In `Source/Modules/Synth/NeuroReeseVoice.h`, fix the drive dead code gap so `currentParams.drive` scales audio before `waveShaper.processSample()`. Support dynamic cutoff/resonance/detune updates.
   - In `Source/Modules/Synth/SubLock808Voice.h` and `LiquidVerveVoice.h`, wire dynamic parameter updates.

4. Lock-Free Inter-Module Event Bus (`Source/Core/LockFreeEventBus.h`):
   - Implement `Source/Core/LockFreeEventBus.h` as an SPSC ring buffer using C++11 atomics (`std::atomic<size_t>` head/tail with acquire/release memory orders).
   - Ensure cache-line alignment (`alignas(64)`) to eliminate false sharing.
   - Real-time event structure (trivially copyable POD <= 32 bytes) supporting CV modulation, parameter updates, and triggers. Zero heap allocations during push/pop.

5. React Modulation Matrix UI Tab (`Frontend/Web/src/`):
   - Implement `Frontend/Web/src/components/ModulationMatrixTab.tsx` with:
     - 64 dynamic modulation slots with Bank pagination (A-D, 16 slots each) and Matrix grid view.
     - Source and Destination dropdown selectors.
     - Interactive bipolar depth slider (-100% to +100%) with cyan (+)/magenta (-) visual cues.
     - Slot bypass/enable toggle, clear slot, and reset matrix controls.
   - Integrate the 'matrix' tab into `Frontend/Web/src/App.tsx` navigation bar and view router.
   - Add modulation matrix methods (`setModSlot`, `getModMatrixState`, `resetModMatrix`) to `Frontend/Web/src/services/JuceBridge.ts`.
   - Build and verify frontend with `npm run build` or Vite in `Frontend/Web/`.

6. Standalone Verification Suite & Build:
   - Create and run `Tests/Verification/test_phase3_modmatrix.cpp` verifying:
     - Modulation Matrix 64-slot routing & 32-sample sub-block interpolation.
     - 32-Parameter APVTS layout and XML serialization/deserialization.
     - LockFreeEventBus SPSC ring buffer throughput under multi-threaded concurrency.
     - Real-time safety (zero heap allocations on audio thread).
   - Ensure existing tests (`test_engine_refinements.cpp`, `test_phase2_adversarial.cpp`) continue to pass without regression.
