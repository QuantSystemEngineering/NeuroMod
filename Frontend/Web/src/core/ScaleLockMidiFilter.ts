/**
 * NeuroMod Scale-Locked MIDI Input Filter & Pitch-Class Color Engine
 *
 * Provides O(1) bitmask scale filtering for real-time MIDI performance,
 * interactive Chord/Melody training, and Piano Roll MIDI editing:
 * - 'lock-drop': Drops out-of-scale noteOn events (ZERO audio output) and fires locked-misfire feedback.
 * - 'snap-nearest': Auto-corrects out-of-scale notes to the nearest valid scale pitch.
 * - 'off': Chromatic pass-through.
 */

export type ScaleType =
  | 'major'
  | 'minor'
  | 'dorian'
  | 'phrygian'
  | 'mixolydian'
  | 'harmonic-minor'
  | 'melodic-minor'
  | 'pentatonic-major'
  | 'pentatonic-minor';

export type ScaleLockMode = 'lock-drop' | 'snap-nearest' | 'off';

export interface ScaleContext {
  root: number; // 0 = C, 1 = C#, ..., 11 = B
  scaleType: ScaleType;
  mode: ScaleLockMode;
}

export interface MidiFilterResult {
  allowed: boolean;
  originalNote: number;
  outputNote: number | null;
  wasSnapped: boolean;
  wasBlocked: boolean;
  pitchClass: number;
}

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export const SCALE_LABELS: Record<ScaleType, string> = {
  'major': 'Major (Ionian)',
  'minor': 'Natural Minor (Aeolian)',
  'dorian': 'Dorian',
  'phrygian': 'Phrygian',
  'mixolydian': 'Mixolydian',
  'harmonic-minor': 'Harmonic Minor',
  'melodic-minor': 'Melodic Minor',
  'pentatonic-major': 'Major Pentatonic',
  'pentatonic-minor': 'Minor Pentatonic',
};

export const SCALE_INTERVALS: Record<ScaleType, readonly number[]> = {
  'major': [0, 2, 4, 5, 7, 9, 11],
  'minor': [0, 2, 3, 5, 7, 8, 10],
  'dorian': [0, 2, 3, 5, 7, 9, 10],
  'phrygian': [0, 1, 3, 5, 7, 8, 10],
  'mixolydian': [0, 2, 4, 5, 7, 9, 10],
  'harmonic-minor': [0, 2, 3, 5, 7, 8, 11],
  'melodic-minor': [0, 2, 3, 5, 7, 9, 11],
  'pentatonic-major': [0, 2, 4, 7, 9],
  'pentatonic-minor': [0, 3, 5, 7, 10],
};

/**
 * 12-pitch-class color palette matching the NeuroMod Chord & Melody Trainer
 * (C=cyan, D=green, E=gold, F=orange, G=coral, A=purple, B=royal blue, plus black-key accents).
 */
export const PITCH_CLASS_COLORS: readonly string[] = [
  '#38bdf8', // 0: C  - Cyan
  '#e879f9', // 1: C# - Fuchsia
  '#4ade80', // 2: D  - Green
  '#c084fc', // 3: D# - Lavender
  '#facc15', // 4: E  - Gold
  '#fb923c', // 5: F  - Orange
  '#2dd4bf', // 6: F# - Teal
  '#fb7185', // 7: G  - Coral
  '#f472b6', // 8: G# - Pink
  '#a78bfa', // 9: A  - Purple
  '#818cf8', // 10: A# - Indigo
  '#60a5fa', // 11: B  - Royal Blue
];

export function getPitchClassColor(midiNote: number): string {
  const pc = ((midiNote % 12) + 12) % 12;
  return PITCH_CLASS_COLORS[pc];
}

export function midiNoteToName(midiNote: number): string {
  const pc = ((midiNote % 12) + 12) % 12;
  const octave = Math.floor(midiNote / 12) - 1;
  return `${NOTE_NAMES[pc]}${octave}`;
}

export function isBlackKey(midiNote: number): boolean {
  const pc = ((midiNote % 12) + 12) % 12;
  return pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
}

/**
 * High-speed O(1) bitmask MIDI scale filter & state manager.
 */
export class ScaleLockMidiFilter {
  private context: ScaleContext;
  private pitchClassMask: number = 0xfff;
  private onLockedMisfire?: (midiNote: number) => void;

  constructor(initial?: Partial<ScaleContext>, onLockedMisfire?: (midiNote: number) => void) {
    this.context = {
      root: ((initial?.root ?? 0) % 12 + 12) % 12,
      scaleType: initial?.scaleType ?? 'major',
      mode: initial?.mode ?? 'lock-drop',
    };
    this.onLockedMisfire = onLockedMisfire;
    this.rebuildMask();
  }

  public getContext(): ScaleContext {
    return { ...this.context };
  }

