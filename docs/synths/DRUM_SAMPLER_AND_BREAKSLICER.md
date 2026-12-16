# DrumSamplerVoice & BreakSlicerPro

## 1. DrumSamplerVoice (`Source/Modules/Synth/DrumSamplerVoice.h`)
- **MIDI Channels**: Channel 10 (Kick, Note 36) & Channel 11 (Snare / Ghost Snares) — Channel 12 is strictly isolated for `SpectralBreakSlicer`.
- **Output Buses**: Bus 1 (`Kick Out`) & Bus 2 (`Snare Out`) via `DrumBusRouting`.
- **Key Features**:
  - Non-owning pointer borrowing from `DrumSamplerSound` (zero heap allocations during triggering/rendering).
  - Velocity-layered sample lookup (`minVelocity`..`maxVelocity`), pitch envelope decay, and pan gain caching.
  - **Anti-Click**: 64-sample linear choke micro-fade (`startChokeFade(64)`) and `0.5 ms` minimum attack floor (`std::max(0.0005f, currentParams.attackSec)`).

## 2. SpectralBreakSlicer & BreakSlicerPro
- **Sources**: `Source/DSP/SpectralBreakSlicer.h` & `Source/Modules/Synth/BreakSlicerPro.h`
- **MIDI Channel**: Channel 12 (Notes `36..51` map to slices `S1..S16`)
- **Output Bus**: Bus 3 (`Breaks Out`, `0.90` gain)
- **Key Features**:
  - `BreakSlicerProLoader` streams WAV/AIFF/FLAC/OGG/MP3 via `juce::AudioFormatManager` into wait-free triple-buffered sample storage with cross-sample-rate pitch preservation and BPM estimation.
  - `SpectralBreakSlicer::analyze()` snaps 16 transient slices to zero-crossings and stops active voices before mutating `sampleData`.
  - **Anti-Click**: 32-sample raised-cosine `MicroFadeLookup` applied on onset, choke, and slice termination boundaries.
  - **IPC**: `getBreakSlicerInfo`, `loadBreakSampleFile`, `browseAndLoadBreakSample`.
