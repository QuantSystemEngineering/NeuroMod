# 📋 NeuroMod GDAW (DSGNRG DNB MIDI VST3) - Roadmap & TODO

**Last Updated:** December 22, 2026  
**Status:** Active Development — NeuroMod GDAW Living Instrument Scope ([Manifesto.md](./Manifesto.md) + Source Direct Sonic Craft)

---

### 🎯 Prioritized Execution Queue (Dependency-Ordered, 2026-12-22)

> **Execution Strategy:** Foundation & Data Safety (**P0**) → Daily Producer Workflow (**P1**) → Performance & Scale (**P2**) → NeuroMod Signature Innovations (**P3**) → Next-Gen Standards (**P4**) → Studio Pro Workflow (**P5**) → **NeuroMod GDAW Manifesto & Source Direct Craft (P6 — Active Main Scope)**.

#### 🧬 P6 — NeuroMod GDAW Manifesto & Source Direct Sonic Craft *(Active Main Scope)*
37. - [x] **GDAW-001 — Chaotic Attractor & Audio-Rate Modulation Sources:** Add RT-safe chaotic ODE modulators (Lorenz / Rössler / Henon with NaN/Inf clamping) and audio-rate modulation routing inside `Source/DSP/ModulationMatrix.h`, streamed via zero-alloc binary telemetry (`telemetry_bin`) to live React scopes.
38. - [x] **GDAW-002 — Inspectable Generative Control Plane (Seed Freeze & Rule Override):** Expose deterministic PRNG seeds (`uint64_t`), **Freeze Seed**, **Mutate %**, visible per-step probabilities/weights, and locked human-override precedence across `StemCopilotEngine`, `BreakMutator`, and `TrackGenerationModal`.
39. - [x] **GDAW-003 — Source Direct Breakbeat Micro-Editor & Phase Camouflage:** Upgrade `BreakSlicerPro` / `SpectralBreakSlicer` with per-slice start-point offset, tight decay envelope sculpting, micro-pitch modulation, 24–32 sample anti-click onset fades, and electronic+acoustic break phase-camouflage layering.
40. - [x] **GDAW-004 — Akai S950/S3000 Vintage Sampler Grit & Mackie Console Overdrive DSP:** Implement zero-alloc switchable 12-bit quantization + variable sample-rate aliasing (pre-LPF) on `BreakSlicerPro`/`AudioTrackEngine`, plus 4× oversampled analog console preamp overdrive on NeuroMod's 8 discrete buses (`AuxBusProcessor`).
41. - [x] **GDAW-005 — GPLv3 Open Format & Community Extensibility Audit:** Document the open `.neuromod` / `.nmstrip.json` schemas, verify zero proprietary lock-in and full offline DSP resilience, and publish a community extension guide for custom DSP modules and modulation primitives.

#### 🖥️ P7 — Native Instrument Rack, Multi-Monitor Floating Windows, MIDI Editor & Chord Trainer UX
42. - [x] **UX-P7-001 — Unified Native Built-In Instrument Rack (All 5 C++ Engines):** Upgraded `SoundDesignPanel.tsx` into a 5-tab native instrument rack covering `NeuroReese`, `SubLock 808`, `LiquidVerve`, `DrumSampler`, and `BreakSlicer Pro` (16-slice micro-editor, Phase Camouflage HPF/Mono Fold, and Akai S950/S3000XL vintage sampler mode).
43. - [x] **UX-P7-002 — Detachable, Floating & 2nd-Monitor OS Windows for All Popups:** Created `DetachableModalFrame.tsx` (`Modal` / draggable & resizable `Floating` / `2nd Monitor` OS Portal window) and wrapped all 9 popup modals (`TrackGenerationModal`, `BounceModal`, `StemExportModal`, `AutoMixMasterModal`, `AiMixCriticModal`, `GenreTemplateModal`, `ClipFunctionsModal`, `AiOrchestratorModal`, `VstPluginBrowserModal`).
44. - [x] **UX-P7-003 — MIDI Editor H/V Zoom, Octave Picker & Movable Grid Timeline:** Added dynamic Horizontal/Vertical zoom sliders & `Ctrl`/`Alt`+Wheel zoom, configurable shown octaves (`1..10 Oct` + range lock), `✋ Pan` hand tool + Middle-Click grid panning, and interactive timeline scrub bar in `MidiEditorView.tsx`.
45. - [x] **UX-P7-004 — Chord Trainer Octave Range & Dissonant Notes Toggle:** Replaced hardcoded `C4–B5` range in `MidiChordTrainerView.tsx` with dynamic Start Octave (`C1–C6`) + `1..4 Oct` span (synced across canvas, keyboard & QWERTY), plus interactive Chord selector and **Dissonant Notes ON/OFF** toggle.

#### 🧭 P8 — Arranger Zoom/Pan, Synced Loop, Standard MIDI 0–127, Telemetry Cockpit & Detachable Transport
46. - [x] **UX-P8-001 — Standard MIDI `0–127` (`C-1`–`G9`) Normalization:** Created `MidiPitchRange.ts` + `MidiPitchRange.spec.ts` and fixed octave-label & >127 overflow bugs in `MidiEditorView.tsx` and `MidiChordTrainerView.tsx`.
47. - [x] **UX-P8-002 — MIDI Arrange Horizontal/Vertical Scale, Zoom & Movable Timeline:** Upgraded `MidiArrangeView2.tsx` with dynamic `trackHeight` vertical zoom (`44–160 px`, `Alt+Wheel`), `Ctrl+Wheel` horizontal zoom, `✋ Pan` hand tool + Middle-Click drag, and interactive bar scrub slider.
48. - [x] **UX-P8-003 — Synced Active Loop Selection in MIDI Editor:** Subscribed `MidiEditorView.tsx` bidirectionally to `midiEngine` loop state with a translucent loop highlight band, draggable left/right loop handles, and `🔁 L` toggle synced 1:1 with `MidiArrangeView2`.
49. - [x] **UX-P8-004 — Pro Telemetry UI/UX Cockpit:** Redesigned `TelemetryWorkspaceView.tsx` with LUFS/True-Peak header, 8-Bus Discrete Meter Bridge, FFT DNB Sub/Unmasking markers, live Chaotic Attractor & Audio-Rate Modulation strip, Freeze toggle, and `Detach / 2nd Monitor` pop-out.
50. - [x] **UX-P8-005 — Detachable & Floating Transport Panel:** Created `DetachableTransportBar.tsx` and mounted a `🗗` detach button on `App.tsx`'s transport header for floating & 2nd-monitor transport control.

#### 🎹 P9 — Universal MIDI Learn & Hardware Controller Mapping Across All Modules
51. - [x] **MIDI-LEARN-001 — Universal `MidiLearnService` & `<MidiLearnable>` Wrapper:** Upgraded `MidiLearnService.ts` with CC + Note-On support, Global MIDI Map Mode (`Ctrl+M`), `Min`/`Max`/`Invert`/`Linear|Log|Exp` curve shaping, `Continuous|Toggle|Momentary` modes, and open `.nmmidi.json` import/export; created `MidiLearnable.tsx`.
52. - [x] **MIDI-LEARN-002 — Lock-Free C++ JUCE MIDI CC & Note Bridge:** Added zero-alloc 64-slot SPSC `MidiLearnRingBuffer` in `PluginProcessor.{h,cpp}` drained on `WebPluginEditor::timerCallback()` before silent-frame short-circuit, forwarding hardware/host `midiCC` & `midiNote` events to WebView2.
53. - [x] **MIDI-LEARN-003 — Global `Ctrl+M` MIDI Map Toggle & Detachable Mapping Manager:** Created `MidiMappingManagerModal.tsx` (range/curve/invert/mode editor, `.nmmidi.json` import/export, Virtual CC/Note test fader) and wired `🎹 MIDI` + `Map` buttons & `Ctrl+M` shortcut in `App.tsx`.
54. - [x] **MIDI-LEARN-004 — App-Wide Module Wiring:** Wired `MidiLearnable` across `RotaryKnob` (all rotary controls), `SoundDesignPanel` (all 5 built-in C++ instruments + BreakSlicer Phase Camouflage), `ModulationMatrixTab` (Chaos Bank), `TrackGenerationModal`, `DnbMixer`, and `App` Transport.
55. - [x] **MIDI-LEARN-005 — Universal MIDI Learn Verification & Full Build:** Created `MidiLearnUniversal.spec.ts`, verified with `.\harness.bat check`, compiled full build (`.\harness.bat build`), and logged in `CHANGELOG.md`.

#### ✨ P10 — Intuitive Studio UI/UX Overhaul Across All Modules
56. - [x] **UX-P10-001 — Unified Tactile Design System:** Upgraded `index.css` typography to crisp Sans/Mono hierarchy + tactile `.nm-slider` hardware styling and created `StudioSlider.tsx` (value pills, double-click reset, hover hints, automatic `MidiLearnable`).
57. - [x] **UX-P10-002 — Ableton-Style Live Contextual Info & Shortcut Hint Bar:** Created `UiHintService.ts` + `StudioHintBar.tsx` mounted at the bottom of `App.tsx` displaying live hover descriptions and idle studio shortcuts.
58. - [x] **UX-P10-003 — Zen Focus Mode & 4-Pillar Hover Hints:** Added `🎯` Zen Focus Mode toggle in `App.tsx` header (collapsing secondary nav for maximum workspace) and live hover hints across all 4 workflow pillars.
59. - [x] **UX-P10-004 — Signal-Flow Breadcrumbs, Living Starter Patches & Quick-Patch Strip:** Added live Signal-Flow breadcrumbs, 1-click living starter patches (*Talking Reese*, *45Hz SubLock*, *Noir Sci-Fi Pad*, *Source Direct S950*) and `StudioSlider` upgrades in `SoundDesignPanel.tsx`, plus 1-click chaotic/audio-rate Quick-Patch buttons in `ModulationMatrixTab.tsx`.
60. - [x] **UX-P10-005 — P10 Verification, Build + Sync & Changelog:** Created `StudioUxSystem.spec.ts`, verified with ESLint/TypeScript/Vitest, built & synced `dist/`, and logged in `CHANGELOG.md`.

#### 🔧 P11 — Play/Pause Stability, Performance Optimization & Architecture Refactoring (Phases A–C)
61. - [x] **AUDIO-FIX-001/002 — C++ Rapid Pause→Play Race & Standalone Host-Transport Guard:** Cleared `panicRequested` on `requestTransportFadeIn()`, aborted in-flight `FadingOut` cleanly on resume in `PluginProcessor.cpp`, and isolated Standalone from `useHostTransport`.
62. - [x] **AUDIO-FIX-003/004 — `MidiEngine` Resume Seek, Native Sync Flush & Regression Tests:** Seeked `Tone.Transport.seconds` explicitly on resume, flushed `syncArrangeGridToNative` before `setTransportState(true)`, and added `MidiEnginePlayPause.spec.ts`.
63. - [x] **PERF-P11-001/002/003 — DSP Silence Fast-Path, Visibility-Gated RAFs & Telemetry 8-Bus Peaks:** Added `AUX 1` silence fast-path in `AuxBusProcessor.h`, `document.hidden` guards in canvas/poll loops, and wired live `telemetryService` 8-bus peaks into `TelemetryWorkspaceView.tsx`.
64. - [x] **REFACTOR-P11-001/002 — Unified `InstrumentParamSchema.ts` & `ArrangerZoomPanBar.tsx`:** Replaced duplicate SubLock 808 & LiquidVerve slider JSX with schema-driven `<StudioSlider>` controls (all auto-MIDI-learnable + double-click reset) and extracted `ArrangerZoomPanBar.tsx` out of `MidiArrangeView2.tsx`.

