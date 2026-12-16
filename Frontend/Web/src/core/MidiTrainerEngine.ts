/**
 * NeuroMod MIDI Chord & Melody Trainer + Production Play-Along Engine
 *
 * Supplies built-in DNB & Pop chord/melody lessons, converts live NeuroMod Arranger tracks
 * & HarmonicContainer[] progressions into playable lanes, and tracks Wait-for-Note / Auto-Demo
 * practice state and streak telemetry.
 */

import { MidiNote, MidiTrack } from './MidiEngine';
import { ScaleType, midiNoteToName } from './ScaleLockMidiFilter';

export interface TrainerNote {
  id: string;
  midi: number;
  startBeat: number;
  durationBeats: number;
  velocity: number;
  isChordTone?: boolean;
  chordLabel?: string;
}

export interface TrainerLesson {
  id: string;
  name: string;
  description: string;
  bpm: number;
  root: number;
  scaleType: ScaleType;
  totalBars: number;
  notes: TrainerNote[];
}

export type TrainerOrientation = 'horizontal' | 'vertical';
export type TrainerPracticeMode = 'wait' | 'auto-demo' | 'free-compose';

/**
 * 2-Octave QWERTY keyboard mapping (C4=60 to B5=83) matching the trainer prototype.
 */
export const QWERTY_TO_MIDI: Record<string, number> = {
  // White keys C4..B5
  a: 60, // C4
  s: 62, // D4
  d: 64, // E4
  f: 65, // F4
  g: 67, // G4
  h: 69, // A4
  j: 71, // B4
  k: 72, // C5
  l: 74, // D5
  ';': 76, // E5
  "'": 77, // F5
  z: 79, // G5
  c: 81, // A5
  b: 83, // B5
  // Black keys C#4..A#5
  w: 61, // C#4
  e: 63, // D#4
  t: 66, // F#4
  y: 68, // G#4
  u: 70, // A#4
  o: 73, // C#5
  p: 75, // D#5
  ']': 78, // F#5
  x: 80, // G#5
  v: 82, // A#5
};

export const MIDI_TO_QWERTY: Record<number, string> = Object.entries(QWERTY_TO_MIDI).reduce(
  (acc, [key, midi]) => {
    acc[midi] = key.toUpperCase();
    return acc;
  },
  {} as Record<number, string>
);

function makeChordBlock(
  prefix: string,
  pitches: number[],
  startBeat: number,
  durationBeats: number,
  chordLabel: string
): TrainerNote[] {
  return pitches.map((midi, idx) => ({
    id: `${prefix}_c_${idx}_${startBeat}`,
    midi,
    startBeat,
    durationBeats,
    velocity: 96,
    isChordTone: true,
    chordLabel: idx === 0 ? chordLabel : undefined,
  }));
}

export const BUILTIN_LESSONS: TrainerLesson[] = [
  {
    id: 'pop-chords-1564',
    name: 'Pop Chords (I–V–vi–IV)',
    description: 'C Major classic 4-bar chord & upper-octave melody cascade',
    bpm: 112,
    root: 0,
    scaleType: 'major',
    totalBars: 4,
    notes: [
      ...makeChordBlock('b1', [60, 64, 67], 0, 3.5, 'C Major'),
      { id: 'm1', midi: 72, startBeat: 0.5, durationBeats: 0.75, velocity: 105 },
      { id: 'm2', midi: 74, startBeat: 1.5, durationBeats: 0.75, velocity: 100 },
      { id: 'm3', midi: 76, startBeat: 2.5, durationBeats: 1.0, velocity: 110 },
      ...makeChordBlock('b2', [67, 71, 74], 4, 3.5, 'G Major'),
      { id: 'm4', midi: 79, startBeat: 4.5, durationBeats: 0.75, velocity: 108 },
      { id: 'm5', midi: 76, startBeat: 5.5, durationBeats: 0.75, velocity: 102 },
      { id: 'm6', midi: 74, startBeat: 6.5, durationBeats: 1.0, velocity: 104 },
      ...makeChordBlock('b3', [69, 72, 76], 8, 3.5, 'A Minor'),
      { id: 'm7', midi: 81, startBeat: 8.5, durationBeats: 0.75, velocity: 108 },
      { id: 'm8', midi: 79, startBeat: 9.5, durationBeats: 0.75, velocity: 100 },
      { id: 'm9', midi: 76, startBeat: 10.5, durationBeats: 1.0, velocity: 105 },
      ...makeChordBlock('b4', [65, 69, 72], 12, 3.5, 'F Major'),
      { id: 'm10', midi: 77, startBeat: 12.5, durationBeats: 0.75, velocity: 108 },
      { id: 'm11', midi: 76, startBeat: 13.5, durationBeats: 0.75, velocity: 102 },
      { id: 'm12', midi: 72, startBeat: 14.5, durationBeats: 1.25, velocity: 112 },
    ],
  },
  {
    id: 'liquid-dnb-dorian',
    name: 'Liquid DNB (F Dorian 9ths)',
    description: 'Lush 174 BPM Liquid Drum & Bass chords and arpeggio melody',
    bpm: 174,
    root: 5,
    scaleType: 'dorian',
    totalBars: 4,
    notes: [
      ...makeChordBlock('ld1', [65, 68, 72, 75], 0, 3.5, 'Fm7'),
      { id: 'lm1', midi: 79, startBeat: 1.0, durationBeats: 0.75, velocity: 104 },
      { id: 'lm2', midi: 77, startBeat: 2.0, durationBeats: 0.75, velocity: 98 },
      { id: 'lm3', midi: 75, startBeat: 3.0, durationBeats: 0.75, velocity: 106 },
      ...makeChordBlock('ld2', [63, 67, 70, 74], 4, 3.5, 'EbMaj7'),
      { id: 'lm4', midi: 77, startBeat: 5.0, durationBeats: 0.75, velocity: 104 },
      { id: 'lm5', midi: 79, startBeat: 6.0, durationBeats: 1.25, velocity: 110 },
      ...makeChordBlock('ld3', [62, 65, 68, 72], 8, 3.5, 'Dm7b5'),
      { id: 'lm6', midi: 75, startBeat: 9.0, durationBeats: 0.75, velocity: 102 },
      { id: 'lm7', midi: 74, startBeat: 10.0, durationBeats: 1.25, velocity: 106 },
      ...makeChordBlock('ld4', [60, 63, 67, 70], 12, 3.5, 'Cm7'),
      { id: 'lm8', midi: 72, startBeat: 13.0, durationBeats: 0.75, velocity: 100 },
      { id: 'lm9', midi: 75, startBeat: 14.0, durationBeats: 1.5, velocity: 112 },
    ],
  },
  {
    id: 'neurofunk-phrygian',
    name: 'Neurofunk Menace (F Phrygian)',
    description: 'Dark half-step Phrygian tension stabs and Reese lead intervals',
    bpm: 174,
    root: 5,
    scaleType: 'phrygian',
    totalBars: 4,
    notes: [
      ...makeChordBlock('nf1', [65, 68, 72], 0, 2.5, 'Fm'),
      { id: 'nm1', midi: 66, startBeat: 3.0, durationBeats: 0.75, velocity: 118 },
      ...makeChordBlock('nf2', [66, 70, 73], 4, 2.5, 'GbMaj'),
      { id: 'nm2', midi: 77, startBeat: 7.0, durationBeats: 0.75, velocity: 115 },
      ...makeChordBlock('nf3', [65, 68, 72], 8, 2.5, 'Fm'),
      { id: 'nm3', midi: 73, startBeat: 10.5, durationBeats: 0.5, velocity: 110 },
      { id: 'nm4', midi: 72, startBeat: 11.25, durationBeats: 0.75, velocity: 116 },
      ...makeChordBlock('nf4', [63, 66, 70], 12, 3.5, 'Ebm'),
    ],
  },
];

