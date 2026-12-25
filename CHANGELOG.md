# NeuroMod GDAW — Build Changelog

All notable compiled builds (`NeuroMod.exe`, `NeuroMod.vst3`, `NeuroMod v3.21.exe`, `dsgnrg-cli.exe`, and synced Frontend `dist/` bundles) are documented here in reverse chronological order.

---

## [2026-12-24] — NeuroMod v3.21 Full Build (Single-Source Automatic Build Version Sync Across CMake, C++ Window Title, Vite, Splash & React UI Header, `VER-SYNC-001` – `VER-SYNC-003`)

### Built Targets
- **NeuroMod v3.21 Standalone DAW**: `build_v3/NeuroModV3_Tracktion_artefacts/Debug/NeuroMod v3.21.exe` (56.79 MB) + synced `dist/`
- **V3 Headless Contract Test**: `build_v3/test_v3_headless_contract_artefacts/Debug/test_v3_headless_contract.exe`

### Added (`VER-SYNC-001` – `VER-SYNC-003`)
- **Dynamic C++ Version & Native Window Title (`VER-SYNC-001`)**:
  - Replaced all hardcoded `"3.0.0"` strings in `Source/TracktionV3/NeuroModV3Main.cpp` (`getEngineInfo`, `buildEditSnapshot`, `v3.ping`, `getApplicationVersion`, and `getApplicationName`) with `ProjectInfo::versionString` and `ProjectInfo::projectName` auto-generated from `Source/TracktionV3/CMakeLists.txt`.
- **Automatic Vite Build-Time Version Injection & UI Title Sync (`VER-SYNC-002`)**:
  - Updated `Frontend/Web/vite.config.ts` to read `VERSION` directly from `Source/TracktionV3/CMakeLists.txt`, define `__NEUROMOD_VERSION__`, and inject `%NEUROMOD_VERSION%` into `Frontend/Web/index.html` (`<title>` and boot splash).
  - Updated `Frontend/Web/src/App.tsx` to display `engineInfo?.version || __NEUROMOD_VERSION__` in the top-left header (`⚡ NEUROMOD v3.21.0`) and keep `document.title` synced, plus declared `__NEUROMOD_VERSION__` in `Frontend/Web/src/vite-env.d.ts` and documented the invariant in `AGENTS.md`.

### Verification
- **NeuroMod v3.21 Binary**: PASS (`56.79 MB`)
- **V3 Headless 4s Audio & DSL Contract (`test_v3_headless_contract.exe`)**: PASS (`192,000 samples | Peak=0.8279 | RMS=-11.12 dBFS | NonFinite=0`)
- **Frontend**: ESLint (0 warnings), `tsc --noEmit` (0 errors), Vitest (PASS), Vite build + `dist/` sync PASS
- **V3 Static Audit**: PASS (0 warnings)

---

## [2026-12-24] — NeuroMod v3.20 Full Build (Fix VST3 `0xc0000005` Crash for Analyzer Plugins with Disabled Output Buses, e.g. Blue Cat's FreqAnalyst 2 Mono/Stereo)

### Built Targets
- **NeuroMod v3.20 Standalone DAW**: `build_v3/NeuroModV3_Tracktion_artefacts/Debug/NeuroMod v3.20.exe` (56.79 MB) + synced `dist/`
- **V3 Headless Contract Test**: `build_v3/test_v3_headless_contract_artefacts/Debug/test_v3_headless_contract.exe`

### Fixed
- **VST3 Inactive-Bus Null Pointer Crash (`0xc0000005`)**:
  - Root-caused `Blue Cat's FreqAnalyst 2 (Mono)` and `(Stereo)` crashing during `processBlock()`: both declare `OutBus[0] 'Unused'` as disabled (`ch=0`) while `HostBufferMapper::associateBufferTo` in `third_party/tracktion_engine/modules/juce/modules/juce_audio_processors_headless/format_types/juce_VST3Common.h` advertised `vstBuffers.numChannels = 1/2` with `nullptr` channel pointers, causing the plugin's `processor->process()` to dereference `nullptr`.
  - Pre-allocated RT-safe silent scratch buffers (`16384` samples float/double) in `HostBufferMapper::prepare()` (message thread, zero RT-thread allocation) and passed valid scratch pointers for inactive VST3 buses in `associateBufferTo()`.
  - Verified both `BC FreqAnalyst 2 VST3(Mono).vst3` and `BC FreqAnalyst 2 VST3(Stereo).vst3` pass `--probe-vst3` (`processBlock OK! | ok=1 caughtCrash=0`).

### Verification
- **NeuroMod v3.20 Binary**: PASS (`56.79 MB`)
- **VST3 Probe (`BC FreqAnalyst 2` Mono & Stereo)**: PASS (`ok=1 caughtCrash=0`)
- **V3 Headless 4s Audio & DSL Contract (`test_v3_headless_contract.exe`)**: PASS (`192,000 samples | Peak=0.8279 | RMS=-11.12 dBFS | NonFinite=0`)
- **Frontend**: ESLint (0 warnings), `tsc --noEmit` (0 errors), Vitest (PASS), Vite build + `dist/` sync PASS
- **V3 Static Audit**: PASS (0 warnings)

---

## [2026-12-24] — NeuroMod v3.19 Full Build (Instant Loop-Region Playhead Snap, Auto-Unmute Moved Takes & Clip Mute Pill, `LOOP-AUDIO-001` – `LOOP-AUDIO-003`)

### Built Targets
- **NeuroMod v3.19 Standalone DAW**: `build_v3/NeuroModV3_Tracktion_artefacts/Debug/NeuroMod v3.19.exe` (56.79 MB) + synced `dist/`
- **V3 Headless Contract Test**: `build_v3/test_v3_headless_contract_artefacts/Debug/test_v3_headless_contract.exe`

### Fixed (`LOOP-AUDIO-001` – `LOOP-AUDIO-003`)
- **Instant Loop-Region Playhead Snap (`LOOP-AUDIO-001`)**:
  - Updated `setLoopRegion` in `Source/TracktionV3/NeuroModV3Main.cpp` to immediately snap `transport.setPosition(loopStartPos)` whenever looping is enabled during playback and the playhead falls outside `[loopStartPos, loopEndPos]`, eliminating the multi-second wait after moving a loop region (with `[Loop]` logging to `daw_debug.log`).
  - Updated `setLoop` and `setLoopRegion` in `Frontend/Web/src/core/MidiEngine.ts` to snap the React playhead and pass `seekToLoopStart = true` when out of bounds.
- **Auto-Unmute Moved Takes & Visible Clip Mute Pill (`LOOP-AUDIO-002`)**:
  - Updated `editAudioClip` and `updateAudioClip` in `Source/TracktionV3/NeuroModV3Main.cpp` to automatically unmute a moved `WaveAudioClip` when it no longer overlaps another clip on its track, and added `muted` to `buildEditSnapshot()` clip payloads.
  - Added a clickable **`🔇 MUTED`** unmute pill on muted audio clip headers and included `muted` in the `tracktionEditChanged` signature in `Frontend/Web/src/components/MidiArrangeView2.tsx`.

