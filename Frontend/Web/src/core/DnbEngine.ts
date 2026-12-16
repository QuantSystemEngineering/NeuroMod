/**
 * RAIDEN ALIEN DNB DAW - DNB Groove Engine & Futuristic Generation Modules
 * 
 * Implements Phase 2 specifications:
 * 1. ReeseMorph: Continuous pitch-bend trajectories, vector CC emissions (Cutoff, Vowel, Drive, Chorus), stutter slicing (1/32T & 1/64)
 * 2. BreakMutator: Procedural ghost note generator with "Funk Entropy", iconic break micro-timing DNA (Amen, Think, Tighten Up), polyrhythmic fills
 * 3. SubLock: Cross-track kick/sub coordinate sidechain, sample-accurate CC11 ducking, 40-55Hz root-key monophonic clamping
 * 4. LiquidWeaver: DNB modal progressions (Dorian, Phrygian Dominant, Melodic Minor), voice-leading pin engine, cascading syncopated arps
 * 5. TensionGrid: Full song arrangement state machine (Intro -> Build -> Drop 1 -> Roller -> Breakdown -> Drop 2), 0-100% macro energy slider, halftime switch-ups
 * 6. StemDrag: Multi-track MIDI export and DAW stem generation
 */

import { MidiNote, MidiTrack } from './MidiEngine';
import { generateBjorklund, applyGrooveDNA } from './EuclideanEngine';
import { EuclideanStep } from '../types/EuclideanTypes';
import { MusicalAssetGeneratorEngine, MusicalAssetConfig, PatternArchetype } from './MusicalAssetGeneratorEngine';

export interface GrooveDNA {
  name: 'Amen' | 'Think' | 'TightenUp' | 'FunkyDrummer' | 'Straight';
  swingOffsets: number[]; // 16 offsets in fraction of a 16th note (e.g. -0.05 to +0.08)
  velocityWeights: number[]; // 16 velocity bias multipliers
}

export const BREAK_DNA_PROFILES: Record<string, GrooveDNA> = {
  Amen: {
    name: 'Amen',
    // Characteristic Amen Brother micro-timing offsets on 16th grid
    swingOffsets: [0.0, 0.04, -0.02, 0.06, 0.01, 0.05, -0.03, 0.08, 0.0, 0.03, -0.01, 0.07, 0.02, 0.04, -0.02, 0.05],
    velocityWeights: [1.2, 0.45, 0.8, 0.5, 1.25, 0.4, 0.7, 0.6, 1.15, 0.5, 0.85, 0.55, 1.2, 0.45, 0.65, 0.75]
  },
  Think: {
    name: 'Think',
    // Think (About It) Lynne Collins syncopated shuffle
    swingOffsets: [0.0, 0.06, -0.01, 0.08, 0.0, 0.07, -0.02, 0.09, 0.01, 0.05, 0.0, 0.08, 0.0, 0.06, -0.01, 0.07],
    velocityWeights: [1.1, 0.6, 0.9, 0.5, 1.2, 0.5, 0.8, 0.7, 1.1, 0.6, 0.85, 0.5, 1.15, 0.55, 0.9, 0.6]
  },
  TightenUp: {
    name: 'TightenUp',
    swingOffsets: [0.0, 0.02, 0.0, 0.03, 0.01, 0.03, 0.0, 0.04, 0.0, 0.02, 0.0, 0.03, 0.01, 0.04, 0.0, 0.03],
    velocityWeights: [1.15, 0.5, 0.75, 0.5, 1.2, 0.5, 0.7, 0.6, 1.1, 0.45, 0.8, 0.5, 1.15, 0.5, 0.75, 0.6]
  },
  FunkyDrummer: {
    name: 'FunkyDrummer',
    swingOffsets: [0.0, 0.08, -0.03, 0.05, 0.02, 0.07, -0.02, 0.06, 0.0, 0.08, -0.02, 0.05, 0.01, 0.07, -0.03, 0.04],
    velocityWeights: [1.3, 0.35, 0.6, 0.4, 1.15, 0.45, 0.8, 0.5, 1.2, 0.4, 0.7, 0.45, 1.15, 0.5, 0.6, 0.55]
  },
  Straight: {
    name: 'Straight',
    swingOffsets: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    velocityWeights: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]
  }
};

export interface CCAutomationPoint {
  timeBeats: number;
  ccNumber: number;
  value: number; // 0-127
}

export interface PitchBendPoint {
  timeBeats: number;
  bendValue: number; // -8192 to +8191
}

export interface ReeseMorphParams {
  rootPitch: number; // e.g. 36 (C2) to 48 (C3)
  vowelFormant: 'A' | 'E' | 'I' | 'O' | 'U';
  filterCutoff: number; // 0-127
  drive: number; // 0-127
  chorusDepth: number; // 0-127
  stutterDivision: 'None' | '1/32T' | '1/64';
  glideTension: number; // 0.1 to 2.0 (exponential slide steepness)
}

export interface BreakMutatorParams {
  grooveDNA: 'Amen' | 'Think' | 'TightenUp' | 'FunkyDrummer' | 'Straight';
  funkEntropy: number; // 0.0 to 1.0 (probability of 16th-note ghost snare insertions)
  humanizeVelocity: number; // +/- velocity range
  autoFillIntervalBars: 4 | 8 | 16 | 32;
  polyrhythmicBursts: boolean;
}

export interface SubLockParams {
  enabled: boolean;
  duckDepthCC11: number; // 0 to 127 dip on kick hit
  releaseTime16ths: number; // 0.5 to 2.0 16th notes
  curveShape: 'logarithmic' | 'linear' | 'exponential';
  enforceHarmonicRange: boolean; // Clamp sub to 40-55Hz fundamental (E0=28 to A0=33, or up to C1=36)
  kickTrackId?: string;
  subTrackId?: string;
}

export interface LiquidWeaverParams {
  scaleMode: 'Dorian' | 'PhrygianDominant' | 'Aeolian' | 'MelodicMinor' | 'Lydian';
  rootKey: number; // 0=C, 2=D, 3=Eb, 5=F, etc.
  chordComplexity: 'Triads' | '7ths' | '9ths' | '11ths';
  arpCascadePattern: 'Up' | 'Down' | 'Converge' | 'SyncopatedRoller' | 'CascadingUp' | 'CascadingDown';
  density: number; // 0.0 to 1.0
}

export type ArrangementSection = 'Intro' | 'Build' | 'Drop1' | 'Roller' | 'Breakdown' | 'Drop2' | 'Outro';

export interface TensionGridState {
  section: ArrangementSection;
  energyMacro: number; // 0 to 100%
  barsPerSection: number;
  isHalftime: boolean;
  barPosition: number;
}

/**
 * Procedural generation engine for authentic DNB elements
 */
export class DnbEngine {
  // Modal scale intervals
  static readonly MODES: Record<string, number[]> = {
    Dorian: [0, 2, 3, 5, 7, 9, 10],
    PhrygianDominant: [0, 1, 4, 5, 7, 8, 10],
    Aeolian: [0, 2, 3, 5, 7, 8, 10],
    MelodicMinor: [0, 2, 3, 5, 7, 9, 11]
  };

  /**
   * 🌀 0. Euclidean Polyrhythm Helper: Bjorklund division + Groove DNA
   */
  static generateEuclideanPattern(
    hits: number,
    steps: number,
    rotation: number = 0,
    grooveName: keyof typeof BREAK_DNA_PROFILES = 'Amen',
    swingAmount: number = 1.0,
    baseVelocity: number = 100
  ): EuclideanStep[] {
    const pattern = generateBjorklund(hits, steps, rotation);
    return applyGrooveDNA(pattern, BREAK_DNA_PROFILES[grooveName] || BREAK_DNA_PROFILES.Amen, swingAmount, baseVelocity);
  }

