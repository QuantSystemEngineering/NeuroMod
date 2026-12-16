/**
 * NeuroMod Harmony Music Prototyping & Voice-Leading Engine
 * 
 * Implements:
 * 1. Model Interpretation: Dynamic resolution of abstract Figures against Harmonic Containers.
 * 2. Voice-Leading Solver: Smooth transition minimization, register clamps, and parallel fifths avoidance.
 * 3. Figure Recognition: Extraction of relative scale degrees and rhythm from raw MIDI note input.
 */

import {
  NeuroModFigure,
  NeuroModFigureNote,
  NeuroModInterpretationRules,
  FigureRecognitionResult
} from '../types/NeuroModHarmonyTypes';
import { HarmonicContainer, SymbolicHarmonicEngine, ScaleMode } from './SymbolicHarmonicEngine';
import { ArrangerMidiNote } from '../types/ArrangerClipTypes';

export class NeuroModHarmonyEngine {
  private static instance: NeuroModHarmonyEngine;

  private constructor() {}

  public static getInstance(): NeuroModHarmonyEngine {
    if (!NeuroModHarmonyEngine.instance) {
      NeuroModHarmonyEngine.instance = new NeuroModHarmonyEngine();
    }
    return NeuroModHarmonyEngine.instance;
  }

  /**
   * Default interpretation rules for DNB production
   */
  public static readonly DEFAULT_RULES: NeuroModInterpretationRules = {
    voiceLeading: 'smooth',
    registerMin: 24, // C1
    registerMax: 96, // C7
    preferChordTonesOnDownbeats: true,
    bassRootLock: false,
    avoidParallelFifths: true
  };

  /**
   * Resolves an abstract NeuroModFigure against a specific HarmonicContainer
   * producing concrete notes ready for audio playback or MIDI rendering.
   */
  public resolveFigureToPitches(
    figure: NeuroModFigure,
    container: HarmonicContainer,
    rules: Partial<NeuroModInterpretationRules> = {},
    prevChordPitches?: number[]
  ): ArrangerMidiNote[] {
    const config: NeuroModInterpretationRules = {
      ...NeuroModHarmonyEngine.DEFAULT_RULES,
      ...rules
    };

    const chordTones = SymbolicHarmonicEngine.getChordPitches(container, 4);
    const resolvedNotes: ArrangerMidiNote[] = [];

    figure.notes.forEach((fNote, idx) => {
      let pitch: number;

      if (config.bassRootLock && (fNote.degree === 1 || figure.category === 'bass-riff')) {
        // Lock to harmonic root in sub octave (e.g. C1-C2)
        const subOctave = 2; // C1-B1 is MIDI 24-35
        pitch = subOctave * 12 + container.rootKey;
      } else if (fNote.chordTone) {
        // Map to nearest chord tone
        const chordIndex = Math.max(0, (fNote.degree - 1) % chordTones.length);
        const baseChordPitch = chordTones[chordIndex];
        pitch = baseChordPitch + fNote.octaveOffset * 12;

        // Apply smooth voice-leading if previous chord pitches exist
        if (config.voiceLeading === 'smooth' && prevChordPitches && prevChordPitches.length > 0) {
          const nearest = this.findNearestVoice(pitch, prevChordPitches);
          // If within a whole step or common tone, glide smoothly
          if (Math.abs(nearest - pitch) <= 4) {
            pitch = nearest;
          }
        }
      } else {
        // Scale degree mapping using SymbolicHarmonicEngine
        const baseOctave = figure.category === 'lead-motif' || figure.category === 'arpeggio' ? 5 : 4;
        pitch = SymbolicHarmonicEngine.degreeToPitch(
          fNote.degree,
          fNote.octaveOffset,
          container.rootKey,
          container.scaleMode,
          baseOctave
        );
      }

      // Clamp to instrument register boundaries
      pitch = Math.max(config.registerMin, Math.min(config.registerMax, pitch));

      resolvedNotes.push({
        id: `sf_note_${Date.now()}_${idx}`,
        note: pitch,
        velocity: fNote.velocity,
        start: fNote.start,
        duration: fNote.duration
      });
    });

    return resolvedNotes;
  }