### Verification
- **NeuroMod v3.19 Binary**: PASS (`56.79 MB`)
- **V3 Headless 4s Audio & DSL Contract (`test_v3_headless_contract.exe`)**: PASS (`192,000 samples | Peak=0.8279 | RMS=-11.12 dBFS | NonFinite=0`)
- **Frontend**: ESLint (0 warnings), `tsc --noEmit` (0 errors), Vitest (PASS), Vite build + `dist/` sync PASS
- **V3 Static Audit**: PASS (0 warnings)

---

## [2026-12-24] — NeuroMod v3.18 Full Build (Live Growing Recording Waveform, Loop Takes/Overdub/Replace, Count-In & 5ms Anti-Click Seams, `LIVE-REC-001` – `LIVE-REC-004`)

### Built Targets
- **NeuroMod v3.18 Standalone DAW**: `build_v3/NeuroModV3_Tracktion_artefacts/Debug/NeuroMod v3.18.exe` (56.78 MB) + synced `dist/`
- **V3 Headless Contract Test**: `build_v3/test_v3_headless_contract_artefacts/Debug/test_v3_headless_contract.exe`

### Added (`LIVE-REC-001` – `LIVE-REC-004`)
- **Real-Time Growing Recording Waveform (`LIVE-REC-001`)**:
  - Computed 25 ms peak bins (~40 bins/sec, downsampled to 256 bins) + live input dBFS & `CLIP!` alert inside `NeuroModV3ModulationHost::drainResampleCaptureToDisk()`, emitted at 20 Hz via `liveRecordingState`.
  - Rendered a glowing crimson-red live recording clip with symmetrical live SVG soundwave and pulsing `● REC · Take N` badge on the target Audio Track lane in `Frontend/Web/src/components/MidiArrangeView2.tsx`.
- **Loop Recording Modes (`LIVE-REC-002`)**:
  - Added `setLoopRecordMode` (`takes` / `overdub` / `replace`) and automatic loop-wrap pass finalization in `Source/TracktionV3/NeuroModV3Main.cpp` (`finalizeRecordedClipToTrack`), wrapping every finalized take in `te::Edit::getUndoManager()` (`Ctrl+Z`).
- **Studio Recording Controls (`LIVE-REC-003`)**:
  - Added 5 ms automatic anti-click edge fades (`setFadeIn`/`setFadeOut`) on every recorded clip, `setRecordSource` (`auto` / `resample` / `hardware`), and compact **Loop Mode**, **Source**, and **Count-In (`Pre:Off / 1B / 2B`)** controls next to **REC** in `Frontend/Web/src/App.tsx`.

### Verification
- **NeuroMod v3.18 Binary**: PASS (`56.78 MB`)
- **V3 Headless 4s Audio & DSL Contract (`test_v3_headless_contract.exe`)**: PASS (`192,000 samples | Peak=0.8279 | RMS=-11.12 dBFS | NonFinite=0`)
- **Frontend**: ESLint (0 warnings), `tsc --noEmit` (0 errors), Vitest (**40/40 files, 231/231 tests passed**), Vite build + `dist/` sync PASS
- **V3 Static Audit**: PASS (0 warnings)

---

## [2026-12-24] — NeuroMod v3.17 Full Build (Lock-Free Internal Master Bus Resampling to Audio Track)

### Built Targets
- **NeuroMod v3.17 Standalone DAW**: `build_v3/NeuroModV3_Tracktion_artefacts/Debug/NeuroMod v3.17.exe` + synced `dist/`
- **V3 Headless Contract Test**: `build_v3/test_v3_headless_contract_artefacts/Debug/test_v3_headless_contract.exe`

### Added & Fixed
- **Lock-Free Internal Master Bus Resampling (`NeuroModV3ModulationHost.h` & `NeuroModV3Main.cpp`)**:
  - Added a 131,072-sample lock-free SPSC stereo capture ring buffer (`beginResampleCapture`, `drainResampleCaptureToDisk`, `stopResampleCapture`) inside `NeuroModV3ModulationHost` driven by `NeuroModTelemetryTapPlugin` (zero RT allocations).
  - Updated `startRecording` / `stopRecording` in `Source/TracktionV3/NeuroModV3Main.cpp`: when no hardware audio input device is active, clicking **Record** automatically captures live stereo MIDI/synth playback to a 24-bit WAV (`Resample_Track1_*.wav`) and inserts it as a `WaveAudioClip` on **Audio 1** on Stop (auto-updating the timeline waveform via `tracktionEditChanged`).

### Verification
- **V3 Headless 4s Audio & DSL Contract (`test_v3_headless_contract.exe`)**: PASS (`192,000 samples | Peak=0.8279 | RMS=-11.12 dBFS | NonFinite=0`)

---

## [2026-12-24] — NeuroMod v3.16 Full Build (Fix MIDI Play Silence / `pitch=0` Overwrite & 140→174 BPM Desync)

### Built Targets
- **NeuroMod v3.16 Standalone DAW**: `build_v3/NeuroModV3_Tracktion_artefacts/Debug/NeuroMod v3.16.exe` (56.74 MB) + synced `dist/`
- **V3 Headless Contract Test**: `build_v3/test_v3_headless_contract_artefacts/Debug/test_v3_headless_contract.exe`

### Fixed (Caught Live via `daw_debug.log` + `🔖 Tag Bug`)
- **MIDI Playback Only Playing Beat 0 / `pitch=0` Overwrite**: `MidiEngine.play()` passed raw `{ note, start, duration, velocity }` tracks to `syncArrangeGridToNative`, while `NeuroModV3Main.cpp` previously only parsed `{ pitch, startStep, lengthSteps }`, collapsing all notes to `pitch=0, beat=0`.
  - Updated `syncArrangeGridToNative` in `Source/TracktionV3/NeuroModV3Main.cpp` to accept both schemas, dynamically compute MIDI clip length from the last note, and log `[MIDI-Sync]` counts to `daw_debug.log`.
  - Updated `MidiEngine.play()` in `Frontend/Web/src/core/MidiEngine.ts` to normalize notes to `{ pitch, velocity, startStep, lengthSteps }`.
- **140 vs 174 BPM Desync**: Updated `MidiEngine.ts` default `TransportService` and `transport.bpm` from `140` to `174` to match `App.tsx` and Tracktion Engine.