  /**
   * ⚡ 1. ReeseMorph: Continuous pitch-bend and vector formant generator
   */
  static generateReeseMorph(
    params: ReeseMorphParams,
    bars: number = 4,
    startBeat: number = 0
  ): { notes: MidiNote[]; pitchBends: PitchBendPoint[]; ccEvents: CCAutomationPoint[] } {
    const notes: MidiNote[] = [];
    const pitchBends: PitchBendPoint[] = [];
    const ccEvents: CCAutomationPoint[] = [];

    const vowelCCValues: Record<string, number> = {
      'A': 20,
      'E': 48,
      'I': 72,
      'O': 96,
      'U': 120
    };

    const vowelVal = vowelCCValues[params.vowelFormant] || 64;

    for (let bar = 0; bar < bars; bar++) {
      const barStart = startBeat + bar * 4;

      // Stutter subdivision calculation
      if (params.stutterDivision === '1/32T' && bar === bars - 1) {
        // Tech-step triplet stutter roll at end of 4-bar phrase
        const stutterCount = 12;
        const stepBeats = 1.0 / 6.0; // 1/32T note in 4/4
        for (let s = 0; s < stutterCount; s++) {
          const t = barStart + 2 + s * stepBeats;
          const decay = Math.pow(0.88, s);
          notes.push({
            id: `reese_stutter_${bar}_${s}_${Date.now()}`,
            note: params.rootPitch,
            velocity: Math.max(20, Math.round(110 * decay)),
            start: t,
            duration: stepBeats * 0.75,
            track: 4, // Mid Bass
            channel: 2
          });
        }
      } else if (params.stutterDivision === '1/64' && bar % 2 === 1) {
        // High-speed 1/64 tech-step drill burst on beat 4
        const drillCount = 8;
        const stepBeats = 0.125; // 32nd note
        for (let d = 0; d < drillCount; d++) {
          notes.push({
            id: `reese_drill_${bar}_${d}_${Date.now()}`,
            note: params.rootPitch + (d % 2 === 0 ? 0 : 12),
            velocity: 70 + d * 6,
            start: barStart + 3 + d * stepBeats,
            duration: stepBeats * 0.8,
            track: 4,
            channel: 2
          });
        }
      } else {
        // Sustained Reese glide note with tension curve
        const noteDuration = 3.75;
        notes.push({
          id: `reese_main_${bar}_${Date.now()}`,
          note: params.rootPitch,
          velocity: 115,
          start: barStart,
          duration: noteDuration,
          track: 4,
          channel: 2
        });

        // Continuous Pitch-Bend Trajectory
        const bendSteps = 32;
        for (let step = 0; step <= bendSteps; step++) {
          const progress = step / bendSteps;
          const t = barStart + progress * noteDuration;
          // Exponential tension glide formula: bend drops then rises or slides up an octave
          const bendCurve = Math.pow(progress, params.glideTension);
          const bendTarget = (bar % 2 === 0) ? Math.sin(progress * Math.PI) * 4096 : (bendCurve - 0.5) * 8192;
          pitchBends.push({
            timeBeats: t,
            bendValue: Math.round(Math.max(-8192, Math.min(8191, bendTarget)))
          });

          // Synchronous Formant & Cutoff macro sweep (CC74 Filter Cutoff, CC14 Formant Vowel, CC1 Drive)
          if (step % 2 === 0) {
            ccEvents.push({
              timeBeats: t,
              ccNumber: 74, // Filter Cutoff
              value: Math.round(Math.max(10, Math.min(127, params.filterCutoff + Math.sin(progress * Math.PI * 2) * 25)))
            });
            ccEvents.push({
              timeBeats: t,
              ccNumber: 14, // Formant Morph
              value: Math.round(Math.max(0, Math.min(127, vowelVal + progress * 20)))
            });
            ccEvents.push({
              timeBeats: t,
              ccNumber: 1, // Modulation / Drive
              value: Math.round(Math.max(0, Math.min(127, params.drive * (0.8 + 0.2 * Math.sin(progress * 8)))))
            });
          }
        }
      }
    }

    return { notes, pitchBends, ccEvents };
  }

  /**
   * 🥁 2. BreakMutator: Neural break shuffler with Funk Entropy and iconic Break DNA
   */
  static generateBreakMutator(
    params: BreakMutatorParams,
    bars: number = 4,
    startBeat: number = 0
  ): MidiNote[] {
    const notes: MidiNote[] = [];
    const dna = BREAK_DNA_PROFILES[params.grooveDNA] || BREAK_DNA_PROFILES.Amen;

    // Drum note mappings:
    // Kick: 36 (C1), Snare Main: 38 (D1), Ghost Snare: 38 (D1) low vel, HiHat Closed: 42 (F#1), HiHat Open: 46 (Bb1), Ride/Crash: 49/51
    const KICK = 36;
    const SNARE = 38;
    const HIHAT = 42;
    const CRASH = 49;

    for (let bar = 0; bar < bars; bar++) {
      const barStart = startBeat + bar * 4;
      const isPhraseEnd = (bar + 1) % params.autoFillIntervalBars === 0 || bar === bars - 1;

      // Check if we trigger auto-fill on last bar
      if (isPhraseEnd) {
        // Polyrhythmic burst & triplet roll
        notes.push(...this.generateAmenFill(barStart, params.polyrhythmicBursts, params.grooveDNA));
        continue;
      }

      // Euclidean Polyrhythmic Chromatic Break Slicer Overlay (36..51 on Channel 12)
      if (params.polyrhythmicBursts) {
        const euc5_8 = this.generateEuclideanPattern(5, 8, bar % 3, params.grooveDNA, 1.0, 96);
        const euc7_16 = this.generateEuclideanPattern(7, 16, bar % 5, params.grooveDNA, 1.0, 108);

        euc5_8.forEach(stepObj => {
          if (stepObj.active) {
            const sliceNote = 36 + ((stepObj.stepIndex * 2 + bar * 3) % 16);
            notes.push({
              id: `break_euc58_${bar}_${stepObj.stepIndex}_${Date.now()}`,
              note: sliceNote,
              velocity: stepObj.velocity,
              start: barStart + stepObj.timeBeats * 2, // 8 steps across 4 beats
              duration: 0.22,
              track: 3,
              channel: 12
            });
          }
        });

        euc7_16.forEach(stepObj => {
          if (stepObj.active) {
            const sliceNote = 36 + ((stepObj.stepIndex + bar * 5) % 16);
            notes.push({
              id: `break_euc716_${bar}_${stepObj.stepIndex}_${Date.now()}`,
              note: sliceNote,
              velocity: stepObj.velocity,
              start: barStart + stepObj.timeBeats,
              duration: 0.18,
              track: 3,
              channel: 12
            });
          }
        });
      }

      // Standard DNB 2-step / break pattern over 16 subdivisions
      for (let step = 0; step < 16; step++) {
        const stepBaseTime = barStart + step * 0.25;
        const microOffset = dna.swingOffsets[step] * 0.25;
        const stepTime = Math.max(0, stepBaseTime + microOffset);
        const velWeight = dna.velocityWeights[step] || 1.0;

        // Kick hits on 1 and 11 (beat 1 and beat 3.5)
        if (step === 0 || step === 10) {
          notes.push({
            id: `break_kick_${bar}_${step}_${Date.now()}`,
            note: KICK,
            velocity: Math.min(127, Math.round(110 * velWeight)),
            start: stepTime,
            duration: 0.2,
            track: 3, // Breaks track
            channel: 12
          });
        }

        // Main Snares on step 4 (beat 2) and step 12 (beat 4)
        if (step === 4 || step === 12) {
          notes.push({
            id: `break_snare_${bar}_${step}_${Date.now()}`,
            note: SNARE,
            velocity: Math.min(127, Math.round(118 * velWeight)),
            start: stepTime,
            duration: 0.22,
            track: 3,
            channel: 12
          });
        }

        // Procedural Ghost Note Generator with "Funk Entropy" dial
        const isOffbeatStep = step !== 4 && step !== 12 && step !== 0 && step !== 10;
        if (isOffbeatStep && Math.random() < params.funkEntropy * 0.75) {
          const ghostVelocity = Math.round(30 + Math.random() * params.humanizeVelocity + (velWeight * 15));
          notes.push({
            id: `break_ghost_${bar}_${step}_${Date.now()}`,
            note: SNARE,
            velocity: Math.min(75, Math.max(20, ghostVelocity)),
            start: stepTime,
            duration: 0.12,
            track: 3,
            channel: 12
          });
        }

        // Continuous Hi-hat / Ride shuffling
        if (step % 2 === 0 || Math.random() < 0.6) {
          notes.push({
            id: `break_hat_${bar}_${step}_${Date.now()}`,
            note: HIHAT,
            velocity: Math.round((55 + Math.random() * 25) * velWeight),
            start: stepTime,
            duration: 0.1,
            track: 3,
            channel: 12
          });
        }
      }
    }

    return notes;
  }

