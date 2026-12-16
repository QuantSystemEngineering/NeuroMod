## 2026-11-07T15:58:44Z
You are Worker 1 (teamwork_worker) on the Phase 2 implementation team.

## MANDATORY INTEGRITY WARNING
DO NOT CHEAT. All implementations must be genuine. DO NOT hardcode test results, create dummy/facade implementations, or circumvent the intended task. A teamwork_auditor will independently verify your work. Integrity violations WILL be detected and your work WILL be rejected.

## Mandatory Inputs & Rules
- You MUST read `ORIGINAL_REQUEST.md` at: `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\ORIGINAL_REQUEST.md` before starting.
- Master proposal: `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\DAW_ARCHITECTURAL_AUDIT_AND_PROPOSAL.md`
- Project & Scope: `PROJECT.md` and `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\orchestrator_phase2\SCOPE.md`
- Domain skill: `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\skills\dnb-daw-engine\SKILL.md`
- Explorer handoff reports and complete designs:
  - Explorer 1 (DrumSamplerVoice & PluginProcessor): `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_phase2_1\handoff.md` and `analysis.md`
  - Explorer 2 (TransportController & OfflineRenderer): `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_phase2_2\handoff.md` and `analysis.md`
  - Explorer 3 (Headless Target, C99 ABI & CLI): `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_phase2_3\handoff.md` and `analysis.md`
- Working directory: `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3`
- State folder: `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_worker_phase2_1`

## File Write Ownership
You exclusively own and will write/modify:
- `Source/Modules/Synth/DrumSamplerVoice.h` (NEW)
- `Source/Core/TransportController.h` (NEW)
- `Source/Export/OfflineRenderer.h` (NEW)
- `Source/Export/OfflineRenderer.cpp` (NEW)
- `Source/Headless/dsgnrg_engine_c.h` (NEW)
- `Source/Headless/dsgnrg_engine_c.cpp` (NEW)
- `Source/Headless/CliMain.cpp` (NEW)
- `Source/Core/IModule.h` (GUI decoupling guard)
- `Source/PluginProcessor.h` & `Source/PluginProcessor.cpp` (`synthDrums` integration)
- `CMakeLists.txt` (`dsgnrg_engine` & `dsgnrg-cli` targets, purge dead Python3 link)
- `Tests/Verification/test_engine_refinements.cpp` (Diagnostic fixes & comprehensive test expansions)

## Tasks & Implementation Requirements

### 1. Native C++ Drum Sampler (`Source/Modules/Synth/DrumSamplerVoice.h`)
- Implement `DrumSamplerSound : public juce::SynthesiserSound`:
  - Retains sample buffer memory (`std::shared_ptr<juce::AudioBuffer<float>>`) on the main thread.
  - Exposes non-owning raw buffer pointer (`const juce::AudioBuffer<float>* getBuffer() const`).
  - Supports choke groups: 1 = Kick, 2 = Snare, 3 = Closed Hat, 4 = Open Hat.
  - Supports velocity ranges (`minVelocity`, `maxVelocity`) and root note/pitch.
  - Applies to MIDI Ch 10 (`midiChannel == 10`).
- Implement `DrumSamplerVoice : public juce::SynthesiserVoice`:
  - Borrows raw pointer `const juce::AudioBuffer<float>* activeBuffer`.
  - ZERO heap allocations on audio thread during `startNote` and `renderNextBlock`.
  - 4 discrete choke groups with fast micro-fade voice theft: when a Closed Hat note is triggered, any active voice in the Open Hat group immediately enters a 64-sample (~1.4 ms) linear attenuation micro-fade (`startChokeFade(64)`) to eliminate audible DC step clicks/pops.
  - Pitch envelope support (e.g. 808/kick pitch drop) and velocity scaling.
  - Directs rendering into stem buffers via `DrumBusRouting` context (Kick -> Bus 1, Snare -> Bus 2, Breaks/Hats -> Bus 3) with fallback to `masterBuf` if aux buses are disabled, with zero master doubling.
- Implement `DrumSynthesiser : public juce::Synthesiser`:
  - Coordinates choke groups across voices and handles voice allocation.

