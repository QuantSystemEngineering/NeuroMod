# LiquidVerveVoice — 8-Voice Polyphonic Moog Ladder Pad & Lead

- **Source**: `Source/Modules/Synth/LiquidVerveVoice.h`
- **MIDI Channels**: Channel 3 (Harmonic Pads) & Channel 4 (Leads / Arpeggios)
- **Output Buses**: Bus 6 (`Pads Out`, `0.75` gain) & Bus 7 (`Leads FX Out`, `0.80` gain)
- **Polyphony**: 8 voices (`kNumPadVoices = 8`)

## DSP Architecture
1. **Polyphonic Dual Oscillators**: Warm detuned waveforms prepared off-thread (`prepare()`) for zero-allocation rendering.
2. **24 dB/oct Ladder Filter (`juce::dsp::LadderFilter`)**: Classic Moog-style resonant lowpass with dedicated filter envelope modulation.
3. **Anti-Click Hygiene**:
   - Ladder filter state resets only when `!isVoiceActive()` during `startNote()`.
   - 32-sample (`kOnsetFadeSamples = 32`) linear onset micro-fade in `renderNextBlock()`.
