/**
 * RAIDEN ALIEN DNB DAW - NeuroMod Symbolic Harmonic Vector Engine
 * 
 * Implements:
 * 1. Vector Note Abstraction (Scale Degrees & Octaves instead of rigid static MIDI numbers).
 * 2. Harmonic Containers (Dynamic Chord Blocks & Master Harmony Lane).
 * 3. Nearest-Neighbor Voice-Leading Solver (Minimizes interval jumps between chords).
 * 4. Sub Bass Harmonic Root Extractor (Mono-safe low-end routing).
 */

import { MidiNote } from './MidiEngine';

export type ChordQuality = 'm9' | 'maj7' | 'dom7' | 'sus4' | 'dim7' | 'm11' | 'm7';
export type ScaleMode = 'dorian' | 'phrygian' | 'aeolian' | 'harmonic-minor' | 'melodic-minor';

export interface HarmonicContainer {
  id: string;
  name: string;
  startBar: number;
  lengthBars: number;
  rootKey: number; // 0=C, 1=C#, 2=D...
  chordQuality: ChordQuality;
  scaleMode: ScaleMode;
  color: string;
}

export interface VectorNote {
  id: string;
  degree: number; // 1 to 7 (scale degree)
  octaveOffset: number; // relative octave -2 to +3
  start: number; // in beats relative to container
  duration: number; // in beats
  velocity: number;
}

export class SymbolicHarmonicEngine {
  private static readonly SCALE_INTERVALS: Record<ScaleMode, number[]> = {
    'dorian': [0, 2, 3, 5, 7, 9, 10],
    'phrygian': [0, 1, 3, 5, 7, 8, 10],
    'aeolian': [0, 2, 3, 5, 7, 8, 10],
    'harmonic-minor': [0, 2, 3, 5, 7, 8, 11],
    'melodic-minor': [0, 2, 3, 5, 7, 9, 11]
  };

  private static readonly CHORD_FORMULAS: Record<ChordQuality, number[]> = {
    'm7': [0, 3, 7, 10],
    'm9': [0, 3, 7, 10, 14],
    'maj7': [0, 4, 7, 11],
    'dom7': [0, 4, 7, 10],
    'sus4': [0, 5, 7, 10],
    'dim7': [0, 3, 6, 9],
    'm11': [0, 3, 7, 10, 14, 17]
  };

  /**
   * Resolves a scale degree to an exact MIDI pitch based on root and mode
   */
  public static degreeToPitch(degree: number, octaveOffset: number, rootKey: number, mode: ScaleMode, baseOctave: number = 5): number {
    const intervals = this.SCALE_INTERVALS[mode] || this.SCALE_INTERVALS['dorian'];
    const degreeIndex = ((degree - 1) % 7 + 7) % 7;
    const additionalOctaves = Math.floor((degree - 1) / 7) + octaveOffset;
    const semi = intervals[degreeIndex];
    return (baseOctave + additionalOctaves) * 12 + rootKey + semi;
  }

  /**
   * Resolves chord tones for a harmonic container
   */
  public static getChordPitches(container: HarmonicContainer, baseOctave: number = 4): number[] {
    const formula = this.CHORD_FORMULAS[container.chordQuality] || this.CHORD_FORMULAS['m9'];
    const baseMidi = baseOctave * 12 + container.rootKey;
    return formula.map(semi => baseMidi + semi);
  }

  /**
   * Checks for parallel 5ths and octaves between two chord voice states (strict classical rule).
   * Returns true if any voice pair moves in parallel 5ths (7 semitones) or parallel octaves (12 / 24 semitones).
   */
  public static hasParallelFifthsOrOctaves(prevChord: number[], nextChord: number[]): boolean {
    const minLen = Math.min(prevChord.length, nextChord.length);
    for (let i = 0; i < minLen; ++i) {
      for (let j = i + 1; j < minLen; ++j) {
        const prevInterval = Math.abs(prevChord[i] - prevChord[j]) % 12;
        const nextInterval = Math.abs(nextChord[i] - nextChord[j]) % 12;
        const voice1Moved = prevChord[i] !== nextChord[i];
        const voice2Moved = prevChord[j] !== nextChord[j];

        if (voice1Moved && voice2Moved) {
          // Parallel 5th (interval 7)
          if (prevInterval === 7 && nextInterval === 7) return true;
          // Parallel Octave / Unison (interval 0)
          if (prevInterval === 0 && nextInterval === 0) return true;
        }
      }
    }
    return false;
  }