/**
 * Converts any live NeuroMod MidiTrack into a playable TrainerLesson (folding octaves cleanly into C4..B5).
 */
export function buildLessonFromTrack(track: MidiTrack, bpm: number, root: number, scaleType: ScaleType): TrainerLesson {
  const maxBeat = track.notes.reduce((m, n) => Math.max(m, n.start + n.duration), 16);
  const totalBars = Math.max(4, Math.ceil(maxBeat / 4));

  const notes: TrainerNote[] = track.notes.map((n) => {
    let midi = n.note;
    while (midi < 60) midi += 12;
    while (midi > 83) midi -= 12;
    return {
      id: n.id,
      midi,
      startBeat: n.start,
      durationBeats: Math.max(0.25, n.duration),
      velocity: n.velocity,
    };
  });

  return {
    id: `track-${track.id}`,
    name: `Project Track: ${track.name}`,
    description: `Live notes from ${track.name} (${track.notes.length} notes)`,
    bpm,
    root,
    scaleType,
    totalBars,
    notes,
  };
}

/**
 * Converts trainer notes (or recorded live-compose notes) back into standard NeuroMod MidiNote[]
 * ready to commit directly into any Arranger/Piano Roll track.
 */
export function trainerNotesToMidiNotes(notes: TrainerNote[], trackIndex: number, channel: number): MidiNote[] {
  return notes.map((n, idx) => ({
    id: `trn_${Date.now()}_${idx}`,
    note: n.midi,
    velocity: Math.max(1, Math.min(127, Math.round(n.velocity))),
    start: Math.max(0, Number(n.startBeat.toFixed(4))),
    duration: Math.max(0.125, Number(n.durationBeats.toFixed(4))),
    track: trackIndex,
    channel,
  }));
}

/**
 * Evaluates which notes are due at `currentBeat` in Wait-for-Note mode.
 * Returns IDs of unplayed notes whose startBeat is within [currentBeat - 0.18, currentBeat + 0.08].
 */
export function getPendingNotesAtBeat(
  notes: TrainerNote[],
  currentBeat: number,
  playedIds: ReadonlySet<string>
): TrainerNote[] {
  return notes.filter(
    (n) => !playedIds.has(n.id) && n.startBeat <= currentBeat + 0.06 && n.startBeat >= currentBeat - 0.35
  );
}

/**
 * Detects a readable chord label for the currently active/upcoming beat.
 */
export function getCurrentChordLabel(notes: TrainerNote[], currentBeat: number): string {
  const labeled = notes.find(
    (n) => n.chordLabel && currentBeat >= n.startBeat - 0.25 && currentBeat <= n.startBeat + n.durationBeats
  );
  if (labeled?.chordLabel) return labeled.chordLabel;

  const active = notes.filter((n) => currentBeat >= n.startBeat - 0.1 && currentBeat <= n.startBeat + n.durationBeats);
  if (active.length === 0) return '—';
  return midiNoteToName(active[0].midi);
}