### Verification
- **NeuroMod v3.16 Binary**: PASS (`56.74 MB`)
- **V3 Headless 4s Audio & DSL Contract (`test_v3_headless_contract.exe`)**: PASS (`192,000 samples | Peak=0.8279 | RMS=-11.12 dBFS | NonFinite=0`)
- **Frontend**: ESLint (0 warnings), `tsc --noEmit` (0 errors), Vitest (**40/40 files, 231/231 tests passed**), Vite build + `dist/` sync PASS
- **V3 Static Audit**: PASS (0 warnings)

---

## [2026-12-24] — NeuroMod v3.15 Full Build (Lock-Free DAW Troubleshooting Pipeline, `daw_debug.log` & `🔖 Tag Bug`, `DBG-PIPE-001` – `DBG-PIPE-004`)

### Built Targets
- **NeuroMod v3.15 Standalone DAW**: `build_v3/NeuroModV3_Tracktion_artefacts/Debug/NeuroMod v3.15.exe` (56.73 MB) + synced `dist/`
- **V3 Headless Contract Test**: `build_v3/test_v3_headless_contract_artefacts/Debug/test_v3_headless_contract.exe`
- **Monitored Launcher**: `scripts/launch-v3-monitored.ps1` (defaults to workspace `daw_debug.log`)

### Added (`DBG-PIPE-001` – `DBG-PIPE-004`)
- **Lock-Free RT Callback Deadline & XRun Watchdog (`DBG-PIPE-001`)**: Added high-resolution timing inside `NeuroModTelemetryTapPlugin::applyToBuffer` (`Source/TracktionV3/Core/NeuroModV3ModulationHost.h`) tracking atomic `xrunCount`, `maxCallbackMs`, and `budgetMs`, pushing `AudioUnderrun` events via the lock-free `rtFifo` whenever execution exceeds 85% of buffer deadline.
- **`[UI→DSP]`, `[VST3]` Lifecycle & `logDebugMarker` State-Snapshot Logging (`DBG-PIPE-002`)**: Instrumented `loadPlugin`, `setTrackVolume`, and added `logDebugMarker` RPC in `Source/TracktionV3/NeuroModV3Main.cpp` to stamp full DSP + Track + Plugin + XRun snapshots into `daw_debug.log`.
- **Standardized `daw_debug.log` & 1-Click `🔖 Tag Bug` Button (`DBG-PIPE-003`)**: Defaulted `RuntimeDiagnosticsLogger.h` and `scripts/launch-v3-monitored.ps1` to workspace `daw_debug.log` with immediate flush + unbuffered `stderr`, and added `JuceBridge.logDebugMarker()` + the **`🔖 Tag Bug`** button in `Frontend/Web/src/App.tsx`.

### Verification
- **NeuroMod v3.15 Binary**: PASS (`56.73 MB`)
- **V3 Headless 4s Audio & DSL Contract (`test_v3_headless_contract.exe`)**: PASS (`192,000 samples | Peak=0.8279 | RMS=-11.12 dBFS | NonFinite=0`)
- **Frontend**: ESLint (0 warnings), `tsc --noEmit` (0 errors), Vitest (**40/40 files, 231/231 tests passed**), Vite build + `dist/` sync PASS
- **V3 Static Audit**: PASS (0 warnings)

---

## [2026-12-24] — NeuroMod v3.14 Full Build (Play/Pause Distortion Fix, Audio Track Recording, VST3 Pre-Flight PlayHead & Live Runtime Log Monitoring)

### Built Targets
- **NeuroMod v3.14 Standalone DAW**: `build_v3/NeuroModV3_Tracktion_artefacts/Debug/NeuroMod v3.14.exe` + synced `dist/`
- **V3 Headless Contract Test**: `build_v3/test_v3_headless_contract_artefacts/Debug/test_v3_headless_contract.exe`
- **Live Monitored Launcher**: `scripts/launch-v3-monitored.ps1`

### Fixed & Added (`V3-FIX-001` – `V3-FIX-004`)
- **Play/Pause Distortion & Click Fix (`V3-FIX-001`)**:
  - Replaced the discontinuous `-2 dB` `tanh` cliff in `MasterAntiClickLimiterPlugin` (`0.85 → 0.675`) and `AntiClickSynthStage` (`0.92 → 0.70`) in `Source/TracktionV3/Plugins/NeuroModSynthPlugins.h` with a mathematically continuous C¹ soft-knee clipper (`knee=0.80/0.85`, exact value + slope continuity, zero crackle/buzz).
  - Added atomic `transportOpGen` generation-token cancellation in `Source/TracktionV3/NeuroModV3Main.cpp` so rapid Pause→Play cancels any stale 20 ms `stopSmoothly()` timer, and removed hard `snapToSilence()` cuts when already playing.
- **Real Tracktion Engine Audio Track Recording (`V3-FIX-002`)**:
  - Implemented `armAudioTrackForRecording()` in `Source/TracktionV3/NeuroModV3Main.cpp` using `dm.getWaveInputDevices()`, `inst->setTarget(targetTrack->itemID, true, nullptr)`, and `inst->setRecordingEnabled(targetTrack->itemID, armed)`, wired into `setRecordArmed`, `startRecording`, `stopRecording`, and `tracktionRecord` (auto-arms `Audio 1` and opens master fade-in).
- **VST3 Loading & Format Filtering (`V3-FIX-003`)**:
  - Attached a valid `PreflightPlayHead` + `setNonRealtime(false)` inside `safePreflightVst3` and filtered `findAllTypesForFile` by extension (`.vst3` → VST3 only, `.lv2` → LV2 only) to eliminate `lilv` errors on `.vst3` bundles.
- **Live Antigravity Runtime Log Monitoring (`V3-FIX-004`)**:
  - Upgraded `Source/TracktionV3/RuntimeDiagnosticsLogger.h` to flush every log line immediately to **unbuffered `stderr`** and workspace **`runtime.log`** (`NEUROMOD_RUNTIME_LOG`).
  - Installed Windows `SetUnhandledExceptionFilter` (`neuroModUnhandledExceptionFilter`) in `NeuroModV3Main.cpp` and added `scripts/launch-v3-monitored.ps1`.

### Verification
- **V3 Headless 4s Audio & DSL Contract (`test_v3_headless_contract.exe`)**: Passed (`192,000 samples | Peak=0.8279 | RMS=-11.12 dBFS | NonFinite=0`)
- **Frontend `dist/` Sync**: Synced to `build_v3/NeuroModV3_Tracktion_artefacts/Debug/dist` and all `build/` targets

---

## [2026-12-24] — Pure Floating Window UX (Zero In-Frame Modals / Zero Dock Frames, `FLOAT-WIN-001` – `FLOAT-WIN-004`)

### Built Targets
- **Frontend Bundle (`npm run build` + `sync-dist.cjs`)**: Synced directly to `build_v3/NeuroModV3_Tracktion_artefacts/Debug/dist` (`NeuroMod v3.13.exe`) and all `build/` Debug & Release Standalone/VST3 `dist/` folders.

