# NeuroReeseVoice — 3-Band Neurofunk Reese Synthesizer

- **Source**: `Source/Modules/Synth/NeuroReeseVoice.h`
- **MIDI Channel**: Channel 2 (Mid Bass)
- **Output Bus**: Bus 5 (`Reese Bass Out`) -> summed into Master Bus at `0.85` gain
- **Polyphony**: 4 voices (`kNumReeseVoices = 4`)

## DSP Architecture
1. **Multi-Saw Unison Generator**: Detuned sawtooth oscillators with stereo spread and sub-oscillator blend.
2. **3-Band Linkwitz-Riley Crossover (`LinkwitzRileyCrossover3Band.h`)**: Splits signal into Low (mono-safe sub), Mid, and High bands so distortion and stereo widening never muddy the sub-bass.
3. **Chebyshev Wavefolder (`ChebyshevWavefolder.h`)**: Harmonic wavefolding with NaN/Inf guards and `std::tanh` saturation.
4. **2D Vowel Formant Pad (`FormantPad2D.h`)**: Dual State Variable TPT filters morphing across vowel formants (A–E–I–O–U) via X/Y coordinates and modulation matrix inputs.
5. **Anti-Click Hygiene**:
   - Filter/DSP states reset only when `!wasActive` on `startNote()` to prevent retrigger clicks.
   - 32-sample (`kOnsetFadeSamples = 32`) linear onset micro-fade in `renderNextBlock()`.

## Key Parameters (`NeuroReeseParams` / APVTS)
- `reese_cutoff`, `reese_res`, `reese_detune`, `reese_spread`, `reese_sub_level`, `reese_drive`, `reese_morph`, `reese_octave`, `reese_attack`, plus M1 3-band crossover & 2D formant coordinates.