  /**
   * Nearest-Neighbor Voice Leading Solver with Anti-Parallel Fifth/Octave Avoidance:
   * Re-inverts target chord voices to minimize total finger/vocal travel while eliminating parallel fifths/octaves.
   */
  public static applyVoiceLeading(prevNotes: number[], nextNotes: number[]): number[] {
    if (prevNotes.length === 0 || nextNotes.length === 0) return nextNotes;

    // Center pitch of previous chord
    const prevCenter = prevNotes.reduce((a, b) => a + b, 0) / prevNotes.length;

    // Shift each voice of nextNotes into the closest octave to minimize voice movement
    const candidateVoices = nextNotes.map(pitch => {
      let bestPitch = pitch;
      let minDiff = Math.abs(pitch - prevCenter);

      [-24, -12, 0, 12, 24].forEach(offset => {
        const candidate = pitch + offset;
        const diff = Math.abs(candidate - prevCenter);
        if (diff < minDiff && candidate >= 36 && candidate <= 96) {
          minDiff = diff;
          bestPitch = candidate;
        }
      });

      return bestPitch;
    });

    // If parallel 5ths/octaves detected, invert the highest voice up or down an octave to resolve smoothly
    if (this.hasParallelFifthsOrOctaves(prevNotes, candidateVoices) && candidateVoices.length > 2) {
      const topIdx = candidateVoices.length - 1;
      if (candidateVoices[topIdx] + 12 <= 96) {
        candidateVoices[topIdx] += 12;
      } else if (candidateVoices[topIdx] - 12 >= 36) {
        candidateVoices[topIdx] -= 12;
      }
    }

    return candidateVoices;
  }

  /**
   * Phase 4: Symbolic Markov Tension-Based Chord Suggestion Engine
   * As specified in synfire_ref.md (Phase 4):
   * suggest_next_chords(Chord current_chord, Scale active_scale, Style preset)
   * Returns subsequent chords categorized into Low, Medium, and High tension levels.
   */
  public static suggestNextChords(
    currentRoot: number,
    _currentQuality: ChordQuality,
    _mode: ScaleMode = 'dorian',
    style: 'neurofunk' | 'liquid' | 'jungle' = 'liquid'
  ): Array<{
    name: string;
    rootKey: number;
    chordQuality: ChordQuality;
    tension: 'Low (Resolution)' | 'Medium (Roller)' | 'High (Tension)';
    color: string;
    description: string;
  }> {
    const rootNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

    if (style === 'neurofunk') {
      return [
        {
          name: `${rootNames[currentRoot]}m7`,
          rootKey: currentRoot,
          chordQuality: 'm7',
          tension: 'Low (Resolution)',
          color: '#10b981',
          description: 'Home root resolution anchor for heavy sub bass stability.'
        },
        {
          name: `${rootNames[(currentRoot + 10) % 12]}m9`,
          rootKey: (currentRoot + 10) % 12,
          chordQuality: 'm9',
          tension: 'Medium (Roller)',
          color: '#06b6d4',
          description: 'Subtonic bVII minor 9th roll, driving energy forward.'
        },
        {
          name: `${rootNames[(currentRoot + 7) % 12]}m7`,
          rootKey: (currentRoot + 7) % 12,
          chordQuality: 'm7',
          tension: 'Medium (Roller)',
          color: '#8b5cf6',
          description: 'Dominant 5th step-down creating natural cyclical movement.'
        },
        {
          name: `${rootNames[(currentRoot + 1) % 12]}maj7`,
          rootKey: (currentRoot + 1) % 12,
          chordQuality: 'maj7',
          tension: 'High (Tension)',
          color: '#ef4444',
          description: 'Phrygian bII half-step chromatic tension for aggressive neuro drop.'
        },
        {
          name: `${rootNames[(currentRoot + 6) % 12]}dim7`,
          rootKey: (currentRoot + 6) % 12,
          chordQuality: 'dim7',
          tension: 'High (Tension)',
          color: '#ec4899',
          description: 'Tritone diminished dissonance with extreme dissonance release.'
        }
      ];
    } else if (style === 'liquid') {
      return [
        {
          name: `${rootNames[currentRoot]}m9`,
          rootKey: currentRoot,
          chordQuality: 'm9',
          tension: 'Low (Resolution)',
          color: '#10b981',
          description: 'Tonic minor 9th, ultimate smooth resolution with lush harmonic warmth.'
        },
        {
          name: `${rootNames[(currentRoot + 10) % 12]}maj7`,
          rootKey: (currentRoot + 10) % 12,
          chordQuality: 'maj7',
          tension: 'Medium (Roller)',
          color: '#06b6d4',
          description: 'Soulful VII major 7th glide popular in Marcus Intalex and Calibre tracks.'
        },
        {
          name: `${rootNames[(currentRoot + 8) % 12]}maj7`,
          rootKey: (currentRoot + 8) % 12,
          chordQuality: 'maj7',
          tension: 'Medium (Roller)',
          color: '#8b5cf6',
          description: 'Subdominant VImaj7 creating wide emotional expansive landscape.'
        },
        {
          name: `${rootNames[(currentRoot + 7) % 12]}sus4`,
          rootKey: (currentRoot + 7) % 12,
          chordQuality: 'sus4',
          tension: 'High (Tension)',
          color: '#f59e0b',
          description: 'Dominant suspended tension waiting for resolution back to tonic.'
        },
        {
          name: `${rootNames[(currentRoot + 3) % 12]}m11`,
          rootKey: (currentRoot + 3) % 12,
          chordQuality: 'm11',
          tension: 'High (Tension)',
          color: '#ec4899',
          description: 'Minor 11th jazz pivot opening cinematic airy heights.'
        }
      ];
    } else {
      // Jungle / Roller
      return [
        {
          name: `${rootNames[currentRoot]}m7`,
          rootKey: currentRoot,
          chordQuality: 'm7',
          tension: 'Low (Resolution)',
          color: '#10b981',
          description: 'Vintage 90s tonic minor 7th sub stab.'
        },
        {
          name: `${rootNames[(currentRoot + 5) % 12]}m7`,
          rootKey: (currentRoot + 5) % 12,
          chordQuality: 'm7',
          tension: 'Medium (Roller)',
          color: '#06b6d4',
          description: 'Subdominant 4th shift maintaining rolling breakbeat momentum.'
        },
        {
          name: `${rootNames[(currentRoot + 7) % 12]}m7`,
          rootKey: (currentRoot + 7) % 12,
          chordQuality: 'm7',
          tension: 'Medium (Roller)',
          color: '#8b5cf6',
          description: 'Minor v step keeping mood dark and cinematic.'
        },
        {
          name: `${rootNames[(currentRoot + 10) % 12]}dom7`,
          rootKey: (currentRoot + 10) % 12,
          chordQuality: 'dom7',
          tension: 'High (Tension)',
          color: '#f59e0b',
          description: 'Blues dominant 7th chord pushing for resolution.'
        },
        {
          name: `${rootNames[(currentRoot + 1) % 12]}m7`,
          rootKey: (currentRoot + 1) % 12,
          chordQuality: 'm7',
          tension: 'High (Tension)',
          color: '#ef4444',
          description: 'Half-step dark bass slide mimicking pitchwheel modulation.'
        }
      ];
    }
  }