  /**
   * Helper: Polyrhythmic Amen fill generator
   */
  private static generateAmenFill(
    barStart: number,
    polyrhythmic: boolean,
    grooveDNA: keyof typeof BREAK_DNA_PROFILES = 'Amen'
  ): MidiNote[] {
    const fillNotes: MidiNote[] = [];
    const SNARE = 38;
    const KICK = 36;
    const CRASH = 49;

    // First half of bar: syncopated kick + snare
    fillNotes.push({
      id: `fill_kick_0_${Date.now()}`,
      note: KICK,
      velocity: 120,
      start: barStart,
      duration: 0.25,
      track: 3,
      channel: 12
    });
    fillNotes.push({
      id: `fill_snare_1_${Date.now()}`,
      note: SNARE,
      velocity: 110,
      start: barStart + 1.0,
      duration: 0.25,
      track: 3,
      channel: 12
    });

    // Beats 3 & 4: Triplet Snare Roll / Polyrhythmic Burst
    if (polyrhythmic) {
      // Euclidean E(5, 8) and E(7, 16) mapped across chromatic break slices (36..51)
      const euc5 = this.generateEuclideanPattern(5, 8, 1, grooveDNA, 1.0, 105);
      euc5.forEach((stepObj, idx) => {
        if (stepObj.active) {
          fillNotes.push({
            id: `fill_euc5_${idx}_${Date.now()}`,
            note: 36 + ((idx * 3) % 16),
            velocity: stepObj.velocity,
            start: barStart + stepObj.timeBeats,
            duration: 0.2,
            track: 3,
            channel: 12
          });
        }
      });

      const euc7 = this.generateEuclideanPattern(7, 16, 2, grooveDNA, 1.0, 114);
      euc7.forEach((stepObj, idx) => {
        if (stepObj.active) {
          fillNotes.push({
            id: `fill_euc7_${idx}_${Date.now()}`,
            note: 36 + (idx % 16),
            velocity: Math.min(127, stepObj.velocity),
            start: barStart + 2.0 + (stepObj.timeBeats * 0.5),
            duration: 0.15,
            track: 3,
            channel: 12
          });
        }
      });
    } else {
      // Classic 32nd-note machine-gun roll on beat 3.5 to 4
      const hits = 8;
      const step = 0.125;
      for (let i = 0; i < hits; i++) {
        fillNotes.push({
          id: `fill_roll_${i}_${Date.now()}`,
          note: SNARE,
          velocity: 70 + i * 7,
          start: barStart + 3.0 + i * step,
          duration: step * 0.8,
          track: 3,
          channel: 12
        });
      }
    }

    // Crash landing precisely on next beat 1 (handled by arrangement, or crash on beat 4.75)
    fillNotes.push({
      id: `fill_crash_${Date.now()}`,
      note: CRASH,
      velocity: 115,
      start: barStart + 3.75,
      duration: 0.5,
      track: 3,
      channel: 12
    });

    return fillNotes;
  }

  /**
   * 🌊 3. SubLock: Kick and Sub-Bass Phase/Sidechain Coordinator
   */
  static generateSubLockDucking(
    kickNotes: MidiNote[],
    subNotes: MidiNote[],
    params: SubLockParams
  ): { adjustedSubNotes: MidiNote[]; sidechainCC11: CCAutomationPoint[] } {
    const sidechainCC11: CCAutomationPoint[] = [];
    const adjustedSubNotes: MidiNote[] = [];

    // Monophonic root-key enforcement: 40-55Hz sweet spot
    // 40Hz ~= D#1 (MIDI 27), 55Hz ~= A1 (MIDI 33). F1=29, G1=31, A1=33.
    const MIN_SUB_NOTE = 26; // D1
    const MAX_SUB_NOTE = 36; // C2 (65Hz)

    for (const sub of subNotes) {
      let pitch = sub.note;
      if (params.enforceHarmonicRange) {
        while (pitch > MAX_SUB_NOTE) pitch -= 12;
        while (pitch < MIN_SUB_NOTE) pitch += 12;
      }
      adjustedSubNotes.push({ ...sub, note: pitch });
    }

    if (!params.enabled) {
      return { adjustedSubNotes, sidechainCC11 };
    }

    // Whenever a kick triggers, calculate sample-accurate CC11 expression dips
    kickNotes.forEach(kick => {
      const kickTime = kick.start;
      const releaseBeats = params.releaseTime16ths * 0.25;

      // 1. Kick Trigger moment -> Dip expression down to (127 - duckDepthCC11)
      const dipValue = Math.max(0, 127 - params.duckDepthCC11);
      sidechainCC11.push({
        timeBeats: kickTime,
        ccNumber: 11, // Expression
        value: dipValue
      });

      // 2. Recovery curve points
      const recoverySteps = 8;
      for (let s = 1; s <= recoverySteps; s++) {
        const progress = s / recoverySteps;
        const t = kickTime + progress * releaseBeats;

        let curveFactor = progress;
        if (params.curveShape === 'exponential') {
          curveFactor = Math.pow(progress, 2.5);
        } else if (params.curveShape === 'logarithmic') {
          curveFactor = Math.sqrt(progress);
        }

        const restoredVal = Math.round(dipValue + (127 - dipValue) * curveFactor);
        sidechainCC11.push({
          timeBeats: t,
          ccNumber: 11,
          value: Math.min(127, restoredVal)
        });
      }
    });

    return { adjustedSubNotes, sidechainCC11 };
  }

  /**
   * 🌌 4. LiquidWeaver: DNB Modal Chord Voicings & Arp-Cascader
   */
  static generateLiquidWeaver(
    params: LiquidWeaverParams,
    bars: number = 4,
    startBeat: number = 0
  ): { chords: MidiNote[]; arps: MidiNote[] } {
    const chords: MidiNote[] = [];
    const arps: MidiNote[] = [];

    const scale = this.MODES[params.scaleMode] || this.MODES.Dorian;
    const baseOctave = 48; // C3

    // Common tone voice leading: generate 4 chord steps
    // Progression degrees: i -> VII -> VI -> v (e.g. Dm7 -> Cmaj7 -> Bbmaj7 -> Am7)
    const degreeSteps = [0, 6, 5, 4];

    for (let bar = 0; bar < bars; bar++) {
      const barStart = startBeat + bar * 4;
      const rootDegree = degreeSteps[bar % degreeSteps.length];
      const chordPitches: number[] = [];

      // Build 7th, 9th, or 11th chords using scale intervals
      const intervals = [0, 2, 4, 6]; // 1, 3, 5, 7
      if (params.chordComplexity === '9ths' || params.chordComplexity === '11ths') intervals.push(8); // 9th
      if (params.chordComplexity === '11ths') intervals.push(10); // 11th

      for (const step of intervals) {
        const degreeIndex = (rootDegree + step) % scale.length;
        const octaveOffset = Math.floor((rootDegree + step) / scale.length) * 12;
        const notePitch = baseOctave + params.rootKey + scale[degreeIndex] + octaveOffset;
        chordPitches.push(notePitch);

        // Pad note on Pad Track (Track 6, Channel 3)
        chords.push({
          id: `liquid_pad_${bar}_${step}_${Date.now()}`,
          note: notePitch,
          velocity: 78,
          start: barStart,
          duration: 3.8,
          track: 6, // Harmonic Pad
          channel: 3
        });
      }

      // Arp-Cascader: Syncopated 16th-note cascading arpeggiations with delay anticipation
      const arpSubdivisions = 16;
      for (let s = 0; s < arpSubdivisions; s++) {
        if (Math.random() > params.density) continue;

        let pitchIndex = 0;
        if (params.arpCascadePattern === 'Up') {
          pitchIndex = s % chordPitches.length;
        } else if (params.arpCascadePattern === 'Down') {
          pitchIndex = (chordPitches.length - 1 - (s % chordPitches.length));
        } else if (params.arpCascadePattern === 'Converge') {
          pitchIndex = (s % 2 === 0) ? (s % chordPitches.length) : (chordPitches.length - 1 - (s % chordPitches.length));
        } else {
          // Syncopated Roller (skips predictable on-beats for soulful liquid syncopation)
          pitchIndex = Math.floor(Math.sin(s * 1.5) * chordPitches.length + chordPitches.length) % chordPitches.length;
        }

        const arpPitch = chordPitches[pitchIndex] + 12; // One octave above pad
        arps.push({
          id: `liquid_arp_${bar}_${s}_${Date.now()}`,
          note: arpPitch,
          velocity: Math.round(65 + Math.sin(s) * 20),
          start: barStart + s * 0.25,
          duration: 0.18,
          track: 7, // Lead track
          channel: 4
        });
      }
    }

    return { chords, arps };
  }

