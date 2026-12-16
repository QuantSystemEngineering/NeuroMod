---
name: audio-offline-stem-renderer
description: Specialized workflows for non-realtime offline audio bouncing, multi-track 24-bit WAV stem export, and progress reporting in JUCE 8 and React.
---

# Audio Offline Stem Renderer Skill

## 🎯 Purpose
Guides the implementation and maintenance of fast-bounce offline audio rendering across all 8 console channels and the master mix in NeuroMod DAW / VST3.

---

## 🏛️ Invariants & Rules

1. **Audio Format Modernization (JUCE 8)**:
   - Use `juce::AudioFormatWriterOptions` instead of deprecated `createWriterFor(outputStream, sampleRate, ...)` to eliminate MSVC C4996 warnings.
   - Default output format: **24-bit PCM WAV** at project sample rate (typically 44.1 kHz or 48.0 kHz).

2. **Render Thread Isolation**:
   - Offline rendering runs on a dedicated background thread or task (`juce::ThreadWithProgressWindow` or C++ `std::async`).
   - Never block the UI or main thread during rendering.
   - Emit fractional progress `0.0f .. 1.0f` to the React frontend via JSON-RPC / IPC bridge (`onRenderProgress`).

3. **Multi-Track Stem Architecture**:
   - Bounces discrete audio files for:
     1. `Master_Mix.wav` (Summed stereo master bus)
     2. `Stem_Kick.wav` (Channel 10)
     3. `Stem_Snare.wav` (Channel 11)
     4. `Stem_Breaks.wav` (Channel 12 + Break Slicer)
     5. `Stem_SubBass.wav` (Channel 1)
     6. `Stem_ReeseBass.wav` (Channel 2)
     7. `Stem_Pads.wav` (Channel 3)
     8. `Stem_Leads.wav` (Channel 4)
     9. `Stem_FX.wav` (Channel 5)
     10. `Stem_AuxReturns.wav` (Crush, Reverb, Delay, Sidechain buses)

---

## 🛠️ Implementation Pattern

```cpp
juce::AudioFormatWriterOptions options;
options = options.withSampleRate(sampleRate)
                 .withNumChannels(2)
                 .withBitsPerSample(24);

juce::WavAudioFormat wavFormat;
std::unique_ptr<juce::AudioFormatWriter> writer(
    wavFormat.createWriterFor(fileOutputStream.release(), options));
```