### Changed & Added
- **Floating-Only `DetachableModalFrame` (`FLOAT-WIN-001`)**: Removed the centered in-frame `'modal'` backdrop mode from `Frontend/Web/src/components/windows/DetachableModalFrame.tsx`; added global click-to-bring-to-front z-index stacking, staggered cascade positioning, Minimize/Maximize, Opacity, and 2nd-Monitor OS pop-out across all 11 modals.
- **Converted Remaining 4 `fixed inset-0` Overlays (`FLOAT-WIN-002`)**: Wrapped `AddMidiAutomationModal.tsx`, `ChordEditorPopover.tsx`, `CommandPaletteModal.tsx`, and `ModuleHelpDrawer.tsx` in `DetachableModalFrame` (zero blocking `fixed inset-0` overlays left).
- **Pure Floating Workspace Windows (`FLOAT-WIN-003`)**: Refactored `Frontend/Web/src/App.tsx` to keep `MidiArrangeView2` as the full-bleed background canvas, removed both in-frame bottom docks (`bottomDockView` and `bottomDockTab`) and in-frame view-swapping, and made every clicked tool/panel (Piano Roll, Mixer, Synth Rack, Tracktion Deck, Telemetry, Mod Matrix, Sampler, Chord Trainer, Library, Live Looper, Audio Editor, Settings, etc.) open in its own floating window with an open-window counter and `✕ Close All` button.

### Verification
- **In-Frame Overlay Check**: 0 remaining `fixed inset-0` overlays in `Frontend/Web/src/components/`
- **Frontend**: ESLint (0 warnings), `tsc --noEmit` (0 errors), Vitest (**40/40 files, 231/231 tests passed**), Vite build + `dist/` sync PASS

---

## [2026-12-24] — NeuroMod v3.13 Full Build (SEH VST3 Pre-Flight Crash Shield + Full V3 Parity)

### Built Targets
- **NeuroMod v3.13 Standalone DAW**: `build_v3/NeuroModV3_Tracktion_artefacts/Debug/NeuroMod v3.13.exe` (56.69 MB) + synced `dist/`
- **V3 Headless Contract Test**: `build_v3/test_v3_headless_contract_artefacts/Debug/test_v3_headless_contract.exe`
- **Frontend Bundle**: `Frontend/Web/dist/` synced to `build_v3/NeuroModV3_Tracktion_artefacts/Debug/dist` and `build/` Standalone/VST3 targets

### Fixed & Added
- **SEH-Guarded VST3 Pre-Flight `processBlock` Shield (`safePreflightVst3`)** in `Source/TracktionV3/NeuroModV3Main.cpp`:
  - Runs an isolated 1-block `createPluginInstance` + `prepareToPlay` + `processBlock` pre-flight check inside MSVC `__try / __except` before inserting any 3rd-party VST3 into Tracktion's live audio graph (`loadPlugin`, `browseAndLoadPlugin`, `browseAndLoadTracktionVst3`).
  - Faulting VST3 processors (e.g. `BC FreqAnalyst 2 VST3(Stereo).vst3` `0xc0000005` on `numOutputs=0`) are cleanly blocked with a user-facing error instead of terminating the DAW, while healthy VST3s load normally.
- **Version Bump & Harness Auto-Discovery**: Updated `Source/TracktionV3/CMakeLists.txt` to `PRODUCT_NAME "NeuroMod v3.13"` (`3.13.0`) and updated `scripts/run-v3-harness.ps1` to auto-discover the newest `NeuroMod v3*.exe`.

### Verification
- **SEH VST3 Pre-Flight Probes**: `BC FreqAnalyst 2 VST3(Stereo).vst3` → `ok=0 caughtCrash=1` (exit 0); `Curvature.vst3` → `ok=1 caughtCrash=0`
- **V3 Headless 4s Audio & DSL Contract (`test_v3_headless_contract.exe`)**: Passed (`192,000 samples | Peak=0.8279 | RMS=-11.13 dBFS | NonFinite=0`)
- **Frontend**: ESLint (0 warnings), `tsc --noEmit` (0 errors), Vitest (**40/40 files, 231/231 tests passed**), Vite production build + `dist/` sync succeeded
- **V3 Harness (`.\harness.bat v3-build`)**: All checks passed with zero static audit warnings

---

## [2026-12-23] — NeuroMod v3 VST3 Load Crash Fix (SEH-Guarded Instantiation & HWND Attach)

### Built Targets
- **NeuroMod v3 Standalone DAW**: `build_v3/NeuroModV3_Tracktion_artefacts/Debug/NeuroMod v3.12.exe`

