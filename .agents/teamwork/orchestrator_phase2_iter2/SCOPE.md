# Scope: Phase 2 Decoupled Headless Engine, Native Drum Sampler & CLI (Iteration 2 Remediation)

## Architecture Overview
Phase 2 implements the decoupled headless C++ engine library (`dsgnrg_engine`), native real-time safe drum sampler (`DrumSamplerVoice.h`), sample-accurate autonomous clock (`TransportController.h`), multi-threaded stem renderer (`OfflineRenderer.h`), pure C99 ABI (`dsgnrg_engine_c.h`), and standalone CLI executable (`dsgnrg-cli`).

## Remediation Objectives (Iteration 2)
1. `Source/Core/TransportController.h`: Rename member variable `isLooping` (line 309) to `loopEnabled_` (or `isLooping_`) to resolve identifier collision with `bool isLooping() const noexcept` (line 183), updating all references.
2. `Source/Modules/Synth/DrumSamplerVoice.h`: Remove invalid `.get()` calls on raw pointers `auto* sound` in lines 347, 353, 357, 359, 364, 366, 379.
3. `Source/Headless/dsgnrg_engine_c.cpp`: Fix const discard on `getAPVTS()` call.
4. `Source/PluginProcessor.cpp`: Clear `drumBusRouting` member pointers at the end of `processBlock()` to prevent stale stack pointers.
5. `Tests/Verification/test_engine_refinements.cpp`: Include `Source/Core/TransportController.h` directly (remove duplicated mock classes) and stabilize Subtest 1.7b with an atomic seek-count barrier to prevent Windows thread-starvation flakiness.
6. Standalone CLI (`dsgnrg-cli`): Build real executable linked against real engine sources that writes real WAV and stem files to disk, validating non-zero audio content and valid RIFF headers.
7. Verification: Achieve unanimous PASS from Reviewers, Challengers, and Forensic Auditor.

## Code Layout & Boundaries
- Worker owns exclusively:
  - `Source/Modules/Synth/DrumSamplerVoice.h`
  - `Source/Core/TransportController.h`
  - `Source/Export/OfflineRenderer.h`
  - `Source/Export/OfflineRenderer.cpp`
  - `Source/Headless/dsgnrg_engine_c.h`
  - `Source/Headless/dsgnrg_engine_c.cpp`
  - `Source/Headless/CliMain.cpp`
  - `Source/Core/IModule.h`
  - `Source/JuceLibraryCode/JuceHeader.h`
  - `Source/PluginProcessor.h` & `Source/PluginProcessor.cpp`
  - `CMakeLists.txt`
  - `Tests/Verification/test_engine_refinements.cpp`

