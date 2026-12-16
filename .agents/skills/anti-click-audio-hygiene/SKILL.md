---
name: anti-click-audio-hygiene
description: Comprehensive anti-click, anti-pop, and anti-zipper DSP & WebAudio engineering standards for NeuroMod synths, samplers, modulators, FX, and transport transitions.
---

# NeuroMod Anti-Click & Anti-Pop Audio Hygiene Skill

## Core Principles
Every audio discontinuity (click, pop, or zipper artifact) comes from an instantaneous step change in waveform amplitude, filter state, or parameter value. NeuroMod enforces zero-click guarantees across both C++ and WebAudio engines:

### 1. Transport Play / Pause / Stop
- **C++ (`PluginProcessor.cpp`)**:
  - `stopAllVoices()` initiates a **6 ms linear fade-out** across `masterBuf` and all 7 auxiliary stem buses before `killAllVoicesOnAudioThread()` and `masterFilter.reset()`.
  - Playback start (`fadeInRequested` or `!lastBlockWasPlaying && isNowPlaying`) initiates a **4 ms linear fade-in**.
- **WebAudio (`AudioKillSwitch.ts`)**:
  - `muteAllOutput(0.010)` ramps `Tone.getDestination().volume` to `-60 dB` over 10 ms before setting `mute = true`.
  - `unmuteAllOutput(0.008)` cancels pending mute timers and ramps back to `0 dB` over 8 ms.

### 2. Synth Voices & Retriggering
- **Guard Filter Resets**: Never call `filter.reset()` when `isVoiceActive()` is true during retriggering (`NeuroReeseVoice`, `LiquidVerveVoice`, `SubLock808Voice`).
- **Onset Micro-Fades**: Apply a 24–32 sample linear onset ramp (`kOnsetFadeSamples`) on note start (`NeuroReeseVoice`, `LiquidVerveVoice`, `SubLock808Voice`) and enforce a minimum `0.5 ms` attack floor in `DrumSamplerVoice`.
- **Break Slicer**: `SpectralBreakSlicer` uses 32-sample raised-cosine `MicroFadeLookup` on onset, choke, and slice-end boundaries.

### 3. Voice Stealing, Choke Groups & Parameter Smoothing
- **Never hard-cut active WebAudio sources**: Always ramp `GainNode.gain` to `0.0001` over `6–10 ms` before calling `source.stop(t + 0.008)` (`DnbSamplerEngine.ts`, `DnbSoundSynthesizer.ts`).
- **Anti-zipper modulation**: Smooth per-sample drive/cutoff/FX parameters (`smoothedDrive`, `smoothedMasterCutoff`, Tone.js `.rampTo(val, 0.015)` in `AudioEffectsEngine.ts` and `DnbSoundSynthesizer.ts`).

## Verification
Run `pwsh -File scripts/run-harness.ps1` to verify Suite 6 (Play/Stop anti-click micro-fade), Phase 4 DSP, and Vitest `AudioKillSwitch Anti-Click Ramp` tests.