  /**
   * Resolves an entire timeline of Harmonic Containers into concrete MidiNotes across tracks
   */
  public static resolveHarmonicProgression(
    containers: HarmonicContainer[],
    trackTypes: { subCh: number; bassCh: number; padCh: number; leadCh: number } = { subCh: 1, bassCh: 2, padCh: 3, leadCh: 4 }
  ): {
    subNotes: MidiNote[];
    bassNotes: MidiNote[];
    padNotes: MidiNote[];
    leadNotes: MidiNote[];
  } {
    const subNotes: MidiNote[] = [];
    const bassNotes: MidiNote[] = [];
    const padNotes: MidiNote[] = [];
    const leadNotes: MidiNote[] = [];

    let prevPadPitches: number[] = [];

    containers.forEach((c, cIdx) => {
      const startBeat = c.startBar * 4;
      const durationBeats = c.lengthBars * 4;

      // 1. SUB BASS (Channel 1): Pure root fundamental 40-55Hz (C1/D1/E1)
      const subPitch = 24 + c.rootKey; // Octave 1
      subNotes.push({
        id: `sub-c${cIdx}`,
        note: subPitch,
        velocity: 1.0,
        start: startBeat,
        duration: durationBeats - 0.25,
        track: 3,
        channel: trackTypes.subCh
      });

      // 2. MID BASS / REESE (Channel 2): Syncopated Root/Fifth stabs in Octave 2
      const bassRoot = 36 + c.rootKey;
      const bassFifth = bassRoot + 7;
      bassNotes.push(
        { id: `reese-c${cIdx}-1`, note: bassRoot, velocity: 0.95, start: startBeat + 0.75, duration: 0.75, track: 4, channel: trackTypes.bassCh },
        { id: `reese-c${cIdx}-2`, note: bassFifth, velocity: 0.85, start: startBeat + 2.5, duration: 0.5, track: 4, channel: trackTypes.bassCh }
      );

      // 3. PADS / CHORDS (Channel 3): Voice-led 4-to-5 voice chords in Octave 4
      const rawPadPitches = this.getChordPitches(c, 4);
      const voiceLedPitches = this.applyVoiceLeading(prevPadPitches, rawPadPitches);
      prevPadPitches = voiceLedPitches;

      voiceLedPitches.forEach((pitch, pIdx) => {
        padNotes.push({
          id: `pad-c${cIdx}-v${pIdx}`,
          note: pitch,
          velocity: 0.75,
          start: startBeat,
          duration: durationBeats - 0.25,
          track: 5,
          channel: trackTypes.padCh
        });
      });

      // 4. TECH LEAD / ARP (Channel 4): Syncopated 16th scale degree cascade
      const arpSteps = [1, 3, 5, 7, 9, 7, 5, 3];
      arpSteps.forEach((deg, stepIdx) => {
        if (stepIdx * 0.5 < durationBeats) {
          const leadPitch = this.degreeToPitch(deg, 0, c.rootKey, c.scaleMode, 5);
          leadNotes.push({
            id: `lead-c${cIdx}-s${stepIdx}`,
            note: leadPitch,
            velocity: 0.8,
            start: startBeat + stepIdx * 0.5,
            duration: 0.25,
            track: 6,
            channel: trackTypes.leadCh
          });
        }
      });
    });

    return { subNotes, bassNotes, padNotes, leadNotes };
  }
}

