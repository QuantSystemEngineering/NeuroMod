# NeuroMod Synths, Samplers & DSP Reference

NeuroMod combines **five native C++17 JUCE 8 real-time instruments** (running with zero heap allocations and zero mutexes on the audio thread) with **WebAudio / Tone.js preview engines** for browser-only mode.

## Real-Time & Anti-Click Invariants
Every instrument in NeuroMod adheres to strict audio hygiene standards:
1. **Zero Heap Allocations**: No `new`, `malloc`, `std::vector::push_back`, or `juce::var` in `renderNextBlock()`.
2. **NaN / Inf Protection**: All biquads, wavefolders, and 2D formant filters guard against non-finite inputs (`std::isfinite`).
3. **Click-Free Transitions**:
   - Guarded filter resets (`if (!wasActive)`) prevent pops during rapid note retriggering.
   - 24–32 sample linear/raised-cosine onset micro-fades (`NeuroReeseVoice`, `LiquidVerveVoice`, `SubLock808Voice`, `SpectralBreakSlicer`) and a `0.5 ms` attack floor (`DrumSamplerVoice`).
   - 4 ms Play fade-in and 6 ms Stop fade-out across all 8 buses in `PluginProcessor.cpp`.

## Instrument Guides
- [NeuroReeseVoice (`Source/Modules/Synth/NeuroReeseVoice.h`)](NEURO_REESE.md)
- [SubLock808Voice (`Source/Modules/Synth/SubLock808Voice.h`)](SUBLOCK_808.md)
- [LiquidVerveVoice (`Source/Modules/Synth/LiquidVerveVoice.h`)](LIQUID_VERVE.md)
- [DrumSamplerVoice & BreakSlicerPro (`DrumSamplerVoice.h`, `SpectralBreakSlicer.h`, `BreakSlicerPro.h`)](DRUM_SAMPLER_AND_BREAKSLICER.md)
- [WebAudio Preview & FX Engines (`Frontend/Web/src/audio/`)](WEBAUDIO_ENGINES.md)
