# SubLock808Voice — Phase-Locked 808 Sub Bass

- **Source**: `Source/Modules/Synth/SubLock808Voice.h`
- **MIDI Channel**: Channel 1 (Sub Bass)
- **Output Bus**: Bus 4 (`Sub Bass Out`) -> summed into Master Bus at `1.0` gain
- **Polyphony**: 2 voices (`kNumSubVoices = 2`)

## DSP Architecture
1. **Phase-Locked Pure Sine Oscillator**: Uses `FastMath::sinPhase01()` with phase reset on idle note-on (`!wasActive`) for consistent low-end punch.
2. **Transient Pitch-Drop Envelope**: Exponential pitch-multiplier decay (`punchSemitones` / `pitchDecaySec`) for classic 808 knock.
3. **DC-Balanced Harmonic Saturation**: Subtle even-harmonic drive (`rawSample + smoothedDrive * (rawSample^2 - 0.5) * 0.4`) with near-zero DC offset (`< 0.005`) and per-sample `smoothedDrive` anti-zipper interpolation.
4. **Kick-Triggered Sidechain Ducking**: Channel 10 Note 36 (Kick) calls `triggerKickSidechain()`, initiating a smooth **2 ms** attack ramp down to `1.0 - duckDepth` followed by configurable release recovery (`duckReleaseSec`).
5. **Post Lowpass Filter & Anti-Click Onset**: 160 Hz State Variable TPT lowpass + 24-sample (`kOnsetFadeSamples = 24`) linear onset micro-fade.
