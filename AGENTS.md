# NeuroMod (DSGNRG DNB DAW & VST3) — Agent Guide

Hybrid **C++17 / JUCE 8.0.10** + **React / TypeScript (WebView2)** Drum & Bass DAW, VST3 plugin, Headless CLI/Daemon, and MCP server.

## Repository Map
- `Source/` — C++17 JUCE 8 engine:
  - `PluginProcessor.{h,cpp}`, `WebPluginEditor.h` (JSON-RPC IPC bridge)
  - `Modules/Synth/` (`SubLock808Voice`, `NeuroReeseVoice`, `LiquidVerveVoice`, `DrumSamplerVoice`, `BreakSlicerPro`)
  - `Core/` (`ModuleManager`, `TransportController`, `PluginHostManager`, `AudioTrackEngine`, `RecordingEngine`, `AutomationTimelineEngine`)
  - `DSP/` (`ModulationMatrix`, `SpectralBreakSlicer`, `EuclideanGenerator`, `ChebyshevWavefolder`, `FormantPad2D`)
  - `Export/OfflineRenderer.{h,cpp}`, `Headless/` (`CliMain.cpp`, `HeadlessDaemon.{h,cpp}`)
- `Frontend/Web/src/` — React UI (`App.tsx`, `core/MidiEngine.ts`, `core/ScaleLockMidiFilter.ts`, `core/MidiTrainerEngine.ts`, `audio/*`, `components/*`, `services/JuceBridge.ts`)
- `mcp/neuromod-daw/` — Stdio MCP server (`dist/index.js` -> `dsgnrg-cli.exe --rpc-stdio`)
- `Tests/Verification/` — C++ DSP & CTest (`test_core_headless.cpp` Suites 1–9)
- `docs/KNOWLEDGEBASE.md` — Full subsystem docs; `.agents/skills/` — domain skills.

## Fast Commands (Windows / PowerShell)
- **Fast check (C++ + Frontend + MCP)**: `.\harness.bat check`
- **C++ only**: `.\harness.bat cpp`
- **Full rebuild & sync `dist/`**: `.\harness.bat build`
- **CMake targets**: `cmake --build build --target DSGNRGMidiComposer_Standalone DSGNRGMidiComposer_VST3 dsgnrg-cli test_core_headless --config Debug -- /m`
- **Frontend**: `cd Frontend/Web && npm run lint && npm run type-check && npx vitest run && npm run build`
- **Outputs**: `build/DSGNRGMidiComposer_artefacts/Debug/Standalone/NeuroMod.exe`, `.../VST3/NeuroMod.vst3`, `build/Debug/dsgnrg-cli.exe`.

## Non-Negotiable Invariants
1. **Zero-Alloc / Zero-Lock RT Audio Thread**: Never allocate heap memory (`new`, `malloc`, `vector::push_back`, `juce::var`) or take blocking locks in `processBlock()`, synth voices, `AudioTrackEngine::renderBlock()`, `RecordingEngine`, or `PluginHostManager::processTrackPlugins()`.
2. **Anti-Click Hygiene**: Keep 4 ms Play fade-in / 6 ms Stop fade-out in `PluginProcessor.cpp`, guarded filter resets (`if (!wasActive)`), 24–32 sample onset micro-fades, and WebAudio `.rampTo()` smoothing.
3. **Single-Source Native Audio**: When `JuceBridge.getInstance().isNative()` is true, `MidiEngine.ts` must NOT double-play WebAudio on native C++ channels (`1, 2, 3, 4, 10, 11, 12`).
4. **Never Edit Vendored `JUCE/`**: Treat `JUCE/` as read-only upstream code.
5. **Windows Stack Safety**: Heap-allocate `DSGNRGAudioProcessor` (`std::make_unique`) in tests to avoid 1 MB stack overflow.

## MIDI Channel & Discrete Bus Map
- `Ch 1` -> `SubLock808Voice` (Bus 4: Sub Bass Out)
- `Ch 2` -> `NeuroReeseVoice` (Bus 5: Reese Bass Out)
- `Ch 3 / 4` -> `LiquidVerveVoice` (Bus 6: Pads Out / Bus 7: Leads FX Out)
- `Ch 5` -> FX / Audio Tracks (Bus 0: Master Out)
- `Ch 10 / 11` -> `DrumSamplerVoice` (Bus 1: Kick Out / Bus 2: Snare Out; Ch 10 Note 36 ducks SubLock808)
- `Ch 12` -> `SpectralBreakSlicer` / `BreakSlicerPro` (Bus 3: Breaks Out, Notes 36–51)
