/**
 * RAIDEN ALIEN DNB DAW - NeuroMod Phase 3: Rhythmic & Melodic Decoupler
 * 
 * Implements:
 * 1. RhythmProfile: Pure timing, duration, velocity & gate flags (Zero Pitch).
 * 2. PitchContour: Pure abstract scale/chord trajectory vectors (Zero Timing).
 * 3. PhraseFactory: Dynamic cross-pollination engine (zip_phrase) with humanization & pitch clamping.
 */

import { MidiNote } from './MidiEngine';
import { HarmonicContainer, SymbolicHarmonicEngine } from './SymbolicHarmonicEngine';

export interface GateEvent {
  startBeat: number;       // relative to container (in beats)
  durationBeats: number;   // duration (in beats)
  velocity: number;        // 0.0 to 1.0
  isLegato?: boolean;      // tie to next gate
}

export interface RhythmProfile {
  id: string;
  name: string;
  genre: 'Neurofunk' | 'Liquid' | 'Jungle' | 'JumpUp' | 'Techno';
  category: 'drums' | 'bass' | 'lead' | 'pad' | 'arpeggio';
  gates: GateEvent[];
}

export type ContourTarget = 'scale-degree' | 'chord-tone';

export interface PitchStep {
  target: ContourTarget;
  index: number;         // 1 to 7 for scale-degree, or 0 to 4 for chord-tone (root, 3rd, 5th, 7th, 9th)
  octaveOffset: number;  // -2 to +3
}

export interface PitchContour {
  id: string;
  name: string;
  steps: PitchStep[];
}

export interface HumanizeOptions {
  timingJitterMs?: number;   // +/- ms micro-timing jitter
  velocityJitter?: number;   // +/- velocity randomness (0.0 to 0.15)
  minPitchMidi?: number;     // e.g. 36 (C2)
  maxPitchMidi?: number;     // e.g. 84 (C6)
}

export class PhraseFactory {
  /**
   * FACTORY PRESET RHYTHM PROFILES
   */
  public static readonly FACTORY_RHYTHMS: RhythmProfile[] = [
    {
      id: 'r-neuro-reese-syncopated',
      name: 'Neurofunk Heavyweight Reese Stab',
      genre: 'Neurofunk',
      category: 'bass',
      gates: [
        { startBeat: 0.0, durationBeats: 0.75, velocity: 0.95 },
        { startBeat: 1.25, durationBeats: 0.5, velocity: 0.85 },
        { startBeat: 2.5, durationBeats: 0.75, velocity: 0.9 },
        { startBeat: 3.5, durationBeats: 0.25, velocity: 0.75 }
      ]
    },
    {
      id: 'r-amen-shuffle-hats',
      name: 'Amen Break Shuffled 16ths',
      genre: 'Jungle',
      category: 'drums',
      gates: [
        { startBeat: 0.0, durationBeats: 0.25, velocity: 0.9 },
        { startBeat: 0.25, durationBeats: 0.2, velocity: 0.6 },
        { startBeat: 0.5, durationBeats: 0.25, velocity: 0.85 },
        { startBeat: 0.75, durationBeats: 0.2, velocity: 0.55 },
        { startBeat: 1.0, durationBeats: 0.25, velocity: 0.9 },
        { startBeat: 1.5, durationBeats: 0.25, velocity: 0.8 },
        { startBeat: 2.0, durationBeats: 0.25, velocity: 0.9 },
        { startBeat: 2.25, durationBeats: 0.2, velocity: 0.65 },
        { startBeat: 2.75, durationBeats: 0.2, velocity: 0.7 },
        { startBeat: 3.0, durationBeats: 0.25, velocity: 0.9 },
        { startBeat: 3.5, durationBeats: 0.4, velocity: 0.75 }
      ]
    },
    {
      id: 'r-liquid-rolling-arp',
      name: 'Liquid Rolling 16th Arp',
      genre: 'Liquid',
      category: 'arpeggio',
      gates: Array.from({ length: 8 }, (_, i) => ({
        startBeat: i * 0.5,
        durationBeats: 0.4,
        velocity: i % 2 === 0 ? 0.85 : 0.65
      }))
    },
    {
      id: 'r-jumpup-laser-triplets',
      name: 'Jump-Up Laser Stabs',
      genre: 'JumpUp',
      category: 'lead',
      gates: [
        { startBeat: 0.0, durationBeats: 0.33, velocity: 0.95 },
        { startBeat: 0.33, durationBeats: 0.33, velocity: 0.9 },
        { startBeat: 0.66, durationBeats: 0.33, velocity: 0.85 },
        { startBeat: 2.0, durationBeats: 0.5, velocity: 1.0 },
        { startBeat: 3.0, durationBeats: 0.25, velocity: 0.8 }
      ]
    }
  ];

