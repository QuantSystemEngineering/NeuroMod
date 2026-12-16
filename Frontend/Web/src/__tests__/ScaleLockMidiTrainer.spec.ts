import { describe, it, expect, vi } from 'vitest';
import {
  ScaleLockMidiFilter,
  getPitchClassColor,
  midiNoteToName,
} from '../core/ScaleLockMidiFilter';
import {
  BUILTIN_LESSONS,
  buildLessonFromTrack,
  getCurrentChordLabel,
  getPendingNotesAtBeat,
  trainerNotesToMidiNotes,
} from '../core/MidiTrainerEngine';

describe('ScaleLockMidiFilter — Diatonic Input Locking & Quantization', () => {
  it('generates exact 7 valid pitch classes and octave MIDI notes for C Major', () => {
    const filter = new ScaleLockMidiFilter({ root: 0, scaleType: 'major', mode: 'lock-drop' });
    expect(filter.getValidPitchClasses()).toEqual([0, 2, 4, 5, 7, 9, 11]);
    // C4..B4 (60..71) should contain only white keys
    expect(filter.getValidMidiNotes(60, 71)).toEqual([60, 62, 64, 65, 67, 69, 71]);
  });

  it('dynamically updates valid notes for F# Dorian across octaves', () => {
    const filter = new ScaleLockMidiFilter({ root: 6, scaleType: 'dorian', mode: 'lock-drop' });
    // F# Dorian: F#(6), G#(8), A(9), B(11), C#(1), D#(3), E(4)
    expect(filter.isNoteInScale(66)).toBe(true); // F#4
    expect(filter.isNoteInScale(67)).toBe(false); // G4 (out of scale)
    expect(filter.isNoteInScale(69)).toBe(true); // A4
    expect(filter.isNoteInScale(70)).toBe(false); // A#4 (out of scale)
  });

  it('strictly silences out-of-scale notes in lock-drop mode (ZERO audio calls) and fires misfire feedback', () => {
    const misfireSpy = vi.fn();
    const audioTriggerSpy = vi.fn();
    const filter = new ScaleLockMidiFilter({ root: 0, scaleType: 'major', mode: 'lock-drop' }, misfireSpy);

    // Dissonant C#4 (61) and F#4 (66) must be blocked with ZERO audio calls
    const blocked1 = filter.processNoteOn(61, 100, audioTriggerSpy);
    const blocked2 = filter.processNoteOn(66, 110, audioTriggerSpy);
    expect(blocked1.allowed).toBe(false);
    expect(blocked1.wasBlocked).toBe(true);
    expect(blocked1.outputNote).toBeNull();
    expect(blocked2.allowed).toBe(false);
    expect(audioTriggerSpy).not.toHaveBeenCalled();
    expect(misfireSpy).toHaveBeenCalledTimes(2);
    expect(misfireSpy).toHaveBeenNthCalledWith(1, 61);
    expect(misfireSpy).toHaveBeenNthCalledWith(2, 66);

    // Valid E4 (64) passes through cleanly to audio synth
    const passed = filter.processNoteOn(64, 96, audioTriggerSpy);
    expect(passed.allowed).toBe(true);
    expect(passed.outputNote).toBe(64);
    expect(audioTriggerSpy).toHaveBeenCalledTimes(1);
    expect(audioTriggerSpy).toHaveBeenCalledWith(64, 96);
  });

  it('auto-corrects out-of-scale notes in snap-nearest mode without blocking', () => {
    const audioTriggerSpy = vi.fn();
    const filter = new ScaleLockMidiFilter({ root: 0, scaleType: 'major', mode: 'snap-nearest' });

    const res = filter.processNoteOn(61, 100, audioTriggerSpy); // C#4 -> C4 (60)
    expect(res.allowed).toBe(true);
    expect(res.wasSnapped).toBe(true);
    expect(res.outputNote).toBe(60);
    expect(audioTriggerSpy).toHaveBeenCalledWith(60, 100);
  });

  it('provides consistent pitch-class colors and note names', () => {
    expect(getPitchClassColor(60)).toBe(getPitchClassColor(72)); // C4 == C5 color
    expect(midiNoteToName(60)).toBe('C4');
    expect(midiNoteToName(83)).toBe('B5');
  });
});

describe('MidiTrainerEngine — Lessons, Wait-for-Note & Arranger Commit', () => {
  it('detects pending notes at hit-line and resolves active chord labels', () => {
    const pop = BUILTIN_LESSONS[0];
    const played = new Set<string>();
    const pendingAtZero = getPendingNotesAtBeat(pop.notes, 0, played);
    // Bar 1 starts with C Major triad [60, 64, 67]
    expect(pendingAtZero.map((n) => n.midi).sort()).toEqual([60, 64, 67]);
    expect(getCurrentChordLabel(pop.notes, 0.2)).toBe('C Major');

    pendingAtZero.forEach((n) => played.add(n.id));
    expect(getPendingNotesAtBeat(pop.notes, 0, played)).toHaveLength(0);
  });

  it('converts live Arranger tracks to playable lessons and commits back to MidiNote[]', () => {
    const lesson = buildLessonFromTrack(
      {
        id: 't-pad',
        name: 'Harmonic Pad',
        channel: 3,
        color: '#38bdf8',
        muted: false,
        solo: false,
        volume: 0.8,
        pan: 0,
        notes: [
          { id: 'n1', note: 48, velocity: 100, start: 0, duration: 2, track: 5, channel: 3 },
          { id: 'n2', note: 96, velocity: 90, start: 2, duration: 2, track: 5, channel: 3 },
        ],
      } as any,
      174,
      0,
      'major'
    );

    // Folded cleanly into C4..B5 (60..83)
    expect(lesson.notes.every((n) => n.midi >= 60 && n.midi <= 83)).toBe(true);

    const committed = trainerNotesToMidiNotes(lesson.notes, 5, 3);
    expect(committed).toHaveLength(2);
    expect(committed[0].channel).toBe(3);
    expect(committed[0].track).toBe(5);
  });
});
