---
name: jucyaudio-architecture-patterns
description: JUCE audio library management, SQLite sample indexing, working-set curation, cue-point/crossfade timeline editing, and export organization patterns learned from gersonkurz/jucyaudio for improving NeuroMod.
---

# JucyAudio Architecture Patterns for NeuroMod

Distilled from `https://github.com/gersonkurz/jucyaudio` (modern C++ / JUCE cross-platform audio library, mix editor, and playback engine) and adapted to NeuroMod's hybrid JUCE 8 + React DAW architecture.

## 1. SQLite-Backed Sample & Loop Vault Indexing
- **Pattern**: Index local sample libraries (WAV/FLAC/MP3/AIFF) in an embedded SQLite database with automatic backups, storing file path, duration, sample rate, key, ratings, play counts, and auto-detected BPM.
- **NeuroMod Application**:
  - Upgrade `LibraryVault.ts` / `ArrangerBrowserPanel.tsx` with a native C++ background scanner + SQLite cache so producers can search thousands of DNB breaks, kicks, snares, and Reese one-shots instantaneously by BPM, key, tag, or rating without re-decoding files on startup.

## 2. Working Sets & Rapid Curation Workflow
- **Pattern**: Provide lightweight, non-destructive **Working Sets** (temporary audition collections) so DJs/producers can shortlist candidate breaks, stems, and samples before dragging them into a project.
- **NeuroMod Application**:
  - Add a "Working Set / Shortlist" pin tray in `LibraryBrowser.tsx` and `SamplerStudio.tsx` for fast A/B auditioning of Amen/Think breaks and drum kits against the live 174 BPM transport.

## 3. Visual Timeline Cue Points & Crossfade Transitions
- **Pattern**: Pair waveform displays with explicit **Cue Point markers** and visual **crossfade envelopes** directly on audio clips.
- **NeuroMod Application**:
  - Extend `AudioTrackEngine.h` (`AudioClip`) with named cue markers and equal-power crossfade curves (`cos/sin`) between overlapping audio clips, rendered directly on the Arranger waveform lane.

## 4. Built-In Channel EQ/Reverb Presets & Export Folder Hygiene
- **Pattern**: Ship curated EQ/Reverb presets directly on channel strips and organize exported WAV/MP3 renders into structured, timestamped export folders.
- **NeuroMod Application**:
  - Keep `ChannelStripEq.h` + `ChannelEqModal.tsx` presets synchronized with `OfflineRenderer.cpp`, and auto-organize `StemExportModal` outputs into `<exports>/<project>_<timestamp>/` directories.