  /**
   * 📐 5. TensionGrid: Arrangement State Machine & Macro Energy Slider
   */
  static applyTensionGridArrangement(
    energy: number, // 0 - 100%
    section: ArrangementSection,
    isHalftime: boolean = false
  ): {
    kickDensity: number;
    ghostProbability: number;
    subdivisionRate: '16th' | '32nd' | 'triplet';
    reeseDriveBoost: number;
    snareRollFrequency: number;
  } {
    const energyNorm = Math.max(0, Math.min(100, energy)) / 100.0;

    // Macro energy slider scales parameters dynamically
    switch (section) {
      case 'Intro':
        return {
          kickDensity: 0.2 * energyNorm,
          ghostProbability: 0.1,
          subdivisionRate: '16th',
          reeseDriveBoost: 10,
          snareRollFrequency: 0
        };
      case 'Build':
        return {
          kickDensity: 0.6 + energyNorm * 0.4,
          ghostProbability: 0.4 + energyNorm * 0.5,
          subdivisionRate: energyNorm > 0.7 ? 'triplet' : '32nd',
          reeseDriveBoost: 40 + energyNorm * 40,
          snareRollFrequency: 2 // Every 2 bars
        };
      case 'Drop1':
      case 'Drop2':
        return {
          kickDensity: isHalftime ? 0.5 : 1.0,
          ghostProbability: 0.65 + energyNorm * 0.35,
          subdivisionRate: '16th',
          reeseDriveBoost: 80 + energyNorm * 47,
          snareRollFrequency: 8
        };
      case 'Roller':
        return {
          kickDensity: 1.0,
          ghostProbability: 0.8,
          subdivisionRate: '16th',
          reeseDriveBoost: 60 + energyNorm * 30,
          snareRollFrequency: 16
        };
      case 'Breakdown':
        return {
          kickDensity: 0.1,
          ghostProbability: 0.2,
          subdivisionRate: '16th',
          reeseDriveBoost: 15,
          snareRollFrequency: 0
        };
      case 'Outro':
        return {
          kickDensity: 0.4,
          ghostProbability: 0.3,
          subdivisionRate: '16th',
          reeseDriveBoost: 20,
          snareRollFrequency: 0
        };
    }
  }

  /**
   * 🎛️ 6. StemDrag: Multi-track Standard MIDI File (SMF) Type 1 Exporter
   * Encodes all tracks into an ArrayBuffer ready for drag-and-drop into Reaper/Ableton
   */
  static exportTracksToStandardMidi(tracks: MidiTrack[], bpm: number = 174): Uint8Array {
    const ticksPerBeat = 480;

    // Variable-length quantity encoder
    const writeVarLen = (value: number): number[] => {
      let buffer = value & 0x7f;
      const bytes: number[] = [];
      while ((value >>= 7) > 0) {
        buffer <<= 8;
        buffer |= 0x80;
        buffer += value & 0x7f;
      }
      while (true) {
        bytes.push(buffer & 0xff);
        if (buffer & 0x80) buffer >>= 8;
        else break;
      }
      return bytes;
    };

    const header = [
      0x4d, 0x54, 0x68, 0x64, // 'MThd'
      0x00, 0x00, 0x00, 0x06, // Chunk length 6
      0x00, 0x01,             // Format 1 (multi-track synchronous)
      (tracks.length >> 8) & 0xff, tracks.length & 0xff, // Number of tracks
      (ticksPerBeat >> 8) & 0xff, ticksPerBeat & 0xff    // Division
    ];

    const allTrackBytes: number[] = [];

    tracks.forEach((track, idx) => {
      const trackEvents: { tick: number; bytes: number[] }[] = [];

      // Set Tempo on Track 0
      if (idx === 0) {
        const microSecondsPerBeat = Math.round(60000000 / bpm);
        trackEvents.push({
          tick: 0,
          bytes: [
            0xff, 0x51, 0x03,
            (microSecondsPerBeat >> 16) & 0xff,
            (microSecondsPerBeat >> 8) & 0xff,
            microSecondsPerBeat & 0xff
          ]
        });
      }

      // Track Name Meta Event
      const nameBytes = Array.from(track.name).map(c => c.charCodeAt(0));
      trackEvents.push({
        tick: 0,
        bytes: [0xff, 0x03, nameBytes.length, ...nameBytes]
      });

      // Convert Notes to Note-On / Note-Off
      const ch = Math.max(0, Math.min(15, (track.channel || 1) - 1));

      track.notes.forEach(note => {
        const startTick = Math.round(note.start * ticksPerBeat);
        const endTick = Math.round((note.start + note.duration) * ticksPerBeat);

        // Note On
        trackEvents.push({
          tick: startTick,
          bytes: [0x90 | ch, note.note & 0x7f, note.velocity & 0x7f]
        });

        // Note Off
        trackEvents.push({
          tick: endTick,
          bytes: [0x80 | ch, note.note & 0x7f, 0x00]
        });
      });

      // Sort events by tick
      trackEvents.sort((a, b) => a.tick - b.tick);

      // Build delta-time encoded track chunk
      const chunkData: number[] = [];
      let lastTick = 0;

      trackEvents.forEach(evt => {
        const delta = Math.max(0, evt.tick - lastTick);
        lastTick = evt.tick;
        chunkData.push(...writeVarLen(delta));
        chunkData.push(...evt.bytes);
      });

      // End of Track Meta Event (delta 0, FF 2F 00)
      chunkData.push(0x00, 0xff, 0x2f, 0x00);

      // 'MTrk' + length + data
      const trackLength = chunkData.length;
      allTrackBytes.push(
        0x4d, 0x54, 0x72, 0x6b, // 'MTrk'
        (trackLength >> 24) & 0xff,
        (trackLength >> 16) & 0xff,
        (trackLength >> 8) & 0xff,
        trackLength & 0xff,
        ...chunkData
      );
    });

    return new Uint8Array([...header, ...allTrackBytes]);
  }

