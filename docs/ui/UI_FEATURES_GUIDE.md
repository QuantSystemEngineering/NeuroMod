# NeuroMod UI Features & Components Guide

All UI views live under `Frontend/Web/src/components/` and communicate with C++ via `Frontend/Web/src/core/JuceBridge.ts` and `MidiEngine.ts`.

| Workspace / Modal | Component(s) | Key Capabilities |
|---|---|---|
| **Global Transport & Header** | `App.tsx` | Play/Pause, Stop, Rewind, `BAR.BEAT` readout, BPM control, Automation Write Arm (`Touch`/`Latch`/`Write`), Undo/Redo, collapsible side panels. |
| **NeuroMod-Style Arranger** | `MidiArrangeView2.tsx`, `ClipInspectorPanel.tsx`, `ArrangerBrowserPanel.tsx` | Multi-clip containers, loop brackets, Object vs. Time selection (`Ctrl+T`), split (`Ctrl+E`), crop (`[`/`]`), consolidate (`Ctrl+J`), transpose, velocity scaling, DNB Groove DNA, drag-and-drop from Library Vault. |
| **Piano Roll & Harmonic Lane** | `MidiArrangeView2.tsx`, `HarmonicProgressionCanvas.tsx` | Multi-note drag/resize, velocity ramp painting, translucent ghost notes, scale-degree transposition (`Alt+Up/Down`), chord stamper (`+3rd/+5th/+7th/+9th`), tension pitch-class coloring, Master Harmonic Lane, PhraseFactory (`zipPhrase`). |
| **8-Track + 4-AUX Console** | `DnbMixer.tsx`, `VstPluginBrowserModal.tsx`, `AutoMixMasterModal.tsx` | 8 DNB channel strips, 4 AUX FX sends/returns, subgroup bussing (Drum/Bass/Synth/Master), multi-out DAW routing, VST3 plugin browser & loader, AI Auto-Mix/Master LUFS profiles. |
| **Synth Lab & Sampler Studio** | `SoundDesignPanel.tsx`, `SamplerStudio.tsx` | Live oscilloscope, Serum-style WT/FM controls, 16-slice Break Slicer waveform with transient markers & `S1..S16` audition buttons. |
| **Hex Tracker** | `TrackerMatrixView.tsx` | 64-line pattern matrix (Note, Instrument, Hex Velocity, Effect) with live playhead follow and bidirectional Arranger/C++ sync. |
| **Library Vault & Templates** | `LibraryBrowser.tsx`, `GenreTemplateModal.tsx` | Fuzzy search across Drum Kits, Synth Presets, and MIDI Grooves; 15-genre full-song (up to 256-bar) templates. |
| **AI & Export Modals** | `AiComposerAssistant.tsx`, `AiOrchestratorModal.tsx`, `StemExportModal.tsx`, `ReaperSyncPanel.tsx` | Natural-language chord/track generation, autonomous full-song orchestration, 24-bit WAV stem export with progress bar, live Reaper WebSocket sync. |
