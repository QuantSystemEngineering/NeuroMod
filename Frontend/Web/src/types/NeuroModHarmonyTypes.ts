/**
 * NeuroMod Harmony Music Prototyping Data Structures & Types
 * Dynamic harmonic containers, abstract melodic/bass figures, and voice leading.
 */

import { ChordQuality, ScaleMode, HarmonicContainer } from '../core/SymbolicHarmonicEngine';

export interface NeuroModFigureNote {
  id: string;
  degree: number;       // Scale degree offset (1-7, or chromatic relative offset)
  chordTone: boolean;   // true = snaps to chord tones (1, 3, 5, 7, 9); false = scale steps
  octaveOffset: number; // Relative octave shift (-3 to +3)
  start: number;        // Start time in beats relative to figure start
  duration: number;     // Length in beats
  velocity: number;     // 1 to 127
  tension?: number;     // 0.0 to 1.0 (affinity for harmonic suspension/dissonance)
}

export interface NeuroModFigure {
  id: string;
  name: string;
  category: 'bass-riff' | 'lead-motif' | 'pad-voicing' | 'arpeggio' | 'drum-groove';
  subgenre: 'neurofunk' | 'liquid' | 'jump-up' | 'techstep' | 'all';
  lengthBeats: number;
  tags: string[];
  notes: NeuroModFigureNote[];
}

export interface NeuroModInterpretationRules {
  voiceLeading: 'smooth' | 'fixed-register' | 'parallel' | 'contrary';
  registerMin: number; // e.g. 24 (C1 for Sub Bass)
  registerMax: number; // e.g. 84 (C6 for Leads)
  preferChordTonesOnDownbeats: boolean;
  bassRootLock: boolean; // Always lock the lowest voice to harmonic root
  avoidParallelFifths: boolean;
}

export interface NeuroModParameterVector {
  id: string;
  name: 'tension' | 'density' | 'velocity-bias' | 'lift';
  points: Array<{ beat: number; value: number }>; // Value 0.0 to 1.0
}

export interface FigureRecognitionResult {
  detectedKey: number;        // 0=C, 1=C#, 2=D...
  detectedMode: ScaleMode;
  confidence: number;         // 0.0 to 1.0
  figure: NeuroModFigure;
}

// Backward-compatibility aliases during migration
export type SynfireFigureNote = NeuroModFigureNote;
export type SynfireFigure = NeuroModFigure;
export type SynfireInterpretationRules = NeuroModInterpretationRules;
export type SynfireParameterVector = NeuroModParameterVector;
