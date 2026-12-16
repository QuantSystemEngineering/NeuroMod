---
name: audio-tracks-and-recording
description: Wait-free native AudioTrackEngine clip playback, WAV/FLAC/MP3 audio import, lock-free MIDI/Audio RecordingEngine capture, and sample-accurate metronome workflows in NeuroMod.
---

# NeuroMod Audio Tracks & Recording Engine Skill

## Core Components
- **Audio Track Engine**: `Source/Core/AudioTrackEngine.h`
  - Message-thread `importAudioFile(file, trackIndex, startSample, outError)` decodes WAV/AIFF/FLAC/OGG/MP3 via `juce::AudioFormatManager`, builds a 64-bin `peakOverview` for Arranger waveform UI, and publishes an immutable triple-buffered RT snapshot.
  - Audio-thread `renderBlock(playheadSample, destBuffer)` mixes overlapping unmuted clips with linear fade-in/fade-out ramps and clip gain with **zero locks and zero heap allocations**.
- **Recording Engine**: `Source/Core/RecordingEngine.h`
  - Lock-free `juce::AbstractFifo` SPSC ring buffers for both live MIDI (`captureMidiOnAudioThread` -> `drainRecordedMidi`) and live stereo Audio (`captureAudioOnAudioThread` -> `drainRecordedAudio`).
  - Sample-accurate `renderMetronomeOnAudioThread(playheadSample, sampleRate, bpm, destBuffer)` synthesizing 1200 Hz downbeat and 800 Hz beat clicks.

## Integration Checklist
- Always capture audio input in `PluginProcessor::processBlock()` **before** clearing output buses.
- Commit drained recorded audio buffers directly into `audioTrackEngine.addBufferClip(...)` on the message thread.
- Register WebView2 IPC handlers in `Source/WebPluginEditor.h` (`importAudioClip`, `getAudioClips`, `setRecordArmed`, `setMetronomeEnabled`, `startRecording`, `stopRecording`).
