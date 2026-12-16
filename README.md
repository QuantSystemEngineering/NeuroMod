# NeuroMod (DSGNRG DNB DAW & VST3)

**NeuroMod** is a hybrid C++17 (JUCE 8) & React/TypeScript Drum & Bass Digital Audio Workstation, VST3/AU plugin, and Headless CLI/Daemon engine. It pairs a zero-allocation, real-time C++ DSP audio engine (native synths, spectral break slicer, per-track VST3 hosting, audio tracks, lock-free recording, and fast-bounce stem rendering) with an embedded WebView2 React UI featuring NeuroMod-style arranger clips, NeuroMod harmonic vectors, a Hex Tracker, and AI orchestration.

---

## Architecture Overview

```mermaid
flowchart LR
    UI["React / TypeScript UI (WebView2)"] <-->|"JSON-RPC Native IPC"| Editor["WebPluginEditor (JUCE 8)"]
    Editor <--> Proc["DSGNRGAudioProcessor (RT Audio Thread)"]
    Proc --> Synths["Native C++ Synths (NeuroReese, SubLock808, LiquidVerve, DrumSampler, BreakSlicerPro)"]
    Proc --> Host["PluginHostManager (Per-Track & Master VST3 + PDC)"]
    Proc --> AudioRec["AudioTrackEngine & RecordingEngine (Lock-Free)"]
    Proc --> Export["OfflineRenderer (24-bit WAV Master & 8 Stems)"]
    CLI["dsgnrg-cli.exe / HeadlessDaemon"] --> Proc
```

---

## Quick Start (Windows / PowerShell)

### 1. Build Standalone DAW, VST3 Plugin & Headless CLI
```powershell
cmake --build build --target DSGNRGMidiComposer_Standalone DSGNRGMidiComposer_VST3 dsgnrg-cli --config Debug -- /m
```
- **Standalone DAW**: `build/DSGNRGMidiComposer_artefacts/Debug/Standalone/NeuroMod.exe`
- **VST3 Plugin**: `build/DSGNRGMidiComposer_artefacts/Debug/VST3/NeuroMod.vst3`
- **Headless CLI & Daemon**: `build/Debug/dsgnrg-cli.exe`

### 2. Frontend Development & Production Bundle
```powershell
cd Frontend/Web
npm install
npm run dev      # Live Vite dev server
npm run build    # Production dist/ bundle (synced to Standalone/dist and VST3/dist)
```

### 3. Run the Unified Verification Harness
```powershell
pwsh -File scripts/run-harness.ps1
```
Runs Phase 4 C++ DSP assertions (22/22), CMake/CTest (`test_core_headless` Suites 1–9), `dsgnrg-cli.exe` MIDI export smoke test, Frontend ESLint + TypeScript + Vitest (169 tests), and optional `pluginval` strictness-5 validation.

---

## Key Hotkeys

| Shortcut | Action |
|---|---|
| `Space` | Play / Pause transport (with 4 ms fade-in / 6 ms fade-out) |
| `Enter` | Rewind playhead to Bar 1.1 |
| `Ctrl+Z` / `Ctrl+Y` | Universal Undo / Redo |
| `Ctrl+T` | Toggle Object Selection vs. Time Selection in Arranger |
| `Ctrl+E` | Split clip at playhead or time selection boundary |
| `Ctrl+J` | Consolidate selected clips (bakes loops, transpose, velocity) |
| `Alt+Left` / `Alt+Right` | Nudge clips by beat grid (`Shift+Alt` for 1/16 micro-nudge) |
| `Q` / `Shift+Q` | Quantize notes / Groove DNA quantize |
| `H` | Humanize timing & velocity |
| `Alt+Up` / `Alt+Down` | Diatonic scale-degree transposition |

---

## Full Knowledgebase & Documentation Index

Start at **[docs/KNOWLEDGEBASE.md](docs/KNOWLEDGEBASE.md)** or jump directly to any subsystem:

- **Synths, Samplers & DSP**:
  - [Synths & Anti-Click Overview](docs/synths/README.md)
  - [NeuroReeseVoice](docs/synths/NEURO_REESE.md)
  - [SubLock808Voice](docs/synths/SUBLOCK_808.md)
  - [LiquidVerveVoice](docs/synths/LIQUID_VERVE.md)
  - [DrumSamplerVoice & BreakSlicerPro](docs/synths/DRUM_SAMPLER_AND_BREAKSLICER.md)
  - [WebAudio Preview & FX Engines](docs/synths/WEBAUDIO_ENGINES.md)
- **Modulators & Generators**:
  - [Modulation Matrix & Automation Timeline](docs/generators-and-modulators/MODULATION_MATRIX.md)
  - [Pattern, Euclidean, Harmonic, Phrase & AI Generators](docs/generators-and-modulators/GENERATORS.md)
- **Core Modules, Plugins & Audio/Recording**:
  - [Core Module Architecture & Transport](docs/modules-and-plugins/CORE_MODULES.md)
  - [Per-Track VST3 Hosting, Scanner & PDC](docs/modules-and-plugins/VST3_HOSTING_AND_PDC.md)
  - [Audio Tracks, Recording, Stem Export, BPM Detector & Headless CLI](docs/modules-and-plugins/AUDIO_TRACKS_RECORDING_EXPORT.md)
- **UI Features & Workflows**:
  - [UI Features & Components Guide](docs/ui/UI_FEATURES_GUIDE.md)
  - [End-to-End Music Production Workflows](docs/workflows/PRODUCTION_WORKFLOWS.md)
  - [Engineering, Build, IPC & Verification Pipelines](docs/workflows/ENGINEERING_PIPELINES.md)
