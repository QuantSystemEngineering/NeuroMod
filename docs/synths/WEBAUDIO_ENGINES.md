# WebAudio Preview & FX Engines (`Frontend/Web/src/audio/`)

Used for browser-mode auditioning, Sampler Studio previews, and Tone.js FX chains alongside the native C++ engine.

| File | Responsibility | Anti-Click / Hygiene Guarantees |
|---|---|---|
| `AudioContextManager.ts` | Single authoritative `AudioContext` / Tone.js owner | Prevents duplicate context creation and gesture/start races. |
| `AudioKillSwitch.ts` | Master output mute/unmute on Stop/Play | Ramps `dest.volume` to `-60 dB` over 10 ms before muting; 8 ms fade-in on `unmuteAllOutput()`. |
| `DnbSamplerEngine.ts` | 3-mode sampler (OneShot, Break Slicer, Chromatic Keytrack) + procedural fallback kits | 6 ms `linearRampToValueAtTime(0.0001)` before `stop()` on voice-stealing, choke groups, and `stopAllVoices()`. |
| `DnbSoundSynthesizer.ts` | Serum-style wavetable + 4-Op FM synth preview | 15 ms `.rampTo(..., 0.015)` on filter cutoff, `Q`, LFO rate, FM harmonicity/index; 10 ms ramp on `silence()`. |
| `AudioEffectsEngine.ts` | Per-track & AUX insert chains (Delay, Reverb, Filter, Distortion) | 15 ms `.rampTo(value, 0.015)` on `updateEffectParameters()` and 12 ms `.rampTo` on `silenceAllEffects()` / `restoreAllEffects()`. |