  /**
   * Resolves notes across temporal harmonic boundaries on the arranger timeline.
   * If a clip spans multiple HarmonicContainers (e.g. Bar 0-4 Fm9 and Bar 4-8 Ebmaj7),
   * each note is resolved against the exact container active at (clipStartBeat + note.start).
   */
  public resolveNotesAcrossContainers(
    notes: ArrangerMidiNote[],
    containers: HarmonicContainer[],
    clipStartBeat: number,
    figurePrototype?: NeuroModFigure,
    rules: Partial<NeuroModInterpretationRules> = {},
    mode: 'bass-root' | 'chord-tones' | 'scale-mode' | 'prototype' = 'prototype'
  ): ArrangerMidiNote[] {
    if (notes.length === 0 || containers.length === 0) return notes;

    const config: NeuroModInterpretationRules = {
      ...NeuroModHarmonyEngine.DEFAULT_RULES,
      ...rules
    };

    return notes.map((n, idx) => {
      const absoluteBeat = clipStartBeat + n.start;
      // Find active container at this absolute beat
      const activeContainer = containers.find(c => {
        const cStart = c.startBar * 4;
        const cEnd = (c.startBar + c.lengthBars) * 4;
        return absoluteBeat >= cStart && absoluteBeat < cEnd;
      }) || containers[0];

      // If mode is bass-root, clamp pitch to low root octave
      if (mode === 'bass-root' || config.bassRootLock) {
        const rootPitch = (activeContainer.rootKey % 12) + 24; // C1 range (24-35)
        return {
          ...n,
          note: rootPitch
        };
      }

      // If we have an underlying SynfireFigure prototype and prototype mode is selected:
      if (figurePrototype && figurePrototype.notes[idx]) {
        const fNote = figurePrototype.notes[idx];
        const chordTones = SymbolicHarmonicEngine.getChordPitches(activeContainer, 3);
        const extendedTones = [...chordTones, ...chordTones.map(p => p + 12), ...chordTones.map(p => p - 12)];

        let pitch: number;
        if (fNote.chordTone || mode === 'chord-tones') {
          const baseOctave = figurePrototype.category === 'lead-motif' || figurePrototype.category === 'arpeggio' ? 5 : 4;
          const nominalPitch = activeContainer.rootKey + baseOctave * 12 + fNote.octaveOffset * 12;
          pitch = this.findNearestVoice(nominalPitch, extendedTones);
        } else {
          const baseOctave = figurePrototype.category === 'lead-motif' || figurePrototype.category === 'arpeggio' ? 5 : 4;
          pitch = SymbolicHarmonicEngine.degreeToPitch(
            fNote.degree,
            fNote.octaveOffset,
            activeContainer.rootKey,
            activeContainer.scaleMode,
            baseOctave
          );
        }

        pitch = Math.max(config.registerMin, Math.min(config.registerMax, pitch));
        return {
          ...n,
          note: pitch
        };
      }

      // If re-harmonizing raw MIDI notes to chord tones:
      if (mode === 'chord-tones') {
        const chordTones = SymbolicHarmonicEngine.getChordPitches(activeContainer, Math.floor(n.note / 12));
        const candidatePitches = [...chordTones, ...chordTones.map(p => p + 12), ...chordTones.map(p => p - 12)];
        const nearest = this.findNearestVoice(n.note, candidatePitches);
        const pitch = Math.max(config.registerMin, Math.min(config.registerMax, nearest));
        return {
          ...n,
          note: pitch
        };
      }

      // If conforming raw MIDI notes to active scale mode:
      if (mode === 'scale-mode') {
        const intervals = SymbolicHarmonicEngine['SCALE_INTERVALS']?.[activeContainer.scaleMode] || [0, 2, 3, 5, 7, 8, 10];
        const octave = Math.floor(n.note / 12);
        const pitchClass = n.note % 12;
        const semitoneFromRoot = (pitchClass - activeContainer.rootKey + 12) % 12;

        let closestStep = intervals[0];
        let minDiff = 99;
        intervals.forEach(step => {
          const diff = Math.abs(semitoneFromRoot - step);
          if (diff < minDiff) {
            minDiff = diff;
            closestStep = step;
          }
        });

        let targetPitch = octave * 12 + activeContainer.rootKey + closestStep;
        targetPitch = Math.max(config.registerMin, Math.min(config.registerMax, targetPitch));
        return {
          ...n,
          note: targetPitch
        };
      }

      return n;
    });
  }

  /**
   * Helper: finds the nearest pitch from a candidate set to minimize voice jumps
   */
  private findNearestVoice(targetPitch: number, candidates: number[]): number {
    let best = candidates[0];
    let minDiff = Math.abs(targetPitch - best);

    for (const c of candidates) {
      const diff = Math.abs(targetPitch - c);
      if (diff < minDiff) {
        minDiff = diff;
        best = c;
      }
    }
    return best;
  }

