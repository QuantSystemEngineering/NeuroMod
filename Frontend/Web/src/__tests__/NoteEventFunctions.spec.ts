import { describe, it, expect } from 'vitest';
import { NoteEventFunctions } from '../core/NoteEventFunctions';
import { MidiNote } from '../core/MidiEngine';

describe('Bitwig NoteEventFunctions Suite (Bitwig User Guide Chapter 11)', () => {
  const sampleNotes: MidiNote[] = [
    { id: 'n1', note: 60, velocity: 100, start: 0, duration: 1, track: 0, channel: 1 },
    { id: 'n2', note: 64, velocity: 90, start: 2, duration: 1, track: 0, channel: 1 },
    { id: 'n3', note: 67, velocity: 95, start: 4, duration: 1, track: 0, channel: 1 },
  ];

  it('1. Make Legato: Extends notes to meet subsequent note starts', () => {
    const selected = new Set(['n1', 'n2', 'n3']);
    const result = NoteEventFunctions.makeLegato(sampleNotes, selected);

    // n1 (start: 0) should extend until n2 (start: 2) -> duration 2
    expect(result.find(n => n.id === 'n1')?.duration).toBe(2);
    // n2 (start: 2) should extend until n3 (start: 4) -> duration 2
    expect(result.find(n => n.id === 'n2')?.duration).toBe(2);
    // n3 is the last note, duration unchanged
    expect(result.find(n => n.id === 'n3')?.duration).toBe(1);
  });

  it('2. Content Scaling 50% (Double Time / 2x speed)', () => {
    const selected = new Set(['n1', 'n2', 'n3']);
    const result = NoteEventFunctions.scaleContent(sampleNotes, selected, 0.5);

    expect(result.find(n => n.id === 'n1')?.start).toBe(0);
    expect(result.find(n => n.id === 'n1')?.duration).toBe(0.5);

    expect(result.find(n => n.id === 'n2')?.start).toBe(1); // (2 - 0) * 0.5 = 1
    expect(result.find(n => n.id === 'n2')?.duration).toBe(0.5);

    expect(result.find(n => n.id === 'n3')?.start).toBe(2); // (4 - 0) * 0.5 = 2
    expect(result.find(n => n.id === 'n3')?.duration).toBe(0.5);
  });

  it('3. Scale Each (keep position): Scales durations without altering start times', () => {
    const selected = new Set(['n1', 'n2']);
    const result = NoteEventFunctions.scaleEach(sampleNotes, selected, 2.0);

    expect(result.find(n => n.id === 'n1')?.start).toBe(0);
    expect(result.find(n => n.id === 'n1')?.duration).toBe(2.0);

    expect(result.find(n => n.id === 'n2')?.start).toBe(2);
    expect(result.find(n => n.id === 'n2')?.duration).toBe(2.0);

    // Unselected note n3 untouched
    expect(result.find(n => n.id === 'n3')?.duration).toBe(1);
  });

  it('4. Reverse Pattern: Inverts chronological note order along original rhythm grid', () => {
    const selected = new Set(['n1', 'n2', 'n3']);
    const result = NoteEventFunctions.reversePattern(sampleNotes, selected);

    // In reverse order: n3 (pitch 67) goes to position 0, n2 (pitch 64) stays at 2, n1 (pitch 60) goes to 4
    const at0 = result.find(n => n.start === 0);
    const at2 = result.find(n => n.start === 2);
    const at4 = result.find(n => n.start === 4);

    expect(at0?.note).toBe(67);
    expect(at2?.note).toBe(64);
    expect(at4?.note).toBe(60);
  });

  it('5. Slice Note: Splits note cleanly into two at specified beat', () => {
    const longNote: MidiNote = { id: 'long', note: 48, velocity: 100, start: 0, duration: 4, track: 0, channel: 1 };
    const slices = NoteEventFunctions.sliceNoteAt(longNote, 2.5);

    expect(slices).not.toBeNull();
    if (slices) {
      expect(slices[0].start).toBe(0);
      expect(slices[0].duration).toBe(2.5);
      expect(slices[1].start).toBe(2.5);
      expect(slices[1].duration).toBe(1.5);
    }
  });

  it('6. Quick Slice: Slices note into grid division segments', () => {
    const longNote: MidiNote = { id: 'long', note: 48, velocity: 100, start: 0, duration: 2, track: 0, channel: 1 };
    const result = NoteEventFunctions.quickSlice([longNote], new Set(['long']), 0.5);

    // 2 beats divided by 0.5 = 4 segments
    expect(result.length).toBe(4);
    expect(result[0].start).toBe(0);
    expect(result[0].duration).toBe(0.5);
    expect(result[1].start).toBe(0.5);
    expect(result[2].start).toBe(1.0);
    expect(result[3].start).toBe(1.5);
  });
});