#### 🏛️ P12 — Strict 3-Layer Headless DAW Architecture (ValueTree + Shadow-Copy + 4s Audio Contract)
65. - [x] **ARCH-P12-001 — Layer 1 Headless `ProjectDocument` (`juce::ValueTree` + `juce::UndoManager`):** Created `Source/Core/ProjectDocument.h` (zero GUI headers) as the single source of truth for Transport, Tracks, Notes, and Routing with unidirectional `dispatchCommand()`, Undo/Redo, and XML/JSON serialization.
66. - [x] **ARCH-P12-002 — Layer 2 `ShadowCopySlot<T>` & RT Thread Assertions:** Created `Source/Core/RtAssertions.h` (`NEUROMOD_ASSERT_AUDIO_THREAD()`, lock-free triple-buffer `ShadowCopySlot<T>`) and wired `ProjectDocument` → `ShadowCopySlot` into `PluginProcessor.{h,cpp}` and `WebPluginEditor.h`.
67. - [x] **ARCH-P12-003 — Layer 3 Passive Frontend Store (`EngineDocumentStore.ts`):** Created `Frontend/Web/src/services/EngineDocumentStore.ts` + `JuceBridge` command bindings (`dispatchDocumentCommand`, `getDocumentSnapshot`, `documentUndo`, `documentRedo`).
68. - [x] **ARCH-P12-004 — Mandatory 4-Second Headless Audio-Contract Regression Test:** Added `Tests/Verification/test_headless_audio_contract.cpp` (registered in CTest) verifying 4s offline `processBlock()` audible RMS, rapid Play → Pause → Play, Undo/Redo, XML export, and clean Stop fade-out with zero UI headers.
69. - [x] **ARCH-P12-005 — Architecture Guardrails & Docs:** Created `docs/ARCHITECTURE_3_LAYER.md` and codified **Invariant #8** in `AGENTS.md`.

#### 🔴 P0 — Foundation, Data Safety & Zero-Friction Core *(Do First)*
1. - [x] **UX-PRO-002 — Inline Toast Notification System:** Created `ToastService.ts` + `ToastViewport.tsx` mounted at app root, wired into `App.tsx` `addLog` errors/completions and `MidiArrangeView2.tsx` audio imports.
2. - [x] **UX-PRO-003 — Project Dirty Indicator (`*`) & Auto-Save Crash Recovery:** Added header `*` dirty indicator + amber dot, 30s `localStorage` auto-save, and 1-click startup recovery banner in `App.tsx`.
3. - [x] **ARRANGE-PRO-006 — Unified Global Undo/Redo Stack (`Ctrl+Z` / `Ctrl+Y`):** Upgraded `CommandHistory.ts` with `record()`, 700ms `coalesceKey` merging, text-input guard, and toast feedback (`↶ Undo` / `↷ Redo`), wired across MIDI, Audio Clip drags (`MidiArrangeView2.tsx`), and Mixer fader/pan/mute/solo edits (`DnbMixer.tsx`).
4. - [x] **OPT-001 — Native Path Audio Import (Zero Base64 Stalls):** Added `browseAndImportAudioClip` native OS file-picker RPC in `WebPluginEditor.h` & `JuceBridge.ts` + direct `importAudioClip(filePath)` fast path in `MidiArrangeView2.tsx` (`+ WAV/MP3` & dropped native files), eliminating Base64 IPC overhead and 3× JS RAM spikes.
5. - [x] **V3-FIX-001 — NeuroMod v3 Track Routing, Insert Deletion, Mixer Sends & Arrange Audio Clips:** Fix deterministic Aux Return track layout (`getUserAudioTracks()`), end-to-end insert deletion (`unloadPlugin` window close + protected plugin guard + `slot.slotIndex` in `TrackPluginChainStrip.tsx`), `te::AuxSendPlugin` -> `te::AuxReturnPlugin` routing & official `xmlTypeName` constants, and `editAudioClip` / `updateAudioClip` IPC + Arrange audio clip lane visibility in `MidiArrangeView2.tsx`.

#### 🟠 P1 — Core DAW Completeness *(Daily Producer Workflow)*
5. - [x] **MIXER-PRO-001 + AUDIO-PRO-002 — Dedicated Audio Track Channel Strips & FX/Aux Sends:** Created shared `AudioTrackStore.ts` syncing Audio Tracks 1:1 between `MidiArrangeView2` and `DnbMixer` with Insert FX slots (`PluginHostManager` w/ PDC), 4 Aux Sends (`Crush`, `Verb`, `Delay`, `Duck`), Output Bus, Phase Invert `Ø`, ST/MONO, Rec/Solo/Mute, Pan, and calibrated Volume fader + meter.
6. - [x] **MIXER-PRO-002 — Master LUFS / True-Peak / Stereo Correlation Meter + Pre/Post Metering:** Created `MasterLoudnessMeter.tsx` mounted on the Master strip in `DnbMixer.tsx` with live Short-Term/Integrated LUFS, True-Peak `dBTP` hold + `CLIP!` alert, `-1..+1` Phase Correlation bar, and `PRE`/`POST` fader metering toggle.
7. - [x] **MIXER-PRO-005 — Drag-to-Reorder Insert FX Slots:** Added lock-free-snapshot `PluginHostManager::swapPluginSlots()` + `swapPluginSlots` IPC + draggable VST3/LV2 slot rows (`⋮`) across `S1..S8` in `DnbMixer.tsx`.
8. - [x] **UX-PRO-001 — Contextual Right-Click Menus Everywhere:** Created `ContextMenuService.ts` + root-mounted `ContextMenuViewport.tsx` wired to Audio Clips (`MidiArrangeView2`), MIDI Notes (`MidiEditorView`), and Mixer Channel Strips (`DnbMixer`).
9. - [x] **ARRANGE-PRO-001 — Track Freeze / Bounce-in-Place:** Added `freezeTrack` native RPC (`OfflineRenderer` → `AudioTrackEngine::importAudioFile` + auto-bypass hosted VST3s) and 1-click `❄️` Freeze/Unfreeze toggle on every MIDI track header in `MidiArrangeView2.tsx` *(consolidates `PRO-DAW-004`)*.
10. - [x] **ARRANGE-PRO-003 — Time Selection / Range Tool:** Added Arranger `Range:` actions (`➕ Silence`, `⧉ Dup Sec`, `✂ Ripple Del`) operating across all MIDI & Audio tracks using the ruler Loop/Range selection (or 4 bars at playhead), 100% undoable via `CommandHistory`.
11. - [x] **ARRANGE-PRO-005 — Automation Lanes on Audio Tracks:** Added per-Audio-Track `A` toggle expanding a drawable `Volume / Pan / Mute` breakpoint curve lane (`Click` add, `Drag` move, `Right-click` delete) with live playback evaluation into `audioTrackStore` & C++ `AudioTrackEngine`.

#### 🟡 P2 — Performance, Architecture & Pro Studio Depth
12. - [x] **OPT-003 — Frontend Bundle Code-Splitting (`index-*.js` 892 kB → 372 kB / -58%):** Lazy-loaded `MidiArrangeView2`, `DnbMixer`, `MidiEditorView`, `MidiChordTrainerView`, `TelemetryWorkspaceView`, `AiComposerAssistant`, `FuturisticDnbPanel`, `LibraryBrowser`, and `GenreTemplateModal`; resolved both dual static+dynamic import warnings (`ModulationMatrixTab.tsx`, `MagentaAiPanel.tsx`) with zero Vite chunk warnings.
13. - [x] **OPT-002 — Modular Arranger Decomposition & `<canvas>` Waveform Renderer:** Created GPU-accelerated `CanvasWaveform.tsx` (replacing 64+ DOM nodes per clip with 1 canvas) and extracted `AudioClipInspectorDrawer.tsx` + `TempoAutomationLane.tsx` out of `MidiArrangeView2.tsx`.
14. - [x] **OPT-004 — Zero-Alloc Binary Telemetry for Playhead, Meters & FFT:** Added `TelemetryService::pushBinaryFrame()` (320-byte packed `Float32Array` on `telemetry_bin`) + idle-silence fast-path skipping FFT/waveform loops when stopped.
15. - [x] **OPT-005 — 4× Oversampling on Non-Linear DSP:** Added zero-alloc 4× oversampling with 2-stage anti-aliasing decimation to `ChebyshevWavefolder::processSample4x()` and `NeuroReeseVoice` (`oversamplingFactor = 4` on `fastTanh` saturation & wavefolding) for alias-free high-end neuro distortion.
16. - [x] **ARRANGE-PRO-002 — Track Groups / Folder Tracks:** Added collapsible `🥁 Drums`, `🔊 Bass`, and `🎹 Music` Folder Bus controls in Arranger toolbar with 1-click Collapse/Expand, Folder Mute (`M`), and Folder Solo (`S`).
17. - [x] **PRO-DAW-005 — Tempo & Time-Signature Automation Track:** Created `TempoAutomationLane.tsx` (`⏱️ Tempo` toggle) with drawable 80–210 BPM piecewise-linear breakpoint curve, Time Signature selector (`4/4`, `3/4`, `6/8`, `7/8`), and live playback BPM automation.
18. - [x] **AUDIO-PRO-007 — Audio Comping / Take Lanes:** Added per-Audio-Track `T` (Takes) toggle expanding a swipe-comping Take Lanes sub-row (`+ Take` + 1-click Active Comp promotion syncing mute state to C++ `AudioTrackEngine`) *(consolidates `PRO-DAW-007`)*.

#### 🟢 P3 — Groundbreaking NeuroMod Differentiators *(Beyond Ableton / FL / Logic / Bitwig)*
19. - [x] **INNOV-005 — Cross-Track Spectral Unmasking & Phase-Locked Kick/Sub Alignment:** Upgraded `AUX 4` in `AuxBusProcessor.h` with zero-alloc 180 Hz spectral unmasking crossover (carving colliding lows while preserving upper air) + added click-free Kick-trough phase locking in `SubLock808Voice.h`.
20. - [x] **INNOV-001 — Harmonic-Aware Audio Clips ("Follow Master Harmony" for Audio):** Added `🎼 Follow Master Harmony` in `AudioClipInspectorDrawer.tsx` & `MidiArrangeView2.tsx` computing minimal signed semitone transposition to active `HarmonicContainer` and driving C++ OLA pitch-shifting (`setAudioClipWarp`).
21. - [x] **INNOV-002 — Closed-Loop "AI Mix & Arrangement Critic":** Created `AiMixCriticEngine.ts` + `AiMixCriticModal.tsx` (`🧠 Mix Critic` in `DnbMixer`) diagnosing Kick/Sub masking, 200–400 Hz mud, Crest Factor, LUFS, and stereo sub-leakage with 1-click **Apply All Fixes** (A/B & `Ctrl+Z` ready).
22. - [x] **INNOV-003 — Reference Track "DNA Transfer":** Built `extractReferenceDna()` + Reference DNA tab in `AiMixCriticModal.tsx` decoding any WAV/MP3 reference track into Arrangement Energy Markers, 4-Band Tonal Balance Target, and LUFS/Crest profile.
23. - [x] **INNOV-004 — Timeline Branching ("Git for Drops & Arrangements"):** Created `TimelineBranchStore.ts` + `🌿 Branch` switcher & `+ Branch` snapshot button in `MidiArrangeView2.tsx` toolbar for instant parallel drop/section switching.
24. - [x] **INNOV-006 — Harmony-Driven Modulation Matrix (Synfire × Bitwig Grid):** Added `🎼 Harmonic Tension`, `⚡ Arrangement Energy`, and `🌊 Audio Track Env Follower` modulation sources to `ModulationMatrixTypes.ts` / `ModulationMatrixTab`.
25. - [x] **INNOV-007 — Generative "Stem Co-Pilot" Prompt Macros:** Created `StemCopilotEngine.ts` + inline `✨ Co-Pilot` prompt bar in `MidiArrangeView2.tsx` parsing natural-language DNB structural commands (e.g. *"bars 17-32 halftime foghorn + amen stutters"*) into deterministic multi-track patterns via `MusicalAssetGeneratorEngine` (100% undoable with `Ctrl+Z`).

