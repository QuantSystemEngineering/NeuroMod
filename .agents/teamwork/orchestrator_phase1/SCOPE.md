# Scope: Phase 1 - Engine Stabilization, Threading Fixes & JUCE 8 IPC Bridge

## Architecture
- WebPluginEditor.h real-time threading safety: route UI note triggering through LockFreeMidiQueue instead of direct Synthesiser::noteOn calls; add triggerNativeNoteOff.
- JuceBridge.ts native JUCE 8 IPC shim: integer resultId tracking (`this.lastPromiseId++`), `__juce__complete` event listener, timeout rejection, non-JUCE dev mode fallback.
- PluginProcessor.cpp discrete 8-bus multi-output rendering: discrete rendering for all 8 tracks (`Master`, `Kick`, `Snare`, `Breaks`, `Sub Bass`, `Reese`, `Pads`, `Leads FX`), `isBusEnabled()` guards, automatic stereo fallback, +6 dB master doubling protection.
- TelemetryFifo.h in C++ audio thread: zero-allocation SPSC ring-buffer streaming peak amplitude, RMS, and FFT magnitude bins, overflow protection (`finishedWrite(size1 + size2)`).
- Verification: unit tests, regression tests, compilation, audio thread safety.

## Feature Inventory
| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| 1 | WebPluginEditor Real-time Safety | LockFreeMidiQueue UI noteOn/noteOff enqueuing | M1.1 | DISPATCH.md |
| 2 | JuceBridge.ts JUCE 8 IPC Protocol | __juce__invoke / __juce__complete with resultId | M1.2 | DISPATCH.md |
| 3 | Discrete 8-Bus Multi-Output Rendering | Discrete stems, isBusEnabled(), +6dB master protection | M1.3 | DISPATCH.md |
| 4 | TelemetryFifo.h SPSC Ring Buffer | Zero-allocation peak/RMS/FFT streaming with overflow guard | M1.4 | DISPATCH.md |
| 5 | Phase 1 Verification & Test Suites | Regression tests, build verification, test harnesses | M1.5 | DISPATCH.md |

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| 1 | Technical Survey & Strategy | In-depth codebase exploration of targets | none | DONE |
| 2 | Core Implementation | Worker implementation of M1.1 - M1.4 | M1 | DONE |
| 3 | Independent Multi-Agent Review | Reviewers and Challengers empirical verification | M2 | DONE |
| 4 | Forensic Integrity Audit | Static, runtime, and authenticity audit | M3 | DONE |
| 5 | Gate Verdict & Deliverable Handoff | Gate decision and final Phase 1 reporting | M4 | DONE |

## Interface Contracts
### WebPluginEditor ↔ LockFreeMidiQueue
- `triggerNativeNote(channel, midiNote, velocity)` enqueues MidiMessage::noteOn into `processor.getMidiQueue()`.
- `triggerNativeNoteOff(channel, midiNote)` enqueues MidiMessage::noteOff into `processor.getMidiQueue()`.
- Audio thread drains `LockFreeMidiQueue` in `processBlock()` sample-accurately.

### React JuceBridge ↔ Native WebPluginEditor
- Browser invokes `window.__juce__invoke(functionName, jsonParams, resultId)`.
- Native side evaluates or fires `__juce__complete` CustomEvent on `window` with `{ id: resultId, result: ... }`.
- JuceBridge handles Promise resolve/reject with timeout (default 5000ms).

### PluginProcessor 8-Bus Routing
- Buses: 0: Master (Stereo), 1: Kick, 2: Snare, 3: Breaks, 4: Sub Bass, 5: Reese, 6: Pads, 7: Leads FX.
- Check `isBusEnabled(busIndex)`. If bus not active or host stereo only, mix into Master bus.
- If bus active and `masterSendEnabled` is false, do not double into Master.

### TelemetryFifo ↔ Audio Thread / UI Thread
- Audio thread writes `TelemetryFrame` (peak L/R, RMS L/R, 512 FFT bins).
- Non-allocating SPSC ring buffer using `juce::AbstractFifo`.
- Write pointer corruption guard using `finishedWrite(size1 + size2)`.

## Code Layout
- `Source/UI/WebPluginEditor.h`: Native web editor IPC registration and note triggering
- `Frontend/Web/src/services/JuceBridge.ts`: TypeScript IPC bridge
- `Source/PluginProcessor.cpp` & `Source/PluginProcessor.h`: Audio processor and multi-bus rendering
- `Source/Audio/TelemetryFifo.h`: SPSC audio telemetry FIFO
- `Tests/`: Verification tests
