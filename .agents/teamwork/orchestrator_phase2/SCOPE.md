# Scope: Phase 2 Decoupled Headless Engine, Native Drum Sampler & CLI

## Architecture Overview
Phase 2 implements the decoupled headless C++ engine library (`dsgnrg_engine`), native real-time safe drum sampler (`DrumSamplerVoice.h`), sample-accurate autonomous clock (`TransportController.h`), multi-threaded stem renderer (`OfflineRenderer.h`), pure C99 ABI (`dsgnrg_engine_c.h`), and standalone CLI executable (`dsgnrg-cli`).

## Feature Inventory & Implementation Specifications
| # | Feature | Specification | Milestone | Status |
|---|---------|---------------|-----------|--------|
| 1 | Native DrumSamplerVoice & DrumSamplerSound | Header-only in `Source/Modules/Synth/DrumSamplerVoice.h`. Non-owning raw buffer pointers (`const juce::AudioBuffer<float>* activeBuffer`), borrowing from `DrumSamplerSound` on main thread. ZERO allocations on audio thread during `startNote` and `renderNextBlock`. Applies to MIDI Ch 10. | M2.1 | READY_FOR_DEV |
| 2 | Choke Groups & Micro-fade | 4 discrete choke groups: Kick (1), Snare (2), Closed Hat (3), Open Hat (4). Closed Hat triggering Open Hat invokes 64-sample linear attenuation micro-fade (`startChokeFade(64)`) to eliminate DC step pops/clicks. | M2.2 | READY_FOR_DEV |
| 3 | PluginProcessor Drum Integration | Declare `synthDrums` in `Source/PluginProcessor.h`. Route drum voices via `DrumBusRouting` to `kickBuf` (Bus 1), `snareBuf` (Bus 2), `breaksBuf` (Bus 3), falling back safely to `masterBuf` when buses are disabled, with zero master doubling. | M2.3 | READY_FOR_DEV |
| 4 | Sample-Accurate TransportController | `Source/Core/TransportController.h`: Autonomous sample-accurate clock. `advanceBlockSlices` slices wrapping blocks into `[start, loopEnd)` at offset 0 and `[loopStart, loopStart + remaining)` at offset `samplesBeforeWrap`, guaranteeing zero dropped beat-1 events. Atomic seek queue via `pendingSeekSample.exchange(-1)`. | M2.4 | READY_FOR_DEV |
| 5 | Multi-Threaded OfflineRenderer | `Source/Export/OfflineRenderer.h` & `.cpp`: Headless fast-bounce rendering generating discrete 24-bit broadcast WAV master and 7 stem tracks (`Kick`, `Snare`, `Breaks`, `Sub Bass`, `Reese`, `Pads`, `Leads FX`) in a single pass at 15x–44x real-time. Progress callback and cancellation token. | M2.5 | READY_FOR_DEV |
| 6 | Headless Target `dsgnrg_engine` | In `CMakeLists.txt`: Static library compiling DSP core, synths, sequencers, transport, and offline renderer with zero GUI (`juce_gui_basics`, `juce_gui_extra`, `WebView2Loader`) dependencies. Guard `IUIModule` in `Source/Core/IModule.h` with `#if JUCE_MODULE_AVAILABLE_juce_gui_basics`. | M2.6 | READY_FOR_DEV |
| 7 | Pure C99 ABI `dsgnrg_engine_c.h` | `Source/Headless/dsgnrg_engine_c.h` & `dsgnrg_engine_c.cpp`: Strict C99 verified with `gcc -std=c99 -Wall -Wextra -pedantic`. Opaque handle `typedef struct dsgnrg_engine_t dsgnrg_engine_t;`. Complete lifecycle, transport, rendering, and MIDI push functions. | M2.7 | READY_FOR_DEV |
| 8 | Headless CLI `dsgnrg-cli` | `Source/Headless/CliMain.cpp`: Standalone CLI executable parsing `--render`, `--export-stems`, `--bars`, `--bpm`, `--genre`, `--format`, `--sample-rate`, and displaying terminal progress. | M2.8 | READY_FOR_DEV |
| 9 | Verification & Test Suite Expansion | Expand `Tests/Verification/test_engine_refinements.cpp` with RAII `AudioThreadScope` fixing the test allocation bug, thread barrier fixing 1.7b, choke micro-fade assertions, loop boundary sub-slicing continuity, and C99 ABI compilation. | M2.9 | READY_FOR_DEV |

## Code Layout & Boundaries
- Worker owns exclusively:
  - `Source/Modules/Synth/DrumSamplerVoice.h` (NEW)
  - `Source/Core/TransportController.h` (NEW)
  - `Source/Export/OfflineRenderer.h` (NEW)
  - `Source/Export/OfflineRenderer.cpp` (NEW)
  - `Source/Headless/dsgnrg_engine_c.h` (NEW)
  - `Source/Headless/dsgnrg_engine_c.cpp` (NEW)
  - `Source/Headless/CliMain.cpp` (NEW)
  - `Source/Core/IModule.h` (GUI decouple guard)
  - `Source/JuceLibraryCode/JuceHeader.h` (GUI decouple guard)
  - `Source/PluginProcessor.h` & `Source/PluginProcessor.cpp` (`synthDrums` integration)
  - `CMakeLists.txt` (`dsgnrg_engine` & `dsgnrg-cli` targets)
  - `Tests/Verification/test_engine_refinements.cpp` (Test suite fixes & expansion)
