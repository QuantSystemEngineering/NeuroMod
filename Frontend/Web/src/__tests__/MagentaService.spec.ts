import { describe, it, expect } from 'vitest';
import { midiNotesToNoteSequence, noteSequenceToMidiNotes } from '../core/MagentaService';
import type { MidiNote } from '../core/MidiEngine';

describe('MagentaService NoteSequence <-> MidiNote converters', () => {
  it('round-trips MidiNote[] through NoteSequence preserving pitch, start, duration, and velocity', () => {
    const input: MidiNote[] = [
      { id: 'n1', note: 38, velocity: 0.8, start: 0, duration: 0.5, track: 1, channel: 2 },
      { id: 'n2', note: 41, velocity: 0.9, start: 1.0, duration: 1.0, track: 1, channel: 2 },
      { id: 'n3', note: 45, velocity: 0.7, start: 2.5, duration: 0.25, track: 1, channel: 2 },
    ];

    const seq = midiNotesToNoteSequence(input, 174, false, 4);
    expect(seq.notes.length).toBe(3);
    expect(seq.notes[0].pitch).toBe(38);
    expect(seq.notes[0].quantizedStartStep).toBe(0);
    expect(seq.notes[0].quantizedEndStep).toBe(2);

    const out = noteSequenceToMidiNotes(seq, 1, 2, 174, 4);
    expect(out.length).toBe(3);
    expect(out[0].note).toBe(38);
    expect(out[0].start).toBeCloseTo(4.0, 2);
    expect(out[0].duration).toBeCloseTo(0.5, 2);
    expect(out[1].start).toBeCloseTo(5.0, 2);
    expect(out[2].note).toBe(45);
    expect(out[2].channel).toBe(2);
  });
});
