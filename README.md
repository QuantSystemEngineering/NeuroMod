# NeuroMod (DSGNRG DNB GDAW - Generative Digital Audio Workstation)

<img width="1376" height="768" alt="image" src="https://github.com/user-attachments/assets/a046476e-e7f3-4213-ad06-0e0ca7b5bf43" />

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

 ---

MANIFESTO:

SOUND SHOULD BE ALIVE, NOT FROZEN ON A GRID

Creative tools shape the music we imagine.
For decades, digital audio workstations have treated music as static blocks arranged on a rigid timeline. Even as engines grew faster, their core metaphor remained fixed: linear tracks, isolated plugins, and manual repetition. When generative tools finally arrived, they were bolted on as black boxes—prompt boxes that spit out finished audio while stripping away the joy of synthesis, modulation, and discovery.
NeuroMod GDAW was created from a different starting point.
We believe a generative DAW should not be a slot machine that replaces the musician. It should be a living, reactive instrument—a system where synthesis, modulation, and generative intelligence operate as one continuous fabric that adapts to the artist in real time.
In a world where composition, sound design, and live improvisation blur together, generation is not a shortcut. It is a new synthesis primitive.
From that foundation, NeuroMod is built as a modular, inspectable, and radically open platform—designed to evolve alongside the artists who patch, script, and reshape it.

Modulation and generation as core primitives

At the heart of NeuroMod is the idea that generative behavior belongs inside the signal path, not outside of it.
Everything can modulate anything. Envelopes, chaotic attractors, neural patterns, MIDI rules, and audio-rate signals are first-class citizens across every track, synth, and parameter. Whether you are building a self-evolving ambient ecosystem, a surgical drum machine, or a traditional arrangement, the underlying architecture stays unified.
A modern Generative DAW should not be a closed black box.
It should be an open organism:
• modular by default—where every generator, synth, and processor can be wired, feedback-routed, and cross-modulated without friction
• generative at every scale—from micro-timbral synthesis to macro-structural composition
• inspectable by design—where every probabilistic choice, neural weight, and modulation curve is visible and editable
• programmable at its core—open to custom DSP, scripting, and community extensions
NeuroMod exists to explore what becomes possible when generative intelligence and modular synthesis share the exact same nervous system.

Co-creation, not authorship theft

Artificial intelligence is reshaping audio. That brings both creative possibility and ethical responsibility.
NeuroMod treats intelligence as an expressive collaborator and modulation source—never a replacement for human intent.
The goal is not to press a button and generate a finished song. The goal is to expand what a single musician can sculpt: to seed musical ideas, mutate patterns in real time, explore vast timbral spaces, and break out of creative habits while keeping your hands directly on the controls.
Creativity remains human.
The spark remains yours.
Intelligence exists to amplify your intuition, not bypass it.
Where generative systems act, their inner workings must stay transparent and steerable. Artists should always be able to freeze a seed, override a rule, re-route a signal, and shape the outcome down to the sample.

Free as in freedom: GPLv3 at the core

Creative tools belong to the people who use and build them.
Closed ecosystems, proprietary file formats, and locked-down AI wrappers create creative monopolies. When musicians cannot inspect how their tools work—or when developers cannot extend them without permission—innovation stalls and communities lose agency.
NeuroMod is committed to true software freedom under the GNU General Public License v3 (GPLv3).
Open foundations make creative software resilient. By building on open audio engines and keeping NeuroMod’s core free and auditable, we ensure that:
• Projects remain portable and readable forever.
• Custom modules, synths, and generators can be shared, remixed, and improved by anyone.
• Educators, sound designers, and developers can inspect the engine down to the metal and build upon it freely.

Opinionated by intent, open by design

Openness without philosophy leads to bloat.
While NeuroMod welcomes custom modules, new synthesis paradigms, and community experimentation, our architecture is guided by clear boundaries:
• Modulation over static presets
• Steerable generation over one-click black boxes
• Transparency over hidden magic
• Human agency over passive automation
Features that introduce proprietary lock-in, obscure signal flow, or reduce the musician to a spectator do not belong in NeuroMod. Coherence matters as much as freedom.

An instrument, not just an application

NeuroMod is not designed to be a finished, frozen product.
It is designed as a living creative platform:
• neuromodular by architecture
• generative by nature
• transparent by design
• extensible by the community
• free and open-source forever
Real-time synthesis, deep modulation matrices, procedural sequencing, AI-assisted agents, and traditional multitrack production are not separate tools—they are different expressions of one unified system.

Our promise

NeuroMod GDAW will always strive to be:
• artist-centered
• deeply modular
• transparent and inspectable
• free from proprietary lock-in
• open-source under GPLv3
• generative by collaboration, never by replacement
We are not building a machine to make music for you.
We are building a living instrument to help you discover music that has never been heard before.

*by Den Raiden aka Dancing Shadow 88888888

<img width="2048" height="1143" alt="image" src="https://github.com/user-attachments/assets/e91dab62-0795-4aaf-a993-ad7da0d09199" />
