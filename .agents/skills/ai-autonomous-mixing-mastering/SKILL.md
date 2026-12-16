---
name: ai-autonomous-mixing-mastering
description: Automated mixing heuristics, LUFS loudness targeting, dynamic sidechain unmasking, and true-peak limiting for DNB and electronic music in NeuroMod.
---

# AI Autonomous Mixing & Mastering Skill

## 🎯 Purpose
Provides audio engineering rules, target curves, and DSP chains for autonomous mix balancing and mastering in NeuroMod.

---

## 🎛️ Loudness Targets & Standards

1. **Target Loudness Profiles**:
   - **Streaming Standard**: `-14.0 LUFS` ($\pm 0.5\text{ LUFS}$ integrated), `-1.0 dBTP` True-Peak ceiling.
   - **Club / DJ DNB Standard**: `-6.0` to `-7.5 LUFS` integrated, `-0.1 dBTP` True-Peak ceiling, dynamic range factor 4–6 dB.
   - **SoundCloud / Bandcamp**: `-9.0 LUFS` integrated.

2. **Frequency Unmasking Rules (Kick vs. Sub)**:
   - **Kick Fundamental**: 50 Hz – 65 Hz.
   - **Sub Fundamental**: 35 Hz – 55 Hz.
   - When Kick triggers: Apply high-speed dynamic EQ dip (-3 dB to -6 dB) on the Sub at the Kick fundamental for 40ms–80ms.
   - Low-cut all non-bass tracks (Pads, Leads, FX, Snares) with an 18 dB/oct high-pass filter at 100 Hz – 120 Hz to protect low-end headroom.

3. **Master Chain Topology**:
   $$\text{Summed Mix} \to \text{Linear-Phase High-Pass (25Hz)} \to \text{Stereo Imager (<120Hz Mono)} \to \text{Glue Bus Compressor} \to \text{4x Oversampled True-Peak Limiter}$$

