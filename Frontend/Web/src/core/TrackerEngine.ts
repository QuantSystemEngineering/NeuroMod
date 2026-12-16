/**
 * RAIDEN ALIEN DNB DAW - Fast Tracker Pattern Engine
 * 
 * Manages vertical 64-line tracker patterns with 4-column strips:
 * [NOTE] [INSTRUMENT] [VELOCITY] [EFFECT]
 * 
 * Features:
 * 1. 64 Rows (16 Beats = 4 Bars of 16th notes).
 * 2. Hex conversion utilities (00 to 7F).
 * 3. Bidirectional conversion between Tracker Pattern Cells and standard MidiNote[].
 */

import { MidiNote, MidiTrack } from './MidiEngine';

export interface TrackerCell {
  note: number | null; // MIDI note number e.g. 36 (C1), null = empty
  instrument: number | null; // 1-8
  velocity: number | null; // 0-127
  effect: string | null; // e.g. "R03", "P02", "B01"
}

export interface TrackerRow {
  lineIndex: number; // 0 to 63
  tracks: TrackerCell[]; // 8 channels
}

export class TrackerEngine {
  public static readonly LINES_PER_PATTERN = 64; // 4 bars of 16th notes
  public static readonly NUM_TRACKS = 8;

  /**
   * Generates a blank 64-row tracker pattern
   */
  public static createEmptyPattern(): TrackerRow[] {
    const rows: TrackerRow[] = [];
    for (let i = 0; i < this.LINES_PER_PATTERN; i++) {
      const trackCells: TrackerCell[] = [];
      for (let t = 0; t < this.NUM_TRACKS; t++) {
        trackCells.push({
          note: null,
          instrument: null,
          velocity: null,
          effect: null
        });
      }
      rows.push({ lineIndex: i, tracks: trackCells });
    }
    return rows;
  }

  /**
   * Converts MIDI track notes into a 64-line tracker matrix
   */
  public static midiTracksToPattern(tracks: MidiTrack[]): TrackerRow[] {
    const pattern = this.createEmptyPattern();

    tracks.forEach((track, trackIdx) => {
      if (trackIdx >= this.NUM_TRACKS) return;

      track.notes.forEach(note => {
        // start time in beats -> 1 beat = 4 tracker lines (16th notes)
        const line = Math.round(note.start * 4);
        if (line >= 0 && line < this.LINES_PER_PATTERN) {
          pattern[line].tracks[trackIdx] = {
            note: note.note,
            instrument: trackIdx + 1,
            velocity: Math.round(note.velocity > 1 ? note.velocity : note.velocity * 127),
            effect: null
          };
        }
      });
    });

    return pattern;
  }

  /**
   * Converts Tracker Matrix lines back into standard MidiNote[] for arrange view
   */
  public static patternToMidiTracks(pattern: TrackerRow[], existingTracks: MidiTrack[]): MidiTrack[] {
    return existingTracks.map((track, trackIdx) => {
      const notes: MidiNote[] = [];

      pattern.forEach(row => {
        const cell = row.tracks[trackIdx];
        if (cell && cell.note !== null) {
          const startBeat = row.lineIndex / 4;
          const vel = (cell.velocity !== null ? cell.velocity : 100) / 127;

          notes.push({
            id: `trk-${trackIdx}-l${row.lineIndex}-${Date.now()}`,
            note: cell.note,
            velocity: Math.max(0.05, Math.min(1.0, vel)),
            start: startBeat,
            duration: 0.25, // 1 line default duration
            track: trackIdx,
            channel: track.channel
          });
        }
      });

      return {
        ...track,
        notes
      };
    });
  }

  /**
   * Formats MIDI note number to Tracker format (e.g. 36 -> "C-1", 37 -> "C#1")
   */
  public static formatNote(note: number | null): string {
    if (note === null) return '...';
    const names = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];
    const oct = Math.floor(note / 12) - 1;
    return `${names[note % 12]}${oct}`;
  }

  /**
   * Formats decimal number to 2-digit Hex (e.g. 127 -> "7F", null -> "..")
   */
  public static formatHex(val: number | null): string {
    if (val === null) return '..';
    return val.toString(16).toUpperCase().padStart(2, '0');
  }

  /**
   * Formats instrument index to 2-digit number (e.g. 1 -> "01", null -> "..")
   */
  public static formatInstrument(val: number | null): string {
    if (val === null) return '..';
    return val.toString().padStart(2, '0');
  }
}