### Fixed
- **VST3 Load Access Violation (`0xc0000005` in `BC FreqAnalyst 2 VST3(Stereo).vst3` & analyzer/GPU VST3s)** in `Source/TracktionV3/NeuroModV3Main.cpp`:
  - Wrapped both `te::PluginCache::createNewPlugin` (`safeCreateExternalPluginRaw`) and `NeuroModPluginEditorWindow` HWND attachment (`safeCreatePluginEditorWindow`) in MSVC SEH `__try / __except` guards with automatic fallback to `juce::GenericAudioProcessorEditor` so a faulting VST3 editor cannot terminate the DAW.
  - Added `findSafePluginInsertIndex()` so 3rd-party VST3/LV2 plugins always insert **before** `VolumeAndPanPlugin`, `AuxSendPlugin`, and `LevelMeterPlugin` (never after the track's level meter).
  - Unified `loadPlugin`, `browseAndLoadPlugin`, and `browseAndLoadTracktionVst3` to use `getUserAudioTracks()`, acquire `knownPluginsLock`, allocate the playback context, and defer editor window creation by 350 ms via `te::findPluginForID()` so Tracktion completes graph rebuild and `prepareToPlay` before VST3 GUI attachment.
  - Clamped minimum editor dimensions (`>= 320x200`) to prevent `0x0` Direct2D swapchain faults.

---

## [2026-12-23] — Tracktion Engine v3 UI/UX Upgrade & TelemetryWorkspaceView Crash Fix (`V3-UI-000` – `V3-UI-004`)

### Built Targets
- **NeuroMod v3 Standalone DAW**: `build_v3/NeuroModV3_Tracktion_artefacts/Debug/NeuroMod v3.12.exe` (56.67 MB) + synced `dist/`
- **V3 Headless Contract Test**: `build_v3/test_v3_headless_contract_artefacts/Debug/test_v3_headless_contract.exe`
- **Frontend Bundle**: `Frontend/Web/dist/` synced to `build/` (Standalone & VST3) and `build_v3/NeuroModV3_Tracktion_artefacts/Debug/dist`

### Fixed
- **`TelemetryWorkspaceView` Fatal `.toFixed()` Error (`V3-UI-000`)**: Added `Number.isFinite` numeric guards in `Frontend/Web/src/components/layout/TelemetryWorkspaceView.tsx` and emitted `audioSub`/`audioReese` in `Source/TracktionV3/Core/NeuroModV3ModulationHost.h` (`getChaosStateJson()`), backed by a new regression test (`TelemetryWorkspaceView.spec.tsx`).

### Added — Tracktion Engine v3 Frontend UI/UX
- **Typed `JuceBridge.ts` DSL & Scanner Bindings (`V3-UI-001`)**: Added `executeDsl()` and `getPluginScanProgress()` typed methods.
- **Detachable MAGDA-Style Symbolic Command DSL Console (`V3-UI-002`)**: Created `Frontend/Web/src/components/tracktion/DslCommandConsoleModal.tsx` (`Ctrl+Shift+D`) with starter DNB/Source Direct/Chaos recipes, **Dry-Run diff preview**, atomic `te::Edit::getUndoManager()` Undo/Redo bar, and live MCP Bridge write-guard toggle.
- **Upgraded Tracktion Engine Deck (`V3-UI-003`)**: Added `neuromod_breakslicer`, `neuromod_mackie_bus`, and `neuromod_telemetry_tap` to `TE_PLUGIN_CATALOG`, updated Track 2 preview to `BreakSlicer Pro`, and added inline **⌘ DSL Console** + **Tempo Map (`+BPM @ Beat`)** controls in `TracktionEngineDeck.tsx`.
- **Tracktion Studio Header Strip (`V3-UI-004`)**: Added **⌘ DSL** (`Ctrl+Shift+D`) and **🎛️ Audio I/O** buttons to the Tracktion Engine top header in `App.tsx`.

### Verification
- **V3 Headless 4s Audio & DSL Contract (`test_v3_headless_contract.exe`)**: Passed (`192,000 samples | Peak=0.8279 | RMS=-11.13 dBFS | NonFinite=0`)
- **Frontend**: ESLint (0 warnings), `tsc --noEmit` (0 errors), Vitest (**40/40 files, 231/231 tests passed**), Vite build + `dist/` sync succeeded
- **V3 Harness (`run-v3-harness.ps1`)**: All checks passed with zero static audit warnings

---

## [2026-12-23] — NeuroMod v3 (Tracktion Engine) Full Parity & MAGDA-Style Undoable Command DSL

### Built Targets
- **NeuroMod v3 Standalone DAW**: `build_v3/NeuroModV3_Tracktion_artefacts/Debug/NeuroMod v3.12.exe` (56.67 MB) + synced `dist/`
- **V3 Headless Contract Test**: `build_v3/test_v3_headless_contract_artefacts/Debug/test_v3_headless_contract.exe`
- **Code Mode MCP Server**: `mcp/neuromod-daw/dist/index.js` (`v3.execDsl` added to `search` + `execute` SDK)

### Added — V3 Full Parity (`V3-PARITY-001` – `V3-PARITY-005`)
- **Complete Native Tracktion Plugin Wrappers & Live Audition (`V3-PARITY-001`)**:
  - Created `Source/TracktionV3/Plugins/BreakSlicerTracktionPlugin.h` (`neuromod_breakslicer`, wrapping `SpectralBreakSlicer` + per-slice micro-edit + Phase Camouflage + Akai S950/S3000XL coloration) and `Source/TracktionV3/Plugins/MackieBusTracktionPlugin.h` (`neuromod_mackie_bus`, 4× oversampled Mackie console overdrive with idle-silence fast-path).
  - Upgraded `SubLock808TracktionPlugin`, `NeuroReeseTracktionPlugin`, `LiquidVerveTracktionPlugin`, and `DrumSamplerTracktionPlugin` with full automatable parameter coverage and a zero-alloc 64-event SPSC `AuditionMidiFifo` so Piano Roll/Chord Trainer audition works when transport is stopped.
- **Zero-UI Living Modulation, MIDI Learn & Telemetry Host (`V3-PARITY-002`)**:
  - Created `Source/TracktionV3/Core/NeuroModV3ModulationHost.h` hosting `ModulationMatrix` (25 sources / 64 slots), `ChaoticAttractorBank` (Lorenz/Rössler/Hénon), lock-free 64-slot SPSC `MidiLearnRingBuffer`, and Master Peak/RMS/LUFS/dBTP telemetry via `NeuroModTelemetryTapPlugin`.
  - Wired `timerCallback()` in `NeuroModV3Main.cpp` to drain `MidiLearnRingBuffer` and emit `midiLearnInput` to WebView2 before silent-frame early return.
- **Full P6–P11 Native RPC Parity (`V3-PARITY-003`)**:
  - Wired all P6–P11 native functions in `NeuroModV3Main.cpp`: `getModMatrixState`, `setModSlot`, `clearModSlot`, `resetModMatrix`, `getChaosState`, `setChaosParams`, `browseAndLoadBreakSample`, `loadBreakSampleFile`, `getBreakSlices`, `getBreakSlicerInfo`, `setBreakSliceParams`, `setBreakSliceMicroEdit`, `setBreakCamouflageParams`, `setVintageSamplerMode`, `getPluginParameters`, `setPluginParametersBatch`, `setHostedPluginParameter`, `triggerNativeNote*`, `triggerDrumVoice`, `setTrackSolo`, `requestTelemetry`, `getDawTransportState`, `exportNativeEngineState`, and `importNativeEngineState`.
- **MAGDA-Style Undoable Symbolic Command DSL & Code Mode MCP (`V3-PARITY-004`)**:
  - Created `Source/TracktionV3/Core/NeuroModV3CommandDsl.h` backed by `te::Edit::getUndoManager()` with `dryRun` preview, named atomic Undo/Redo transactions, `dispatchDocumentCommand`, `documentUndo`, `documentRedo`, `getDocumentSnapshot`, `executeDsl`, and `v3.execDsl` in `NeuroModV3McpBridge` + `mcp/neuromod-daw`.
- **Headless V3 4-Second Audio & DSL Contract Test (`V3-PARITY-005`)**:
  - Added `Source/TracktionV3/Tests/test_v3_headless_contract.cpp` and integrated it into `Source/TracktionV3/CMakeLists.txt` and `scripts/run-v3-harness.ps1`.

### Verification
- **V3 Headless 4s Audio & DSL Contract (`test_v3_headless_contract.exe`)**: Passed (`192,000 samples | Peak=0.8279 | RMS=-11.13 dBFS | NonFinite=0`, DSL `dryRun` + `Undo`/`Redo` verified)
- **V3 Harness (`.\harness.bat v3`)**: Passed (`NeuroMod v3.12.exe` verified, zero static audit warnings)
- **Frontend**: ESLint (0 warnings), `tsc --noEmit` (0 errors), Vitest (**39/39 files, 230/230 tests passed**)
- **MCP Server E2E**: 4/4 tests passed

---

## [2026-12-23] — Strict 3-Layer Headless Architecture & 4s Audio Contract Gate (P12 Full Build)

### Built Targets
- **Standalone**: `build/DSGNRGMidiComposer_artefacts/Debug/Standalone/NeuroMod.exe` + synced `dist/`
- **VST3 Plugin**: `build/DSGNRGMidiComposer_artefacts/Debug/VST3/NeuroMod.vst3` + synced `dist/`
- **Headless CLI**: `build/Debug/dsgnrg-cli.exe`
- **Headless Audio Contract Test**: `build/Debug/test_headless_audio_contract.exe` (CTest #3)
- **Frontend Bundle**: `Frontend/Web/dist/` synced to Debug & Release Standalone/VST3 + `build_v3/NeuroModV3_Tracktion_artefacts/Debug/dist`

### Added — P12 (3-Layer Headless Engine & Passive UI Decoupling)
- **ARCH-P12-001 (Layer 1 Headless `ProjectDocument`)**: Created `Source/Core/ProjectDocument.h` (`juce::ValueTree("NeuroModProject")` + `juce::UndoManager`, zero GUI headers) as the single source of truth for Transport, Tracks, Notes, and Routing with unidirectional `dispatchCommand()`, Undo/Redo, and XML/JSON serialization.
- **ARCH-P12-002 (Layer 2 `ShadowCopySlot<T>` & RT Thread Assertions)**: Created `Source/Core/RtAssertions.h` (`NEUROMOD_ASSERT_AUDIO_THREAD()`, wait-free triple-buffer `ShadowCopySlot<T>`) and wired `ProjectDocument` → `ShadowCopySlot` into `PluginProcessor.{h,cpp}` and `WebPluginEditor.h` (`dispatchDocumentCommand`, `getDocumentSnapshot`, `documentUndo`, `documentRedo`).
- **ARCH-P12-003 (Layer 3 Passive Frontend Store)**: Created `Frontend/Web/src/services/EngineDocumentStore.ts` + `JuceBridge` command bindings.
- **ARCH-P12-004 (Mandatory 4-Second Headless Audio-Contract Test)**: Added `Tests/Verification/test_headless_audio_contract.cpp` (registered in CTest, zero UI headers) verifying 4s offline `processBlock()` audible RMS, rapid Play → Pause → Play, ValueTree Undo/Redo, XML export, and clean Stop fade-out.
- **ARCH-P12-005 (Architecture Docs & Invariant #8)**: Created `docs/ARCHITECTURE_3_LAYER.md` and added **Invariant #8 (Strict 3-Layer Headless Boundary)** to `AGENTS.md`.

### Verification
- **Headless 4s Audio Contract (`test_headless_audio_contract`)**: Passed in 2.77s
- **Phase 4 C++ DSP**: 26/26 passed
- **CTest Core/RT/Headless**: 3/3 suites passed (`test_core_headless`, `test_mixer_and_dsp`, `test_headless_audio_contract`)
- **Headless CLI Smoke**: Passed
- **Frontend**: ESLint (0 warnings), `tsc --noEmit` (0 errors), Vitest (**39/39 files, 230/230 tests passed**)
- **MCP Server E2E**: 4/4 tests passed

---

## [2026-12-23] — Play/Pause Stability, Performance & Architecture Refactoring (P11 Phases A–C)

### Built Targets
- **VST3 Plugin**: `build/DSGNRGMidiComposer_artefacts/Debug/VST3/NeuroMod.vst3` + synced `dist/`
- **Headless CLI**: `build/Debug/dsgnrg-cli.exe`
- **Frontend Bundle**: `Frontend/Web/dist/` synced to Debug & Release Standalone/VST3 + `build_v3/NeuroModV3_Tracktion_artefacts/Debug/dist`
- **Standalone (`NeuroMod.exe`)**: Shared code (`NeuroMod_SharedCode.lib`) compiled; final link pending closing currently running `NeuroMod.exe` (PID 13780).

### Fixed & Added — P11
- **Phase A (`AUDIO-FIX-001`–`004` — Play/Pause & Routing Stability)**:
  - Cleared `panicRequested` on `requestTransportFadeIn()` and aborted in-flight `FadingOut` cleanly on rapid Pause → Play in `PluginProcessor.{h,cpp}` so `killAllVoicesOnAudioThread()` never wipes newly resumed playback.
  - Guarded `useHostTransport` in `PluginProcessor.cpp` so Standalone builds are never paused by a stopped host playhead.
  - Explicitly seeked `Tone.Transport.seconds` before `start()` and flushed `syncArrangeGridToNative` before `setTransportState(true)` in `MidiEngine.ts`; added `MidiEnginePlayPause.spec.ts`.
- **Phase B (`PERF-P11-001`–`003` — Performance)**:
  - Added idle-bus silence fast-path on `AuxBusProcessor.h` `AUX 1` (skipping 4× oversampled overdrive when silent).
  - Added `document.hidden` visibility guards to canvas RAF & polling loops (`SoundDesignPanel.tsx`, `ModulationMatrixTab.tsx`, `TelemetryWorkspaceView.tsx`) and wired live `telemetryService` 8-bus peaks into `TelemetryWorkspaceView.tsx`.
- **Phase C (`REFACTOR-P11-001`–`002` — Simplification & Refactoring)**:
  - Created declarative `InstrumentParamSchema.ts` driving `SubLock 808` and `LiquidVerve` `<StudioSlider>` grids in `SoundDesignPanel.tsx` (-177 lines of duplicate JSX, automatic double-click reset, hover hints, and `Ctrl+M` MIDI Learn).
  - Extracted memoized `ArrangerZoomPanBar.tsx` out of `MidiArrangeView2.tsx` (-109 lines).

### Verification
- **Phase 4 C++ DSP**: 26/26 passed
- **CTest Core/RT/Headless**: 2/2 suites passed (`test_core_headless`, `test_mixer_and_dsp`)
- **Headless CLI Smoke**: Passed
- **Frontend**: ESLint (0 warnings), `tsc --noEmit` (0 errors), Vitest (**39/39 files, 230/230 tests passed** including `MidiEnginePlayPause.spec.ts`)
- **MCP Server E2E**: 4/4 tests passed

---

## [2026-12-23] — WebView2 Cache-Busting Fix & v3 Dist Sync (Standalone + VST3 Rebuild)

### Built Targets
- **Standalone**: `build/DSGNRGMidiComposer_artefacts/Debug/Standalone/NeuroMod.exe` + synced `dist/`
- **VST3 Plugin**: `build/DSGNRGMidiComposer_artefacts/Debug/VST3/NeuroMod.vst3` + synced `dist/`
- **NeuroMod v3 Dist Sync**: `build_v3/NeuroModV3_Tracktion_artefacts/Debug/dist`

### Fixed
- **WebView2 Stale Cache (`Source/WebPluginEditor.h`)**: Appended `?v=<timestamp>` cache-buster to `webView->goToURL(getResourceProviderRoot() + "?v=...")` and moved `?`/`#` query stripping *before* empty-path `"index.html"` normalization so Windows WebView2 always loads freshly built `Frontend/Web/dist/` bundles.
- **v3 Dist Sync (`Frontend/Web/scripts/sync-dist.cjs`)**: Added `build_v3/NeuroModV3_Tracktion_artefacts/{Debug,Release}/dist` targets so both NeuroMod v2 and v3 executables automatically receive fresh Frontend builds.

---

## [2026-12-23] — Intuitive Studio UI/UX Overhaul (P10 Dist Build)

### Built Targets
- **Frontend Bundle (`npm run build` + `sync-dist.cjs`)**: `Frontend/Web/dist/` (`index-889aa7b3.js` 418.04 kB) synced to Debug & Release `Standalone/dist` and `VST3/dist` (`NeuroMod.exe` / `NeuroMod.vst3` pick up all changes immediately).

### Added & Improved — P10 (Intuitive UI/UX Across All Modules)
- **UX-P10-001 (Unified Tactile Design System)**: Upgraded `index.css` to crisp Sans/Mono typography hierarchy + neutral high-contrast slate + tactile `.nm-slider` hardware sliders; created reusable `StudioSlider.tsx` (formatted value pills, double-click reset, hover hints, built-in `MidiLearnable`).
- **UX-P10-002 (Ableton-Style Live Contextual Info & Shortcut Bar)**: Created `UiHintService.ts` + persistent 24 px `StudioHintBar.tsx` displaying live hover descriptions and idle DAW shortcut tips at the bottom of `App.tsx`.
- **UX-P10-003 (Zen Focus Mode & 4-Pillar Hover Hints)**: Added `🎯` Zen Focus Mode toggle in `App.tsx` header (collapsing secondary nav to maximize vertical workspace) and live hover hints across all 4 workflow pillars.
- **UX-P10-004 (Signal-Flow Breadcrumbs, Living Starter Patches & Quick-Patch Strip)**: Added live Signal-Flow breadcrumbs, 1-click living starter patches (*Talking Reese*, *45Hz SubLock*, *Noir Sci-Fi Pad*, *Source Direct S950*) and `StudioSlider` controls in `SoundDesignPanel.tsx`, plus 1-click chaotic & audio-rate Quick-Patch buttons in `ModulationMatrixTab.tsx`.

### Verification
- **ESLint**: 0 errors, 0 warnings
- **TypeScript (`tsc --noEmit`)**: 0 errors
- **Vitest**: 38/38 test files, 228/228 tests passed (including `StudioUxSystem.spec.ts`)
- **Vite Production Build + `sync-dist.cjs`**: Built in 24.55s and synced to all 4 Standalone/VST3 `dist/` directories

---

## [2026-12-23] — Universal MIDI Learn & Hardware Controller Mapping (P9 Full Build)

### Built Targets
- **Standalone**: `build/DSGNRGMidiComposer_artefacts/Debug/Standalone/NeuroMod.exe` + synced `dist/`
- **VST3 Plugin**: `build/DSGNRGMidiComposer_artefacts/Debug/VST3/NeuroMod.vst3` + synced `dist/`
- **Headless CLI**: `build/Debug/dsgnrg-cli.exe`
- **Frontend Bundle**: `Frontend/Web/dist/` synced to Debug & Release Standalone/VST3 folders

### Added — P9 (Universal MIDI Learn Across All Modules)
- **MIDI-LEARN-001 (Universal Engine & Wrapper)**: Upgraded `MidiLearnService.ts` with CC + Note-On support, Global MIDI Map Mode (`Ctrl+M`), `Min`/`Max`/`Invert`/`Linear|Log|Exp` curve shaping, `Continuous|Toggle|Momentary` modes, and open `.nmmidi.json` preset import/export; created `MidiLearnable.tsx`.
- **MIDI-LEARN-002 (Lock-Free C++ MIDI CC & Note Bridge)**: Added zero-alloc 64-slot SPSC `MidiLearnRingBuffer` in `PluginProcessor.{h,cpp}` drained on `WebPluginEditor::timerCallback()` before silent-frame short-circuit, forwarding hardware/host `midiCC` & `midiNote` events to WebView2 in Standalone and VST3.
- **MIDI-LEARN-003 (Global `Ctrl+M` & Detachable Mapping Manager)**: Created `MidiMappingManagerModal.tsx` (module-grouped range/curve/invert/mode editor, `.nmmidi.json` import/export, Virtual CC/Note test fader) and mounted `🎹 MIDI` + `Map` buttons and `Ctrl+M` shortcut in `App.tsx`.
- **MIDI-LEARN-004 (App-Wide Module Wiring)**: Wired `MidiLearnable` across `RotaryKnob` (all rotary knobs app-wide), `SoundDesignPanel` (all 5 native C++ instruments + BreakSlicer Phase Camouflage), `ModulationMatrixTab` (Chaos Bank), `TrackGenerationModal`, `DnbMixer`, and `App` Transport.

### Verification
- **Phase 4 C++ DSP**: 26/26 passed
- **CTest Core/RT/Headless**: 2/2 suites passed (`test_core_headless`, `test_mixer_and_dsp`)
- **Headless CLI Smoke**: Passed
- **Frontend**: ESLint (0 warnings), `tsc --noEmit` (0 errors), Vitest (37/37 files, 227/227 tests passed including `MidiLearnUniversal.spec.ts`)
- **MCP Server E2E**: 4/4 tests passed

---

## [2026-12-23] — Arranger Zoom/Pan, Synced Loop, MIDI 0–127 Fix, Telemetry Cockpit & Detachable Transport (P8)

### Built Targets
- **Frontend Bundle (`npm run build` + `sync-dist.cjs`)**: `Frontend/Web/dist/` (`index-2efdc827.js` 399.23 kB) synced to Debug & Release `Standalone/dist` and `VST3/dist` (`NeuroMod.exe` / `NeuroMod.vst3` immediately pick up all changes).

### Added & Fixed — P8
- **UX-P8-001 (Standard MIDI `0–127` `C-1`–`G9` Normalization)**: Created `MidiPitchRange.ts` + `MidiPitchRange.spec.ts` enforcing strict `[0..127]` bounds and Scientific Pitch Notation (`C-1` = 0, `C4` = 60, `G9` = 127); fixed off-by-one octave labels and `>127` overflow in `MidiEditorView.tsx` and `MidiChordTrainerView.tsx`.
- **UX-P8-002 (MIDI Arrange H/V Scale, Zoom & Movable Timeline)**: Upgraded `MidiArrangeView2.tsx` with dynamic vertical track-height zoom (`44–160 px`, slider & `Alt+Wheel`), `Ctrl+Wheel` horizontal zoom (`0.15x–4.0x`), `✋ Pan` hand tool + Middle-Click grid dragging, and an interactive bar scrub slider.
- **UX-P8-003 (Synced Active Loop Selection in MIDI Editor)**: Subscribed `MidiEditorView.tsx` bidirectionally to `midiEngine` loop state with a translucent vertical loop highlight band, draggable left/right loop handles, and a `🔁 L` toggle synced 1:1 with `MidiArrangeView2`.
- **UX-P8-004 (Pro Telemetry UI/UX Cockpit)**: Redesigned `TelemetryWorkspaceView.tsx` with LUFS/True-Peak header, 8-Bus Discrete Meter Bridge (`Kick`, `Snare`, `Breaks`, `Sub`, `Reese`, `Pads`, `Leads`, `Master`), FFT DNB Sub (`40–55 Hz`) & AUX 4 (`180 Hz`) markers, live Chaotic Attractor & Audio-Rate Modulation strip, Freeze toggle, and `Detach / 2nd Monitor` pop-out.
- **UX-P8-005 (Detachable & Floating Transport Panel)**: Created `DetachableTransportBar.tsx` and added a `🗗` detach button on `App.tsx`'s transport header for floating and 2nd-monitor transport control.

### Verification
- **ESLint**: 0 errors, 0 warnings
- **TypeScript (`tsc --noEmit`)**: 0 errors
- **Vitest**: 36/36 test files, 223/223 tests passed (including `MidiPitchRange.spec.ts`)
- **Vite Production Build + `sync-dist.cjs`**: Built in 23.42s and synced to all 4 Standalone/VST3 `dist/` directories

---

## [2026-12-22] — NeuroMod GDAW Manifesto (P6) & Studio UX Overhaul (P7)

### Built Targets
- **Standalone**: `build/DSGNRGMidiComposer_artefacts/Debug/Standalone/NeuroMod.exe` + synced `dist/`
- **VST3 Plugin**: `build/DSGNRGMidiComposer_artefacts/Debug/VST3/NeuroMod.vst3` + synced `dist/`
- **Headless CLI**: `build/Debug/dsgnrg-cli.exe`
- **Frontend Bundle**: `Frontend/Web/dist/` synced to Debug & Release Standalone/VST3 folders

### Added — P6 (NeuroMod GDAW Manifesto & Source Direct Sonic Craft)
- **GDAW-001 (Chaotic Attractor & Audio-Rate Modulation)**: Added zero-alloc `ChaoticAttractorBank.h` (`Lorenz`, `Rössler`, `Hénon` with deterministic seed reset, freeze, and NaN/Inf clamping), extended `ModulationMatrix` (`ModSource` 20–24 + `pushAudioRateTap` from Sub/Reese buses), wired `setChaosParams`/`getChaosState` IPC, and added a live `<canvas>` chaos scope strip in `ModulationMatrixTab.tsx`.
- **GDAW-002 (Inspectable Generative Control Plane)**: Created deterministic `SeededPrng.ts` (`SeededPrng` + `mutateNotesDeterministically`) and added **Freeze Seed**, **Re-Seed**, **Mutate %**, locked-note preservation, and active-rule inspection to `StemCopilotEngine.ts` and `TrackGenerationModal.tsx`.
- **GDAW-003 (Source Direct Breakbeat Micro-Editor & Phase Camouflage)**: Extended `SpectralBreakSlicer.h` with per-slice `startOffsetSamples`, tight exponential `ampDecaySec`, `tuneSemitones` micro-pitch, and post-voice Phase Camouflage (HPF + mono fold) while preserving 32-sample raised-cosine onset fades.
- **GDAW-004 (Vintage Sampler Grit & Mackie Console Overdrive)**: Created `VintageHardwareColoration.h` with `AkaiSamplerStage` (`Bypass`/`S950` 12-bit/variable-rate pre-LPF/`S3000XL`) on `SpectralBreakSlicer` and 4× oversampled `MackieConsoleOverdriveStage` (with 15 Hz DC blocker) on `AuxBusProcessor` `AUX 1`.
- **GDAW-005 (GPLv3 & Open Format Audit)**: Added `LICENSE` (`GPL-3.0-or-later`), `docs/OPEN_FORMAT_SCHEMA.md`, `docs/COMMUNITY_EXTENSIBILITY_GUIDE.md`, and 3 new workspace skills (`neuromod-gdaw-manifesto`, `neuromod-modulation-and-generative-primitives`, `source-direct-breakbeat-and-hardware-craft`).

### Added — P7 (Native Instrument Rack, Multi-Monitor Popups, MIDI Editor & Chord Trainer UX)
- **UX-P7-001 (Unified Native Instrument Rack)**: Upgraded `SoundDesignPanel.tsx` into a 5-tab native C++ instrument rack covering `NeuroReese`, `SubLock 808`, `LiquidVerve`, `DrumSampler`, and `BreakSlicer Pro` (16-slice micro-editor, Phase Camouflage, and Akai S950/S3000XL controls).
- **UX-P7-002 (Detachable, Floating & 2nd-Monitor Windows)**: Created `DetachableModalFrame.tsx` (`Modal` / draggable & resizable `Floating` / `2nd Monitor` OS Portal window) and wrapped all 9 popup modals (`TrackGenerationModal`, `BounceModal`, `StemExportModal`, `AutoMixMasterModal`, `AiMixCriticModal`, `GenreTemplateModal`, `ClipFunctionsModal`, `AiOrchestratorModal`, `VstPluginBrowserModal`).
- **UX-P7-003 (MIDI Editor Zoom, Octaves & Movable Grid)**: Added H-Zoom (`24–180 px/beat`, `Ctrl+Wheel`), V-Zoom (`12–40 px/row`, `Alt+Wheel`), configurable octaves shown (`1..10 Oct` + lock), `✋ Pan` hand tool + Middle-Click grid panning, and timeline scrub bar in `MidiEditorView.tsx`.
- **UX-P7-004 (Chord Trainer Octaves & Dissonant Notes Toggle)**: Replaced hardcoded `C4–B5` range in `MidiChordTrainerView.tsx` with dynamic Start Octave (`C1–C6`) + `1–4 Oct` span (synced across canvas, keyboard, and QWERTY), plus interactive Chord selector and **Dissonant Notes ON/OFF** toggle.

### Verification
- **Phase 4 C++ DSP**: 26/26 assertions passed
- **CTest Core/RT/Headless**: 2/2 suites passed (`test_core_headless`, `test_mixer_and_dsp`)
- **Headless CLI Smoke**: Passed
- **Frontend**: ESLint (0 warnings), `tsc --noEmit` (0 errors), Vitest (35/35 files, 219/219 tests passed)
- **MCP Server E2E**: 4/4 tests passed
