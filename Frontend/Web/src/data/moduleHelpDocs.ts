export interface ModuleHelpEntry {
  id: string;
  title: string;
  category: 'Core DAW' | 'Mixing & FX' | 'Synthesis & Sampling' | 'AI & Automation';
  signalFlow: string;
  summary: string;
  steps: string[];
  shortcuts: string[];
}

export const MODULE_HELP_DOCS: readonly ModuleHelpEntry[] = [
  {
    id: 'arranger-audio',
    title: '1. Arranger & Audio Tracks (WAV/MP3/FLAC)',
    category: 'Core DAW',
    signalFlow: 'UI Clips & Dropped MP3/WAV -> AudioTrackEngine (C++ RT Track 7) + MIDI Sequence -> PluginProcessor',
    summary: 'Timeline for both MIDI clips and dedicated Stereo/Mono Audio Tracks with 1:1 bar/beat grid parity.',
    steps: [
      'Click "+ Audio Track" in the toolbar to add a dedicated Stereo/Mono Audio Track lane.',
      'Drag & drop any .mp3, .wav, .flac, .ogg, .aiff, or .m4a file onto the Arranger (or click "+ MP3/WAV" on the track header).',
      'Drag clip headers to move, drag edges to trim, drag fade handles for anti-click fades, or toggle W (Warp) / Rate / Pitch.',
      'Double-click any MIDI clip to open the Piano Roll; press Alt+1..4 to open the resizable Bottom Dock while keeping the timeline visible.',
    ],
    shortcuts: ['Space: Play/Pause', 'Ctrl+E: Split at Playhead', 'Ctrl+J: Consolidate', 'Alt+1..4: Bottom Dock'],
  },
  {
    id: 'mixer-aux',
    title: '2. 8-Track Mixer, Pan & 4-Bus AUX FX',
    category: 'Mixing & FX',
    signalFlow: 'Track Voices -> 8-Slot VST -> Channel EQ -> Pre/Post Aux Tap -> Smoothed Vol + Cos/Sin Pan + Mute/Solo -> Master + MONO',
    summary: 'Zero-allocation C++ 8-track mixing console with constant-power stereo pan and 4 real stereo Aux Return FX busses.',
    steps: [
      'Adjust Track Volume faders and Bipolar Pan sliders (double-click any slider to reset to 0 dB / Center).',
      'Turn up 1 CRUSH (Tape Saturation), 2 REV (Lush Reverb), 3 DLY (Tempo 1/8D Ping-Pong Delay), or 4 SC (Kick/Snare Sidechain Duck) sends.',
      'Enable "FX Tracks" in the bottom toggle bar to control each AUX Return fader, Mute/Solo, and FX parameter (Drive/Decay/Feedback/Dip Depth).',
      'Use Master DIM (-20 dB) and MONO buttons to check club mono phase compatibility.',
    ],
    shortcuts: ['Alt+2: Docked Mixer', 'Right-Click S: Exclusive Solo', 'Double-Click Pan: Center'],
  },
  {
    id: 'channel-eq',
    title: '3. 4-Band Channel EQ & Live Spectrum/Waveform',
    category: 'Mixing & FX',
    signalFlow: 'Track Bus -> ChannelStripEq (64-sample anti-zipper biquads + Phase Ø) -> TelemetryFifo (dB Log-FFT + Waveform)',
    summary: 'Logic-style 4-band parametric EQ (HPF, Low Shelf, Mid Bell, High Shelf, Phase Invert) with real-time dB spectrum & live sound wave.',
    steps: [
      'Click any track EQ thumbnail in the Mixer or Left Inspector (Alt+I) to open the floating Channel EQ window.',
      'Watch the log-frequency dB spectrum (-72 dB..0 dB) and peak-hold trace aligned directly to the 50–10k Hz grid.',
      'Toggle "∿ Wave" to show/hide the live time-domain oscilloscope sound wave behind the EQ curve.',
      'Use factory DNB presets (Sub Clean, Kick Punch, Reese Scoop, Air Shelf) or toggle Ø Phase to fix kick/sub cancellation.',
    ],
    shortcuts: ['Alt+I -> Click EQ: Open Channel EQ'],
  },
  {
    id: 'vst-host',
    title: '4. 8-Slot VST3 / LV2 Plugin Host & PDC',
    category: 'Mixing & FX',
    signalFlow: 'Track Bus -> PluginHostManager (8 Lock-Free Slots S1..S8, PDC Latency Aligned) -> Channel EQ',
    summary: 'Crash-safe out-of-process 64-bit VST3 & LV2 host supporting up to 8 insert plugins per track with XML state persistence.',
    steps: [
      'Click "+ VST3 / LV2" on a Mixer strip or drag any plugin row directly from the Plugin Browser onto a Mixer channel strip.',
      'Click "Scan Plugins" to index C:\\Program Files\\Common Files\\VST3 & LV2 safely via NeuroModPluginScanner.exe.',
      'Use "Browse .vst3..." to select either a .vst3/.lv2 bundle folder or plugin file directly.',
      'Pick any target slot S1–S8 in the visual Insert Rack and double-click a plugin to load it immediately.',
    ],
    shortcuts: ['Double-Click Plugin: Load', 'Drag Plugin -> Mixer Strip: Auto-Assign Free Slot'],
  },
  {
    id: 'sampler-studio',
    title: '5. Sampler Studio & Break Slicer Pro',
    category: 'Synthesis & Sampling',
    signalFlow: 'WAV/FLAC/MP3 Sample Buffer -> Transient Slicer (S1..S16) -> Ch 12 MIDI Trigger -> Breaks Out Bus',
    summary: 'Multi-mode DNB sampler (OneShot, Break Slicer, Chromatic) with mirrored peak+RMS PCM waveform and clickable transient slices.',
    steps: [
      'Select a channel pad (Kick, Snare, Breaks Slicer, Sub, Reese) and choose OneShot, Slice, or Chromatic mode.',
      'Click directly on any slice region (S1–S16) in the SAMPLE PCM WAVEFORM & TRANSIENT SLICE STRIP to audition it.',
      'Use Reverse Slice, Pitch, Start Offset, and Decay controls to sculpt classic jungle/neurofunk break chops.',
    ],
    shortcuts: ['Click Waveform Slice S1..S16: Instant Audition'],
  },
  {
    id: 'hex-tracker',
    title: '6. Hex Tracker (Live MIDI Clip Sync)',
    category: 'Core DAW',
    signalFlow: 'QWERTY Note Entry -> TrackerEngine (64-Row 16th Grid) -> Live Sync -> Arranger MIDI Clips + C++ Sequence',
    summary: 'Renoise/Polyend-style 64-row pattern tracker with QWERTY piano entry and live bidirectional sync to Arranger MIDI clips.',
    steps: [
      'Click inside the Tracker grid and navigate with Arrow keys.',
      'Type notes directly on your QWERTY keyboard (Z,S,X,D,C,V,G,B,H,N,J,M = lower octave; Q,2,W,3,E,R... = upper octave).',
      'Use Shift+Up/Down to transpose a note by semitones, Delete/Backspace to clear, and OCT -/+ to change octave.',
      'With "● LIVE CLIP SYNC" enabled, every edit immediately updates the corresponding Arranger MIDI clips and C++ playback.',
    ],
    shortcuts: ['Z..M / Q..U: Enter Notes', 'Shift+Up/Down: Transpose ±1st', 'Del: Clear Cell'],
  },
  {
    id: 'synfire-harmony',
    title: '7. Synfire Harmony & PhraseFactory',
    category: 'AI & Automation',
    signalFlow: 'HarmonicContainer[] -> Voice-Leading Solver + PhraseFactory Rhythm/Contour Zip -> Multi-Track MIDI Clips',
    summary: 'Symbolic harmonic progression builder with Markov chord suggestions and rhythm/melody decoupling.',
    steps: [
      'Build or edit chord blocks in the Harmonic Progression canvas (or Master Harmonic Lane in the Arranger).',
      'Use Markov Tension suggestions (Low Resolution / Medium Roller / High Tension) to extend progressions.',
      'Zip any RhythmProfile with any PitchContour in PhraseFactory and inject directly into Bass/Pad/Lead tracks.',
    ],
    shortcuts: ['Alt+Up/Down (Piano Roll): Diatonic Scale Transpose'],
  },
  {
    id: 'ai-suite',
    title: '8. AI Suite (Orchestrator, Composer, Auto-Mix, Magenta)',
    category: 'AI & Automation',
    signalFlow: 'Symbolic AI / TF.js Magenta -> MIDI Tracks + C++ Mixer EQ/Vol/Aux RPCs -> Native Audio Engine',
    summary: 'Hybrid symbolic + neural AI co-pilot spanning 15-genre full-song orchestration, chord/bass continuation, and LUFS auto-mixing.',
    steps: [
      'Use AI Orchestrator to generate full 32–256 bar arrangements across 15 genres (Neurofunk, Liquid, Jungle, Techno, Trap).',
      'Use AI Assistant & Magenta (ImprovRNN, MusicVAE, GrooVAE) for chord-conditioned continuations, clip morphing, and drum humanizing.',
      'Run AI Master / Auto-Mix in the Mixer to target -6.8 LUFS (Club DNB) or -14 LUFS (Streaming) with Kick-Sub unmasking.',
    ],
    shortcuts: ['Shift+Click Track Gen: Instant Re-roll'],
  },
  {
    id: 'live-looper',
    title: '9. 8-Slot Live Looper & 30s Retro-Grab',
    category: 'Synthesis & Sampling',
    signalFlow: 'Master Audio -> Lock-Free LiveLooperEngine (8 Stereo Slots + 30s Ring Buffer) -> Bounce to Audio Track',
    summary: 'Beat-quantized 8-slot stereo performance looper with half/double speed, reverse, and 30-second retrospective capture.',
    steps: [
      'Press Alt+4 to open the Live Looper in the Bottom Dock.',
      'Click Rec/Overdub/Play on any slot or hit Retro-Grab (1/2/4/8 bars) after jamming to capture what you just played.',
      'Bounce any finished loop slot directly into a timeline Audio Track clip.',
    ],
    shortcuts: ['Alt+4: Toggle Live Looper Dock'],
  },
  {
    id: 'headless-export',
    title: '10. Headless CLI, MCP Server & 24-Bit Stem Export',
    category: 'Core DAW',
    signalFlow: 'dsgnrg-cli.exe / OfflineRenderer -> 24-bit Multi-Track WAV Stems + Master WAV + Type-1 MIDI',
    summary: 'Non-realtime offline stem bouncing, standalone CLI automation, and Model Context Protocol (MCP) AI agent control.',
    steps: [
      'Press Ctrl+K and type "Export Stems" to render 8 discrete 24-bit WAV stems + Master.',
      'Use dsgnrg-cli.exe --generate --export-wav out.wav for automated headless rendering.',
      'Run test_mixer_and_dsp.exe --audible-wav build/mixer_audible_test.wav to generate a 14s audible DSP verification showcase.',
    ],
    shortcuts: ['Ctrl+K -> Export: Quick Bounce / Stem Modal'],
  },
];