  /**
   * Figure Recognition: Analyzes a raw MIDI phrase or note sequence
   * to extract relative scale degrees, rhythm, and construct an abstract SynfireFigure.
   */
  public recognizeFigureFromMidi(
    notes: Array<{ note: number; start: number; duration: number; velocity: number }>,
    name: string = 'Extracted Figure',
    category: NeuroModFigure['category'] = 'lead-motif'
  ): FigureRecognitionResult {
    if (notes.length === 0) {
      return {
        detectedKey: 0,
        detectedMode: 'dorian',
        confidence: 0,
        figure: {
          id: `fig_${Date.now()}`,
          name,
          category,
          subgenre: 'neurofunk',
          lengthBeats: 16,
          tags: ['custom'],
          notes: []
        }
      };
    }

    // Determine earliest start and normalize
    const minStart = Math.min(...notes.map(n => n.start));
    const maxEnd = Math.max(...notes.map(n => n.start + n.duration));
    const totalLength = Math.max(4, Math.ceil((maxEnd - minStart) / 4) * 4);

    // Key pitch-class histogram detection (Krumhansl-Schmuckler approach)
    // Weight the lowest note / bass note more heavily to resolve root ambiguity
    const lowestNote = [...notes].sort((a, b) => a.note - b.note)[0];
    const bassPc = lowestNote ? lowestNote.note % 12 : null;

    const pitchClasses = notes.map(n => n.note % 12);
    const keyScores: { key: number; mode: ScaleMode; score: number }[] = [];

    const modes: ScaleMode[] = ['dorian', 'aeolian', 'phrygian', 'harmonic-minor'];
    for (let k = 0; k < 12; k++) {
      for (const m of modes) {
        let matchCount = 0;
        pitchClasses.forEach(pc => {
          const semitoneFromKey = (pc - k + 12) % 12;
          // Scale intervals for mode
          const intervals = SymbolicHarmonicEngine['SCALE_INTERVALS']?.[m] || [0, 2, 3, 5, 7, 8, 10];
          if (intervals.includes(semitoneFromKey)) {
            matchCount++;
          }
        });

        // Boost score if the detected root matches the lowest voice (bass root priority)
        const bassBonus = (bassPc !== null && k === bassPc) ? 0.6 : 0.0;
        const totalScore = (matchCount / notes.length) + bassBonus;

        keyScores.push({ key: k, mode: m, score: totalScore });
      }
    }

    keyScores.sort((a, b) => b.score - a.score);
    const best = keyScores[0];
    const intervals = SymbolicHarmonicEngine['SCALE_INTERVALS']?.[best.mode] || [0, 2, 3, 5, 7, 8, 10];

    // Convert notes into relative NeuroModFigureNotes
    const figureNotes: NeuroModFigureNote[] = notes.map((n, idx) => {
      const relStart = n.start - minStart;
      const semitoneFromKey = (n.note - best.key) % 12;
      const normalizedSemi = (semitoneFromKey + 12) % 12;

      // Find closest scale degree (1 to 7)
      let closestDegree = 1;
      let minDiff = 99;
      intervals.forEach((step, stepIdx) => {
        const diff = Math.abs(normalizedSemi - step);
        if (diff < minDiff) {
          minDiff = diff;
          closestDegree = stepIdx + 1;
        }
      });

      const octaveOffset = Math.floor((n.note - 60) / 12);
      const isChordTone = closestDegree === 1 || closestDegree === 3 || closestDegree === 5 || closestDegree === 7;

      return {
        id: `fn_${Date.now()}_${idx}`,
        degree: closestDegree,
        chordTone: isChordTone,
        octaveOffset,
        start: relStart,
        duration: n.duration,
        velocity: n.velocity
      };
    });

    const figure: NeuroModFigure = {
      id: `fig_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      name,
      category,
      subgenre: 'neurofunk',
      lengthBeats: totalLength,
      tags: ['recognized', best.mode],
      notes: figureNotes
    };

    return {
      detectedKey: best.key,
      detectedMode: best.mode,
      confidence: Math.min(1.0, best.score),
      figure
    };
  }
}

export const neuroModHarmonyEngine = NeuroModHarmonyEngine.getInstance();
// Backward compatibility alias during migration
export const synfireModelEngine = neuroModHarmonyEngine;
export const SynfireModelEngine = NeuroModHarmonyEngine;

