import { describe, it, expect } from 'vitest';
import {
  MIDI_MIN,
  MIDI_MAX,
  MIDI_OCTAVE_MIN,
  MIDI_OCTAVE_MAX,
  clampMidiNote,
  midiFromOctave,
  octaveFromMidi,
  formatMidiNoteName,
  computeStandardMidiRange,
} from '../core/MidiPitchRange';

describe('UX-P8-001: Standard MIDI 0-127 (C-1 to G9) Pitch Range', () => {
  it('1. Maps C-1 = 0, C4 = 60, G9 = 127 accurately', () => {
    expect(midiFromOctave(-1)).toBe(0);
    expect(midiFromOctave(4)).toBe(60);
    expect(octaveFromMidi(0)).toBe(-1);
    expect(octaveFromMidi(60)).toBe(4);
    expect(octaveFromMidi(127)).toBe(9);
    expect(formatMidiNoteName(0)).toBe('C-1');
    expect(formatMidiNoteName(60)).toBe('C4');
    expect(formatMidiNoteName(127)).toBe('G9');
  });

  it('2. Strictly clamps out-of-range pitches to [0..127]', () => {
    expect(clampMidiNote(-24)).toBe(MIDI_MIN);
    expect(clampMidiNote(144)).toBe(MIDI_MAX);
    expect(MIDI_OCTAVE_MIN).toBe(-1);
    expect(MIDI_OCTAVE_MAX).toBe(9);
  });

  it('3. Full 128-note range spans exact [0..127] (C-1–G9) without overflow', () => {
    const full = computeStandardMidiRange(2, 11, true);
    expect(full.startMidi).toBe(0);
    expect(full.endMidi).toBe(127);
    expect(full.endMidi - full.startMidi + 1).toBe(128);
    expect(full.label).toBe('C-1–G9');
  });

  it('4. Multi-octave window near top never exceeds MIDI 127 (G9)', () => {
    const high = computeStandardMidiRange(8, 4);
    expect(high.startMidi).toBeGreaterThanOrEqual(0);
    expect(high.endMidi).toBeLessThanOrEqual(127);
    expect(high.label).toBe('C6–G9');
  });
});
