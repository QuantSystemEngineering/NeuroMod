---
name: source-direct-breakbeat-and-hardware-craft
description: >-
  Domain DSP, breakbeat programming, and dark jungle/drumfunk mixing skill modeled on
  Source Direct (Jim Baker & Phil Aslett) and 1990s hardware studio technology
  (Akai S950/S3000XL samplers, Mackie CR1604/24-8 console overdrive, Atari 1040ST MIDI timing,
  Roland JV-1080/E-mu Orbit 9090 dystopian pads). Use when designing breakbeat micro-editors,
  vintage sampler coloration DSP, console bus saturation, or dark cinematic DNB arrangements in NeuroMod.
---

# Source Direct Breakbeat & 90s Hardware Craft

This skill translates the production philosophy and studio technology of **Source Direct** (Metalheadz, Good Looking, Certificate 18, Science, Odysee) into concrete C++ DSP designs, breakbeat slicing workflows, and mixing chains inside NeuroMod GDAW.

For concrete parameter recipes and bus-routing templates, see [source-direct-presets-and-chains.md](./references/source-direct-presets-and-chains.md).

---

## 1. Five Core Pillars of the Source Direct Sound

### Pillar A: Surgical Breakbeat Micro-Editing & Phase Camouflage
Source Direct treated classic funk breaks (*Amen*, *Think*, *Apache*, *Soul Pride*) as raw clay mapped hit-by-hit across sampler keygroups at **160–175 BPM**:
- **Per-Slice Sculpting**: Every slice needs independent **start-point offset**, **tight amplitude decay envelope**, **micro-pitch shift**, and **velocity-to-filter/decay** mapping.
- **Phase Camouflage**: Prevent muddy double-transients when layering breaks by:
  1. Anchoring a tight, quantized electronic kick/snare backbone (Ch 10 / Ch 11) beneath a swung, chopped acoustic break (Ch 12 `BreakSlicerPro` / `SpectralBreakSlicer`).
  2. High-passing the acoustic break around 110–140 Hz (or carving its kick slice) while shortening slice decays so ghost snares and rides interlock cleanly.
- **Rolling Momentum & Stuttering Turnarounds**: Build 8/16/32-bar turnaround fills using rapid 1/16 and 1/32T snare/hat slice re-triggers with progressive pitch/decay ramps and micro-timing swing rather than static loops.

### Pillar B: Vintage Hardware Sampler Coloration (Akai S950 / S3000XL)
Replicate the punch, midrange focus, and aliasing character of 12-bit / low-rate hardware samplers in zero-alloc C++ DSP:
- **Bit-Depth & Sample-Rate Reduction**: Offer switchable **12-bit quantization** (4096 steps, optional TPDF dither toggle) and **variable internal sample-rate hold** (e.g., 16 kHz / 22 kHz / 26.3 kHz) *before* a warm 12 dB/oct resonant low-pass filter to capture authentic S950 crunch and natural high-frequency roll-off.
- **Mono Break Focus**: Sum core chopped breaks to mono (or narrow stereo < 20% below 400 Hz) so they hit like a single physical hardware output.
- **Metallic Pitch-Up & Vintage Time-Stretch**: Allow pitching breaks up +3 to +7 semitones without modern formant smoothing, plus optional cyclic-grain "Akai cyclic stretch" artifacts for risers and eerie metallic snares.

### Pillar C: The Mixing Desk as an Instrument (Mackie CR1604 / 24-8)
NeuroMod's **8 discrete output buses** directly mirror the multi-out Akai → Mackie console topology:
- **Preamp Overdrive & Bus Glue**: Drive discrete Drum (Buses 1–3) and Bass (Buses 4–5) strips into asymmetric soft-clipping (`fastTanh` / 4× oversampled waveshaping) with subtle mid-range preamp warmth before summing to the Master Bus.
- **Controlled Headroom**: Keep analog-style saturation musical by applying 4× oversampling on non-linear stages (`ChebyshevWavefolder::processSample4x` / `NeuroReeseVoice` pattern) to eliminate harsh digital aliasing while preserving punch.

### Pillar D: Cinematic Sci-Fi Brutalism & Negative Space
Contrast is everything—never fill every bar with dense chords:
- **Foreground (Stark & Dry)**: Aggressive, dry, upfront midrange breaks + pure, weighty sub-bass pulses (`SubLock808Voice`, 40–55 Hz fundamental, mono below 120 Hz, kick-trough phase locked).
- **Background (Deep & Dystopian)**: Eerie sci-fi pads, dark strings, and noir film textures (`LiquidVerveVoice` / JV-1080 & E-mu Orbit 9090 aesthetic) pushed far back using **dark, high-frequency-damped plate/hall reverb** (`AUX 2`, LP damping ~2.5–4 kHz) and filtered ping-pong delays (`AUX 3`).
- **Negative Space**: Leave deliberate 1–4 beat pockets of silence or sub-only emptiness before drops and switch-ups to maximize tension.

### Pillar E: Hardware Timing & Unpredictable Arrangement
- **Rock-Solid Timing (Atari 1040ST Ethos)**: Preserve sample-accurate MIDI scheduling in `processBlock()` and avoid sloppy UI-thread jitter.
- **Dynamic Switch-Ups**: Keep the dancefloor guessing with sudden halftime drops, stripped-back break-only bars, and evolving micro-edits across 16-bar phrases.

---

## 2. Mapping to NeuroMod Subsystems

| Source Direct Element | NeuroMod C++ / UI Target |
| :--- | :--- |
| Multi-out Akai Break Slicer | `Source/Modules/Synth/BreakSlicerPro.h`, `Source/DSP/SpectralBreakSlicer.h` (Ch 12, Bus 3) |
| Electronic Backbone Drums | `Source/Modules/Synth/DrumSamplerVoice.h` (Ch 10 Kick Bus 1, Ch 11 Snare Bus 2) |
| Deep Sub-Bass Pulses | `Source/Modules/Synth/SubLock808Voice.h` (Ch 1, Bus 4, Kick-ducked) |
| Dark Reese / Growl Stabs | `Source/Modules/Synth/NeuroReeseVoice.h` (Ch 2, Bus 5, 4× oversampled saturation) |
| Dystopian Sci-Fi Pads | `Source/Modules/Synth/LiquidVerveVoice.h` (Ch 3/4, Bus 6/7) → `AUX 2` Dark Reverb |
| Mackie Desk Overdrive & Glue | `Source/DSP/AuxBusProcessor.h` (`AUX 1` Crush/Tape, `AUX 4` 180 Hz Spectral Unmasking) |
| Micro-Edited Arrangement | `MidiArrangeView2.tsx`, `TrackGenerationModal`, `TimelineBranchStore.ts` |

---

## 3. Verification Checklist (DSP & Sound Design)

When implementing Source Direct-inspired DSP modes or breakbeat features:
- [ ] **RT-Safety**: Zero heap allocations or locks in `BreakSlicerPro`, `SpectralBreakSlicer`, and console saturation stages.
- [ ] **Anti-Click**: Apply 24–32 sample onset micro-fades on every chopped break slice so aggressive start-point offsets never click.
- [ ] **Aliasing Hygiene**: Intentional sampler rate-reduction runs *before* the sampler LP filter; console overdrive uses 4× oversampling so harmonics stay warm rather than brittle.
- [ ] **Harness Check**: Verify via `.\harness.bat check` and render an audition clip via `dsgnrg-cli.exe` or `OfflineRenderer` to confirm low-end phase integrity and transient snap.