  /**
   * 📥 6b. Standard MIDI File (SMF Type 0 / Type 1) Parser
   * Parses an SMF ArrayBuffer into channel-mapped MidiNote arrays and tempo
   */
  static parseStandardMidiBuffer(arrayBuffer: ArrayBuffer): {
    bpm: number;
    channelNotes: Record<number, MidiNote[]>;
  } {
    const data = new Uint8Array(arrayBuffer);
    let pos = 0;
    let bpm = 174;
    let ticksPerBeat = 480;
    const channelNotes: Record<number, MidiNote[]> = {};

    const readUInt32 = (offset: number): number =>
      ((data[offset] << 24) >>> 0) +
      ((data[offset + 1] << 16) | (data[offset + 2] << 8) | data[offset + 3]);
    const readUInt16 = (offset: number): number =>
      (data[offset] << 8) | data[offset + 1];

    // Check 'MThd' header
    if (
      data.length >= 14 &&
      data[0] === 0x4d &&
      data[1] === 0x54 &&
      data[2] === 0x68 &&
      data[3] === 0x64
    ) {
      const hdrLen = readUInt32(4);
      const numTracks = readUInt16(10);
      const division = readUInt16(12);
      if ((division & 0x8000) === 0 && division > 0) {
        ticksPerBeat = division;
      }
      pos = 8 + hdrLen;

      for (let t = 0; t < numTracks && pos + 8 <= data.length; t++) {
        if (
          data[pos] !== 0x4d ||
          data[pos + 1] !== 0x54 ||
          data[pos + 2] !== 0x72 ||
          data[pos + 3] !== 0x6b
        ) {
          break;
        }
        const trackLen = readUInt32(pos + 4);
        const trackEnd = Math.min(data.length, pos + 8 + trackLen);
        let curPos = pos + 8;
        let currentTick = 0;
        let runningStatus = 0;

        const activeNotes: Map<string, Array<{ tick: number; velocity: number; channel: number; pitch: number }>> = new Map();

        const readVarLen = (): number => {
          let value = 0;
          while (curPos < trackEnd) {
            const b = data[curPos++];
            value = (value << 7) | (b & 0x7f);
            if ((b & 0x80) === 0) break;
          }
          return value;
        };

        while (curPos < trackEnd) {
          const delta = readVarLen();
          currentTick += delta;
          if (curPos >= trackEnd) break;

          let status = data[curPos];
          if (status < 0x80) {
            status = runningStatus;
          } else {
            curPos++;
            if (status < 0xf0) {
              runningStatus = status;
            }
          }

          const eventType = status & 0xf0;
          const ch = (status & 0x0f) + 1;

          if (eventType === 0x90) {
            const pitch = data[curPos++] & 0x7f;
            const vel = data[curPos++] & 0x7f;
            const key = `${ch}_${pitch}`;
            if (vel > 0) {
              const stack = activeNotes.get(key) || [];
              stack.push({ tick: currentTick, velocity: vel, channel: ch, pitch });
              activeNotes.set(key, stack);
            } else {
              const stack = activeNotes.get(key);
              const startEvt = stack?.shift();
              if (startEvt) {
                const startBeats = startEvt.tick / ticksPerBeat;
                const durBeats = Math.max(0.125, (currentTick - startEvt.tick) / ticksPerBeat);
                if (!channelNotes[ch]) channelNotes[ch] = [];
                channelNotes[ch].push({
                  id: `smf_${ch}_${pitch}_${startEvt.tick}_${Math.random().toString(36).slice(2, 7)}`,
                  note: pitch,
                  velocity: startEvt.velocity,
                  start: startBeats,
                  duration: durBeats,
                  track: t,
                  channel: ch
                });
              }
            }
          } else if (eventType === 0x80) {
            const pitch = data[curPos++] & 0x7f;
            curPos++; // release velocity
            const key = `${ch}_${pitch}`;
            const stack = activeNotes.get(key);
            const startEvt = stack?.shift();
            if (startEvt) {
              const startBeats = startEvt.tick / ticksPerBeat;
              const durBeats = Math.max(0.125, (currentTick - startEvt.tick) / ticksPerBeat);
              if (!channelNotes[ch]) channelNotes[ch] = [];
              channelNotes[ch].push({
                id: `smf_${ch}_${pitch}_${startEvt.tick}_${Math.random().toString(36).slice(2, 7)}`,
                note: pitch,
                velocity: startEvt.velocity,
                start: startBeats,
                duration: durBeats,
                track: t,
                channel: ch
              });
            }
          } else if (eventType === 0xa0 || eventType === 0xb0 || eventType === 0xe0) {
            curPos += 2;
          } else if (eventType === 0xc0 || eventType === 0xd0) {
            curPos += 1;
          } else if (status === 0xff) {
            const metaType = data[curPos++];
            const metaLen = readVarLen();
            if (metaType === 0x51 && metaLen === 3 && curPos + 3 <= trackEnd) {
              const usPerBeat = (data[curPos] << 16) | (data[curPos + 1] << 8) | data[curPos + 2];
              if (usPerBeat > 0) {
                bpm = Math.round(60000000 / usPerBeat);
              }
            }
            curPos += metaLen;
          } else if (status === 0xf0 || status === 0xf7) {
            const sysexLen = readVarLen();
            curPos += sysexLen;
          } else {
            curPos++;
          }
        }

        pos = trackEnd;
      }
    }

    return { bpm, channelNotes };
  }

  /**
   * 🌟 7. Unified 8-Track Multi-Stem DNB Arrangement Generator
   * Generates synchronized patterns for all 8 console channels simultaneously
   */
  static generateFullDnbArrangement(options: {
    genre: string;
    key: number; // 0-11
    bars: number;
    energy: number; // 0-100%
  }): Record<number, MidiNote[]> {
    const { genre, key, bars, energy } = options;
    const result: Record<number, MidiNote[]> = {
      10: [], // Kick (Ch 10)
      11: [], // Snare (Ch 11)
      12: [], // Breaks (Ch 12)
      1: [],  // Sub Bass (Ch 1)
      2: [],  // Mid Bass / Reese (Ch 2)
      3: [],  // Harmonic Pad (Ch 3)
      4: [],  // Lead Synth / Arp (Ch 4)
      5: []   // FX & Transitions (Ch 5)
    };

    const isNeuro = genre.includes('neuro');
    const isLiquid = genre.includes('liquid');
    const isHalftime = genre.includes('half');
    const rootPitch = 24 + key; // Sub bass octave (C1=24 + key)

    // 1. Kick (Ch 10)
    for (let b = 0; b < bars; b++) {
      const bStart = b * 4;
      if (isHalftime) {
        // Kick on beat 1
        result[10].push({
          id: `kick_${b}_1_${Date.now()}`,
          note: 36,
          velocity: 120,
          start: bStart,
          duration: 0.25,
          track: 0,
          channel: 10
        });
      } else {
        // Standard DNB 2-step (1 and 11)
        result[10].push(
          {
            id: `kick_${b}_1_${Date.now()}`,
            note: 36,
            velocity: 118,
            start: bStart,
            duration: 0.25,
            track: 0,
            channel: 10
          },
          {
            id: `kick_${b}_2_${Date.now()}`,
            note: 36,
            velocity: 112,
            start: bStart + 2.5,
            duration: 0.25,
            track: 0,
            channel: 10
          }
        );
      }
    }

    // 2. Snare / Main Backbeat (Ch 11)
    for (let b = 0; b < bars; b++) {
      const bStart = b * 4;
      if (isHalftime) {
        // Snare on beat 3
        result[11].push({
          id: `snare_${b}_${Date.now()}`,
          note: 38,
          velocity: 122,
          start: bStart + 2.0,
          duration: 0.25,
          track: 1,
          channel: 11
        });
      } else {
        // Snares on beat 2 and beat 4
        result[11].push(
          {
            id: `snare_${b}_1_${Date.now()}`,
            note: 38,
            velocity: 120,
            start: bStart + 1.0,
            duration: 0.25,
            track: 1,
            channel: 11
          },
          {
            id: `snare_${b}_2_${Date.now()}`,
            note: 38,
            velocity: 124,
            start: bStart + 3.0,
            duration: 0.25,
            track: 1,
            channel: 11
          }
        );
      }
    }

    // 3. Breaks & Shuffles (Ch 12)
    const breakHits = this.generateBreakMutator({
      grooveDNA: isLiquid ? 'TightenUp' : isNeuro ? 'FunkyDrummer' : 'Amen',
      funkEntropy: 0.4 + (energy / 100) * 0.45,
      humanizeVelocity: 16,
      autoFillIntervalBars: 8,
      polyrhythmicBursts: isNeuro
    }, bars, 0);
    result[12] = breakHits.map(h => ({ ...h, channel: 12, track: 2 }));

    // 4. Sub Bass (Ch 1) - Monophonic 40-55Hz root series sidechained to kick
    const rawSubNotes: MidiNote[] = [];
    for (let b = 0; b < bars; b++) {
      rawSubNotes.push({
        id: `sub_${b}_${Date.now()}`,
        note: rootPitch,
        velocity: 115,
        start: b * 4,
        duration: 3.75,
        track: 3,
        channel: 1
      });
    }
    const { adjustedSubNotes } = this.generateSubLockDucking(result[10], rawSubNotes, {
      enabled: true,
      duckDepthCC11: 90,
      releaseTime16ths: 1.0,
      curveShape: 'exponential',
      enforceHarmonicRange: true
    });
    result[1] = adjustedSubNotes;

    // 5. Mid Bass (Reese) (Ch 2)
    const { notes: reeseNotes } = this.generateReeseMorph({
      rootPitch: rootPitch + 12,
      vowelFormant: isNeuro ? 'O' : 'A',
      filterCutoff: 60 + Math.round(energy * 0.4),
      drive: 50 + Math.round(energy * 0.5),
      chorusDepth: 65,
      stutterDivision: isNeuro ? '1/32T' : 'None',
      glideTension: 1.4
    }, bars, 0);
    result[2] = reeseNotes.map(n => ({ ...n, track: 4, channel: 2 }));

    // 6. Harmonic Pad (Ch 3) & 7. Lead Synth / Arp (Ch 4)
    const { chords, arps } = this.generateLiquidWeaver({
      scaleMode: isNeuro ? 'PhrygianDominant' : isLiquid ? 'Dorian' : 'Aeolian',
      rootKey: key,
      chordComplexity: isLiquid ? '9ths' : '7ths',
      arpCascadePattern: 'SyncopatedRoller',
      density: 0.5 + (energy / 100) * 0.45
    }, bars, 0);
    result[3] = chords.map(c => ({ ...c, track: 5, channel: 3 }));
    result[4] = arps.map(a => ({ ...a, track: 6, channel: 4 }));

    // 8. FX & Transitions (Ch 5)
    for (let b = 0; b < bars; b++) {
      if ((b + 1) % 4 === 0) {
        // Crash cymbal and riser sweep on phrase turnaround
        result[5].push(
          {
            id: `fx_sweep_${b}_${Date.now()}`,
            note: 60, // Pitch center for noise sweep
            velocity: 95,
            start: b * 4 + 2.0,
            duration: 2.0,
            track: 7,
            channel: 5
          },
          {
            id: `fx_crash_${b}_${Date.now()}`,
            note: 49, // Crash
            velocity: 110,
            start: b * 4 + 3.75,
            duration: 1.5,
            track: 7,
            channel: 5
          }
        );
      }
    }

    return result;
  }

