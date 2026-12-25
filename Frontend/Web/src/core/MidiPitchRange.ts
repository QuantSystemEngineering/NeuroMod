/**
 * MidiPitchRange.ts (UX-P8-001)
 * Single source of truth for Standard MIDI 128-note range (0..127 -> C-1..G9)
 * using Scientific Pitch Notation (Middle C = C4 = MIDI 60).
 *
 * Strictly prevents invalid pitches (< 0 or > 127) and octave-label drift.
 */

export const MIDI_MIN = 0;   // C-1
export const MIDI_MAX = 127; // G9
export const MIDI_OCTAVE_MIN = -1; // C-1 = 0
export const MIDI_OCTAVE_MAX = 9;  // C9 = 120 .. G9 = 127

export const PITCH_CLASS_NAMES = [
  'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'
] as const;

/** Clamps any pitch to valid Standard MIDI [0..127]. */
export function clampMidiNote(midi: number): number {
  if (!Number.isFinite(midi)) return 60;
  return Math.max(MIDI_MIN, Math.min(MIDI_MAX, Math.round(midi)));
}

/** Converts Scientific Pitch Notation octave (-1..9) to its C note MIDI number (0..120). */
export function midiFromOctave(octave: number): number {
  const clampedOct = Math.max(MIDI_OCTAVE_MIN, Math.min(MIDI_OCTAVE_MAX, Math.floor(octave)));
  return clampMidiNote((clampedOct + 1) * 12);
}

/** Returns Scientific Pitch Notation octave (-1..9) for a MIDI note (0..127). */
export function octaveFromMidi(midi: number): number {
  return Math.floor(clampMidiNote(midi) / 12) - 1;
}

/** Formats MIDI note (0..127) as Scientific Pitch Notation ("C-1" .. "G9"). */
export function formatMidiNoteName(midi: number): string {
  const m = clampMidiNote(midi);
  const name = PITCH_CLASS_NAMES[m % 12];
  const oct = Math.floor(m / 12) - 1;
  return `${name}${oct}`;
}

export interface MidiRangeResult {
  startMidi: number;
  endMidi: number;
  startOctave: number;
  label: string;
}

/**
 * Computes a strictly clamped [startMidi, endMidi] range within Standard MIDI [0..127].
 * When `spanOctaves >= 11` (or `fullRange === true`), returns the full 128-note range [0..127] (C-1–G9).
 */
export function computeStandardMidiRange(
  startOctave: number,
  spanOctaves: number,
  fullRange: boolean = false
): MidiRangeResult {
  if (fullRange || spanOctaves >= 11) {
    return {
      startMidi: MIDI_MIN,
      endMidi: MIDI_MAX,
      startOctave: MIDI_OCTAVE_MIN,
      label: 'C-1–G9',
    };
  }

  const clampedSpan = Math.max(1, Math.min(10, Math.floor(spanOctaves)));
  const maxStartOct = Math.max(MIDI_OCTAVE_MIN, MIDI_OCTAVE_MAX - clampedSpan + 1);
  const clampedStartOct = Math.max(MIDI_OCTAVE_MIN, Math.min(maxStartOct, Math.floor(startOctave)));

  const startMidi = midiFromOctave(clampedStartOct);
  const endMidi = Math.min(MIDI_MAX, startMidi + clampedSpan * 12 - 1);

  return {
    startMidi,
    endMidi,
    startOctave: clampedStartOct,
    label: `${formatMidiNoteName(startMidi)}–${formatMidiNoteName(endMidi)}`,
  };
}
