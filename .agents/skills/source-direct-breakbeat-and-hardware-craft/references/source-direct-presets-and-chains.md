# Source Direct — Concrete NeuroMod Recipes & Signal Chains

Use these recipes when configuring NeuroMod via UI, C++ presets, or the `neuromod-daw` MCP server to achieve an authentic mid-90s dark jungle / drumfunk / techstep aesthetic.

---

## 1. Classic 170 BPM Dark Jungle / Drumfunk Routing

| Channel / Bus | Role | Key Settings |
| :--- | :--- | :--- |
| **Ch 10 (Bus 1: Kick)** | Tight Electronic Sub-Kick Anchor | Short punchy decay (90–140 ms), tuned to root key (48–55 Hz), triggers `AUX 4` 180 Hz unmasking + `SubLock808` phase lock. |
| **Ch 11 (Bus 2: Snare)** | Dry Crack Snare Layer | Tight 180–220 Hz body + crisp 2.5 kHz snap; moderate send to `AUX 1` (Parallel Crush). |
| **Ch 12 (Bus 3: Breaks)** | Chopped Amen / Think / Apache | Pitched +3 to +5 st, HPF @ 120 Hz, mono summed below 400 Hz, per-slice decay sculpted to 40–180 ms, micro-pitched ghost snares, heavy send to `AUX 1` (Mackie/Tape Crush). |
| **Ch 1 (Bus 4: Sub)** | Pure 808 Sine / Filtered Sub | Pure sine or subtle 2nd harmonic, mono, sustained root-to-minor-2nd / b6th tension slides, sidechain-ducked by Ch 10. |
| **Ch 2 (Bus 5: Reese)** | Sparse Dark Mid-Bass Stabs | Filtered saw/Reese with slow chaotic LFO on formant/notch filter; used sparingly as punctuation rather than wall-to-wall noise. |
| **Ch 3 (Bus 6: Pads)** | Dystopian Sci-Fi Pad (JV-1080 / Orbit style) | Minor / Phrygian / Dorian sustained clusters with slow filter sweep; heavy send (55–75%) to `AUX 2` (Dark Plate/Hall, LP damped @ 3.2 kHz). |
| **Ch 4 (Bus 7: Leads/FX)** | Noir Dialogue / Metallic Stabs | High-passed @ 350 Hz, routed heavily into `AUX 3` (1/8D Ping-Pong Filtered Delay) & `AUX 2`. |

---

## 2. Vintage Sampler Coloration Targets (DSP Spec)

When implementing or tuning **Akai S950 / S3000 Mode** on `BreakSlicerPro` or `AudioTrackEngine`:
- **S950 Grit Preset**: `12-bit`, `22.05 kHz` internal sample-rate hold, zero-order hold + 12 dB/oct resonant LP filter @ `8.5–11 kHz` (`Q = 0.85`), mono fold `100%`.
- **S3000XL Clean-Punch Preset**: `16-bit`, `32 kHz` internal sample-rate hold, gentle high-shelf air roll-off `-1.5 dB @ 10 kHz`, slight preamp soft-clip `+3 dB`.
- **Slice Micro-Fade**: Always enforce `24–32 samples` (~0.5–0.7 ms at 48 kHz) linear fade-in/out on slice boundaries to preserve transient snap without DC clicks.

---

## 3. Arrangement & Tension Architecture (64-Bar Blueprint)

1. **Bars 1–16 (Noir Intro)**: Dystopian pad + distant filtered 1/8D FX echoes + half-filtered percussion teaser; no full sub yet.
2. **Bars 17–32 (Drop 1 — Clinical Roll)**: Full mono-focused chopped break + dry electronic kick/snare + stark sub-bass pulses; pads drop out or recede to whisper level for maximum negative space.
3. **Bars 33–40 (Micro-Edit Escalation)**: Introduce 1/16–1/32T stuttering turnaround fills every 4 bars, micro-pitched ghost snares, and subtle chaotic modulation on break filter decay.
4. **Bars 41–48 (Breakdown — Abyssal Space)**: Strip drums to bare reverb tails and eerie sci-fi motif + 2-beat dead-silence breath before Drop 2.
5. **Bars 49–64 (Drop 2 — Switch-Up)**: Alternate break layer (e.g., Think/Apache over Amen) or halftime snare placement with darker Reese punctuation.