  /**
   * Apply Groove DNA micro-timing and velocity weighting to any arbitrary MIDI notes
   */
  static applyGrooveToNotes<T extends { start: number; velocity?: number }>(
    notes: T[],
    grooveName: 'Amen' | 'Think' | 'TightenUp' | 'FunkyDrummer' | 'Straight' = 'Amen',
    amount: number = 1.0 // 0.0 (straight) to 1.0 (full DNA)
  ): T[] {
    const dna = BREAK_DNA_PROFILES[grooveName] || BREAK_DNA_PROFILES.Amen;
    return notes.map(n => {
      const step16th = Math.floor((n.start * 4) % 16);
      const rawSwingOffset = (dna.swingOffsets[step16th] || 0) * 0.25; // in quarter note beats
      const appliedSwing = rawSwingOffset * amount;

      const rawVelWeight = dna.velocityWeights[step16th] || 1.0;
      const appliedVelWeight = 1.0 + (rawVelWeight - 1.0) * amount;

      const origVel = n.velocity ?? 100;
      const newVel = Math.max(1, Math.min(127, Math.round(origVel * appliedVelWeight)));

      return {
        ...n,
        start: Math.max(0, n.start + appliedSwing),
        velocity: newVel
      };
    });
  }
  static generateSingleTrackGroove(
    channel: number,
    bars: number = 4,
    genre: string = 'liquid-dnb',
    key: number = 2
  ): MidiNote[] {
    const full = this.generateFullDnbArrangement({
      genre,
      key,
      bars,
      energy: 80
    });
    return full[channel] || [];
  }

  /**
   * Customizable Track-Level Pattern Generator
   * Delegates to MusicalAssetGeneratorEngine for deterministic dual-seed synthesis,
   * genre-aware skeletons, Euclidean blending, and multi-container harmony following.
   */
  static generateCustomTrackGroove(
    options: Partial<MusicalAssetConfig> & {
      channel: number;
      bars: number;
      rootPitch?: number;
    }
  ): MidiNote[] {
    const resolvedKey = options.key ?? (options.rootPitch !== undefined ? ((options.rootPitch % 12) + 12) % 12 : 2);
    const asset = MusicalAssetGeneratorEngine.generateMusicalAsset({
      ...options,
      key: resolvedKey
    });
    return asset.notes;
  }

