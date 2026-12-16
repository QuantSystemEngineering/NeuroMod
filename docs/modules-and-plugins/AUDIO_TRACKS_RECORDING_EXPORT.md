# Audio Tracks, Recording, Stem Export, BPM Detector & Headless CLI

## 1. Native Audio Track Engine (`Source/Core/AudioTrackEngine.h`)
- Imports WAV/AIFF/FLAC/OGG/MP3 via `juce::AudioFormatManager`, generates 64-bin normalized waveform peak overviews (`peakOverview`), and publishes immutable triple-buffered snapshots.
- `renderBlock(playheadSample, destBuffer)` mixes overlapping unmuted clips with linear fade-in/out ramps and clip gain with **zero locks and zero heap allocations**.
- **IPC**: `importAudioClip`, `getAudioClips`, `removeAudioClip`.

## 2. Lock-Free Recording Engine (`Source/Core/RecordingEngine.h`)
- **MIDI & Audio Capture**: `juce::AbstractFifo` SPSC ring buffers (`kMidiRingCapacity = 4096`, `kAudioRingCapacity = 131072`) capture live MIDI and stereo audio on the RT thread with zero allocations.
- **Take Commit**: `stopRecording` drains captured stereo audio and inserts it as a new `AudioClip` in `AudioTrackEngine`.
- **Metronome**: `renderMetronomeOnAudioThread()` synthesizes sample-accurate 1200 Hz downbeat and 800 Hz beat clicks.
- **IPC**: `setRecordArmed`, `setMetronomeEnabled`, `startRecording`, `stopRecording`.

## 3. Offline Stem Renderer (`Source/Export/OfflineRenderer.{h,cpp}`)
- Fast-bounce multi-threaded WAV exporter (16/24/32-bit, 44.1–96 kHz, 15x–44x real-time) supporting Master WAV + 8 discrete stem WAVs with brickwall limiting (`-0.1 dBFS`), progress callbacks, and cancellation.

## 4. BPM & Chord Detector Plugin (`BPMChordDetector/`)
- Standalone & VST3 companion plugin performing real-time FFT spectral analysis, onset-based tempo tracking, and chord recognition.

## 5. Headless CLI & JSON-RPC Daemon (`Source/Headless/`)
- **`dsgnrg-cli.exe`**: Batch `--generate`, `--genre`, `--bpm`, `--bars`, `--load-break`, `--export-midi`, `--export-wav`, `--export-stems`, `--perf-test`, `--daemon --port 7890`, and `--rpc-stdio`.
- **Zero-UI Mode**: `NEUROMOD_HEADLESS=1` or `DSGNRG_HEADLESS=1` suppresses WebView2 creation for server/CI/sidecar runs.
