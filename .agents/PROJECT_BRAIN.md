# Project Knowledge & Persistent Memory: DSGNRG RAIDEN ALIEN DNB DAW / VST3

## 🧠 Core Philosophy & Directives
1. **Always Remember, Log & Retain Context**:
   - Every architectural transition, decision, and milestone must be preserved across sessions.
   - Project progress is continuously reflected in [`TODO.md`](file:///g:/ANITGRAVITY_PROJECTS/DSGNRG_DNB_MIDI_VST3/TODO.md), [`PROJECT_SUMMARY.md`](file:///g:/ANITGRAVITY_PROJECTS/DSGNRG_DNB_MIDI_VST3/PROJECT_SUMMARY.md), and this memory bank.
2. **Brainstorm & Product Strategy**:
   - Proactively brainstorm audio technology, competitive positioning, monetization/distribution, and sound design workflows.
3. **Skill & Workflow Development**:
   - Codify repetitive tasks (JUCE C++ building, WebBrowserComponent bridging, DSP voice expansion) into structured, repeatable patterns.

---

## 🏗️ Architecture Blueprint (Option C - Hybrid C++ & React VST3/Standalone)
- **Frontend / UI**:
  - React 18, TypeScript, Tailwind CSS, Lucide icons, Framer Motion, HTML5 Canvas.
  - Rendered natively inside JUCE via `juce::WebBrowserComponent` (Windows WebView2 / Edge Chromium engine).
  - Development mode connects to Vite HMR (`http://localhost:3000`). Production mode embeds static `Frontend/Web/dist/index.html`.
- **C++ DSP & Native Engine**:
  - JUCE 8 framework (`juce_audio_processors`, `juce_dsp`, `juce_gui_extra`, `juce_osc`).
  - Zero-allocation real-time audio thread (`processBlock`).
  - Native synthesis voices:
    - **NeuroReeseVoice**: Multi-saw unison detune, dual formant vowels, waveshaping distortion.
    - **SubLock808Voice**: Transient drop, phase-aligned 808 sub, sidechain ducking.
    - **LiquidVerveVoice**: 8-voice polyphonic Moog ladder filter (24dB) with envelope sweeps.
- **Bi-directional Bridge**:
  - `window.__juce.getNativeFunction(...)` with JUCE 8 async completion callbacks (`NativeFunctionCompletion`).
  - Real-time note forwarding via `triggerNativeNote(channel, midiNote, velocity)` bypassing web garbage collection.

---

## 🎯 Commercial & Go-To-Market Brainstorming (Pricing & Launch Strategy)

### 1. Market Positioning & Niche Domination
- **The Value Proposition**: Most DAWs (Ableton, FL Studio, Logic) are generic horizontal tools. Raiden Alien DNB DAW is a **genre-hyper-focused specialized powerhouse** dedicated to Drum & Bass, Jungle, Neurofunk, and Breakbeat.
- **Competitors & Counterparts**:
  - *SubLab XL* ($70) – Sub bass only.
  - *Waveform Pro / Tracktion* ($149) – Modular DAW.
  - *Renoise* ($75) – Tracker-style break chopper (legendary in DNB).
  - *Audiotool / Soundation* – Web-only DAWs (suffer from audio dropouts, no VST3 hosting).
  - **Raiden Alien DNB DAW Advantage**: It is BOTH a **Standalone Desktop DAW** AND a **VST3 Instrument Plugin** inside Reaper/Ableton/FL Studio, with instant Amen break slicing, Reese vowel modulation, and AI groove generation.

### 2. Pricing Models
| Tier | Price Point | Positioning | Target Audience |
| :--- | :--- | :--- | :--- |
| **Intro / Early Bird** | **$49 – $59** | Launch promotion, building community momentum. | DNB producers on Reddit, Discord, YouTube. |
| **Standard Pro** | **$89 – $99** | Full standalone + VST3 bundle + Factory DNB Sample & Preset Bank. | Bedroom producers, semi-pros, Soundcloud beatmakers. |
| **Pro Suite / Deluxe** | **$129 – $149** | Includes ongoing AI pattern packs, signature neuro preset expansions, future VST3 updates. | Professional sound designers, touring artists. |

### 3. Payment Processing & Merchant of Record (MoR)
- **Lemon Squeezy / Paddle**:
  - **Why MoR is essential**: They act as the reseller, automatically handling global VAT/sales tax compliance in 100+ countries, invoice generation, fraud prevention, and local payment methods (PayPal, Apple Pay, credit cards).
  - No need to manage complex tax filings in Europe/US.

### 4. Promotion & Distribution Channels
1. **DNB Producer Communities**:
   - Subreddits: `r/dnb`, `r/edmproduction`, `r/jungle`.
   - Discords: DNB Academy, Let It Roll producer groups, Neurofunk grid forums (Dogs On Acid).
2. **Targeted YouTube Demo Content**:
   - 60-second TikTok / YouTube Shorts: "Making a filthy Neurofunk drop in 30 seconds with ReeseMorph".
   - BreakMutator demos: Slicing the Amen break in real time.
3. **KVR Audio & Plugin Boutique**:
   - Submit press release and listing to KVR Audio and Bedroom Producers Blog (BPB).
4. **Free "Lite" or Demo VST3**:
   - Give away a 2-track version (Kick + SubLock 808 + Amen Slicer) as a lead magnet to collect producer email addresses.

---

## 📋 Logged Verification Points
- Standalone `.exe` path: `build/DSGNRGMidiComposer_artefacts/Debug/Standalone/DSGNRG DNB Composer v2.0.exe` (26.4 MB)
- VST3 bundle path: `build/DSGNRGMidiComposer_artefacts/Debug/VST3/DSGNRG DNB Composer v2.0.vst3`
- Dev server task: `d03c32a9-f573-457c-a66e-7aeeb22881a8/task-9` (`http://localhost:3000/`)