  /**
   * 🏆 Generate Complete Multi-Section 5:55 (256-Bar) DNB Arrangement
   * Sections:
   * 1. Intro (Bars 1-32, 0:00 - 0:44)
   * 2. Build (Bars 33-48, 0:44 - 1:06)
   * 3. Drop 1 (Bars 49-80, 1:06 - 1:50)
   * 4. Roller (Bars 81-112, 1:50 - 2:34)
   * 5. Breakdown (Bars 113-160, 2:34 - 3:40)
   * 6. Drop 2 (Bars 161-208, 3:40 - 4:46)
   * 7. Outro (Bars 209-256, 4:46 - 5:53)
   */
  static generateSongArrangement(options: {
    genre?: string;
    key?: number;
  }): { arrangement: Record<number, MidiNote[]>; sections: { name: string; startBar: number; bars: number; color: string }[] } {
    const genre = options.genre || 'neurofunk';
    const key = options.key ?? 2;
    const isNeuro = genre.includes('neuro');
    const isLiquid = genre.includes('liquid');
    const rootPitch = 24 + key; // Sub bass octave (C1=24 + key)

    const sections = [
      { name: 'Intro', startBar: 0, bars: 32, color: '#38bdf8' },
      { name: 'Build', startBar: 32, bars: 16, color: '#f59e0b' },
      { name: 'Drop 1', startBar: 48, bars: 32, color: '#ef4444' },
      { name: 'Roller', startBar: 80, bars: 32, color: '#a855f7' },
      { name: 'Breakdown', startBar: 112, bars: 48, color: '#06b6d4' },
      { name: 'Drop 2', startBar: 160, bars: 48, color: '#f43f5e' },
      { name: 'Outro', startBar: 208, bars: 48, color: '#64748b' }
    ];

    const result: Record<number, MidiNote[]> = {
      10: [], // Kick (Ch 10)
      11: [], // Snare (Ch 11)
      12: [], // Breaks (Ch 12)
      1: [],  // Sub Bass (Ch 1)
      2: [],  // Mid Bass / Reese (Ch 2)
      3: [],  // Harmonic Pad (Ch 3)
      4: [],  // Lead Synth / Arp (Ch 4)
      5: []   // FX & Transitions (Ch 5)
    };

    let noteIdCounter = 0;
    const genId = (prefix: string) => `${prefix}_${++noteIdCounter}_${Date.now()}`;

    // Loop through each structured section
    sections.forEach(section => {
      const { name, startBar, bars } = section;
      const startBeat = startBar * 4;

      // ======================================================================
      // 1. INTRO (Bars 1-32): Atmospheric, gentle shuffles, no heavy kick, lush pads
      // ======================================================================
      if (name === 'Intro') {
        const introScaleModes: ('Dorian' | 'Aeolian' | 'PhrygianDominant' | 'Lydian')[] = ['Dorian', 'Aeolian', 'Lydian'];
        const chosenIntroScale = isLiquid ? 'Dorian' : isNeuro ? (Math.random() > 0.5 ? 'PhrygianDominant' : 'Aeolian') : introScaleModes[Math.floor(Math.random() * introScaleModes.length)];

        // Pads: Lush atmospheric chords with varied progression
        const { chords } = this.generateLiquidWeaver({
          scaleMode: chosenIntroScale,
          rootKey: key,
          chordComplexity: isLiquid ? '11ths' : '9ths',
          arpCascadePattern: Math.random() > 0.5 ? 'CascadingUp' : 'SyncopatedRoller',
          density: 0.3 + Math.random() * 0.15
        }, bars, startBeat);
        result[3].push(...chords.map(c => ({ ...c, id: genId('intro_pad') })));

        // Breaks: Ghost hits, hi-hat shuffles from bar 16 onwards
        for (let b = 16; b < bars; b++) {
          const bStart = (startBar + b) * 4;
          // Hi-hat / ghost 16th groove
          for (let s = 0; s < 16; s++) {
            if (s % 2 === 0 || Math.random() > 0.4) {
              result[12].push({
                id: genId('intro_hat'),
                note: 42, // Closed Hat
                velocity: Math.round(45 + Math.random() * 25),
                start: bStart + s * 0.25,
                duration: 0.15,
                track: 2,
                channel: 12
              });
            }
          }
        }

        // Sub: Low warm pulse on bar 16 onwards
        for (let b = 16; b < bars; b += 2) {
          result[1].push({
            id: genId('intro_sub'),
            note: rootPitch,
            velocity: 80,
            start: (startBar + b) * 4,
            duration: 6.0,
            track: 3,
            channel: 1
          });
        }

        // FX: Intro atmospheric riser & chime
        result[5].push({
          id: genId('intro_fx'),
          note: 60,
          velocity: 70,
          start: startBeat,
          duration: 8.0,
          track: 7,
          channel: 5
        });
      }

      // ======================================================================
      // 2. BUILD (Bars 33-48): Exponential snare roll acceleration, rising lead, sub cut
      // ======================================================================
      else if (name === 'Build') {
        const totalSteps = bars * 16;
        for (let step = 0; step < totalSteps; step++) {
          const curBeat = startBeat + step * 0.25;
          const progress = step / totalSteps;
          const barIdx = Math.floor(step / 16);
          const stepInBar = step % 16;

          // Silence on the very last 2 beats of bar 16 (tension drop!)
          if (barIdx === bars - 1 && stepInBar >= 8) continue;

          // Snare Roll Acceleration
          const triggerProb = Math.pow(progress, 1.3);
          const isBackbeat = stepInBar === 4 || stepInBar === 12;

          if (isBackbeat || Math.random() < triggerProb || (barIdx >= 8 && stepInBar % 2 === 0)) {
            const vel = Math.min(127, Math.round(50 + Math.pow(progress, 1.8) * 75));
            result[11].push({
              id: genId('build_snare'),
              note: 38,
              velocity: vel,
              start: curBeat,
              duration: 0.15,
              track: 1,
              channel: 11
            });
          }

          // Driving kick on 4-on-the-floor starting at bar 8 of build
          if (barIdx >= 8 && stepInBar % 4 === 0) {
            result[10].push({
              id: genId('build_kick'),
              note: 36,
              velocity: Math.min(126, Math.round(85 + progress * 40)),
              start: curBeat,
              duration: 0.2,
              track: 0,
              channel: 10
            });
          }

          // Lead riser synth pitching up
          if (step % 2 === 0 && barIdx >= 4) {
            const pitchRise = Math.min(24, Math.floor(progress * 24));
            result[4].push({
              id: genId('build_riser'),
              note: 60 + key + pitchRise,
              velocity: Math.round(60 + progress * 60),
              start: curBeat,
              duration: 0.3,
              track: 6,
              channel: 4
            });
          }
        }

        // FX: High-pass noise riser sweep
        result[5].push({
          id: genId('build_fx_sweep'),
          note: 72,
          velocity: 115,
          start: startBeat + (bars - 4) * 4,
          duration: 14.0,
          track: 7,
          channel: 5
        });
      }

      // ======================================================================
      // 3. DROP 1 (Bars 49-80): Heavy 2-Step, SubLock sidechain, modulated Reese, Arp
      // ======================================================================
      else if (name === 'Drop 1') {
        // Crash on beat 1 of drop
        result[5].push({
          id: genId('drop1_crash'),
          note: 49,
          velocity: 125,
          start: startBeat,
          duration: 2.0,
          track: 7,
          channel: 5
        });

        // Kicks (2-step: beat 1 & beat 2.5)
        for (let b = 0; b < bars; b++) {
          const bStart = startBeat + b * 4;
          result[10].push(
            { id: genId('d1_kick'), note: 36, velocity: 124, start: bStart, duration: 0.25, track: 0, channel: 10 },
            { id: genId('d1_kick'), note: 36, velocity: 118, start: bStart + 2.5, duration: 0.25, track: 0, channel: 10 }
          );
          // Snares (beats 2 & 4)
          result[11].push(
            { id: genId('d1_snare'), note: 38, velocity: 122, start: bStart + 1.0, duration: 0.25, track: 1, channel: 11 },
            { id: genId('d1_snare'), note: 38, velocity: 126, start: bStart + 3.0, duration: 0.25, track: 1, channel: 11 }
          );

          // Sub bass with root notes
          result[1].push({
            id: genId('d1_sub'),
            note: rootPitch,
            velocity: 118,
            start: bStart,
            duration: 3.75,
            track: 3,
            channel: 1
          });
        }

        // Breakbeats with dynamic DNA and randomized auto-fills
        const breakDnaChoice = isNeuro ? (Math.random() > 0.5 ? 'FunkyDrummer' : 'Amen') : (Math.random() > 0.4 ? 'Amen' : 'TightenUp');
        const breaks = this.generateBreakMutator({
          grooveDNA: breakDnaChoice,
          funkEntropy: 0.5 + Math.random() * 0.25,
          humanizeVelocity: 14 + Math.round(Math.random() * 8),
          autoFillIntervalBars: Math.random() > 0.5 ? 4 : 8,
          polyrhythmicBursts: isNeuro
        }, bars, startBeat);
        result[12].push(...breaks.map(b => ({ ...b, id: genId('d1_brk'), track: 2, channel: 12 })));

        // Mid Bass Reese with randomized cutoff, drive, and vowel
        const vowels: ('A' | 'E' | 'I' | 'O' | 'U')[] = ['O', 'A', 'E', 'U'];
        const vowel = vowels[Math.floor(Math.random() * vowels.length)];
        const { notes: reeseNotes } = this.generateReeseMorph({
          rootPitch: rootPitch + 12,
          vowelFormant: vowel,
          filterCutoff: 75 + Math.round(Math.random() * 25),
          drive: 70 + Math.round(Math.random() * 25),
          chorusDepth: 65 + Math.round(Math.random() * 20),
          stutterDivision: isNeuro ? (Math.random() > 0.5 ? '1/32T' : '1/64') : 'None',
          glideTension: 1.3 + Math.random() * 0.5
        }, bars, startBeat);
        result[2].push(...reeseNotes.map(n => ({ ...n, id: genId('d1_reese'), track: 4, channel: 2 })));

        // Lead Arp with randomized cascade pattern and density
        const arpPatterns: ('Up' | 'Down' | 'Converge' | 'SyncopatedRoller')[] = ['SyncopatedRoller', 'Converge', 'Up'];
        const arpPattern = arpPatterns[Math.floor(Math.random() * arpPatterns.length)];
        const { arps } = this.generateLiquidWeaver({
          scaleMode: isNeuro ? 'PhrygianDominant' : (Math.random() > 0.5 ? 'Dorian' : 'Aeolian'),
          rootKey: key,
          chordComplexity: isLiquid ? '11ths' : '9ths',
          arpCascadePattern: arpPattern,
          density: 0.65 + Math.random() * 0.25
        }, bars, startBeat);
        result[4].push(...arps.map(a => ({ ...a, id: genId('d1_arp'), track: 6, channel: 4 })));
      }

      // ======================================================================
      // 4. ROLLER (Bars 81-112): Syncopated rolling 16th sub bounce, tight funk break
      // ======================================================================
      else if (name === 'Roller') {
        // Roll patterns vary between generation runs
        const rollPatternVariants = [
          [0, 0.75, 1.75, 2.5, 3.25],
          [0, 0.5, 1.25, 2.0, 2.75, 3.5],
          [0, 1.0, 1.75, 2.5, 3.0, 3.75]
        ];
        const chosenRoll = rollPatternVariants[Math.floor(Math.random() * rollPatternVariants.length)];

        for (let b = 0; b < bars; b++) {
          const bStart = startBeat + b * 4;
          // Kicks & Snares
          result[10].push(
            { id: genId('rol_kick'), note: 36, velocity: 120, start: bStart, duration: 0.25, track: 0, channel: 10 },
            { id: genId('rol_kick'), note: 36, velocity: 114, start: bStart + 2.5, duration: 0.25, track: 0, channel: 10 }
          );
          result[11].push(
            { id: genId('rol_snare'), note: 38, velocity: 122, start: bStart + 1.0, duration: 0.25, track: 1, channel: 11 },
            { id: genId('rol_snare'), note: 38, velocity: 125, start: bStart + 3.0, duration: 0.25, track: 1, channel: 11 }
          );

          // Signature Rolling Sub Bassline with stochastic micro-variations
          chosenRoll.forEach((st, idx) => {
            const pitchOffset = (idx === 2 || idx === 4) ? (isNeuro ? (Math.random() > 0.5 ? 1 : 3) : 3) : 0;
            result[1].push({
              id: genId('rol_sub'),
              note: rootPitch + pitchOffset,
              velocity: idx === 0 ? 122 : Math.round(102 + Math.random() * 15),
              start: bStart + st,
              duration: 0.6,
              track: 3,
              channel: 1
            });
          });
        }

        // Tight break shuffles ("TightenUp" / "FunkyDrummer" groove DNA)
        const rollerBreaks = this.generateBreakMutator({
          grooveDNA: Math.random() > 0.3 ? 'TightenUp' : 'FunkyDrummer',
          funkEntropy: 0.65 + Math.random() * 0.2,
          humanizeVelocity: 16 + Math.round(Math.random() * 8),
          autoFillIntervalBars: 8,
          polyrhythmicBursts: false
        }, bars, startBeat);
        result[12].push(...rollerBreaks.map(b => ({ ...b, id: genId('rol_brk'), track: 2, channel: 12 })));

        // Vocal/Synth stabs on channel 4 with varied intervals
        const stabOffsets = [7, 10, 12, 15];
        const stabInterval = stabOffsets[Math.floor(Math.random() * stabOffsets.length)];
        for (let b = 0; b < bars; b += 2) {
          result[4].push({
            id: genId('rol_stab'),
            note: 60 + key + stabInterval,
            velocity: Math.round(105 + Math.random() * 18),
            start: startBeat + b * 4 + 1.75,
            duration: 0.25,
            track: 6,
            channel: 4
          });
        }
      }

      // ======================================================================
      // 5. BREAKDOWN (Bars 113-160): Half-time groove, emotional chords, buildup to Drop 2
      // ======================================================================
      else if (name === 'Breakdown') {
        // Half-time kick & snare for first 32 bars
        for (let b = 0; b < 32; b++) {
          const bStart = startBeat + b * 4;
          // Kick on 1
          result[10].push({
            id: genId('bk_kick'),
            note: 36,
            velocity: 110,
            start: bStart,
            duration: 0.3,
            track: 0,
            channel: 10
          });
          // Snare on 3 (Halftime)
          result[11].push({
            id: genId('bk_snare'),
            note: 38,
            velocity: 116,
            start: bStart + 2.0,
            duration: 0.3,
            track: 1,
            channel: 11
          });
        }

        // Lush pad progression
        const { chords } = this.generateLiquidWeaver({
          scaleMode: 'Dorian',
          rootKey: key,
          chordComplexity: '11ths',
          arpCascadePattern: 'CascadingUp',
          density: 0.6
        }, bars - 16, startBeat);
        result[3].push(...chords.map(c => ({ ...c, id: genId('bk_pad') })));

        // Melodic lead solo
        const { arps: melodySolo } = this.generateLiquidWeaver({
          scaleMode: 'Aeolian',
          rootKey: key + 12,
          chordComplexity: '9ths',
          arpCascadePattern: 'SyncopatedRoller',
          density: 0.5
        }, bars - 16, startBeat);
        result[4].push(...melodySolo.map(m => ({ ...m, id: genId('bk_lead') })));

        // Final 16 bars of breakdown = Build 2 into Drop 2
        const b2Start = startBeat + (bars - 16) * 4;
        for (let s = 0; s < 16 * 16; s++) {
          const curBeat = b2Start + s * 0.25;
          const progress = s / (16 * 16);
          if (Math.random() < Math.pow(progress, 1.2) || (progress > 0.5 && s % 2 === 0)) {
            result[11].push({
              id: genId('bk_build_snare'),
              note: 38,
              velocity: Math.min(127, Math.round(55 + progress * 70)),
              start: curBeat,
              duration: 0.15,
              track: 1,
              channel: 11
            });
          }
        }
      }

      // ======================================================================
      // 6. DROP 2 (Bars 161-208): Maximum energy climax, Amen fills, octave bass morphs
      // ======================================================================
      else if (name === 'Drop 2') {
        result[5].push({
          id: genId('d2_impact'),
          note: 49,
          velocity: 127,
          start: startBeat,
          duration: 2.5,
          track: 7,
          channel: 5
        });

        // Hard hitting 2-step + syncopated ghost kicks
        for (let b = 0; b < bars; b++) {
          const bStart = startBeat + b * 4;
          result[10].push(
            { id: genId('d2_kick'), note: 36, velocity: 126, start: bStart, duration: 0.25, track: 0, channel: 10 },
            { id: genId('d2_kick'), note: 36, velocity: 120, start: bStart + 2.5, duration: 0.25, track: 0, channel: 10 }
          );
          if (b % 2 === 1) {
            result[10].push({ id: genId('d2_kick_ghost'), note: 36, velocity: 105, start: bStart + 3.75, duration: 0.2, track: 0, channel: 10 });
          }

          result[11].push(
            { id: genId('d2_snare'), note: 38, velocity: 125, start: bStart + 1.0, duration: 0.25, track: 1, channel: 11 },
            { id: genId('d2_snare'), note: 38, velocity: 127, start: bStart + 3.0, duration: 0.25, track: 1, channel: 11 }
          );

          // Sub with pitch octave jumps
          const subPitch = (b % 4 === 3) ? rootPitch + 12 : rootPitch;
          result[1].push({
            id: genId('d2_sub'),
            note: subPitch,
            velocity: 122,
            start: bStart,
            duration: 3.6,
            track: 3,
            channel: 1
          });
        }

        // Heavy full energy breaks with polyrhythmic bursts
        const d2Breaks = this.generateBreakMutator({
          grooveDNA: 'Amen',
          funkEntropy: 0.8,
          humanizeVelocity: 16,
          autoFillIntervalBars: 4,
          polyrhythmicBursts: true
        }, bars, startBeat);
        result[12].push(...d2Breaks.map(b => ({ ...b, id: genId('d2_brk'), track: 2, channel: 12 })));

        // Aggressive Reese bass
        const { notes: reeseD2 } = this.generateReeseMorph({
          rootPitch: rootPitch + 12,
          vowelFormant: 'E',
          filterCutoff: 105,
          drive: 95,
          chorusDepth: 80,
          stutterDivision: '1/32T',
          glideTension: 1.8
        }, bars, startBeat);
        result[2].push(...reeseD2.map(n => ({ ...n, id: genId('d2_reese'), track: 4, channel: 2 })));

        // High octane arps
        const { arps: d2Arps } = this.generateLiquidWeaver({
          scaleMode: 'PhrygianDominant',
          rootKey: key,
          chordComplexity: '11ths',
          arpCascadePattern: 'SyncopatedRoller',
          density: 0.9
        }, bars, startBeat);
        result[4].push(...d2Arps.map(a => ({ ...a, id: genId('d2_arp'), track: 6, channel: 4 })));
      }

      // ======================================================================
      // 7. OUTRO (Bars 209-256): Stripping down layers, fading ghost shuffles, ambient tail
      // ======================================================================
      else if (name === 'Outro') {
        // Half energy 2-step for first 24 bars
        for (let b = 0; b < 24; b++) {
          const bStart = startBeat + b * 4;
          result[10].push({ id: genId('out_kick'), note: 36, velocity: 100, start: bStart, duration: 0.25, track: 0, channel: 10 });
          result[11].push({ id: genId('out_snare'), note: 38, velocity: 105, start: bStart + 2.0, duration: 0.25, track: 1, channel: 11 });
        }

        // Sub dying out
        for (let b = 0; b < 32; b += 4) {
          result[1].push({
            id: genId('out_sub'),
            note: rootPitch,
            velocity: Math.max(50, 100 - b * 1.5),
            start: startBeat + b * 4,
            duration: 12.0,
            track: 3,
            channel: 1
          });
        }

        // Ambient pad fade
        const { chords: outroPads } = this.generateLiquidWeaver({
          scaleMode: 'Dorian',
          rootKey: key,
          chordComplexity: '9ths',
          arpCascadePattern: 'CascadingDown',
          density: 0.3
        }, bars, startBeat);
        result[3].push(...outroPads.map(c => ({ ...c, id: genId('out_pad') })));
      }
    });

    return { arrangement: result, sections };
  }
}
