# End-to-End Music Production Workflows

## 1. Rapid Full-Track DNB Production Workflow
```mermaid
flowchart LR
    A["1. Pick Genre Template or AI Orchestrator"] --> B["2. Edit Harmonic Progression (NeuroMod Harmonic Lane)"]
    B --> C["3. Generate / Re-roll Tracks (GEN / Shift+Click)"]
    C --> D["4. Refine Clips & Piano Roll (Groove DNA, Split, Consolidate)"]
    D --> E["5. Load Break Sample / Per-Track VST3s / Audio Clips"]
    E --> F["6. Record Live MIDI/Audio + Automation (Touch/Latch/Write)"]
    F --> G["7. AI Auto-Mix/Master (Club DNB or Streaming LUFS)"]
    G --> H["8. Export 24-bit Master & 8 Stems or Sync to Reaper"]
```

## 2. Step-by-Step Producer Guide
1. **Start from Structure**: Open `🎼 Song Templates` or `🤖 AI Orchestrator`, choose a genre (e.g., *Neurofunk Heavyweight 174 BPM*), bar length, and energy curve.
2. **Shape Harmony**: Open `🎼 NeuroMod Harmony` (or double-click the Master Harmonic Lane in Arranger) to adjust chords, use Markov tension suggestions, and zip rhythmic/melodic vectors in `PhraseFactory`.
3. **Iterate Per Track**: Click `GEN` on any track header (`Shift+Click` for instant re-roll) to regenerate drums, sub-locked bass, or arps non-destructively at the playhead.
4. **Slice Breaks & Import Audio**: Load custom WAV/FLAC breaks in `SamplerStudio` (`BreakSlicerPro`) or import timeline audio clips via `AudioTrackEngine`.
5. **Host Third-Party VST3s**: Open `VstPluginBrowserModal` on any track (`0..6`) or Master to insert third-party synths/FX with automatic PDC and project state saving.
6. **Mix, Master & Bounce**: Use `DnbMixer` + `AI Master` to match target LUFS, then open `StemExportModal` to bounce 24-bit WAV stems or push directly to Reaper via `ReaperSyncPanel`.