  /**
   * FACTORY PRESET PITCH CONTOURS
   */
  public static readonly FACTORY_CONTOURS: PitchContour[] = [
    {
      id: 'c-root-fifth-drop',
      name: 'Root / 5th Bass Drop Trajectory',
      steps: [
        { target: 'chord-tone', index: 0, octaveOffset: 0 }, // Root
        { target: 'chord-tone', index: 2, octaveOffset: 0 }, // 5th
        { target: 'chord-tone', index: 0, octaveOffset: 0 }, // Root
        { target: 'chord-tone', index: 3, octaveOffset: 0 }  // 7th
      ]
    },
    {
      id: 'c-liquid-jazz-9th-cascade',
      name: 'Liquid Jazz 9th Cascading Arp',
      steps: [
        { target: 'scale-degree', index: 1, octaveOffset: 0 }, // 1
        { target: 'scale-degree', index: 3, octaveOffset: 0 }, // 3
        { target: 'scale-degree', index: 5, octaveOffset: 0 }, // 5
        { target: 'scale-degree', index: 7, octaveOffset: 0 }, // 7
        { target: 'scale-degree', index: 9, octaveOffset: 0 }, // 9th
        { target: 'scale-degree', index: 7, octaveOffset: 0 },
        { target: 'scale-degree', index: 5, octaveOffset: 0 },
        { target: 'scale-degree', index: 3, octaveOffset: 0 }
      ]
    },
    {
      id: 'c-phrygian-menace-contour',
      name: 'Phrygian Chromatic Menace (1 -> b2 -> 1 -> b7)',
      steps: [
        { target: 'scale-degree', index: 1, octaveOffset: 0 },
        { target: 'scale-degree', index: 2, octaveOffset: 0 }, // b2 in phrygian
        { target: 'scale-degree', index: 1, octaveOffset: 0 },
        { target: 'scale-degree', index: 7, octaveOffset: -1 }
      ]
    },
    {
      id: 'c-octave-bounce',
      name: 'Octave Pumping Stabs',
      steps: [
        { target: 'chord-tone', index: 0, octaveOffset: 0 },
        { target: 'chord-tone', index: 0, octaveOffset: 1 },
        { target: 'chord-tone', index: 0, octaveOffset: 0 },
        { target: 'chord-tone', index: 0, octaveOffset: 1 }
      ]
    }
  ];

  /**
   * ZIPS a RhythmProfile + PitchContour into concrete MidiNotes conformed to a HarmonicContainer
   * 
   * As specified in synfire_ref.md:
   * zip_phrase(RhythmProfile rhythm, PitchContour contour, HarmonicContainer active_harmony)
   */
  public static zipPhrase(
    rhythm: RhythmProfile,
    contour: PitchContour,
    harmony: HarmonicContainer,
    trackChannel: number = 2,
    baseOctave: number = 3,
    options: HumanizeOptions = {}
  ): MidiNote[] {
    const notes: MidiNote[] = [];
    const chordPitches = SymbolicHarmonicEngine.getChordPitches(harmony, baseOctave);
    const stepsCount = contour.steps.length;

    if (rhythm.gates.length === 0 || stepsCount === 0) return notes;

    rhythm.gates.forEach((gate, idx) => {
      // 1. Resolve contour step mapped to this rhythmic index (looping or modulo)
      const step = contour.steps[idx % stepsCount];
      let pitch: number;

      if (step.target === 'chord-tone') {
        // Map to chord tone index (0=Root, 1=3rd, 2=5th, 3=7th, 4=9th)
        const toneIdx = Math.min(step.index, chordPitches.length - 1);
        pitch = chordPitches[toneIdx] + (step.octaveOffset * 12);
      } else {
        // Map to scale degree relative to container
        pitch = SymbolicHarmonicEngine.degreeToPitch(
          step.index,
          step.octaveOffset,
          harmony.rootKey,
          harmony.scaleMode,
          baseOctave
        );
      }

      // 2. Pitch Range Clamping (Fold into range)
      if (options.minPitchMidi !== undefined && pitch < options.minPitchMidi) {
        while (pitch < options.minPitchMidi) pitch += 12;
      }
      if (options.maxPitchMidi !== undefined && pitch > options.maxPitchMidi) {
        while (pitch > options.maxPitchMidi) pitch -= 12;
      }

      // 3. Humanization (Micro-timing & Velocity Jitter)
      let velocity = gate.velocity;
      if (options.velocityJitter) {
        const jitter = (Math.random() * 2 - 1) * options.velocityJitter;
        velocity = Math.max(0.1, Math.min(1.0, velocity + jitter));
      }

      let startBeat = (harmony.startBar * 4) + gate.startBeat;
      if (options.timingJitterMs) {
        // Convert ms jitter to beats (approx @ 174 BPM, 1 beat = 344ms)
        const msPerBeat = 344; // standard 174 BPM
        const beatJitter = ((Math.random() * 2 - 1) * options.timingJitterMs) / msPerBeat;
        startBeat = Math.max(0, startBeat + beatJitter);
      }

      notes.push({
        id: `zip-${rhythm.id}-${contour.id}-${idx}`,
        note: pitch,
        velocity: Number(velocity.toFixed(2)),
        start: Number(startBeat.toFixed(3)),
        duration: gate.durationBeats,
        track: trackChannel - 1,
        channel: trackChannel
      });
    });

    return notes;
  }
}
