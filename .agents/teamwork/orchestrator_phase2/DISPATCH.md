## 2026-11-07T15:45:03Z
Execute Phase 2: Decoupled Headless Engine, Native Drum Sampler & CLI per the approved plan (plan_daw_headless_modular_scope.md) and master architectural specifications (DAW_ARCHITECTURAL_AUDIT_AND_PROPOSAL.md).

Integrity mode: development

## Requirements & Scope of Phase 2:
1. Native C++ DrumSamplerVoice (`Source/Modules/Synth/DrumSamplerVoice.h`):
   - Real-time safe drum playback on MIDI Ch 10 to eliminate the webview-only Tone.js drum disconnect.
   - Non-owning raw buffer pointers to pre-allocated sample memory (`const float* const* channelData`, `numChannels`, `numSamples`). Zero heap allocations on the audio thread.
   - 4 discrete choke groups (Kick, Snare, Closed Hat, Open Hat) with fast micro-fade voice theft.
   - Velocity-layered sample triggering and root-pitch / pitch envelope support.
   - Integrate into `PluginProcessor.cpp` / `DSGNRGAudioProcessor` as `synthDrums` routing to the `kickBuf`, `snareBuf`, and `breaksBuf` multi-bus stems.
2. Sample-Accurate TransportController (`Source/Core/TransportController.h`):
   - Autonomous, sample-accurate clock for headless execution independent of host DAW playheads.
   - `advanceBlockSlices` block decomposition for loop wrap handling: slices wrapping blocks into `[start, loopEnd)` at offset 0 and `[loopStart, loopStart + remaining)` at offset `samplesBeforeWrap`, guaranteeing zero dropped timeline events on beat 1.
   - Lock-free atomic seek queue (`pendingSeekSample`) drained via `exchange(-1)`.
3. Multi-Threaded OfflineRenderer (`Source/Export/OfflineRenderer.h`):
   - Fast-bounce rendering generating discrete 24-bit broadcast WAV master and individual stem tracks at 15x–40x real-time speed.
   - Progress callbacks and cancellation token support.
4. Decoupled Headless Core Engine Target (`libdsgnrg_engine`):
   - Separate CMake target in `CMakeLists.txt` compiling the DSP core, synths, sequencers, and offline renderer with zero GUI (`juce_gui_basics`, `WebView2Loader`) dependencies.
5. C99 ABI & Headless CLI (`Source/Headless/dsgnrg_engine_c.h` & `Source/Headless/CliMain.cpp`):
   - Pure C99 ABI specification (`dsgnrg_engine_c.h`) verified with `gcc -std=c99`.
   - Standalone `dsgnrg-cli` executable for batch rendering, project compilation, and stem export.
6. Verification & Test Execution:
   - Run and expand `test_engine_refinements.exe` to verify DrumSamplerVoice zero-allocation, choke groups, and TransportController loop-wrapping sub-slicing.
   - Verify C99 ABI compilation and CLI invocation.

---
Working directory: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3
State folder: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\orchestrator_phase2
Original request file: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\ORIGINAL_REQUEST.md
Master proposal file: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\DAW_ARCHITECTURAL_AUDIT_AND_PROPOSAL.md
Plan file: C:\Users\Raiden\.gemini\antigravity\brain\e0702ada-cda1-405a-9790-d0082429667f\plan_daw_headless_modular_scope.md

