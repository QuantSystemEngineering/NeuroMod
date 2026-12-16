# NeuroMod audio / meter debugging rules (learned)

0. **Standards & Reference Headers**: Follow `.agents/rules/juce-dsp-guidelines.md`. Always inspect local headers in `JUCE/modules/` (target: **JUCE 8.0.10**, standard: **C++17**) instead of relying on training memory. Keep the audio thread strictly isolated from UI, allocations, and blocking calls.
1. **Find every audio path before fixing.** Sound comes from BOTH the WebView (Tone.js: MidiEngine, DnbSamplerEngine, DnbSoundSynthesizer, MidiPlayer) AND the native JUCE synths. A fix in only one path will be reported as "not fixed".
2. **Stop/pause must hard-gate output.** Use `Tone.getDestination().mute` (see `audio/AudioKillSwitch.ts`) in addition to releasing voices; un-mute and restore FX (`restoreAllEffects`) in `play()`. Never use a timed "mute then restore" gain trick — release envelopes outlive it.
3. **Never touch JUCE voices from the message thread.** `stopAllVoices()` only sets `panicRequested`; the audio thread kills voices and flushes `midiQueue` at the top of `processBlock`.
4. **Native note-offs scheduled on the Tone Transport never fire after stop** — guard scheduled callbacks with `transport.isPlaying` and rely on the native panic flag.
5. **Meters must show real signal.** Per-track meters use a `Tone.Meter` registered in `telemetryService` (`CanvasAudioMeter trackId=...`). Native telemetry frames must be merged (max) with WebAudio levels, never replace them, and never simulate levels when silent.
6. Unit tests passing is not proof for audio bugs: state clearly what was and was not verified by ear/in the running exe.

