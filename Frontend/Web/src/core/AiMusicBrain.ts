/**
 * RAIDEN ALIEN DNB DAW - AI Music Brain & Harmonic Theory Engine
 * 
 * Provides:
 * 1. Intelligent prompt parsing for DNB generation.
 * 2. Harmonic chord progression generation with voice leading (Dorian, Phrygian, Minor).
 * 3. Multi-track coordinated musical idea generator.
 */

import { DnbEngine } from './DnbEngine';
import { MidiNote } from './MidiEngine';

export interface ChordDefinition {
  name: string;
  roman: string;
  notes: number[]; // MIDI note numbers
  bassNote: number;
}

export interface AiSoundDesignPreset {
  reeseCutoff: number;    // Hz (120..8000)
  reeseDrive: number;     // 0..1
  reeseFormantX: number;  // 0..1
  reeseFormantY: number;  // 0..1
  subDrive: number;       // 0..1
  verveCutoff: number;    // Hz (200..12000)
  auxSends: {
    reeseCrush: number;     // Track 4 -> AUX 0
    padReverb: number;      // Track 5 -> AUX 1
    leadDelay: number;      // Track 6 -> AUX 2
    bassSidechain: number;  // Track 3 & 4 -> AUX 3
  };
}

export interface ProgressionTemplate {
  id: string;
  name: string;
  mood: string;
  genre: string;
  chords: ChordDefinition[];
}

export class AiMusicBrain {
  /**
   * Generates chord progressions based on key and scale
   */
  public static getChordProgressions(rootKey: number = 2): ProgressionTemplate[] {
    const rootName = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][rootKey % 12];
    const baseOct = 60 + rootKey; // Middle octave

