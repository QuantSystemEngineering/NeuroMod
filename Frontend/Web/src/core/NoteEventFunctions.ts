import { MidiNote } from './MidiEngine';

/**
 * Bitwig Note Event Functions Engine (Bitwig User Guide Chapter 11.3)
 * Provides professional note manipulation algorithms:
 * - Make Legato: Extends notes to touch the subsequent note start
 * - Content Scaling: Scale 50% (2x speed), Scale 200% (half time), Scale Each
 * - Reverse Pattern: Reverses chronological order of notes
 * - Reverse: Reverses time within selected region
 * - Quick Slice: Slices notes by grid subdivision
 */
export class NoteEventFunctions {
  /**
   * Make Legato (Bitwig 11.3.1):
   * Adjusts the length of each selected note event so that it ends
   * immediately before the next note event begins, creating a seamless line.
   * If chords exist (notes starting at same beat), they extend together.
   */
  static makeLegato(notes: MidiNote[], selectedIds: Set<string>): MidiNote[] {
    if (selectedIds.size === 0) return notes;

    // Filter and sort selected notes chronologically
    const selected = notes.filter(n => selectedIds.has(n.id)).sort((a, b) => a.start - b.start);
    if (selected.length <= 1) return notes;

    // Group notes by distinct start times to handle polyphonic chords
    const startTimes = Array.from(new Set(selected.map(n => Math.round(n.start * 1000) / 1000))).sort((a, b) => a - b);
    const legatoDurationMap = new Map<number, number>();

    for (let i = 0; i < startTimes.length - 1; i++) {
      const currentStart = startTimes[i];
      const nextStart = startTimes[i + 1];
      const gap = Math.max(0.125, nextStart - currentStart);
      legatoDurationMap.set(currentStart, gap);
    }

    return notes.map(n => {
      if (!selectedIds.has(n.id)) return n;
      const roundedStart = Math.round(n.start * 1000) / 1000;
      const newDur = legatoDurationMap.get(roundedStart);
      if (newDur !== undefined) {
        return { ...n, duration: newDur };
      }
      return n; // Last note keeps original duration
    });
  }

  /**
   * Content Scaling (Bitwig 11.3.2):
   * Scales the duration and relative start times of notes by factor (e.g. 0.5 = 2x speed, 2.0 = half time).
   */
  static scaleContent(notes: MidiNote[], selectedIds: Set<string>, factor: number): MidiNote[] {
    if (selectedIds.size === 0 || factor <= 0) return notes;
    const selected = notes.filter(n => selectedIds.has(n.id));
    if (selected.length === 0) return notes;

    const earliestStart = Math.min(...selected.map(n => n.start));

    return notes.map(n => {
      if (!selectedIds.has(n.id)) return n;
      const relStart = n.start - earliestStart;
      const newStart = Math.max(0, earliestStart + relStart * factor);
      const newDuration = Math.max(0.0625, n.duration * factor);
      return {
        ...n,
        start: newStart,
        duration: newDuration
      };
    });
  }

  /**
   * Scale Each (keep position) (Bitwig 11.3.2):
   * Scales the duration of each individual note without altering its start time.
   */
  static scaleEach(notes: MidiNote[], selectedIds: Set<string>, factor: number): MidiNote[] {
    if (selectedIds.size === 0 || factor <= 0) return notes;
    return notes.map(n => {
      if (!selectedIds.has(n.id)) return n;
      return {
        ...n,
        duration: Math.max(0.0625, n.duration * factor)
      };
    });
  }

  /**
   * Reverse Pattern (Bitwig 11.3.3):
   * Reverses the chronological order of selected notes while preserving their pitches and durations.
   * Note 1 becomes Note N, Note 2 becomes Note N-1, placed along the original rhythmic start points.
   */
  static reversePattern(notes: MidiNote[], selectedIds: Set<string>): MidiNote[] {
    if (selectedIds.size <= 1) return notes;
    const selected = notes.filter(n => selectedIds.has(n.id)).sort((a, b) => a.start - b.start);
    if (selected.length <= 1) return notes;

    const startPositions = selected.map(n => n.start);
    const reversedNotes = [...selected].reverse();

    const mapped = new Map<string, { start: number; pitch: number; duration: number }>();
    for (let i = 0; i < selected.length; i++) {
      mapped.set(selected[i].id, {
        start: startPositions[i],
        pitch: reversedNotes[i].note,
        duration: reversedNotes[i].duration
      });
    }

    return notes.map(n => {
      const update = mapped.get(n.id);
      if (update) {
        return {
          ...n,
          start: update.start,
          note: update.pitch,
          duration: update.duration
        };
      }
      return n;
    });
  }

  /**
   * Slice Note at Beat (Bitwig Knife / Split Tool):
   * Splits a single note into two notes at splitBeat.
   */
  static sliceNoteAt(note: MidiNote, splitBeat: number): [MidiNote, MidiNote] | null {
    if (splitBeat <= note.start || splitBeat >= note.start + note.duration) {
      return null;
    }

    const firstDur = splitBeat - note.start;
    const secondDur = (note.start + note.duration) - splitBeat;

    const firstNote: MidiNote = {
      ...note,
      duration: firstDur
    };

    const secondNote: MidiNote = {
      ...note,
      id: `slice_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      start: splitBeat,
      duration: secondDur
    };

    return [firstNote, secondNote];
  }

  /**
   * Quick Slice (Bitwig Alt + Knife):
   * Slices selected notes into segments according to the active grid subdivision.
   */
  static quickSlice(notes: MidiNote[], selectedIds: Set<string>, gridDivision: number): MidiNote[] {
    if (selectedIds.size === 0 || gridDivision <= 0) return notes;

    const result: MidiNote[] = [];

    notes.forEach(note => {
      if (!selectedIds.has(note.id)) {
        result.push(note);
        return;
      }

      const noteEnd = note.start + note.duration;
      let currentStart = note.start;

      // Find first grid line strictly inside the note
      let firstGrid = Math.ceil(currentStart / gridDivision) * gridDivision;
      if (Math.abs(firstGrid - currentStart) < 0.001) {
        firstGrid += gridDivision;
      }

      if (firstGrid >= noteEnd - 0.001) {
        result.push(note);
        return;
      }

      let segStart = currentStart;
      let gridCursor = firstGrid;

      while (gridCursor < noteEnd - 0.001) {
        result.push({
          ...note,
          id: `qslice_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          start: segStart,
          duration: gridCursor - segStart
        });
        segStart = gridCursor;
        gridCursor += gridDivision;
      }

      // Final segment to noteEnd
      if (noteEnd - segStart > 0.001) {
        result.push({
          ...note,
          id: `qslice_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          start: segStart,
          duration: noteEnd - segStart
        });
      }
    });

    return result;
  }
}