#### 🔵 P4 — Next-Gen Standards & Ecosystem *(Long-Term)*
26. - [x] **STD-003 — Hardware MIDI Controller Mapping & MIDI Learn:** Created `MidiLearnService.ts` (Web MIDI API + native JUCE `midiCC` listener + `localStorage` persistence) and wired `MIDI Learn Volume`, `MIDI Learn Pan`, and `Clear MIDI Learn` into `DnbMixer.tsx` channel strip context menus.
27. - [x] **STD-001 — MPE & MIDI 2.0 Support:** Added per-note `mpePitchBend`, `mpeTimbre` (CC74), and `mpePressure` fields to `MidiNote` (`MidiEngine.ts`) and zero-alloc `pitchWheelMoved`, `controllerMoved` (CC74/CC1/CC11), and `aftertouchChanged` handlers to `NeuroReeseVoice.h`.
28. - [x] **STD-002 — CLAP Plugin Hosting:** Added `scanClapDirectoryFiles()` & `getDiscoveredClapPlugins()` (`*.clap` discovery in standard Windows Common Files paths + `#if NEUROMOD_ENABLE_CLAP` format adapter hook) in `PluginHostManager.h`.
29. - [x] **OPT-006 — Out-of-Process Plugin Host Sandboxing & Crash Recovery:** Added crash-quarantine watchdog (`plugin_loading_sentinel.txt` + `plugin_crash_blacklist.txt`, `checkCrashSentinelOnStartup()`, `isPluginQuarantined()`, `clearQuarantine()`) guarding `PluginHostManager::loadPluginToSlot()`.
30. - [x] **MAGENTA-004 — Tier 2 Local Python/ONNX Sidecar (DDSP / MT3 / Magenta RealTime):** Created `LocalOnnxSidecarService.ts` (`checkHealth`, `transcribeAudioMt3`, `requestDdspTimbreTransfer` with graceful offline fallback) and mounted the live Sidecar status & ping bar in `MagentaAiPanel.tsx`.
31. - [x] **HYG-002 — Separate Planned Docs from Shipped Binaries:** Separated `[x] Planned` architecture docs from `[ ] Binary Built & Shipped` status on bottom `/plan` stubs (macOS AU, Avid AAX, Linux Standalone/VST, ONNX Runtime).

#### 🚀 P5 — Studio Pro Workflow & Plugin Host Overhaul *(2026-12-15)*
32. - [x] **STUDIO-PRO-001 — VST3 / LV2 / VST2 Scanning & Listing Fix (`getAvailablePlugins` Timeout):** Enabled `JUCE_PLUGINHOST_LV2=1` + `VST2_SDK_PATH` hook in NeuroMod v3, mutex-guarded `knownPluginList`, replaced blocking `scanPlugins` with out-of-process `NeuroModPluginScanner.exe` scanning + incremental cache save, and raised `getAvailablePlugins` IPC timeout to 25s.
33. - [x] **STUDIO-PRO-002 — Unified Per-Project Working Folder:** Created `ProjectWorkspaceManager.h` & Arranger `📁 Project` folder switcher so every project has one self-contained root directory (`Samples/`, `Audio/`, `MIDI/`, `Bounces/`, `Renders/`, `Templates/`, `Project.tracktionedit`).
34. - [x] **STUDIO-PRO-003 — Channel Strip Templates (Save / Load / Delete):** Created `ChannelStripTemplateService.ts` + native `.nmstrip.json` persistence in `<ProjectRoot>/Templates/` & global library, wired into `DnbMixer.tsx` channel context menu.
35. - [x] **STUDIO-PRO-004 — Pro Bounce Suite (Track, Selected Region, MIDI Clip, Master):** Added `bounceTarget` native RPC + `BounceModal.tsx` (`⚡ Bounce`) rendering 24-bit WAV into `<ProjectRoot>/Bounces/` & `Renders/` with optional auto-import onto a new Audio Track.
36. - [x] **STUDIO-PRO-005 — Real 256-Bin PCM Audio Waveforms & Full Audio Clip Editing in v3:** Added cached 256-bin `computeWaveformPeaks()` + `getAudioClips` / `browseAndImportAudioClip` / `removeAudioClip` in `NeuroModV3Main.cpp` and upgraded `CanvasWaveform.tsx` (Peak + RMS core + clipping alerts + fade curves).

---

### ✅ Completed Pro-DAW Parity Milestones (2026-12-14)
- [x] **MIDI-PRO-001 — Fold to Scale / Fold to Used Notes:** Ableton/Bitwig-style toggle (`🪗 Fold: Off / Scale / Used`) to hide dissonant rows or show only active pitches.
- [x] **MIDI-PRO-002 — Legato (`Ctrl+L`) & Quantize + Amen Groove Swing:** Extend selected notes cleanly to the next note's start without overlaps.
- [x] **MIDI-PRO-003 — Ratchet / Subdivide Chopper (`Ctrl+U`, `×3`, `⚡×4`):** Split selected notes into equal hits with velocity ramp.
- [x] **MIDI-PRO-004 — Note Strum / Flam (`Alt+S`):** Fan selected chord notes ascending by ~14 ms with velocity tilt.
- [x] **MIDI-PRO-005 — Reverse / Invert (`Alt+I`) / Double-Time (`2x`) / Half-Time (`0.5x`):** Time and pitch transforms on selection.
- [x] **MIDI-PRO-006 — Note Mute (`0`):** Non-destructive per-note mute (dimmed + dashed, skipped during playback).
- [x] **MIDI-PRO-007 — Per-Note Probability / Chance %:** `note.probability` (10–100%) slider, inline `%` badge, and live playback chance gating.
- [x] **MIDI-PRO-008 — Multi-Track Ghost Note Direct Editing & Step-Input MIDI:** Click ghost notes to switch & edit; `🎹 Step In` QWERTY piano (`A–K`, `.` rest) with step cursor.
- [x] **AUDIO-PRO-001 — Dedicated Audio Track Header Controls:** Mute, Solo, Record Arm, Monitor (`Off/Auto/In`), Input Source, Output Bus, Volume, Pan, Phase Invert (`Ø`), ST/MONO, color cycler & inline rename wired to lock-free C++ `AudioTrackEngine::setTrackParams`.
- [x] **AUDIO-PRO-003 — Non-Destructive Audio Clip Gain Handle & Normalize:** Draggable horizontal gain line across waveform with live dB badge + 1-click Normalize (`N`).
- [x] **AUDIO-PRO-004 — Audio Clip Operations:** Reverse (`REV` in zero-alloc C++), Duplicate (`⧉`), and Slip-Edit (`Alt+Drag`).
- [x] **AUDIO-PRO-005 — Auto-Crossfades & Fade Curves:** Automatic overlap crossfades (`Auto-XFade ON/OFF`) + selectable fade curves.
- [x] **AUDIO-PRO-006 — Transient Detection, Warp Markers & Slice-to-Sampler:** Peak-flux transient markers + sensitivity slider, double-click Warp Markers + `Q Warp`, and 1-click **🔪 Slice to MIDI (Ch12)**.
- [x] **AUDIO-PRO-008 — Audio Clip Inspector Panel:** Docked right inspector for Gain/Normalize, Warp/Rate/Pitch, Fades/Auto-XFade, Transients/Slice, Reverse, and Mute.
- [x] **ARRANGE-PRO-004 — Arrangement Markers / Sections:** Named timeline section flags (`Intro`, `Build`, `Drop 1`, `Breakdown`, `Drop 2`, `Outro`) + `+ Marker`, click-to-jump, double-click rename, right-click delete.
- [x] **MIXER-PRO-003 — VCA / Link Faders:** Per-strip `VCA` toggle + header `🔗 VCA (N) ×` moving linked faders proportionally (synced to C++).
- [x] **MIXER-PRO-004 — Inline Mini EQ Curve Thumbnail:** `ChannelEqThumbnail` live EQ curve on every strip with click-to-open `ChannelEqModal`.
- [x] **MIXER-PRO-006 — A/B Mix Compare:** `A | B` snapshot toggle + `A→B` / `B→A` copy in `DnbMixer` header.
- [x] **HYG-001 — Deduplicated Overlapping Roadmap Tickets:** Merged duplicate Freeze/Comping/Undo/UX tickets into the single prioritized P0–P4 queue above.

---

### ⚡ NeuroMod v3 (Tracktion Engine) Audit & Upgrade Roadmap
- [x] **V3-HARNESS-001 — Dedicated V3 Verification Harness & Skill:** Added `scripts/run-v3-harness.ps1`, `harness.bat v3` / `v3-build`, `.agents/skills/neuromod-v3-tracktion/SKILL.md`, and `NeuroModV3UI.spec.tsx` (12 tests).
- [x] **V3-DSP-001 — Synth Plugin RT-Safety & Parameter Wiring:** Replace per-block stack `juce::MidiBuffer` in `NeuroModSynthPlugins.h` with pre-allocated `scratchMidi`, wire `te::AutomatableParameter`s into `SubLock808Voice` / `NeuroReeseVoice`, and expand `DrumSamplerTracktionPlugin` with Closed Hat (42), Open Hat (46), and Clap (39).
- [x] **V3-BRIDGE-001 — Live Looper V3 RPCs, Load Session, Rename Track & Live Playhead:** Wire `looperGetState`, `looperSetSlotAction`, `looperSetSlotVolume`, `looperRetroGrab`, `looperBounceToTrack`, `loadTracktionEdit`, `renameTracktionTrack`, and live playhead updates during playback in `NeuroModV3Main.cpp`.
- [x] **V3-DSP-002 — LiveLooperEngine RT-Safety, Interpolation & Anti-Click:** Move `playPos`/`recPos` ownership exclusively to audio thread via atomic command flags, add linear interpolation for `0.5x`/`2.0x` playback, and add 64-sample anti-click ramps on state transitions.
- [x] **V3-UI-001 — TracktionEngineDeck Pro Interactions:** Add `📂 Open .tracktionedit`, inline double-click track rename, double-click slider reset (0 dB / center), and live playhead beat readout in `TracktionEngineDeck.tsx`.
- [x] **V3-DSP-003 — ChannelStripEq Anti-Zipper & Full Native Wiring:** Added 64-sample linear biquad coefficient smoothing in `ChannelStripEq.h` and wired per-track EQ + Phase Invert (`Ø`) into `PluginProcessor::processBlock()` & `WebPluginEditor.h`.
- [x] **V3-UI-002 — Universal Auto-GUI, Live Stereo Peak Meters, Timeline Scrub Bar, Drag-and-Drop Plugin Reorder & Decoupled Test Bench:** Implemented `getTracktionPluginParams`/`setTracktionPluginParam` Auto-GUI drawer, `te::LevelMeasurer` stereo peak meters, clickable timeline scrub bar, drag-and-drop plugin reorder, clip delete/reset, and interactive Mock-Live Test Bench mode in `TracktionEngineDeck.tsx` & `NeuroModV3Main.cpp`.
- [x] **V3-UX-001 — Persistent Split-Pane Bottom Dock:** Resizable bottom drawer (`Alt+1` Piano Roll, `Alt+3` Tracktion Deck, `Alt+4` Live Looper) so Arrange stays visible while editing or mixing.
- [x] **V3-UX-002 — Global Command Palette (`Ctrl+K`) & Shortcut HUD (`?`):** Fuzzy command palette for instant transport, view, VST, stem export, and audio settings access.
- [x] **V3-UX-003 — Collapsible 260px Left Track Context Inspector:** Unified selected-track Volume/Pan, Mute/Solo, Channel EQ, Aux Sends, and Plugin Chain inspector.
- [x] **V3-UX-004 — Neutral Dark Slate Hierarchy & Quick-Access Dock Pill:** Clean neutral dark slate surfaces reserving vivid accents for active states + bottom-right `Ctrl+K` / `Inspector` / `Dock` pill.
- [x] **V3-UX-005 — DAW Automation Gesture Hooks (`beginParameterGesture` / `endParameterGesture`):** Wired native APVTS `beginChangeGesture()`/`endChangeGesture()` RPCs in `WebPluginEditor.h` & `JuceBridge.ts` and connected `RotaryKnob.tsx` pointer down/up/double-click gestures.
- [x] **V3-UX-006 — Drag-Deferred C++ Timeline Sync:** Deferred `syncArrangeGridToNative` IPC calls during active pointer drags in `MidiArrangeView2.tsx`, flushing once on `pointerup`/`pointercancel` to eliminate redundant bridge thrashing.
- [x] **V3-UX-007 — Complete Ergonomics Pass (Resizable `Alt+2` Mixer Dock, Full Left Inspector, Unified Drag-and-Drop):** Added drag-to-resize handle and `Alt+2` Mixer tab to Bottom Dock, expanded `Ctrl+K` Command Palette actions, upgraded `LeftTrackInspector` with full `ChannelEqModal`, 4 Aux Sends, inline Plugin Chain & Clip Properties (Gain/Warp/Fade), standardized neutral slate surfaces, and unified `application/x-neuromod-sample` / `application/x-neuromod-plugin` drag-and-drop across `LibraryBrowser`, `WorkingSetTray`, `VstPluginBrowserModal`, `DnbMixer`, and `MidiArrangeView2`.
- [x] **V3-UX-008 — Build Dist Sync, Always-On Diagnostics, Audio Arrange Grid Parity, 8-Slot VST Host, Live Tracker Sync, Pro PCM Waveform, SVG RotaryKnob & In-DAW Module Help:** Prioritized live `Frontend/Web/dist/` in Debug `WebPluginEditor.h` + automatic `sync-dist.cjs`, locked Diagnostics Debug Mode ON (`● DIAG ON`), fixed `+ Audio Track` + MP3 auto-route + 1:1 MIDI-matched Audio Track grid, expanded VST3/LV2 host to 8 slots/track (`S1..S8`), added QWERTY piano entry + live Tracker↔MIDI clip sync, upgraded Sampler PCM waveform & SVG Arc `RotaryKnob`, added 10-module `? Help` guide (`ModuleHelpDrawer`) and `DawPipelineEndToEnd.spec.tsx`.