    return [
      {
        id: 'prog-liquid-soul',
        name: `${rootName} Dorian Smooth 9ths (Liquid Roller)`,
        mood: 'Soulful / Deep / Nostalgic',
        genre: 'liquid-dnb',
        chords: [
          // i9 (e.g. Dmin9: D, F, A, C, E)
          { name: `${rootName}m9`, roman: 'i9', notes: [baseOct, baseOct + 3, baseOct + 7, baseOct + 10, baseOct + 14], bassNote: baseOct - 24 },
          // IV13 (e.g. G13: G, B, D, F, E)
          { name: `IV13`, roman: 'IV13', notes: [baseOct + 5, baseOct + 9, baseOct + 12, baseOct + 15, baseOct + 21], bassNote: baseOct - 19 },
          // bVIImaj7 (e.g. Cmaj7)
          { name: `bVIImaj7`, roman: 'bVIImaj7', notes: [baseOct + 10, baseOct + 14, baseOct + 17, baseOct + 21], bassNote: baseOct - 14 },
          // v7 (e.g. Am7)
          { name: `v7`, roman: 'v7', notes: [baseOct + 7, baseOct + 10, baseOct + 14, baseOct + 17], bassNote: baseOct - 17 }
        ]
      },
      {
        id: 'prog-neuro-dark',
        name: `${rootName} Phrygian Menace (Neuro Tech)`,
        mood: 'Dark / Aggressive / Tense',
        genre: 'neurofunk',
        chords: [
          // i (e.g. Dm)
          { name: `${rootName}m`, roman: 'i', notes: [baseOct, baseOct + 3, baseOct + 7], bassNote: baseOct - 24 },
          // bII (e.g. Eb)
          { name: `bII`, roman: 'bII', notes: [baseOct + 1, baseOct + 5, baseOct + 8], bassNote: baseOct - 23 },
          // v (e.g. Am)
          { name: `v`, roman: 'v', notes: [baseOct + 7, baseOct + 10, baseOct + 14], bassNote: baseOct - 17 },
          // i (e.g. Dm)
          { name: `${rootName}m`, roman: 'i', notes: [baseOct, baseOct + 3, baseOct + 7], bassNote: baseOct - 24 }
        ]
      },
      {
        id: 'prog-classic-jungle',
        name: `${rootName} Natural Minor 90s Jungle Classic`,
        mood: 'Atmospheric / Raw / Cinematic',
        genre: 'jungle',
        chords: [
          // i (e.g. Dm)
          { name: `${rootName}m`, roman: 'i', notes: [baseOct, baseOct + 3, baseOct + 7, baseOct + 10], bassNote: baseOct - 24 },
          // bVI (e.g. Bb)
          { name: `bVImaj7`, roman: 'bVImaj7', notes: [baseOct + 8, baseOct + 12, baseOct + 15, baseOct + 19], bassNote: baseOct - 16 },
          // bIII (e.g. F)
          { name: `bIII`, roman: 'bIII', notes: [baseOct + 3, baseOct + 7, baseOct + 10], bassNote: baseOct - 21 },
          // bVII (e.g. C)
          { name: `bVII`, roman: 'bVII', notes: [baseOct + 10, baseOct + 14, baseOct + 17], bassNote: baseOct - 14 }
        ]
      }
    ];
  }

  /**
   * Computes a genre/mood-matched C++ synth + mixer AUX preset from a natural language prompt.
   */
  public static computeSoundPresetForPrompt(genre: string, prompt: string): AiSoundDesignPreset {
    const q = prompt.toLowerCase();
    const isDark = q.includes('dark') || q.includes('heavy') || q.includes('filth') || genre === 'neurofunk';
    const isWarm = q.includes('liquid') || q.includes('warm') || q.includes('soul') || genre === 'liquid-dnb';
    const isRaw = q.includes('jungle') || q.includes('amen') || q.includes('raw') || genre === 'jungle';

    if (isWarm) {
      return {
        reeseCutoff: 950,
        reeseDrive: 0.28,
        reeseFormantX: 0.35,
        reeseFormantY: 0.65,
        subDrive: 0.15,
        verveCutoff: 5800,
        auxSends: { reeseCrush: 0.15, padReverb: 0.68, leadDelay: 0.45, bassSidechain: 0.55 },
      };
    }
    if (isRaw) {
      return {
        reeseCutoff: 1450,
        reeseDrive: 0.55,
        reeseFormantX: 0.48,
        reeseFormantY: 0.4,
        subDrive: 0.38,
        verveCutoff: 3400,
        auxSends: { reeseCrush: 0.62, padReverb: 0.35, leadDelay: 0.38, bassSidechain: 0.6 },
      };
    }
    if (isDark) {
      return {
        reeseCutoff: 2400,
        reeseDrive: 0.82,
        reeseFormantX: 0.72,
        reeseFormantY: 0.32,
        subDrive: 0.45,
        verveCutoff: 2800,
        auxSends: { reeseCrush: 0.75, padReverb: 0.42, leadDelay: 0.32, bassSidechain: 0.82 },
      };
    }
    return {
      reeseCutoff: 1850,
      reeseDrive: 0.6,
      reeseFormantX: 0.55,
      reeseFormantY: 0.5,
      subDrive: 0.3,
      verveCutoff: 4200,
      auxSends: { reeseCrush: 0.45, padReverb: 0.45, leadDelay: 0.35, bassSidechain: 0.68 },
    };
  }

  /**
   * Translates natural language prompt and idea parameters into multi-track notes + C++ synth/mix preset
   */
  public static generateIdeaFromPrompt(
    prompt: string,
    rootKey: number = 2,
    bars: number = 4
  ): {
    drumNotes: MidiNote[];
    bassNotes: MidiNote[];
    chordNotes: MidiNote[];
    genre: string;
    soundPreset: AiSoundDesignPreset;
    summary: string;
  } {
    const q = prompt.toLowerCase();
    let genre = 'neurofunk';
    if (q.includes('liquid') || q.includes('soul') || q.includes('warm')) {
      genre = 'liquid-dnb';
    } else if (q.includes('jungle') || q.includes('amen') || q.includes('raw')) {
      genre = 'jungle';
    } else if (q.includes('jump') || q.includes('laser') || q.includes('bounce')) {
      genre = 'jump-up';
    }

    // Drums (Kick Ch 10)
    const rawKick = DnbEngine.generateSingleTrackGroove(10, bars, genre, rootKey);
    // Bass (Sub Ch 1 / Reese Ch 2)
    const rawBass = DnbEngine.generateSingleTrackGroove(2, bars, genre, rootKey);
    // Chords (Pad Ch 3)
    const rawPads = DnbEngine.generateSingleTrackGroove(3, bars, genre, rootKey);
    const soundPreset = AiMusicBrain.computeSoundPresetForPrompt(genre, prompt);

    return {
      drumNotes: rawKick,
      bassNotes: rawBass,
      chordNotes: rawPads,
      genre,
      soundPreset,
      summary: `AI Orchestrated: ${bars} bars of ${genre.toUpperCase()} (Key: ${rootKey}, ${rawKick.length + rawBass.length + rawPads.length} events + C++ Synth/AUX Preset)`
    };
  }
}