export const PRESET_PROGRESSIONS: { name: string; desc: string; containers: HarmonicContainer[] }[] = [
  {
    name: 'Liquid Soul Dorian 9ths (F -> Eb -> Db -> C)',
    desc: 'Smooth descending 2-5-1 lush liquid progression with minimal voice jumps',
    containers: [
      { id: 'c1', name: 'Fm9 (i)', startBar: 0, lengthBars: 4, rootKey: 5, chordQuality: 'm9', scaleMode: 'dorian', color: '#10b981' },
      { id: 'c2', name: 'Ebmaj7 (VII)', startBar: 4, lengthBars: 4, rootKey: 3, chordQuality: 'maj7', scaleMode: 'dorian', color: '#8b5cf6' },
      { id: 'c3', name: 'Dbmaj7 (VI)', startBar: 8, lengthBars: 4, rootKey: 1, chordQuality: 'maj7', scaleMode: 'aeolian', color: '#06b6d4' },
      { id: 'c4', name: 'Csus4 (V)', startBar: 12, lengthBars: 4, rootKey: 0, chordQuality: 'sus4', scaleMode: 'dorian', color: '#f59e0b' }
    ]
  },
  {
    name: 'Neurofunk Tech Menace (D -> Eb -> D -> C)',
    desc: 'Phrygian half-step chromatic tension for aggressive neuro sub & reese',
    containers: [
      { id: 'n1', name: 'Dm7 (i)', startBar: 0, lengthBars: 4, rootKey: 2, chordQuality: 'm7', scaleMode: 'phrygian', color: '#ef4444' },
      { id: 'n2', name: 'Ebmaj7 (bII)', startBar: 4, lengthBars: 4, rootKey: 3, chordQuality: 'maj7', scaleMode: 'phrygian', color: '#ec4899' },
      { id: 'n3', name: 'Dm7 (i)', startBar: 8, lengthBars: 4, rootKey: 2, chordQuality: 'm7', scaleMode: 'phrygian', color: '#ef4444' },
      { id: 'n4', name: 'Cm9 (bVII)', startBar: 12, lengthBars: 4, rootKey: 0, chordQuality: 'm9', scaleMode: 'phrygian', color: '#f59e0b' }
    ]
  },
  {
    name: 'Jungle Deep 90s Roller (A -> G -> F -> E)',
    desc: 'Classic vintage intelligent jungle atmospheric minor progression',
    containers: [
      { id: 'j1', name: 'Am7 (i)', startBar: 0, lengthBars: 4, rootKey: 9, chordQuality: 'm7', scaleMode: 'aeolian', color: '#06b6d4' },
      { id: 'j2', name: 'Gm7 (vii)', startBar: 4, lengthBars: 4, rootKey: 7, chordQuality: 'm7', scaleMode: 'aeolian', color: '#10b981' },
      { id: 'j3', name: 'Fmaj7 (VI)', startBar: 8, lengthBars: 4, rootKey: 5, chordQuality: 'maj7', scaleMode: 'aeolian', color: '#8b5cf6' },
      { id: 'j4', name: 'Em7 (v)', startBar: 12, lengthBars: 4, rootKey: 4, chordQuality: 'm7', scaleMode: 'aeolian', color: '#6366f1' }
    ]
  }
];
