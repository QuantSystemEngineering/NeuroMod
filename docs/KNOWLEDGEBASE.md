# NeuroMod Master Knowledgebase

This document is the canonical cross-reference for **NeuroMod**'s MIDI routing, multi-out audio bus layout, WebView2 JSON-RPC IPC contract, and subsystem documentation.

---

## 1. MIDI Channel & Console Track Map

| Track # | Console Track | MIDI Channel | Default Native C++ Engine | Discrete Output Bus |
|---|---|---|---|---|
| 0 | Kick / Main Beats | Ch 10 | `DrumSamplerVoice` (Note 36 triggers SubLock sidechain) | Bus 1 (`Kick Out`) |
| 1 | Snare / Ghost Snares | Ch 11 | `DrumSamplerVoice` | Bus 2 (`Snare Out`) |
| 2 | Hi-Hats / Breaks & Shuffles | Ch 12 | `SpectralBreakSlicer` / `BreakSlicerPro` (Notes 36–51) | Bus 3 (`Breaks Out`) |
| 3 | Sub Bass (808 / Pure Sine) | Ch 1 | `SubLock808Voice` | Bus 4 (`Sub Bass Out`) |
| 4 | Mid Bass (Reese / Tech Bass) | Ch 2 | `NeuroReeseVoice` | Bus 5 (`Reese Bass Out`) |
| 5 | Harmonic Pad / Chords | Ch 3 | `LiquidVerveVoice` | Bus 6 (`Pads Out`) |
| 6 | Lead Synth / Arp | Ch 4 | `LiquidVerveVoice` | Bus 7 (`Leads FX Out`) |
| 7 | FX & Transitions | Ch 5 | WebAudio / Sampler / Hosted VST3 | Bus 0 (`Master Out`) |

---

## 2. Audio Bus & Signal Flow Order (`DSGNRGAudioProcessor::processBlock`)

1. **Live Input Capture**: `RecordingEngine::captureAudioOnAudioThread()` captures stereo input before output buses are cleared.
2. **Panic / Stop Envelope**: `panicRequested` triggers a **6 ms** linear fade-out before `killAllVoicesOnAudioThread()` + `masterFilter.reset()`.
3. **Transport & Playhead**: `TransportController::advanceBlockSlices()` computes sample-accurate loop-wrapping slices; Play triggers a **4 ms** linear fade-in.
4. **MIDI & Automation**: Lock-free `LockFreeMidiQueue` drain -> `RecordingEngine::captureMidiOnAudioThread()` -> Track Mute/Solo bitmask filter -> `AutomationTimelineEngine::processBlock()`.
5. **Native DSP Synthesis**: Renders `synthSub`, `synthReese`, `synthPad`, `synthDrums`, and `breakSlicer` onto their discrete track buses.
6. **Per-Track Hosted VST3s**: `PluginHostManager::processTrackPlugins(trackIdx, trackBuf, midiMessages)` runs tracks `0..6`.
7. **Master Bus Summing**: Sums discrete track buses into `masterBuf` (when `masterSendEnabled` is true).
8. **Master Hosted VST3s, Audio Tracks & Metronome**: `processMasterPlugins()` -> `AudioTrackEngine::renderBlock()` -> `RecordingEngine::renderMetronomeOnAudioThread()`.
9. **Master Filter, Distortion & Anti-Click Envelope**: `smoothedMasterCutoff` + `fastTanh` drive + 4 ms/6 ms transport micro-fade envelope -> `TelemetryFifo`.

---

## 3. Native WebView2 JSON-RPC IPC Reference (`Source/WebPluginEditor.h`)

| Category | Native IPC Functions |
|---|---|
| **Parameters & Transport** | `getPluginParameters`, `setPluginParameter`, `setTransportState`, `getDawTransportState`, `setTrackMute`, `setTrackSolo` |
| **Arrangement & MIDI** | `syncArrangeGridToNative`, `triggerNativeNote`, `triggerComposition` |
| **BreakSlicer Pro** | `getBreakSlicerInfo`, `loadBreakSampleFile`, `browseAndLoadBreakSample` |
| **VST3 Hosting** | `scanPlugins`, `getScannedPlugins`, `loadPlugin`, `browseAndLoadPlugin`, `unloadPlugin`, `openPluginEditor` |
| **Audio Tracks (Phase 5.3)** | `importAudioClip`, `getAudioClips`, `removeAudioClip` |
| **Recording (Phase 5.4)** | `setRecordArmed`, `setMetronomeEnabled`, `startRecording`, `stopRecording` |
| **Offline Stem Export** | `renderStems`, `cancelRender`, `openExportsFolder` |
| **Reaper Bridge** | `connectReaper` |

---

## 4. Subsystem Documentation Map

| Domain | Document |
|---|---|
| Synths & Anti-Click Overview | [docs/synths/README.md](synths/README.md) |
| NeuroReeseVoice | [docs/synths/NEURO_REESE.md](synths/NEURO_REESE.md) |
| SubLock808Voice | [docs/synths/SUBLOCK_808.md](synths/SUBLOCK_808.md) |
| LiquidVerveVoice | [docs/synths/LIQUID_VERVE.md](synths/LIQUID_VERVE.md) |
| DrumSampler & BreakSlicerPro | [docs/synths/DRUM_SAMPLER_AND_BREAKSLICER.md](synths/DRUM_SAMPLER_AND_BREAKSLICER.md) |
| WebAudio Engines | [docs/synths/WEBAUDIO_ENGINES.md](synths/WEBAUDIO_ENGINES.md) |
| Modulation Matrix & Automation | [docs/generators-and-modulators/MODULATION_MATRIX.md](generators-and-modulators/MODULATION_MATRIX.md) |
| Generators & AI Engines | [docs/generators-and-modulators/GENERATORS.md](generators-and-modulators/GENERATORS.md) |
| Core Modules & Transport | [docs/modules-and-plugins/CORE_MODULES.md](modules-and-plugins/CORE_MODULES.md) |
| VST3 Hosting & PDC | [docs/modules-and-plugins/VST3_HOSTING_AND_PDC.md](modules-and-plugins/VST3_HOSTING_AND_PDC.md) |
| Audio Tracks, Recording & Export | [docs/modules-and-plugins/AUDIO_TRACKS_RECORDING_EXPORT.md](modules-and-plugins/AUDIO_TRACKS_RECORDING_EXPORT.md) |
| UI Features Guide | [docs/ui/UI_FEATURES_GUIDE.md](ui/UI_FEATURES_GUIDE.md) |
| Production Workflows | [docs/workflows/PRODUCTION_WORKFLOWS.md](workflows/PRODUCTION_WORKFLOWS.md) |
| Engineering Pipelines | [docs/workflows/ENGINEERING_PIPELINES.md](workflows/ENGINEERING_PIPELINES.md) |
