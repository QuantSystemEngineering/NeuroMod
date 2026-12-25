# NeuroMod GDAW — Strict 3-Layer Headless Architecture

To guarantee that UI changes (buttons, layouts, modals, tracker columns, or visualizers) can **never** break audio playback or routing, NeuroMod enforces a strict 3-layer separation:

```
┌──────────────────────────────────────────────────────────────────────┐
│ Layer 3: Passive UI Frontend (React / TypeScript / WebView2)         │
│  - EngineDocumentStore.ts (unidirectional commands & projections)    │
│  - Never owns mutable audio graphs or shares locks with audio thread │
└───────────────────┬────────────────────────────────▲─────────────────┘
                    │ Commands (JSON-RPC / APVTS)    │ Lock-Free Feedback
                    ▼                                │ (Atomics + TelemetryFifo)
┌────────────────────────────────────────────────────┴─────────────────┐
│ Layer 1: Headless ProjectDocument (Source/Core/ProjectDocument.h)    │
│  - juce::ValueTree("NeuroModProject") + juce::UndoManager            │
│  - Single source of truth for Transport, Tracks, Notes, Routing      │
│  - ZERO GUI headers (<juce_gui_basics> forbidden)                    │
└───────────────────┬──────────────────────────────────────────────────┘
                    │ Message Thread -> Shadow-Copy Compilation
                    ▼
┌──────────────────────────────────────────────────────────────────────┐
│ Layer 2: Headless C++ Audio Engine (PluginProcessor / TracktionV3)   │
│  - ShadowCopySlot<RoutingShadowSnapshot> (wait-free triple-buffer)   │
│  - NEUROMOD_ASSERT_AUDIO_THREAD() in processBlock()                  │
│  - Verified on every build by test_headless_audio_contract (4s WAV)  │
└──────────────────────────────────────────────────────────────────────┘
```

## Communication Rules
| Direction | Mechanism | Handles |
| :--- | :--- | :--- |
| **UI → Engine (Control & Edits)** | `ProjectDocument::dispatchCommand()` → `ShadowCopySlot<T>` / `LockFreeMidiQueue` | Note edits, mute/solo, routing changes, Play/Pause/Stop, Undo/Redo |
| **UI ↔ Engine (Knobs & Faders)** | `juce::AudioProcessorValueTreeState` (APVTS) + `std::atomic<float>` | Synth params, mixer faders, pan, automation, MIDI Learn |
| **Engine → UI (Feedback)** | Atomics + `TelemetryFifo` + `MidiLearnRingBuffer` (30–60 FPS) | Playhead position, 8-bus peak meters, FFT spectrum, oscilloscope, chaos state |

## Build-Time Audio-Contract Gate
Every build runs `test_headless_audio_contract` (CTest, compiled with `DSGNRG_HEADLESS=1` and zero UI headers), which constructs a `ProjectDocument`, renders 4 seconds of `processBlock()` offline, exercises rapid `Play → Pause → Play`, checks Undo/Redo and XML serialization, and asserts audible RMS output and clean Stop fade-out.