  public setContext(next: Partial<ScaleContext>): void {
    if (next.root !== undefined) {
      this.context.root = ((next.root % 12) + 12) % 12;
    }
    if (next.scaleType !== undefined) {
      this.context.scaleType = next.scaleType;
    }
    if (next.mode !== undefined) {
      this.context.mode = next.mode;
    }
    this.rebuildMask();
  }

  public setMisfireHandler(handler?: (midiNote: number) => void): void {
    this.onLockedMisfire = handler;
  }

  private rebuildMask(): void {
    const intervals = SCALE_INTERVALS[this.context.scaleType] || SCALE_INTERVALS['major'];
    let mask = 0;
    for (let i = 0; i < intervals.length; i++) {
      const pc = (this.context.root + intervals[i]) % 12;
      mask |= 1 << pc;
    }
    this.pitchClassMask = mask;
  }

  /**
   * O(1) check whether a MIDI note number belongs to the active scale.
   */
  public isNoteInScale(midiNote: number): boolean {
    const pc = ((midiNote % 12) + 12) % 12;
    return (this.pitchClassMask & (1 << pc)) !== 0;
  }

  /**
   * Generates all valid MIDI note numbers in [minNote, maxNote] belonging to the active scale.
   */
  public getValidMidiNotes(minNote: number = 0, maxNote: number = 127): number[] {
    const lo = Math.max(0, Math.min(127, Math.floor(minNote)));
    const hi = Math.max(lo, Math.min(127, Math.floor(maxNote)));
    const valid: number[] = [];
    for (let n = lo; n <= hi; n++) {
      if (this.isNoteInScale(n)) {
        valid.push(n);
      }
    }
    return valid;
  }

  /**
   * Returns the 7 (or 5 for pentatonic) valid pitch classes (0..11) for the active scale.
   */
  public getValidPitchClasses(): number[] {
    const intervals = SCALE_INTERVALS[this.context.scaleType] || SCALE_INTERVALS['major'];
    return intervals.map((i) => (this.context.root + i) % 12);
  }

  /**
   * Finds the nearest valid MIDI pitch in the active scale (tie-breaks downward for natural voice leading).
   */
  public snapToNearestScaleNote(midiNote: number): number {
    const clamped = Math.max(0, Math.min(127, Math.round(midiNote)));
    if (this.isNoteInScale(clamped)) return clamped;

    for (let dist = 1; dist <= 6; dist++) {
      const down = clamped - dist;
      if (down >= 0 && this.isNoteInScale(down)) return down;
      const up = clamped + dist;
      if (up <= 127 && this.isNoteInScale(up)) return up;
    }
    return clamped;
  }

  /**
   * Intercepts a noteOn event BEFORE it reaches any audio synthesizer.
   * - In 'off' mode: passes through unchanged.
   * - In 'lock-drop' mode: passes in-scale notes; drops out-of-scale notes (outputNote = null) and fires misfire callback.
   * - In 'snap-nearest' mode: remaps out-of-scale notes to the closest valid scale pitch.
   */
  public filterNoteOn(midiNote: number): MidiFilterResult {
    const clamped = Math.max(0, Math.min(127, Math.round(midiNote)));
    const pc = ((clamped % 12) + 12) % 12;

    if (this.context.mode === 'off' || this.isNoteInScale(clamped)) {
      return {
        allowed: true,
        originalNote: clamped,
        outputNote: clamped,
        wasSnapped: false,
        wasBlocked: false,
        pitchClass: pc,
      };
    }

    if (this.context.mode === 'snap-nearest') {
      const snapped = this.snapToNearestScaleNote(clamped);
      return {
        allowed: true,
        originalNote: clamped,
        outputNote: snapped,
        wasSnapped: snapped !== clamped,
        wasBlocked: false,
        pitchClass: ((snapped % 12) + 12) % 12,
      };
    }

    // 'lock-drop': strictly silence dissonant note and trigger subtle locked UI feedback
    this.onLockedMisfire?.(clamped);
    return {
      allowed: false,
      originalNote: clamped,
      outputNote: null,
      wasSnapped: false,
      wasBlocked: true,
      pitchClass: pc,
    };
  }

  /**
   * Convenience wrapper that invokes triggerAudio ONLY when the note passes scale filtering.
   */
  public processNoteOn(
    midiNote: number,
    velocity: number,
    triggerAudio: (resolvedNote: number, velocity: number) => void
  ): MidiFilterResult {
    const res = this.filterNoteOn(midiNote);
    if (res.allowed && res.outputNote !== null) {
      triggerAudio(res.outputNote, velocity);
    }
    return res;
  }
}

/**
 * Shared singleton scale-lock context so MidiChordTrainerView and MidiEditorView stay synchronized.
 */
export const globalScaleLockFilter = new ScaleLockMidiFilter({
  root: 0, // C
  scaleType: 'major',
  mode: 'lock-drop',
});