### 2. Integration into `PluginProcessor.h` / `PluginProcessor.cpp`
- Declare `DrumSynthesiser synthDrums;` in `Source/PluginProcessor.h`.
- In `PluginProcessor.cpp`:
  - Initialize default drum sounds and voices in constructor / `prepareToPlay`.
  - In `processBlock()`, render `synthDrums` using `kickBuf`, `snareBuf`, `breaksBuf`, and `masterBuf`, respecting `masterSendEnabled` and bus enablement checks without doubling.

### 3. Sample-Accurate TransportController (`Source/Core/TransportController.h`)
- Autonomous sample-accurate clock for headless execution independent of host DAW playheads.
- `advanceBlockSlices` block decomposition for loop wrap handling:
  When a block crosses `loopEnd`, decompose into:
  - Slice 0: `[start, loopEnd)` at buffer offset 0 (length = `loopEnd - start`).
  - Slice 1: `[loopStart, loopStart + remaining)` at buffer offset `samplesBeforeWrap` (length = `numSamples - samplesBeforeWrap`).
  Guarantees zero dropped timeline events on Beat 1.
- Lock-free atomic seek queue: `std::atomic<int64_t> pendingSeekSample` drained via `exchange(-1, std::memory_order_acq_rel)`.
- Thread-safe play/pause/seek controls.

### 4. Multi-Threaded OfflineRenderer (`Source/Export/OfflineRenderer.h` & `.cpp`)
- Fast-bounce rendering generating discrete 24-bit broadcast WAV master and 7 stem tracks (`Kick`, `Snare`, `Breaks`, `Sub Bass`, `Reese`, `Pads`, `Leads FX`) in a single pass at 15x–44x real-time speed.
- Pre-allocated `juce::AudioFormatWriter` instances, zero allocations inside the inner block loop.
- Progress callback (`std::function<void(float progress)>`) and cancellation token (`std::atomic<bool> cancelRequested`).

### 5. Decoupled Headless Target `dsgnrg_engine` (`CMakeLists.txt` & `Source/Core/IModule.h`)
- Guard `IUIModule` in `Source/Core/IModule.h` with `#if JUCE_MODULE_AVAILABLE_juce_gui_basics`.
- In `CMakeLists.txt`, create `dsgnrg_engine` static library compiling DSP core, synths, sequencers, transport, and offline renderer with zero GUI (`juce_gui_basics`, `juce_gui_extra`, `WebView2Loader`) dependencies.
- Remove dead `find_package(Python3)` dependency.

### 6. Pure C99 ABI (`Source/Headless/dsgnrg_engine_c.h` & `dsgnrg_engine_c.cpp`)
- Strict C99 header verified via `gcc -std=c99 -Wall -Wextra -pedantic`.
- Opaque handle `typedef struct dsgnrg_engine_t dsgnrg_engine_t;`.
- Complete lifecycle, transport, rendering, and MIDI push functions.
- Implementation wraps the C++ engine.

### 7. Headless CLI (`Source/Headless/CliMain.cpp`)
- Standalone `dsgnrg-cli` executable parsing `--render`, `--export-stems`, `--bars`, `--bpm`, `--genre`, `--format`, `--sample-rate`, and displaying terminal progress.

### 8. Verification & Test Suite Execution
- In `Tests/Verification/test_engine_refinements.cpp`:
  - Fix Subtest 1.7b thread race barrier.
  - Fix 2.2b/2.3a test harness allocation false positive using RAII `AudioThreadScope`.
  - Add comprehensive assertions for:
    - `DrumSamplerVoice` zero heap allocation during playback.
    - Choke groups: Closed Hat choking Open Hat with 64-sample micro-fade.
    - `TransportController` loop-wrapping block decomposition continuity.
    - C99 ABI smoke compilation (`gcc -std=c99`).
- Compile and run `Tests/Verification/test_engine_refinements.exe` with MinGW `g++ -std=c++17`. Verify 100% of tests pass!
- Compile and run C99 smoke test with `gcc -std=c99`. Verify 100% pass!
- Document commands and results in `handoff.md`.
