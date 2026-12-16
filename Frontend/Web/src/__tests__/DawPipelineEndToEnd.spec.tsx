import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { TrackerEngine } from '../core/TrackerEngine';
import { buildClipsFromTracks } from '../types/ArrangerClipTypes';
import { VstPluginBrowserModal } from '../components/VstPluginBrowserModal';
import { ModuleHelpDrawer } from '../components/ModuleHelpDrawer';
import { MODULE_HELP_DOCS } from '../data/moduleHelpDocs';
import { RotaryKnob } from '../components/controls/RotaryKnob';
import { Settings } from '../components/Settings';
import type { MidiTrack } from '../core/MidiEngine';

describe('NeuroMod End-to-End DAW Pipeline Tests', () => {
  it('1. Tracker -> MIDI Tracks -> Arranger Clips bidirectional note pipeline', () => {
    const initialTracks: MidiTrack[] = [
      { id: 'trk-kick', name: 'Kick', channel: 10, color: '#ef4444', volume: 0.9, pan: 0, muted: false, solo: false, notes: [] },
      { id: 'trk-sub', name: 'Sub 808', channel: 1, color: '#6366f1', volume: 0.85, pan: 0, muted: false, solo: false, notes: [] },
    ];

    // Step 1: Convert MIDI tracks to 64-row Tracker pattern
    const pattern = TrackerEngine.midiTracksToPattern(initialTracks);
    expect(pattern.length).toBe(TrackerEngine.LINES_PER_PATTERN);

    // Step 2: Enter a note in row 4 (beat 1.0) on Track 1 (Sub 808)
    pattern[4].tracks[1] = { note: 41, instrument: 2, velocity: 0x70, effect: null };

    // Step 3: Convert back to MIDI tracks and build Arranger MIDI Clips
    const syncedTracks = TrackerEngine.patternToMidiTracks(pattern, initialTracks);
    const subNotes = syncedTracks[1].notes;
    expect(subNotes.some((n) => n.note === 41 && Math.abs(n.start - 1.0) < 0.01)).toBe(true);

    const clips = buildClipsFromTracks(syncedTracks);
    const subClip = clips.find((c) => c.trackId === 'trk-sub');
    expect(subClip).toBeDefined();
    expect(subClip?.notes.some((n) => n.note === 41)).toBe(true);
  });

  it('2. 8-Slot VST3/LV2 Plugin Browser renders S1 through S8 insert rack', () => {
    const html = renderToStaticMarkup(
      React.createElement(VstPluginBrowserModal, {
        isOpen: true,
        trackIndex: 0,
        trackName: 'Kick',
        tracks: [{ id: 'trk-kick', name: 'Kick', channel: 10 }],
        loadedPlugins: [],
        initialSlotIndex: 0,
        onClose: vi.fn(),
        onPluginLoaded: vi.fn(),
      })
    );

    expect(html).toContain('Insert Rack (8):');
    expect(html).toContain('S1');
    expect(html).toContain('S8');
    expect(html).toContain('Slot 8');
  });

  it('3. Diagnostics Debug Mode defaults to ON in Settings', () => {
    const html = renderToStaticMarkup(React.createElement(Settings));
    expect(html).toContain('Diagnostics Debug Mode');
    // Checkbox renders checked by default
    expect(html).toMatch(/Diagnostics Debug Mode[\s\S]*checked=""/);
  });

  it('4. SVG Arc RotaryKnob renders formatted readout and value arc', () => {
    const html = renderToStaticMarkup(
      React.createElement(RotaryKnob, {
        value: 1200,
        min: 20,
        max: 20000,
        mode: 'log',
        label: 'Cutoff',
        formatValue: (v) => `${Math.round(v)} Hz`,
        onChange: vi.fn(),
      })
    );

    expect(html).toContain('data-testid="rotary-knob"');
    expect(html).toContain('<svg');
    expect(html).toContain('Cutoff');
    expect(html).toContain('1200 Hz');
  });

  it('5. ModuleHelpDrawer documents all 10 DAW modules with signal flow and workflow steps', () => {
    expect(MODULE_HELP_DOCS.length).toBeGreaterThanOrEqual(10);
    const html = renderToStaticMarkup(
      React.createElement(ModuleHelpDrawer, { isOpen: true, onClose: vi.fn() })
    );
    expect(html).toContain('NeuroMod Module Guide');
    expect(html).toContain('Audio / Data Signal Flow');
    expect(html).toContain('Step-by-Step Workflow');
    expect(html).toContain('8-Slot VST3 / LV2 Plugin Host');
    expect(html).toContain('Hex Tracker');
  });
});