### 🚀 Pro-DAW Parity Roadmap (In Execution Order)
- [x] **PRO-DAW-001 — Audio Clip Editing:** Move clips horizontally, trim left/right edges (`sourceOffsetSamples` / `lengthSamples`), split clip at playhead, drag fade-in/fade-out handles, and adjust per-clip gain in `AudioTrackEngine` & `MidiArrangeView2`.
- [x] **PRO-DAW-002 — Project Save/Load & Undo/Redo:** Full serialization of MIDI tracks, Audio clips, VST3 XML state chunks, Mixer/Bus settings, and Automation curves into a single `.neuromod` project bundle.
- [x] **PRO-DAW-003 — Real-Time Time-Stretching & Pitch-Shifting:** Zero-alloc dual-grain Hann-windowed OLA time-stretcher & independent pitch-shifter in `AudioTrackEngine` with per-clip `W` (Warp), Rate (`0.5x–2.0x`), and Pitch (`-12..+12 st`) controls in `MidiArrangeView2`.
- [x] **PRO-DAW-004 — Track Freeze / Bounce-in-Place:** Consolidated into `ARRANGE-PRO-001` (#9 — completed).
- [x] **PRO-DAW-005 — Tempo & Time-Signature Automation Track:** Completed in #17 (`TempoAutomationLane.tsx`).
- [x] **PRO-DAW-006 — Real C++ Aux Return & Sidechain Bus Graph + Full Mixer Overhaul:** Implemented zero-alloc `AuxBusProcessor` (`AUX 1 Crush`, `AUX 2 Reverb`, `AUX 3 Tempo 1/8D Ping-Pong Delay`, `AUX 4 Kick/Snare Sidechain Duck`), smoothed per-track Volume/Pan/Mute-Solo/Monitor-MONO, 8-ch discrete peak telemetry, dB-scaled log-freq EQ spectrum + live sound wave overlay, MP3 import (`JUCE_USE_MP3AUDIOFORMAT` + `WindowsMediaAudioFormat`), redesigned VST3/LV2 Plugin Browser with Windows bundle selection, CTest `test_mixer_and_dsp`, and `--audible-wav` showcase renderer.
- [x] **PRO-DAW-007 — Audio Comping / Take Lanes:** Consolidated into `AUDIO-PRO-007` (#18 — completed).

### 🔁 Sampler / Looper Upgrade (HziLooper-Inspired)
- [x] **LOOPER-001 — 8-Slot Beat-Quantized Stereo Looper Engine:** Lock-free 8-slot stereo looper (`LiveLooperEngine.h`) with Record/Overdub/Play/Stop/Clear/Reverse/Half/Double speed + one-click Bounce-to-Audio-Track.
- [x] **LOOPER-002 — Retrospective Audio Capture ("Retro-Grab"):** Continuous 30s lock-free stereo ring buffer to grab the last 1 / 2 / 4 / 8 bars into any looper slot after jamming.
- [x] **LOOPER-003 — Chromatic Sampler Trigger Mode & Per-Slot FX:** Play any looper slot chromatically across MIDI keys with per-slot Tape-Stop, Filter, and Stutter.
- [x] **LOOPER-004 — 8 Morphable Scene Snapshots & RND Chaos:** Save/recall 8 live performance snapshots and randomize slot states/rates/reverses.

### 🧠 Google Magenta AI Integration
- [x] **MAGENTA-001 — Core `@magenta/music` Service & Converters:** Lazy-loaded `MagentaService.ts` with `NoteSequence ↔ MidiNote` converters (`ImprovRNN`, `MusicVAE`, `GrooVAE`, `OnsetsAndFrames`).
- [x] **MAGENTA-002 — AI Composer Magenta Controls:** Chord-conditioned Melody/Bass Continuation, MusicVAE Clip Morphing, and GrooVAE Drum Humanizer in `AiComposerAssistant.tsx`.
- [x] **MAGENTA-003 — Audio-to-MIDI (`Onsets & Frames` + Offline DSP Fallback) & AI Architecture Gaps (#1, #4, #5, #6):** Wired `AiMusicBrain` C++ synth/AUX presets, `MagentaService` offline DSP autocorrelation Audio-to-MIDI + model telemetry, lock-free RT C++ `AIModule` controls/counter RPCs + UI card, and `push_to_live_daw` MCP → `NeuroMod.exe` live hot-sync bridge.
- [x] **MAGENTA-004 — Tier 2 Local Python/ONNX Sidecar (DDSP / MT3 / Magenta RealTime):** Completed in #30 (`LocalOnnxSidecarService.ts` + `MagentaAiPanel.tsx`).

---

### 🎹 NeuroMod Harmony & Arranger Bidirectional Integration
- [x] **HARMONY-ARRANGE-001**: Single-click Arranger clip selection vs double-click navigation into MIDI Editor view.
- [x] **HARMONY-ARRANGE-002**: Centralized `HarmonicContainer[]` project state shared across Arranger and Harmonic Progression canvas.
- [x] **HARMONY-ARRANGE-003**: Master Arranger Harmonic Lane: double-click to insert chords, drag chord edge to resize length, inline chord modal.
- [x] **HARMONY-ARRANGE-004**: Multi-container temporal voice leading via `NeuroModHarmonyEngine.resolveNotesAcrossContainers()` across bar boundaries.
- [x] **HARMONY-ARRANGE-005**: Reverse harmony extraction: detect key and scale mode from Arranger clip notes into the Master Harmonic Lane.
- [x] **HARMONY-ARRANGE-006**: Clip Inspector Follow Harmony card with mode selection (`bass-root`, `chord-tones`, `scale-mode`, `prototype`).
- [x] **HARMONY-ARRANGE-007**: Pitch-class visual color coding for notes inside clips (Root = Green, Chord Tones = Cyan, In-scale = Purple).

### 🎼 Piano Roll & MIDI Editor Ergonomic Enhancements
- [x] **MIDI-EDITOR-001**: Click-and-drag multi-note move across pitch and time preserving chord voicings and intervals.
- [x] **MIDI-EDITOR-002**: Multi-note right-edge duration drag resizing with snap-quantize boundaries.
- [x] **MIDI-EDITOR-003**: Multi-note velocity ramp painting in bottom velocity lane (linear interpolation across time-sorted notes).
- [x] **MIDI-EDITOR-004**: Scale & Key snapping overlay with visual pitch highlighting on piano roll keys (Root = Emerald, In-Scale = Purple, Out-of-scale = Dimmed).
- [x] **MIDI-EDITOR-005**: Strict "Snap to Scale" lock toggle constraining new note insertion and transposition to active scale degrees.
- [x] **MIDI-EDITOR-006**: Full keyboard workflow: `ArrowLeft`/`Right` nudge, `ArrowUp`/`Down` semitone transpose, `Shift+Up`/`Down` octave transpose, `Ctrl+A` select all, `Delete` erase, `Ctrl+D` duplicate, `Q` quantize, `H` humanize ($\pm 10\%$).

### 🎛️ Track-Level Generation Popover & Customization Workflow
- [x] **TRACK-GEN-001**: Clicking channel `GEN` button opens dedicated `TrackGenerationModal` with contextual defaults (Drums vs Bass vs Harmony).
- [x] **TRACK-GEN-002**: Full parameter customization: pattern length (1-16 bars), Break DNA micro-timing (Amen, Think, TightenUp), complexity, energy density, velocity humanization jitter, and master harmony follower.
- [x] **TRACK-GEN-003**: Non-destructive destination modes: `New Arranger Clip at Playhead` (default), `Overwrite Entire Track`, or `Append to End of Track`.
- [x] **TRACK-GEN-004**: Real-time `Audition Preview` triggering native/web synth preview before committing.
- [x] **TRACK-GEN-005**: `Shift + Click` instant re-roll fast path bypasses dialog for high-speed workflow.

### 🧬 DNB Groove DNA, Modular Matrix & NeuroMod Harmony Cointegration
- [x] **COINT-001**: Micro-timing break swing and groove feel models (`Amen`, `Think`, `TightenUp`, `FunkyDrummer`, `Straight`) with non-destructive application and `Shift + Q` Piano Roll quantize.
- [x] **COINT-002**: Clip Inspector DNB Groove DNA card with real-time intensity slider and persistent clip-level metadata.
- [x] **COINT-003**: Dynamic Harmonic Tension coloring in Piano Roll based on active `HarmonicContainer` (Root = Green, Chord Tones = Cyan, Scale Tones = Purple, Dissonant/Avoid = Red).
- [x] **COINT-004**: Piano Roll active Master Harmonic Lane banner with inline Chord Editor popover.
- [x] **COINT-005**: In-key Diatonic Scale-Degree Transposition (`Alt + Up/Down`) traversing scale degrees.
- [x] **COINT-006**: Chord Voicing Stamper (`+3rd`, `+5th`, `+7th`, `+9th`) voice-leading stacked intervals constrained to active scale.
- [x] **COINT-007**: Modular Matrix Expression Lane in Piano Roll supporting CC74 (Cutoff), CC11 (Sub Duck), and Matrix Macros.

---

## 🔎 Audit Findings & Concrete Error List (2026-11-11)

### Automated checks (Frontend/Web)
- **Type check:** `npm run type-check` (`tsc --noEmit`) — **PASS** (no TypeScript errors).
- **Lint:** `npm run lint` (`eslint . --ext ts,tsx --report-unused-disable-directives --max-warnings 0`) — **FAIL (tooling/config error)**:
  - ESLint 8.57.1 could not find a configuration file in `Frontend/Web` or ancestors/home. No rule violations could be evaluated until an ESLint config is added (`.eslintrc.*` / `eslint.config.*`).

### C++ module/core issues (static audit, concrete)
- **Deadlock risk (nested lock):** `Source/Core/ModuleManager.cpp:281-296` — `releaseResources()` holds `modulesLock` for module iteration, then acquires `modulesLock` again to invalidate cached order; `juce::CriticalSection` is non-reentrant.
- **Lock scope/RT coupling:** `ModuleManager.cpp:262-278` — `prepareToPlay()` holds `modulesLock` while calling `module->prepareToPlay()` on each module (crosses into module code under manager lock).
- **RT-order recomputation:** `ModuleManager.cpp:167-195,301-330` — `processModules()` resolves dependency order per block when cache invalid; `resolveDependencyOrder()` performs allocations and cycle/topo checks. Cache is invalidated broadly (init/shutdown/prepare/config), so RT path can fall back to non-RT work.
- **Dependency check lock re-entry risk:** `ModuleManager.cpp:198-213` calls `pair.second->checkDependencies()` while holding `modulesLock`; `Source/Core/ModuleBase.cpp:27-37` calls `ModuleManager::getInstance().getModule()` (locks) — potential lock-order/deadlock and tight coupling.
- **Event bus incomplete/misaligned:** `Source/Core/ModuleBase.cpp:58-70` stores callbacks locally and publishes directly to `ModuleManager`; subscriptions are not registered with manager dispatch, `eventQueue` is not used as an RT-post queue, and dispatch/thread guarantees are undefined.
- **RT dynamic casts / per-block scans:** `ModuleManager.cpp:324-333` still `dynamic_cast`s in process loop (despite capability flags); `Source/PluginProcessor.cpp:618+` performs per-voice scans and `dynamic_cast` for sidechain/macro/LFO/event handling paths (scales with voice count/events).
- **Module lifetime in audio path:** `processModules` snapshots raw pointers after lock release; unregistration/shutdown from other threads can race module lifetime during processing.
- **Minor hygiene:** duplicate/fragile invalidation paths and inconsistent stats locking (`updateModuleStats` vs shared state).

### Frontend architecture/runtime issues (static audit)
- **No single AudioContext owner:** `Frontend/Web/src/core/MidiEngine.ts` (`Tone.getContext()` usage around lines ~260/320/348), `src/context/MidiContext.tsx`, and audio engines create/use contexts independently — gesture/start races and duplicate context risk (plan item 3 pending).
- **Monolithic engines:** `core/MidiEngine.ts (~38KB)`, `core/DnbEngine.ts (~57KB)`, `core/ModularGraphEngine.ts (~36KB)` mix sequencing/state/synthesis/bridge concerns; harder to test and optimize.
- **Static/global orchestration:** `core/DnbEngine.ts`, `core/AiOrchestratorEngine.ts` rely on static-heavy flows and implicit state.
- **Excessive console logging:** many `console.log` calls across app/audio/components (e.g. `src/main.tsx`, `src/App.tsx`, audio engines/components) — noisy and can add overhead.
- **Vite/dev config notes:** `vite.config.ts` hardcoded proxy targets, `build.sourcemap: true`, `emptyOutDir: false`.

### Corrective TODO (resolved 2026-11-23)
- [x] **WEB-TOOLING-001**: Added `Frontend/Web/.eslintrc.cjs` (TS/React hooks/refresh), resolved `@typescript-eslint/ban-types` in tests, and verified `npm run lint` passes with 0 errors and 0 warnings.
- [x] **CPP-RT-001**: Removed nested `modulesLock` acquisition in `ModuleManager::releaseResources()`/invalidation paths; enforced single-scope non-nested lock hierarchy.
- [x] **CPP-RT-002**: `ModuleManager` snapshots `std::shared_ptr<IModule>` under `modulesLock` and invokes `prepareToPlay`/`releaseResources`/`initialize`/`shutdown`/`configure`/`saveState` strictly outside locks.
- [x] **CPP-RT-003**: Made `processModules()` strictly RT-safe (`noexcept`, zero locks, zero heap allocations, wait-free triple-buffered immutable `RtExecutionPlan` built off the audio thread).
- [x] **CPP-RT-004**: Replaced audio-path `dynamic_cast` hot spots with pre-resolved `IMidiModule*`/`IAudioModule*` handles in `RtExecutionPlan` and `DrumSamplerVoice::startDrumNote()` typed dispatch.
- [x] **CPP-RT-005**: Added `std::shared_ptr<IModule>` ownership in `RtExecutionPlan` + atomic `activeAudioBlockCount` quiescence wait on `unregisterModule`/`releaseResources`/`shutdownAllModules`.
- [x] **CPP-EVT-001**: Implemented full event bus contract: embedded lock-free `LockFreeEventBus<RealtimeEvent, 1024>` (`postRealtimeEvent`/`drainRealtimeEvents`), re-entrancy-safe `publishEvent`, explicit non-RT `enqueueEvent`/`dispatchQueuedEvents`, and automatic unsubscribe on `ModuleBase::shutdown()`/`~ModuleBase()`.
- [x] **CPP-DEP-001**: Hardened dependency validation with deterministic 3-color DFS cycle detection, `hasCircularDependency()`, `getLastDependencyError()`, missing-dependency checks, empty-registry support, and reverse-topological shutdown.
- [x] **WEB-AUD-001**: Introduced single authoritative `AudioContextManager` (`Frontend/Web/src/audio/AudioContextManager.ts`) and migrated `MidiEngine`, `AudioEffectsEngine`, `DnbSamplerEngine`, `DnbSoundSynthesizer`, `MidiContext`, `MidiArrangeView2`, and `MidiPlayer`.
- [x] **WEB-ARCH-001**: Extracted focused typed services (`TransportService`, `TrackBusRoutingService`, `BridgeParamSyncService`) under `Frontend/Web/src/core/services/` with unit tests.
- [x] **WEB-HYG-001**: Added gated `DebugLogger` (`Frontend/Web/src/services/DebugLogger.ts`) and migrated core/bridge/audio engine logs to suppress production/test console noise.
- [x] **TEST-001**: Added CTest-integrated C++ suite (`Tests/Verification/test_module_manager_and_headless.cpp`, 50/50 assertions) and Frontend Vitest suite (`AudioContextAndServices.spec.ts`, 9 tests), plus fixed NaN/Inf DSP guards so all Phase 4 C++ verification suites pass 100%.

---

## 🎯 High-Priority Roadmap (Phase 1: Stabilization & Hardening)

### 🔊 1. Real-Time Audio DSP & Thread Safety (C++ / JUCE)
- [x] **Remove Heap Allocations from Audio Thread**:
  - Refactored `DSGNRGAudioProcessor::processBlock()` to eliminate dynamic memory allocations (`std::vector`, heap buffers) inside the realtime audio callback.
- [x] **Lock-Free FIFO Queue**:
  - Implemented `DSGNRG::DSP::LockFreeMidiQueue` using `juce::AbstractFifo` for zero-allocation, lock-free SPSC MIDI consumption in `processBlock()`.
  - Moved direct blocking network/MIDI transmission (`reaperInterface.sendMidi()`) out of `processBlock()` into module event streaming.
- [x] **Parameter Automation & Thread-Safe State**:
  - Integrated `juce::AudioProcessorValueTreeState` (APVTS) for sample-accurate DAW parameter automation (`tempo`, `complexity`, `genre`, `rootKey`, `swing`, `syncReaper`) and XML preset persistence (`getStateInformation` / `setStateInformation`).

---

### 🧹 2. Frontend & Codebase Hygiene (React & Web)
- [x] **Purge Duplicate / Stale App Files**:
  - Removed orphaned entrypoints in `Frontend/Web/src/` (`App_clean.tsx`, `App_broken.tsx`, `App_complete.tsx`, `App_backup.tsx`, `App_backup_old.tsx`), standardizing on a clean `App.tsx`.
- [x] **Unified UI Architecture**:
  - Implemented `WebPluginEditor.h` with `juce::WebBrowserComponent` (JUCE 8 WebView2/WebKit integration) to embed the React frontend directly into the VST3 plugin window.
  - Established bidirectional JSON-RPC native bindings (`getPluginParameters`, `setPluginParameter`, `triggerComposition`, `connectReaper`) connecting the React UI to the C++ audio processor.
  - Enabled `JUCE_WEB_BROWSER=1` in `CMakeLists.txt` build configuration.
- [x] **8-Track DNB Production Mixer with Send/AUX & Routing Matrix**:
  - Expand mixer and arrange view from 3 tracks to a dedicated **8-Track DNB Console**:
    1. **Kick / Main Beats** (Ch 10)
    2. **Snare / Ghost Snares** (Ch 11)
    3. **Hi-Hats / Breaks & Shuffles** (Ch 12)
    4. **Sub Bass (808 / Pure Sine)** (Ch 1)
    5. **Mid Bass (Reese / Tech Lead Bass)** (Ch 2)
    6. **Harmonic Pad / Chords** (Ch 3)
    7. **Lead Synth / Arp** (Ch 4)
    8. **FX & Transitions (Risers / Impacts / Downlifters)** (Ch 5)
  - **Send / AUX Return Architecture**:
    - Dedicated AUX Return busses with dedicated FX chains:
      - **AUX 1 - Parallel Drum Crush / Tape Saturation** (for Punch & Grit)
      - **AUX 2 - Lush Reverb / Shimmer Space** (for Pads & Leads)
      - **AUX 3 - Syncopated Ping-Pong / Filter Delay** (1/8D & 1/16T DNB repeats)
      - **AUX 4 - Sidechain Ducking / Dynamic Scrape** (triggered by Kick & Snare)
    - Per-track Pre/Post-fader send knobs and AUX return faders with solo/mute.
  - **Audio Routing Matrix & Sub-group Bussing**:
    - Flexible N×M cross-point routing matrix routing any channel to:
      - **Drum Bus** (Channels 1, 2, 3 summed with bus compressor/clipper)
      - **Bass Bus** (Channels 4, 5 summed with mono-maker below 120Hz & stereo widener)
      - **Music/Synth Bus** (Channels 6, 7 summed)
      - **Direct Out / Master Bus**
    - Multi-out VST3 audio bus routing configuration in JUCE (`AudioProcessor::BusesProperties` supporting up to 16 individual stereo outputs to DAW host tracks).
  - Implement per-track channel strips: Volume fader, Pan, Solo/Mute, VST/Soundfont selector, Insert FX slots, Peak/RMS metering, and phase invert switch.
  - Update `MidiArrangeView2`, `MidiPlayer`, and `MidiEngine` initialization across frontend and C++ engine to support the 8-track + 4-AUX layout seamlessly.
- [x] **Collapsible Side Panels & Responsive Workspace Scaling**:
  - Added side panel visibility toggles (`◀ Side Controls` and `Archive / Logs ▶`) with dynamic main window expansion (`col-span-6` -> `col-span-9` -> `col-span-12`).
  - Added collapsible minimize/expand button for `FuturisticDnbPanel` (`▲ Minimize Module / ▼ Expand Module`) to maximize vertical arrange/mixer workspace.
  - Fixed CSS scrollbars and viewport flexbox constraints (`overflow-y-auto`, `overflow-x-auto`, `min-h-0`) restoring scrollability across Mixer, Arrange Grid, Reaper Sync, and Synth Lab.
  - Pinned arrange matrix toolbar & time ruler (`sticky top-0 z-50 flex-shrink-0`) with isolated inner table scrolling, keeping Draw/Select/Move/Erase tools permanently visible while scrolling through tracks.
  - Added dedicated **"⚡ Generate All Stems"** master button directly in Arrange header and **"Gen"** quick trigger button on each arrange track header.
  - Fixed Arrange Matrix note lane rendering and deep reactive state updating across all 8 tracks.
  - Cleaned stale pre-compiled `.js` files from `src/` that were causing Vite HMR module shadowing, and restored the `duration` parameter in `MidiArrangeView2`.
- [x] **Global Transport Bar & Real-Time DAW Playhead Sync**:
  - Embedded header Transport Controls with Play/Pause, Stop, Rewind to Bar 1.1, and live `BAR.BEAT` readout.
  - Sub-beat precision playhead advancing across `MidiArrangeView2` via `Tone.Transport.scheduleRepeat('16n')`.
  - Global DAW hotkeys (<kbd>Space</kbd> for Play/Pause, <kbd>Enter</kbd> for Rewind) with input field exclusion.
  - Synchronized real-time playback routing notes through both Tone.js synthesis and the `DnbSamplerEngine`.
  - **Dynamic Multi-Instrument Selector**: Added interactive instrument dropdowns across all 8 tracks in both the Arrange Matrix and Mixer Console, enabling real-time hot-swapping between *Neuro Reese*, *SubLock 808*, *Liquid Verve Moog*, *Tech Lead*, *DNB MPC Drum Kit*, *Amen Break Slicer*, and *FX Riser*.


---

### 🧠 3. AI & ML Integration Architecture
- [x] **Decouple Python Runtime from VST3**:
  - Eliminate direct in-process `<Python.h>` linking in `PythonBridge.cpp` (prevents multi-instance crashes and GIL lockups inside host DAWs).
  - Migrate to **ONNX Runtime (C++)** or **LibTorch** for self-contained, statically linked ML inference.
  - *(Alternative for Local Dev)*: Stand up an out-of-process lightweight Python daemon communicating via local WebSockets or named pipes.
- [x] **Trained DNB Model Artifacts**:
  - Implement TensorFlow.js / ONNX model pipelines for 16-bar drum roll and syncopated bass generation.

---

## 🚀 Mid-Priority Features (Phase 2: DNB Engine & DAW Sync)

### 🥁 4. Authentic Drum & Bass Groove Engine & Futuristic Modules
- [x] **⚡ "ReeseMorph" – Continuous Pitch-Bend & Formant Matrix (Mid-Bass Track)**:
  - Vector trajectory pitch glides with sub-millisecond exponential tension curves.
  - Synchronous macro CC emission for Cutoff, Formant Vowel (A-E-I-O-U), Distortion Drive, and Chorus rate on trigger.
  - Tech-Step stutter engine with 1/32T & 1/64 slicing, exponential velocity decay, and stereo pan widening.
- [x] **🥁 "BreakMutator" – Neural & Transient Slicing Groove Shuffler (Breaks Track)**:
  - Procedural ghost note generator with adjustable "Funk Entropy" dial for 16th-note offbeat snares.
  - Micro-timing humanizer extracting transient swing DNA from iconic breaks (Amen, Think, Tighten Up, Funky Drummer).
  - Auto-fill & polyrhythmic burst engine injecting triplet rolls and flams every 8, 16, or 32 bars landing on beat 1.
- [x] **🌊 "SubLock" – Harmonic Phase & Sidechain Coordinator (Sub Bass + Kick Tracks)**:
  - Cross-track awareness between Channel 10 (Kick) and Channel 1 (Sub Bass).
  - Sample-accurate velocity ducking / high-speed CC11 expression dips with customizable curves (logarithmic, linear, exponential).
  - Root-key monophonic enforcement locking the sub to the kick's fundamental harmonic series (40–55 Hz sweet spot).
- [x] **🌌 "LiquidWeaver" – Voicing & Tension Generator (Harmonic Pad & Lead Tracks)**:
  - DNB modal presets for Dorian, Phrygian Dominant, Aeolian, and Melodic Minor.
  - Smooth voice-leading algorithm keeping common tones pinned while voice-stepping inner intervals.
  - Arp-Cascader deconstructing chords into cascading, syncopated 16th-note arpeggiations with delay-tail prediction.
- [x] **📐 "TensionGrid" – Macro Arrangement & Energy Curve Generator**:
  - Full-song structure state machine (Intro → Build-up → Drop 1 → Roller Section → Breakdown → Drop 2 / Switch-up → Outro).
  - Macro Energy Slider (0%–100%) dynamically altering kick presence, snare roll frequency, hi-hat subdivisions, and pitch risers.
  - Instant "Switch-Up" generator transitioning the groove to Halftime or syncopated Tech-step at bar 33 or 65.
- [x] **🎛️ "StemDrag" – Zero-Friction Multi-Track DAW Bridge**:
  - Multi-track MIDI & audio stem drag-and-drop directly from web/VST canvas onto Reaper/Ableton timeline.
  - Real-time ReaScript synchronization drawing clips and updating markers in Reaper automatically.
- [x] **Sub-genre Pattern Generators**:
  - **Neurofunk**: Complex syncopated Reese tech-steps, pitch-bend slide curves, and modulation triggers.
  - **Halftime / Drill**: 87 BPM halftime grid with staggered 808s and skippy hi-hats.
  - **Liquid**: Rich modal 7th/9th chord progressions (Dorian, Aeolian, Melodic Minor).
- [x] **Unified Multi-Track Generation Engine**:
  - Wire main "⚡ Generate DNB Stems" button to synchronously populate all 8 console channels (Kick, Snare, Breaks, Sub, Reese, Pad, Lead, FX) locked to selected Genre, Key, and BPM.
  - Add per-track "🎲 Quick Generate" trigger on each mixer channel strip and arrange view header.

---

### 🎛️ 5. Reaper DAW Integration & Export
- [x] **Bidirectional ReaScript WebSocket Bridge**:
  - Replace blind OSC action firing (`/action/40001`, `/action/40020`) with a robust WebSocket handshake to Reaper.
  - Fetch real-time transport, playhead position, loop markers, and selected track data from Reaper.
- [x] **Multi-Format MIDI File Export**:
  - Native `.mid` format export directly from the UI (drag-and-drop into DAW timeline).
  - Batch stem export (Drums, Bass, Leads separated onto individual MIDI tracks).
- [x] **Global DAW Transport Controls & Real-Time Playhead**:
  - Top header transport bar with Play, Pause, Stop, and Rewind buttons.
  - Real-time `BAR.BEAT` measure position counter synced to Tone.js clock.
  - Global keyboard hotkeys: `Space` (Play/Pause toggle) and `Enter`/`Return` (Rewind to Bar 1.1).
  - High-precision `Tone.Transport.scheduleRepeat` ('16n') clock feeding live playhead position to `MidiArrangeView2`.
  - Audio playback routing triggering synthesized voices and the multi-mode DNB sampler simultaneously.

---

---

## ⚡ Phase 2.5: Native C++ JUCE DSP Instruments & Hardware-Accelerated Synthesis
- [x] **Link `juce::juce_dsp` in CMake Build**:
  - Integrated `juce::juce_dsp` into `CMakeLists.txt` for real-time SIMD-accelerated filtering, oversampling, and waveshaping.
- [x] **"NeuroReeseVoice" C++ DSP Synthesizer**:
  - Created `DSGNRG::Synth::NeuroReeseVoice` in `Source/Modules/Synth/NeuroReeseVoice.h`.
  - Multi-Saw unison generator with detune spread (`juce::dsp::Oscillator`).
  - Dual vowel formant State Variable Filters (`juce::dsp::StateVariableTPTFilter`) for vocal "talking" Reese movement.
  - Non-linear WaveShaper saturation (`std::tanh(drive * x)`) with sub-oscillator blending.
  - Integrated with `synthReese` in `PluginProcessor.cpp` for zero-allocation rendering in `processBlock()`.
- [x] **"SubLock 808" C++ Sub Bass Voice**:
  - Phase-locked pure sine oscillator with transient pitch drop and automatic 1-sample sidechain ducking.
  - Implemented in `Source/Modules/Synth/SubLock808Voice.h` and wired into `PluginProcessor.cpp`.
- [x] **"LiquidVerve" Polyphonic Pad / Lead Voice**:
  - 8-voice polyphonic synth with `juce::dsp::LadderFilter` (Moog 24dB model) and filter envelope modulation.
  - Implemented in `Source/Modules/Synth/LiquidVerveVoice.h` and wired into `PluginProcessor.cpp`.
- [x] **"BreakSlicer Pro" C++ AudioFormat Sampler**:
  - Implemented `BreakSlicerProLoader` (`Source/Modules/Synth/BreakSlicerPro.h`) using `juce::AudioFormatManager` for chunked streaming decode of WAV/AIFF/FLAC/OGG/MP3 into wait-free triple-buffered `SpectralBreakSlicer` with cross-sample-rate pitch preservation, BPM estimation, native `WebPluginEditor` IPC (`getBreakSlicerInfo`, `loadBreakSampleFile`, `browseAndLoadBreakSample`), and headless C99/CLI integration.

---

## 🖥️ Phase 2.6: Desktop App Transition (Option C: Embedded JUCE VST3 & Standalone UI)
*Goal: Bridge the React web frontend directly into the native JUCE VST3 & Standalone Windows application with zero audio thread garbage collection, ultra-low ASIO latency, and seamless host DAW parameter automation.*

- [x] **1. Enable `WebPluginEditor` as Default UI in `PluginProcessor.cpp`**:
  - Replaced the legacy test slider UI in `DSGNRGAudioProcessor::createEditor()` with `DSGNRG::UI::WebPluginEditor`.
  - Configured `juce::WebBrowserComponent` with native integration enabled, loading the live Vite dev server in debug mode or embedded `dist/index.html` static bundle in release builds.
- [x] **2. Bidirectional Native C++ <-> React JavaScript Bridge**:
  - Implemented JSON-RPC native hooks via `WebBrowserComponent::Options::withNativeFunction()` in `WebPluginEditor.h`:
    - `getPluginParameters()`: Exposing APVTS values (tempo, swing, complexity).
    - `setPluginParameter(name, value)`: Mutating APVTS parameters with `setValueNotifyingHost()` for DAW host automation.
    - `triggerNativeNote(channel, midiNote, velocity)`: Direct real-time note triggering into native C++ DSP voices (`getNeuroReeseSynth()`, `getSubLockSynth()`, `getLiquidVerveSynth()`).
    - Wired note scheduling in `MidiEngine.ts` to dispatch `window.__juce?.triggerNativeNote()` with zero audio thread heap allocations.
- [x] **3. Standalone Desktop `.exe` Target**:
  - Configured `FORMATS VST3 AU Standalone` in `CMakeLists.txt` `juce_add_plugin()`.
  - Standalone executable automatically gains native ASIO/WASAPI audio device selection and resizable desktop window.
  - Deployed `WebView2Loader.dll` alongside executable for native WebView2 engine hosting.
  - **Verified Build Artifact**: [`NeuroMod.exe`](file:///g:/ANITGRAVITY_PROJECTS/DAW_DSGNRG_NEUROMOD_DNB_MIDI_VST3/build/DSGNRGMidiComposer_artefacts/Debug/Standalone/NeuroMod.exe) (Standalone Desktop DAW) & [`dsgnrg-cli.exe`](file:///g:/ANITGRAVITY_PROJECTS/DAW_DSGNRG_NEUROMOD_DNB_MIDI_VST3/build/Debug/dsgnrg-cli.exe) (Headless CLI & JSON-RPC Daemon).
  - **Runtime Status**: Compiled and verified with all modules (`composer`, `ai`, `reaper`, `ui`), RT-safe `ModuleManager`, `BreakSlicer Pro`, DSP voices, and native `WebPluginEditor`.
- [x] **4. Production Dist Bundling Script & VST3 Bundle**:
  - Connected `BUILD_FRONTEND` target in `CMakeLists.txt` executing `npm run build` inside `Frontend/Web` to generate static `dist/` web assets for release distribution.
  - **Verified VST3 Plugin Bundle**: [`NeuroMod.vst3`](file:///g:/ANITGRAVITY_PROJECTS/DAW_DSGNRG_NEUROMOD_DNB_MIDI_VST3/build/DSGNRGMidiComposer_artefacts/Debug/VST3/NeuroMod.vst3) ready for immediate loading into Reaper, Ableton, and FL Studio.

---

## 🎹 Phase 2.7: C++ Arranger Sequence Storage & Host Playhead Synchronization
*Goal: Harden the approved hybrid architecture (JUCE C++ DSP/clock + React Arrange Canvas) so 174 BPM note playback is driven with sample-accurate determinism directly on the audio thread.*

- [x] **1. Native Sequence Storage (`juce::MidiMessageSequence`)**:
  - Maintained an active arrangement timeline structure in `DSGNRGAudioProcessor` for all 8 tracks.
  - In `processBlock()`, poll host transport / standalone playhead to dispatch note events to internal synth voices and host output with zero jitter and sample-accurate synchronization.
- [x] **2. Bidirectional Arrange Bridge (`syncArrangeGridToNative`)**:
  - Registered `syncArrangeGridToNative(tracksJson)` in `WebPluginEditor.h` via JSON-RPC.
  - Wired `MidiArrangeView2.tsx` to automatically push note clip additions, deletions, moves, and algorithmic generative fills to C++.
- [x] **3. Transport & Playhead Sync (`getDawTransportState`)**:
  - Implemented `getDawTransportState()` JSON-RPC query in `WebPluginEditor.h` exposing host DAW transport status (`isPlaying`, `currentBar`, `currentBeat`, `bpm`, `samplePosition`) to keep the web arrange time ruler playhead locked to host DAW playback.

---

## 📦 Low-Priority & Future Exploration (Phase 3)
- [x] **Built-in Sound Synthesis (Serum-like WT + 4-Op FM)**:
  - Morphing wavetable and 4-operator FM synthesis preview within the web interface with real-time oscilloscope telemetry.
- [x] **Dedicated DNB Multi-Mode Sampler Engine & Kit Architecture**:
  - Central zero-copy sample buffer cache pool for memory efficiency across all tracks.
  - 3 specialized operational modes:
    - **OneShot (Drum Pad)**: Transient pitch envelope (+/- 24 semitones), sample start offset, decay trim, choke groups (Kick Ch 10, Snare Ch 11, FX Ch 5).
    - **Break Slicer (Chop Mode)**: Transient/grid slicing for breaks (Ch 12) mapping slices to consecutive MIDI keys with reverse & pitch per slice.
    - **Chromatic Keytrack**: Repitched multi-sampled instruments with root note reference and loop points (Sub Bass Ch 1, Reese Ch 2, Pads Ch 3, Leads Ch 4).
  - Factory DNB Kit presets (Neurofunk Heavyweight, Liquid Soul, 1996 Jungle Amen).
  - Procedural synthetic fallback sample generator generating punchy kicks, snappy snares, clean 808 subs, and break shuffles directly in WebAudio.
- [x] **Phase 3.1: Pro Arranger Canvas & Multi-Clip Integration**:
  - Implemented collapsible bottom **Piano Roll Inspector Drawer** in `MidiArrangeView2.tsx` with octave shift ($C_0 - B_7$).
  - Implemented **Translucent Ghost Notes** displaying non-active track notes to avoid harmonic/kick-bass collisions.
  - Implemented **Interactive Velocity Stalks Lane** with drag-to-adjust handles and height stems.
  - Dynamic Track Row focus selection and multi-clip visual representation.
- [x] **Phase 3.2: Break Slicer Waveform & Transient Markers**:
  - Real-time PCM waveform rendering in `SamplerStudio.tsx` directly from audio buffers.
  - Interactive transient slice boundary markers with per-slice chromatic audition buttons (`S1` - `S16`).
- [x] **Phase 3.3: Centralized Library Vault Browser (Kits, Synth Patches & MIDI Grooves)**:
  - Unified 3-tier repository in `LibraryVault.ts` spanning Drum Sample Kits, Serum-style Synth Presets, and Curated MIDI Grooves.
  - Built `LibraryBrowser.tsx` with instant fuzzy search, sub-genre badges (`#Neurofunk`, `#Liquid`, `#Jungle`), favorite stars, audio auditioning, and one-click injection into Arranger, Sampler, and Synth Lab.
  - Added "📦 Vault Library" button to top-level view switcher.
- [x] **Phase 3.4: Full-Song Production Genre Template Suite**:
  - Implemented `GenreTemplateEngine.ts` generating complete 256-bar arrangements across all 8 tracks (Intro, Build, Drop 1, Roller, Breakdown, Drop 2, Outro).
  - Built `GenreTemplateModal.tsx` with interactive genre cards, section timeline visualization, drum kit loading, and mix/mastering bus presets.
  - Added `🎼 Song Templates` trigger button in top navigation bar and reactive C++ sequence sync.
- [x] **Phase 3.5: Fast Tracker-Style Pattern Sequencing Matrix**:
  - Built `TrackerEngine.ts` handling 64-line patterns with Note, Instrument, Hex Velocity, and Effect columns.
  - Built `TrackerMatrixView.tsx` with high-speed keyboard cursor navigation, live follow playhead scrolling, and bidirectional Arrange/C++ sequence synchronization.
  - Added `🎛️ Hex Tracker` to top-level view switcher bar.
- [x] **Phase 3.6: AI Interactive Composition Assistant & Chord Progression Generator**:
  - Built `AiMusicBrain.ts` featuring natural language prompt parsing and multi-modal harmonic chord progression wheel (Dorian 9ths, Phrygian Dominant Menace, Natural Minor).
  - Built `AiComposerAssistant.tsx` with quick prompt suggestion chips, interactive chord voice auditioning, and multi-track orchestration (Kick, Reese, Pads) with one-click injection into timeline and C++ JUCE sequences.
  - Added `🧠 AI Assistant` button to top-level view switcher bar.
- [x] **Phase 3.7: VST3 Multi-Out Bus Routing & Professional Interface Architecture**:
  - Configured 8 discrete hardware/DAW stereo output busses in `PluginProcessor.cpp` (`Master Out`, `Kick Out`, `Snare Out`, `Breaks Out`, `Sub Bass Out`, `Reese Bass Out`, `Pads Out`, `Leads FX Out`).
  - Added dedicated DAW / Bus routing selectors across each channel strip in `DnbMixer.tsx` with internal bus grouping and discrete multi-out channels.
  - Hardened professional dark cyberpunk aesthetic across all 5 modules (Mixer, Arranger, Synth Lab, Sampler, Hex Tracker, AI Assistant, Library Vault).
- [x] **Phase 4.0: Synfire-Style Symbolic Harmonic Vector Engine**:
  - Built `SymbolicHarmonicEngine.ts` with relative vector note abstraction (scale degrees 1-7 and octaves), dynamic harmonic containers, and a nearest-neighbor voice leading solver (< 3 semitones average movement).
  - Built `HarmonicProgressionCanvas.tsx` featuring visual harmonic container block sequencing, parameter inspector (root key transposition, chord quality, scale mode), chord voicing preview, and mono-safe sub bass fundamental extraction.
  - Added `🎼 Synfire Harmony` to top-level view switcher bar and bidirectional sync to C++ JUCE sequences.
- [x] **Phase 4.1: Synfire Rhythmic & Melodic Decoupling Engine (`PhraseFactory`)**:
  - Implemented `PhraseFactory.ts` with decoupled `RhythmProfile` (pure gate/velocity timing) and `PitchContour` (abstract scale/chord trajectory vectors).
  - Built the `zipPhrase()` cross-pollination engine fusing any groove with any melodic contour into the active harmonic container.
  - Added real-time micro-timing humanization ($\pm 5\text{ms}$ jitter), velocity randomness ($\pm 8\%$), and automatic pitch octave range folding.
  - Embedded the PhraseFactory studio directly into `HarmonicProgressionCanvas.tsx` with instant 1-click injection into DAW channels.
- [x] **Phase 4.2: Master AI Music Orchestrator (Autonomous Full-Song Production)**:
  - Built `AiOrchestratorEngine.ts` coordinating all internal DAW modules: Macro Arrangement (`GenreTemplateEngine`), Harmony & Voice-Leading (`SymbolicHarmonicEngine`), Rhythmic Vectors (`PhraseFactory`), Sound Library Vault (`LibraryVault`), and Mix Routing (`AudioEffectsEngine`).
  - Built `AiOrchestratorModal.tsx` providing genre profile cards (Neurofunk, Liquid, Jungle, Jump-Up), duration selection (32, 64, 128, 256 bars), energy drive selectors, and one-click autonomous composition generation.
  - Added `🤖 AI Orchestrator` master button to the top navigation bar with full bidirectional sync to C++ JUCE sequences.
- [x] **Phase 4.3: Markov Tension-Based Chord Suggestion Engine**:
  - Implemented `suggestNextChords()` in `SymbolicHarmonicEngine.ts` returning mathematically stable chord choices classified into Low (Resolution), Medium (Roller), and High (Tension) levels.
  - Embedded the interactive next-chord suggestion strip directly into `HarmonicProgressionCanvas.tsx` for real-time progression composition.
- [x] **Phase 4.4: 15-Genre Production & Song Template Suite**:
  - Expanded `GenreTemplateEngine.ts` and `AiOrchestratorModal.tsx` to 15 specialized electronic and street genres:
    - **DNB & Jungle**: Neurofunk Heavyweight (174 BPM), Liquid Soul (174 BPM), 1996 Jungle Amen (168 BPM), Jump-Up Laser (175 BPM), Breakcore Glitch Assault (210 BPM).
    - **House & Techno**: Classic 909 Chicago House (126 BPM), Deep House & Melodic Warmth (123 BPM), Tech House Club Groover (128 BPM), Berlin Minimal Techno (130 BPM).
    - **Trance & Techno-Trance**: Uplifting Trance 138 (138 BPM), Hard Techno-Trance Acid Peak (145 BPM).
    - **Street & Urban**: Trap 808 Banger & Glides (140/70 BPM), 90s Boom Bap Street Hip-Hop (92 BPM).
    - **Jazz & Bass**: Future Bass Super Chords (150 BPM), Nu-Jazz & Broken Beat Fusion (120 BPM).
- [x] **Phase 4.5: Spectral BPM & Chord Detector Plugin Engine**:
  - Implemented standalone & VST3 plugin suite in [`BPMChordDetector/`](file:///g:/ANITGRAVITY_PROJECTS/DSGNRG_DNB_MIDI_VST3/BPMChordDetector/) for real-time tempo and chord detection.
  - Energy-based onset tracking with low-latency FFT analysis and confidence scoring.
  - Separate DSP static library and JUCE audio processor targets (`BPMChordDetectorDSP`, `BPMChordDetector_VST3`, `BPMChordDetector_Standalone`).
- [x] **Phase 4.6: Universal Command History (Undo / Redo)**:
  - Built `CommandHistory.ts` supporting undo/redo across note placements, AI orchestrations, and template shifts with global hotkeys (<kbd>Ctrl+Z</kbd> / <kbd>Ctrl+Y</kbd> / <kbd>Ctrl+Shift+Z</kbd>).
  - Integrated directly into the top transport and arrange view toolbar.
- [x] **Phase 4.7: Multi-Track WAV Stem Audio Renderer / Exporter**:
  - Offline / fast-bounce stem rendering generating discrete 24-bit WAV files for each of the 8 console tracks and AUX returns.
  - Modernized `OfflineRenderer.cpp` with `juce::AudioFormatWriterOptions` (zero C4996 warnings).
  - Built interactive `StemExportModal.tsx` with live progress percentage, stem checkboxes, sample rate / bit depth selection, and containing folder launcher.
  - Bound native IPC functions in `WebPluginEditor.h` (`renderStems`, `cancelRender`, `openExportsFolder`).
- [x] **Phase 4.8: AI Autonomous Mixing & True-Peak Mastering**:
  - Automated LUFS loudness matching (-14 LUFS streaming vs -6.8 LUFS club DNB master).
  - Frequency unmasking dynamic sidechain EQ between kick and sub-bass.
  - Built `AutoMixMasterEngine.ts` with target profiles (Club DNB, Spotify/Apple Music, Beatport).
  - Built `AutoMixMasterModal.tsx` and integrated `AI Master` action in `DnbMixer.tsx`.
- [x] **Phase 4.9: Bitwig Studio-Style Arranger Clips & Precise Editing**:
  - **Musical Atoms (Arranger Clips)**: Replaced monolithic note arrays with containerized clips featuring colored Clip Headers (drag-to-move, selection, inspect).
  - **Non-Destructive Boundary Editing & Looping**: Right boundary crop/extend bracket handles and unrolled looping iterations with loop boundary dividers.
  - **Object Selection vs. Time Selection Paradigm**: `Ctrl+T` toggle between selecting whole clip containers and selecting arbitrary horizontal time slices across track lanes.
  - **Keyboard Navigation & Mouseless Nudging**:
    - Arrow keys: Navigate previous/next clip along track (`Left`/`Right`), with `Shift` to extend selection.
    - `Alt + Left/Right`: Nudge clips by beat grid quantization.
    - `Shift + Alt + Left/Right`: Micro-nudge clips by fine amount ($1/16$ of beat grid).
  - **Sample-Accurate Structural Operations**:
    - `Ctrl+E`: Split clip at playhead or slice time selection boundary into contiguous parts.
    - `Shift+8` / `[`: Set Object Start (crop left to playhead).
    - `Shift+9` / `]`: Set Object End (crop right to playhead).
    - `Ctrl+J`: Consolidate multiple clips, baking loop repetitions, transposition, and velocity scaling into unified timeline notes.
  - **Clip Inspector Panel**: Built `ClipInspectorPanel.tsx` with quick action buttons, start/length editing, loop parameters, semitone transposition ($\pm 24\text{st}$), velocity scaling (10% to 200%), and mute toggle.
  - **Integrated Side Browser Panel**: Built `ArrangerBrowserPanel.tsx` connecting to `LibraryVault.ts` with search, audition preview, and direct drag-and-drop onto arrangement track lanes.
  - **Native C++ Audio Timeline Sync**: Implemented `compileClipsToTimelineNotes(...)` flattening looping and transposed clips directly into `syncArrangeGridToNative` for sample-accurate playback.
  
- [x] **Phase 4.10: Headless Engine Architecture & CLI / Daemon Mode (Autonomous / Server / DAW Sidecar)**:
  - **Decoupled Engine Core**: `dsgnrg_engine` static library (`DSGNRG_HEADLESS=1`, `JUCE_WEB_BROWSER=0`) with expanded C99 ABI (`dsgnrg_engine_set_genre`, `dsgnrg_engine_load_break_file`, `dsgnrg_engine_export_midi`, `dsgnrg_engine_get_status_json`).
  - **CLI & Batch Generation**: `dsgnrg-cli` supporting `--generate`, `--genre`, `--key`, `--complexity`, `--swing`, `--load-break`, `--export-midi`, `--export-wav`, `--export-stems`, `--status`, and `--perf-test`.
  - **Remote Headless Daemon**: `HeadlessDaemon` (`Source/Headless/HeadlessDaemon.{h,cpp}`) providing JSON-RPC 2.0 over TCP (`--daemon --host --port`) via `juce::StreamingSocket` and stdin/stdout (`--rpc-stdio`).
  - **Zero-UI VST3 / AU / Standalone Mode**: Compile-time (`DSGNRG_HEADLESS=1`) and runtime (`NEUROMOD_HEADLESS=1` / `setHeadlessUiMode(true)`) editor suppression avoiding WebView2 initialization overhead.
- [x] **Phase 5.1: Unified Verification & `pluginval` Harness**:
  - Created `scripts/run-harness.ps1` orchestrating Phase 4 C++ DSP, CMake/CTest (`test_core_headless`), `dsgnrg-cli.exe` smoke checks, Frontend ESLint/TypeScript/Vitest, and optional `pluginval` VST3 strictness validation.
- [x] **Phase 5.2: Per-Track VST3 Hosting, PDC & State Chunk Persistence**:
  - Extended `PluginHostManager.h` with `processTrackPlugins`, `processMasterPlugins`, `getTrackLatencySamples`, `getTotalLatencySamples`, and base64 XML state chunk persistence (`exportHostedStatesToValueTree` / `importHostedStatesFromValueTree`) wired into `PluginProcessor.cpp`.
- [x] **Phase 5.3: Native Audio Tracks & Timeline Audio Import**:
  - Created wait-free `AudioTrackEngine` (`Source/Core/AudioTrackEngine.h`) with `juce::AudioFormatManager` import, 64-bin peak overview, sample-accurate RT `renderBlock` with fade-in/out & gain, and WebView2 IPC (`importAudioClip`, `getAudioClips`, `removeAudioClip`).
- [x] **Phase 5.4: Lock-Free Recording Engine & Metronome Transport**:
  - Created `RecordingEngine` (`Source/Core/RecordingEngine.h`) with lock-free SPSC MIDI & stereo audio capture rings, automatic take commit into `AudioTrackEngine`, sample-accurate metronome click generator, and WebView2 IPC (`setRecordArmed`, `setMetronomeEnabled`, `startRecording`, `stopRecording`).
- [x] **Phase 6.1: Native Sample Library Indexer & Metadata Cache** *(inspired by `gersonkurz/jucyaudio`)*:
  - Background folder scanner (`Source/Core/SampleLibraryIndex.h`) indexing WAV/FLAC/MP3/AIFF with duration, sample rate, BPM/key tags, ratings, and instant search.
- [x] **Phase 6.2: Working Sets / Crate Curation Tray**:
  - Non-destructive shortlist tray (`WorkingSetTray.tsx`) for rapid A/B auditioning and rating of breaks/samples before committing to Arranger or `BreakSlicerPro`.
- [x] **Phase 6.3: Audio Clip Cue Points & Equal-Power Crossfades**:
  - Named `CueMarker` points and selectable fade curves (`Linear`, `EqualPowerCos`, `Logarithmic`) in `AudioTrackEngine.h`.
- [x] **Phase 6.4: Structured Export Folder Organizer**:
  - Auto-organized timestamped project export folders (`exports/<Project>_<BPM>bpm_<Date>/`) in `OfflineRenderer.cpp`.
- [x] **Phase 6.5: Built-In Channel Strip Reverb & Presets**:
  - Zero-allocation RT stereo reverb send/insert alongside `ChannelStripEq` with saveable channel presets.
- [ ] **Cloud Preset & Pattern Sharing**: Share custom DNB groove maps and chord templates.
- [ ] **Mobile / Tablet Companion UI**: Responsive touch-screen controller mode.

- [x] /plan a library with sample kits, synth presets, generated midi library.
- [x] /plan genre template loading/generation for later editing/mixing/mastering.
- [x] /plan tracker like function for workflow & project management
- [x] /plan ai assistant 
- [x] /plan generator for chords, progressions and musical ideas...
- [x] /plan composition assistant for drums, bass, lead, pads, fx... and song arrangement 
- [x] /plan vst multi outs for each track... routing to daw multitracks...
- [x] /plan better workflow and more intuitive interface... more professional 
- [x] /plan synfire style harmonic engine with vector phrases, voice leading, and dynamic re-harmonization.
- [x] /plan master track and stereo outs... (Integrated multi-bus output routing in `PluginProcessor.cpp` and `DnbMixer.tsx` with Master, Drum Bus, Bass Bus, and Synth Bus console strips).
- [x] /plan real-time spectral BPM & chord detection (Implemented DJ-grade onset & spectral tracking in `BPMChordDetector/` VST3 & Standalone target).

- [x] /plan audio stem export wav export... for mixing in other daws
- [x] /plan auto mixing and mastering with AI
- [x] /plan auto mastering for streaming platforms (spotify, apple music, etc.)
- [x] /plan bitwig studio-style arranger clips and browser panel
- [x] /plan bitwig studio-style precise editing of clips (object vs time selection, keyboard navigation/nudging, split, crop, consolidate)
- [x] /plan cognitone synfire g3 music prototyping architecture (abstract figures, dynamic voice-leading model, figure recognition, live chord re-harmonization)
- [x] /plan make the app headless (CLI mode, headless VST/daemon, background batch music/audio generator, zero-GUI remote server)
- [ ] /plan share and collaborate
# [ ] /plan cloud save and sync project files
# [ ] /plan cross-platform desktop application
# [ ] /plan DRM-protected e-commerce store
- [ ] /plan licensing and protection
# [ ] /plan plugin for ableton live only...()

- [x] **Planned (Docs)** / `[ ] Binary Built & Shipped`: `/plan vst3 plugin for windows, mac and linux` (Windows VST3 shipped; macOS/Linux pending — see [plan_cross_platform_and_ai_roadmap.md](file:///C:/Users/Raiden/.gemini/antigravity-ide/brain/d03c32a9-f573-457c-a66e-7aeeb22881a8/plan_cross_platform_and_ai_roadmap.md))
- [x] **Planned (Docs)** / `[ ] Binary Built & Shipped`: `/plan AU (macOS Audio Units v2 & v3)`
- [x] **Planned (Docs)** / `[ ] Binary Built & Shipped`: `/plan AAX (Avid Pro Tools plugin)`
- [x] **Planned (Docs)** / `[ ] Binary Built & Shipped`: `/plan Standalone for mac and linux`
- [x] **Planned (Docs)** / `[ ] Binary Built & Shipped`: `/plan VST for mac and linux`
- [x] **Planned (Docs)** / `[ ] Native Binary Built` *(HTTP Sidecar Bridge Shipped in #30)*: `/plan AI (Hybrid Local ONNX Runtime + Cloud Music Generation Architecture)`
- [x] /logo, artwork and new name for the app and plugin: **NeuroMod**
- [x] /learn what arsenal of native vst effects we need to build (See [plan_native_effects_and_sound_design.md](file:///C:/Users/Raiden/.gemini/antigravity-ide/brain/d03c32a9-f573-457c-a66e-7aeeb22881a8/plan_native_effects_and_sound_design.md))
- [x] /learn how the sound templates to sound good and professional from the beginning, learn how to develop sound design skills (See [plan_native_effects_and_sound_design.md](file:///C:/Users/Raiden/.gemini/antigravity-ide/brain/d03c32a9-f573-457c-a66e-7aeeb22881a8/plan_native_effects_and_sound_design.md))
- [x] /learn automation and effects, and their incorporation in our workflow/pipelines (See [plan_native_effects_and_sound_design.md](file:///C:/Users/Raiden/.gemini/antigravity-ide/brain/d03c32a9-f573-457c-a66e-7aeeb22881a8/plan_native_effects_and_sound_design.md))

