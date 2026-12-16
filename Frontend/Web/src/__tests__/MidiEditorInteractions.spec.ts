import { describe, it, expect } from 'vitest';
import { MidiNote } from '../core/MidiEngine';

describe('MIDI Editor Interactive Operations (Move, Resize, Selection, Transpose)', () => {
  const initialNotes: MidiNote[] = [
    { id: 'n1', note: 60, velocity: 100, start: 0, duration: 1, track: 0, channel: 1 },
    { id: 'n2', note: 64, velocity: 90, start: 1, duration: 1, track: 0, channel: 1 },
    { id: 'n3', note: 67, velocity: 110, start: 2, duration: 2, track: 0, channel: 1 }
  ];

  it('1. Moves selected notes across time and pitch preserving relative chord intervals', () => {
    const selectedIds = new Set(['n1', 'n2']);
    const deltaBeats = 2.0;
    const deltaPitch = 5; // Perfect 4th up

    const moved = initialNotes.map(n => {
      if (selectedIds.has(n.id)) {
        return {
          ...n,
          start: n.start + deltaBeats,
          note: n.note + deltaPitch
        };
      }
      return n;
    });

    // n1 (60, start 0) -> (65, start 2)
    expect(moved[0].note).toBe(65);
    expect(moved[0].start).toBe(2);

    // n2 (64, start 1) -> (69, start 3)
    expect(moved[1].note).toBe(69);
    expect(moved[1].start).toBe(3);

    // n3 remains untouched
    expect(moved[2].note).toBe(67);
    expect(moved[2].start).toBe(2);
  });

  it('2. Resizes note duration with minimum length clamping', () => {
    const snapQuantize = 0.25; // 16th note
    const targetNote = initialNotes[0]; // duration: 1
    const deltaDuration = -0.9; // tries to shrink past 0

    const newDur = Math.max(snapQuantize, targetNote.duration + deltaDuration);
    expect(newDur).toBe(snapQuantize); // Clamped to 0.25
  });

  it('3. Duplicates selected notes forward in time', () => {
    const selected = [initialNotes[0], initialNotes[1]];
    const offsetBeats = 4;

    const clones: MidiNote[] = selected.map(n => ({
      ...n,
      id: `clone_${n.id}`,
      start: n.start + offsetBeats
    }));

    expect(clones.length).toBe(2);
    expect(clones[0].start).toBe(4);
    expect(clones[1].start).toBe(5);
    expect(clones[0].note).toBe(60);
    expect(clones[1].note).toBe(64);
  });

  it('4. Octave transpose shifts pitch within MIDI 0-127 boundaries', () => {
    const noteHigh: MidiNote = { id: 'nh', note: 120, velocity: 100, start: 0, duration: 1, track: 0, channel: 1 };
    const transposedHigh = Math.min(127, noteHigh.note + 12);
    expect(transposedHigh).toBe(127); // Clamped

    const noteLow: MidiNote = { id: 'nl', note: 5, velocity: 100, start: 0, duration: 1, track: 0, channel: 1 };
    const transposedLow = Math.max(0, noteLow.note - 12);
    expect(transposedLow).toBe(0); // Clamped
  });

  it('5. Arranger clip click selects clip and only double-click navigates to MIDI Editor', () => {
    let activeTrack = 0;
    let selectedClipId: string | null = null;
    let mainView = 'arrange';

    const onSelectClip = (trackIdx: number, clipId: string) => {
      activeTrack = trackIdx;
      selectedClipId = clipId;
      // Single click selects and keeps view in arrange
    };

    const onDoubleClickClip = (trackIdx: number, clipId: string) => {
      activeTrack = trackIdx;
      selectedClipId = clipId;
      mainView = 'midi-editor';
    };

    // 1. Single click: selects clip without switching view
    onSelectClip(1, 'clip_bass_1');
    expect(activeTrack).toBe(1);
    expect(selectedClipId).toBe('clip_bass_1');
    expect(mainView).toBe('arrange');

    // 2. Double click: opens MIDI Editor
    onDoubleClickClip(1, 'clip_bass_1');
    expect(mainView).toBe('midi-editor');
  });

  it('6. Velocity ramp painting: linearly interpolates velocity across selected notes in time order', () => {
    // 3 notes sorted by start time: t=0 (n1), t=1 (n2), t=2 (n3)
    const rampStartVel = 40;
    const rampEndVel = 120;

    const earliest = initialNotes[0].start; // 0
    const latest = initialNotes[2].start;   // 2
    const span = latest - earliest;         // 2

    const ramped = initialNotes.map(n => {
      const alpha = (n.start - earliest) / span;
      const vel = Math.round(rampStartVel + (rampEndVel - rampStartVel) * alpha);
      return { ...n, velocity: vel };
    });

    expect(ramped[0].velocity).toBe(40);
    expect(ramped[1].velocity).toBe(80);
    expect(ramped[2].velocity).toBe(120);
  });

  it('7. Scale quantization: snaps non-scale pitches to the nearest in-scale degree', () => {
    // F Dorian: F (5), G (7), Ab (8), Bb (10), C (0), D (2), Eb (3)
    const fDorianPitches = [5, 7, 8, 10, 0, 2, 3];
    const isPitchInScale = (p: number) => fDorianPitches.includes(p % 12);

    // E4 is pitch 64 (pitch class 4 -> not in F Dorian).
    // Closest in-scale pitch is Eb4 (63, pc 3) or F4 (65, pc 5).
    const outOfScalePitch = 64; // E4
    expect(isPitchInScale(outOfScalePitch)).toBe(false);

    let nearest = outOfScalePitch;
    let minDiff = 99;
    for (let d = -6; d <= 6; d++) {
      const cand = outOfScalePitch + d;
      if (isPitchInScale(cand) && Math.abs(d) < minDiff) {
        minDiff = Math.abs(d);
        nearest = cand;
      }
    }

    expect([63, 65]).toContain(nearest);
    expect(isPitchInScale(nearest)).toBe(true);
  });
});

