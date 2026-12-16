/**
 * NeuroMod Musical Asset & MIDI Pattern Synthesis Engine
 *
 * Specialized deterministic multi-algorithmic MIDI asset generator unifying:
 * 1. Dual-seed (Rhythm + Pitch) decoupled synthesis using Mulberry32 PRNG + DNA hashing.
 * 2. Genre- & role-aware rhythmic skeleton builders (Kick, Snare, Break Slicer, Sub, Reese, Pads, Lead/Arp, FX).
 * 3. Multi-container harmonic following (SymbolicHarmonicEngine + anti-parallel voice leading).
 * 4. Bjorklund Euclidean polyrhythms blended with iconic break micro-timing Groove DNA.
 * 5. A-A'-B-C Motif Development, Markov bassline contours, and phrase turnaround fills.
 */

import { MidiNote } from './MidiEngine';
import { HarmonicContainer, ScaleMode, SymbolicHarmonicEngine } from './SymbolicHarmonicEngine';
import { generateBjorklund, applyGrooveDNA } from './EuclideanEngine';
import { BREAK_DNA_PROFILES, GrooveDNA } from './DnbEngine';

export type PatternArchetype =
  | 'auto'
  | 'rolling'
  | 'call-response'
  | 'stabs'
  | 'sustained'
  | 'euclidean'
  | 'arp-cascade'
  | 'motif-develop'
  // Bass & Groove-Focused
  | 'halftime-stomp'
  | 'foghorn-drone'
  | 'wobble-triplets'
  | 'sub-bounce'
  | 'reese-swells'
  // Drum & Breakbeat-Focused
  | 'stepper-2step'
  | 'amen-chopper'
  | 'polyrhythm-3-4'
  | 'minimal-micro'
  | 'buildup-riser'
  // Melodic, Pad & Harmonic-Focused
  | 'ostinato-pulse'
  | 'broken-chords'
  | 'counterpoint-duo'
  | 'glitch-stutter'
  | 'ambient-drift'
  | 'acid-303';

export type GrooveDNAName = 'Amen' | 'Think' | 'TightenUp' | 'FunkyDrummer' | 'Straight';
export type ComplexityLevel = 'low' | 'medium' | 'high' | 'insane';

export interface MusicalAssetConfig {
  channel: number;
  trackIndex?: number;
  bars: number; // 1, 2, 4, 8, 16
  genre: string;
  key: number; // 0-11
  scaleMode?: ScaleMode;
  energy: number; // 10 to 100
  complexity: ComplexityLevel;
  grooveDNA: GrooveDNAName;
  humanizeVelocity: number; // 0 to 30
  followHarmony: boolean;
  harmonicContainers?: HarmonicContainer[];
  octaveOffset: number; // -2 to +2
  startBeatOffset?: number;
  rhythmSeed?: number;
  pitchSeed?: number;
  archetype?: PatternArchetype;
  euclideanHits?: number; // 1 to 16
  euclideanSteps?: number; // 4 to 16
  euclideanRotation?: number; // 0 to 15
  turnaroundFills?: boolean; // A-B-A-C phrase turnarounds on bar 4/8
  callAndResponse?: boolean;
}

export interface GeneratedMusicalAsset {
  dnaCode: string;
  name: string;
  notes: MidiNote[];
  rhythmSeed: number;
  pitchSeed: number;
  channel: number;
  bars: number;
  genre: string;
  rootKey: number;
  scaleMode: ScaleMode;
  stats: {
    noteCount: number;
    pitchMin: number;
    pitchMax: number;
    syncopationRatio: number;
    densityPerBar: number;
  };
}

interface RhythmSlot {
  bar: number;
  canonicalBeat: number; // relative to pattern start (0 .. bars * 4)
  duration: number;
  baseVelocity: number; // 1..127
  roleTag: string;
  isDownbeat: boolean;
  isTurnaround: boolean;
  voiceCount?: number; // fixed per slot in rhythm phase so pitch mutation preserves note count
  voiceIndex?: number;
  slotIndexInBar?: number;
}

/**
 * Deterministic Mulberry32 PRNG for reproducible pattern generation & decoupled mutation.
 */
export class SeededRandom {
  private state: number;

  constructor(seed: number) {
    // Scramble initial integer seed so consecutive seeds (e.g. 1 vs 2) diverge immediately
    let h = (Math.floor(seed) || 1) ^ 0x9e3779b9;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    this.state = (h ^ (h >>> 16)) >>> 0 || 1;
  }

  public next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  public nextInt(min: number, max: number): number {
    if (max <= min) return min;
    return min + Math.floor(this.next() * (max - min + 1));
  }

  public nextFloat(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  public chance(probability: number): boolean {
    if (probability <= 0) return false;
    if (probability >= 1) return true;
    return this.next() < probability;
  }

  public pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length) % arr.length];
  }

  public weightedPick<T>(items: ReadonlyArray<{ item: T; weight: number }>): T {
    const total = items.reduce((acc, it) => acc + Math.max(0, it.weight), 0);
    if (total <= 0) return items[0].item;
    let roll = this.next() * total;
    for (const entry of items) {
      roll -= Math.max(0, entry.weight);
      if (roll <= 0) return entry.item;
    }
    return items[items.length - 1].item;
  }
}

const NOTE_NAMES_SHORT = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

const ROLE_LABELS: Record<number, string> = {
  10: 'Kick',
  11: 'Snare',
  12: 'Break',
  1: 'Sub',
  2: 'Reese',
  3: 'Chords',
  4: 'Lead',
  5: 'FX'
};

export class MusicalAssetGeneratorEngine {
  public static readonly SCALE_INTERVALS: Record<ScaleMode, number[]> = {
    dorian: [0, 2, 3, 5, 7, 9, 10],
    phrygian: [0, 1, 3, 5, 7, 8, 10],
    aeolian: [0, 2, 3, 5, 7, 8, 10],
    'harmonic-minor': [0, 2, 3, 5, 7, 8, 11],
    'melodic-minor': [0, 2, 3, 5, 7, 9, 11]
  };

  public static createRandomSeed(): number {
    return Math.floor(Math.random() * 0x7ffffffe) + 1;
  }

  public static getDefaultScaleMode(genre: string): ScaleMode {
    const g = (genre || '').toLowerCase();
    if (g.includes('neuro') || g.includes('trap') || g.includes('techno-trance')) return 'phrygian';
    if (g.includes('breakcore')) return 'harmonic-minor';
    if (g.includes('liquid') || g.includes('deep-house') || g.includes('jazz') || g.includes('future')) return 'dorian';
    return 'aeolian';
  }

  /**
   * Computes a deterministic, human-readable DNA code for a pattern configuration & seed pair.
   */
  public static computeAssetDnaCode(config: {
    channel: number;
    bars: number;
    genre: string;
    key?: number;
    rhythmSeed: number;
    pitchSeed: number;
    archetype?: PatternArchetype;
  }): string {
    const gNorm = (config.genre || 'dnb').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const genreTag = gNorm.slice(0, 5) || 'DNB';
    const rawStr = `${config.channel}|${config.bars}|${gNorm}|${config.key ?? 0}|${config.rhythmSeed}|${config.pitchSeed}|${config.archetype ?? 'auto'}`;

    let hash = 0x811c9dc5;
    for (let i = 0; i < rawStr.length; i++) {
      hash ^= rawStr.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    const hex4 = ((hash >>> 0) & 0xffff).toString(16).toUpperCase().padStart(4, '0');
    return `NRM-${genreTag}-CH${config.channel}-${config.bars}B-${hex4}`;
  }

  /**
   * Master deterministic synthesis entry point.
   */
  public static generateMusicalAsset(inputConfig: Partial<MusicalAssetConfig> & { channel: number }): GeneratedMusicalAsset {
    const rhythmSeed = inputConfig.rhythmSeed ?? this.createRandomSeed();
    const pitchSeed = inputConfig.pitchSeed ?? this.createRandomSeed();

    const genre = (inputConfig.genre || 'neurofunk').toLowerCase();
    const scaleMode: ScaleMode = inputConfig.scaleMode || this.getDefaultScaleMode(genre);
    const bars = Math.max(1, Math.min(32, Math.floor(inputConfig.bars || 4)));
    const key = ((inputConfig.key ?? 2) % 12 + 12) % 12;

    const config: MusicalAssetConfig = {
      channel: inputConfig.channel,
      trackIndex: inputConfig.trackIndex ?? this.defaultTrackIndexForChannel(inputConfig.channel),
      bars,
      genre,
      key,
      scaleMode,
      energy: Math.max(10, Math.min(100, inputConfig.energy ?? 80)),
      complexity: inputConfig.complexity || 'medium',
      grooveDNA: inputConfig.grooveDNA || 'Amen',
      humanizeVelocity: Math.max(0, Math.min(30, inputConfig.humanizeVelocity ?? 10)),
      followHarmony: inputConfig.followHarmony ?? (inputConfig.channel < 10),
      harmonicContainers: inputConfig.harmonicContainers,
      octaveOffset: Math.max(-2, Math.min(2, inputConfig.octaveOffset ?? 0)),
      startBeatOffset: inputConfig.startBeatOffset ?? 0,
      rhythmSeed,
      pitchSeed,
      archetype: inputConfig.archetype || 'auto',
      euclideanHits: Math.max(1, Math.min(16, inputConfig.euclideanHits ?? 5)),
      euclideanSteps: Math.max(4, Math.min(16, inputConfig.euclideanSteps ?? 16)),
      euclideanRotation: Math.max(0, Math.min(15, inputConfig.euclideanRotation ?? 0)),
      turnaroundFills: inputConfig.turnaroundFills ?? true,
      callAndResponse: inputConfig.callAndResponse ?? true
    };

    const archetype = this.resolveArchetype(config);
    const dnaCode = this.computeAssetDnaCode({
      channel: config.channel,
      bars: config.bars,
      genre: config.genre,
      key: config.key,
      rhythmSeed,
      pitchSeed,
      archetype
    });

    // Decoupled RNG streams
    const rhythmRng = new SeededRandom(rhythmSeed);
    const pitchRng = new SeededRandom(pitchSeed);

    // Phase 1: Generate rhythmic gate skeleton (depends ONLY on rhythmRng & grooveDNA)
    const slots = this.buildRhythmSlots(config, archetype, rhythmRng);

    // Phase 2: Resolve MIDI pitches for slots (depends ONLY on pitchRng & active HarmonicContainers)
    const notes = this.resolveSlotPitches(slots, config, archetype, pitchRng, dnaCode);

    // Compute stats
    const pitches = notes.map(n => n.note);
    const pitchMin = pitches.length > 0 ? Math.min(...pitches) : 0;
    const pitchMax = pitches.length > 0 ? Math.max(...pitches) : 0;
    const syncopatedCount = notes.filter(n => {
      const frac = ((n.start % 1) + 1) % 1;
      return frac > 0.08 && frac < 0.92;
    }).length;
    const syncopationRatio = notes.length > 0 ? Number((syncopatedCount / notes.length).toFixed(2)) : 0;
    const densityPerBar = Number((notes.length / bars).toFixed(1));

    const roleLabel = ROLE_LABELS[config.channel] || `Ch${config.channel}`;
    const keyName = NOTE_NAMES_SHORT[key];
    const name = `${roleLabel} [${genre.toUpperCase()} ${keyName}] ${dnaCode.slice(-4)}`;

    return {
      dnaCode,
      name,
      notes,
      rhythmSeed,
      pitchSeed,
      channel: config.channel,
      bars,
      genre: config.genre,
      rootKey: key,
      scaleMode,
      stats: {
        noteCount: notes.length,
        pitchMin,
        pitchMax,
        syncopationRatio,
        densityPerBar
      }
    };
  }

  private static defaultTrackIndexForChannel(channel: number): number {
    const map: Record<number, number> = { 10: 0, 11: 1, 12: 2, 1: 3, 2: 4, 3: 5, 4: 6, 5: 7 };
    return map[channel] ?? 0;
  }

  private static resolveArchetype(config: MusicalAssetConfig): Exclude<PatternArchetype, 'auto'> {
    if (config.archetype && config.archetype !== 'auto') {
      return config.archetype;
    }
    const { channel, genre } = config;
    if (channel === 1) return genre.includes('neuro') ? 'call-response' : 'rolling';
    if (channel === 2) return genre.includes('jump') ? 'stabs' : config.callAndResponse ? 'call-response' : 'rolling';
    if (channel === 3) return genre.includes('jungle') || genre.includes('house') ? 'stabs' : 'sustained';
    if (channel === 4) return genre.includes('liquid') || genre.includes('trance') ? 'arp-cascade' : 'motif-develop';
    if (channel === 5) return 'sustained';
    if (channel === 12) return genre.includes('neuro') || genre.includes('jungle') ? 'euclidean' : 'rolling';
    return 'rolling';
  }

  private static isFourOnFloor(genre: string): boolean {
    return (
      genre.includes('house') ||
      genre.includes('techno') ||
      genre === 'trance'
    );
  }

  private static isHalftimeGenre(genre: string): boolean {
    return genre.includes('half') || genre === 'trap' || genre === 'hiphop';
  }

  private static complexityWeight(c: ComplexityLevel): number {
    switch (c) {
      case 'low': return 0.45;
      case 'medium': return 0.75;
      case 'high': return 1.0;
      case 'insane': return 1.35;
    }
  }

  /**
   * Finds active HarmonicContainer at canonical beat offset, or returns default modal container.
   */
  private static resolveContainerAtBeat(canonicalBeat: number, config: MusicalAssetConfig): HarmonicContainer {
    const absBeat = (config.startBeatOffset ?? 0) + canonicalBeat;
    const absBar = absBeat / 4;

    if (config.followHarmony && config.harmonicContainers && config.harmonicContainers.length > 0) {
      const exact = config.harmonicContainers.find(
        c => absBar >= c.startBar && absBar < c.startBar + c.lengthBars
      );
      if (exact) return exact;

      // Nearest preceding or fallback first container
      const sorted = [...config.harmonicContainers].sort((a, b) => a.startBar - b.startBar);
      let candidate = sorted[0];
      for (const c of sorted) {
        if (c.startBar <= absBar) candidate = c;
      }
      return candidate;
    }

    return {
      id: 'default-modal',
      name: `${NOTE_NAMES_SHORT[config.key]} ${config.scaleMode}`,
      startBar: 0,
      lengthBars: config.bars,
      rootKey: config.key,
      chordQuality: config.genre.includes('liquid') || config.genre.includes('jazz') ? 'm9' : 'm7',
      scaleMode: config.scaleMode || 'aeolian',
      color: '#06b6d4'
    };
  }

  /**
   * Applies Break DNA micro-timing and humanization deterministically using rhythmRng.
   */
  private static applyMicroTimingAndHumanize(
    canonicalBeat: number,
    baseVelocity: number,
    config: MusicalAssetConfig,
    rhythmRng: SeededRandom
  ): { startBeat: number; velocity: number } {
    const profile: GrooveDNA = BREAK_DNA_PROFILES[config.grooveDNA] || BREAK_DNA_PROFILES.Straight;
    const step16th = ((Math.round(canonicalBeat * 4) % 16) + 16) % 16;
    const swingOffset = (profile.swingOffsets[step16th] ?? 0) * 0.25;
    const velWeight = profile.velocityWeights[step16th] ?? 1.0;

    const jitter = config.humanizeVelocity > 0
      ? (rhythmRng.next() * 2 - 1) * config.humanizeVelocity
      : 0;

    const startBeat = Math.max(0, Number(((config.startBeatOffset ?? 0) + canonicalBeat + swingOffset).toFixed(4)));
    const velocity = Math.max(1, Math.min(127, Math.round(baseVelocity * velWeight + jitter)));

    return { startBeat, velocity };
  }

  // ============================================================================
  // PHASE 1: RHYTHM SKELETON GENERATION (Strictly isolated to rhythmRng)
  // ============================================================================

  private static buildRhythmSlots(
    config: MusicalAssetConfig,
    archetype: Exclude<PatternArchetype, 'auto'>,
    rng: SeededRandom
  ): RhythmSlot[] {
    const extended = this.buildExtendedArchetypeRhythm(config, archetype, rng);
    if (extended !== null) {
      return extended;
    }

    switch (config.channel) {
      case 10: return this.buildKickRhythm(config, archetype, rng);
      case 11: return this.buildSnareRhythm(config, archetype, rng);
      case 12: return this.buildBreaksRhythm(config, archetype, rng);
      case 1: return this.buildSubBassRhythm(config, archetype, rng);
      case 2: return this.buildMidBassRhythm(config, archetype, rng);
      case 3: return this.buildPadChordRhythm(config, archetype, rng);
      case 5: return this.buildFxRhythm(config, rng);
      case 4:
      default:
        return this.buildLeadArpRhythm(config, archetype, rng);
    }
  }

  /**
   * Generates rhythm skeletons for the 16 extended DNB/electronic archetypes across all channels.
   * Returns null for the 7 core archetypes so they fall through to the role-specific builders.
   */
  private static buildExtendedArchetypeRhythm(
    config: MusicalAssetConfig,
    archetype: Exclude<PatternArchetype, 'auto'>,
    rng: SeededRandom
  ): RhythmSlot[] | null {
    const { bars, channel, complexity, energy } = config;
    const eNorm = energy / 100;
    const isPad = channel === 3;
    const isDrum = channel === 10 || channel === 11 || channel === 12;
    const voiceCount = isPad ? (complexity === 'low' ? 3 : complexity === 'medium' ? 4 : 5) : 1;
    const slots: RhythmSlot[] = [];

    const pushSlot = (
      bar: number,
      beatInBar: number,
      duration: number,
      baseVelocity: number,
      roleTag: string,
      isDownbeat: boolean,
      isTurnaround: boolean,
      slotIndexInBar = 0,
      strumOffset = 0
    ) => {
      const bStart = bar * 4;
      if (isPad) {
        for (let v = 0; v < voiceCount; v++) {
          slots.push({
            bar,
            canonicalBeat: bStart + beatInBar + v * strumOffset,
            duration: Math.max(0.15, duration - v * strumOffset),
            baseVelocity: Math.max(24, Math.min(127, Math.round(baseVelocity - v * 3))),
            roleTag,
            isDownbeat,
            isTurnaround,
            voiceCount,
            voiceIndex: v,
            slotIndexInBar
          });
        }
      } else {
        slots.push({
          bar,
          canonicalBeat: bStart + beatInBar,
          duration: Math.max(0.08, duration),
          baseVelocity: Math.max(24, Math.min(127, Math.round(baseVelocity))),
          roleTag,
          isDownbeat,
          isTurnaround,
          slotIndexInBar
        });
      }
    };

    switch (archetype) {
      case 'halftime-stomp': {
        for (let bar = 0; bar < bars; bar++) {
          const isTurnaround = Boolean(config.turnaroundFills) && bars >= 2 && ((bar + 1) % 4 === 0 || bar === bars - 1);
          if (channel === 11) {
            // Half-time snare on beat 3 (beat index 2.0) + subtle ghost
            pushSlot(bar, 2.0, 0.35, 124, 'snare-backbeat', false, isTurnaround, 0);
            if (rng.chance(0.45 + eNorm * 0.3)) {
              pushSlot(bar, 3.5, 0.2, 68, 'snare-ghost', false, isTurnaround, 1);
            }
          } else if (channel === 10) {
            pushSlot(bar, 0.0, 0.35, 125, 'anchor', true, isTurnaround, 0);
            if (rng.chance(0.65)) pushSlot(bar, 1.5, 0.25, 108, 'kick-sync', false, isTurnaround, 1);
            if (isTurnaround) pushSlot(bar, 3.333, 0.25, 114, 'turnaround', false, isTurnaround, 2);
          } else {
            // Heavy half-time bass/melodic stomp
            pushSlot(bar, 0.0, 1.8, 120, 'halftime-anchor', true, isTurnaround, 0);
            pushSlot(bar, 2.0, 1.25, 112, 'halftime-drop', false, isTurnaround, 1);
            if (isTurnaround || complexity === 'high' || complexity === 'insane') {
              pushSlot(bar, 3.333, 0.3, 102, 'triplet-fill', false, isTurnaround, 2);
              pushSlot(bar, 3.666, 0.3, 108, 'triplet-fill', false, isTurnaround, 3);
            }
          }
        }
        return slots;
      }

      case 'foghorn-drone': {
        for (let bar = 0; bar < bars; bar++) {
          const isTurnaround = Boolean(config.turnaroundFills) && bars >= 2 && ((bar + 1) % 4 === 0 || bar === bars - 1);
          if (isTurnaround) {
            // Sudden rhythmic gate cuts on turnaround
            [0.0, 1.5, 2.5, 3.0, 3.5].forEach((b, idx) => {
              pushSlot(bar, b, idx === 0 ? 1.25 : 0.35, idx === 0 ? 122 : 114, 'foghorn-gate', idx === 0, isTurnaround, idx);
            });
          } else {
            pushSlot(bar, 0.0, 3.75, 118, 'foghorn-drone', true, isTurnaround, 0);
            if (isDrum) {
              pushSlot(bar, 2.0, 0.25, 108, 'foghorn-accent', false, isTurnaround, 1);
            }
          }
        }
        return slots;
      }

      case 'wobble-triplets': {
        for (let bar = 0; bar < bars; bar++) {
          const isTurnaround = Boolean(config.turnaroundFills) && bars >= 2 && ((bar + 1) % 4 === 0 || bar === bars - 1);
          // Dotted-8th / triplet grid phrasing (3-against-4 tension)
          const tripletBeats = [0.0, 0.667, 1.333, 2.0, 2.667, 3.333];
          tripletBeats.forEach((b, idx) => {
            if (complexity === 'low' && idx % 2 === 1) return;
            pushSlot(
              bar,
              b,
              idx % 2 === 0 ? 0.55 : 0.45,
              idx % 3 === 0 ? 120 : Math.round(94 + eNorm * 20),
              'wobble-triplet',
              idx === 0,
              isTurnaround,
              idx
            );
          });
        }
        return slots;
      }

      case 'sub-bounce': {
        for (let bar = 0; bar < bars; bar++) {
          const isTurnaround = Boolean(config.turnaroundFills) && bars >= 2 && ((bar + 1) % 4 === 0 || bar === bars - 1);
          const bouncePattern = [
            { b: 0.0, d: 0.85, v: 124, tag: 'sub-anchor' },
            { b: 0.75, d: 0.35, v: 88, tag: 'sub-ghost' },
            { b: 1.75, d: 0.65, v: 112, tag: 'sub-bounce' },
            { b: 2.5, d: 0.75, v: 116, tag: 'sub-octave' },
            { b: 3.5, d: 0.4, v: 96, tag: 'sub-leadin' }
          ];
          bouncePattern.forEach((p, idx) => {
            if (complexity === 'low' && idx === 1) return;
            pushSlot(bar, p.b, p.d, p.v, p.tag, idx === 0, isTurnaround, idx);
          });
        }
        return slots;
      }

      case 'reese-swells': {
        for (let bar = 0; bar < bars; bar++) {
          const isTurnaround = Boolean(config.turnaroundFills) && bars >= 2 && ((bar + 1) % 4 === 0 || bar === bars - 1);
          // Crescendo/decrescendo overlapping legato swells
          const swellPoints = [
            { b: 0.0, d: 1.9, v: 84 },
            { b: 1.75, d: 1.25, v: 116 },
            { b: 3.0, d: 0.95, v: 100 }
          ];
          swellPoints.forEach((sp, idx) => {
            pushSlot(bar, sp.b, sp.d, sp.v, 'reese-swell', idx === 0, isTurnaround, idx);
          });
        }
        return slots;
      }

      case 'stepper-2step': {
        for (let bar = 0; bar < bars; bar++) {
          const isTurnaround = Boolean(config.turnaroundFills) && bars >= 2 && ((bar + 1) % 4 === 0 || bar === bars - 1);
          if (channel === 10) {
            pushSlot(bar, 0.0, 0.25, 125, 'anchor', true, isTurnaround, 0);
            pushSlot(bar, 2.5, 0.25, 118, 'kick-2step', false, isTurnaround, 1);
            if (isTurnaround) pushSlot(bar, 3.75, 0.2, 108, 'turnaround', false, isTurnaround, 2);
          } else if (channel === 11) {
            pushSlot(bar, 1.0, 0.25, 122, 'snare-backbeat', false, isTurnaround, 0);
            pushSlot(bar, 1.75, 0.15, 62, 'snare-ghost', false, isTurnaround, 1);
            pushSlot(bar, 2.25, 0.15, 58, 'snare-ghost', false, isTurnaround, 2);
            pushSlot(bar, 3.0, 0.25, 124, 'snare-backbeat', false, isTurnaround, 3);
          } else {
            [0.0, 1.0, 1.75, 2.5, 3.0, 3.75].forEach((b, idx) => {
              pushSlot(bar, b, 0.35, idx === 0 || idx === 3 ? 118 : 92, 'stepper-2step', idx === 0, isTurnaround, idx);
            });
          }
        }
        return slots;
      }

      case 'amen-chopper': {
        for (let bar = 0; bar < bars; bar++) {
          const isTurnaround = Boolean(config.turnaroundFills) && bars >= 2 && ((bar + 1) % 4 === 0 || bar === bars - 1);
          const steps = 16;
          for (let s = 0; s < steps; s++) {
            const beat = s * 0.25;
            if (isTurnaround && s >= 12) {
              // 32nd-note breakcore stutter retrigger
              pushSlot(bar, beat, 0.12, 116, 'amen-stutter', false, isTurnaround, s);
              pushSlot(bar, beat + 0.125, 0.12, 102, 'amen-stutter', false, isTurnaround, s);
            } else if (s % 2 === 0 || rng.chance(0.45 + eNorm * 0.35)) {
              pushSlot(bar, beat, 0.22, s === 0 || s === 4 || s === 12 ? 122 : 96, 'amen-chop', s === 0, isTurnaround, s);
            }
          }
        }
        return slots;
      }

      case 'polyrhythm-3-4': {
        // Explicit 3-over-4 cross-rhythm (every 0.75 beats = dotted 8th) resolving on bar 4
        const totalBeats = bars * 4;
        let beat = 0;
        let idx = 0;
        while (beat < totalBeats - 0.1) {
          const bar = Math.floor(beat / 4);
          const beatInBar = Number((beat - bar * 4).toFixed(4));
          const isTurnaround = Boolean(config.turnaroundFills) && bars >= 2 && ((bar + 1) % 4 === 0 || bar === bars - 1);
          pushSlot(
            bar,
            beatInBar,
            0.45,
            idx % 3 === 0 ? 120 : 94,
            'polyrhythm-3-4',
            beatInBar === 0,
            isTurnaround,
            idx % 8
          );
          beat += 0.75;
          idx++;
        }
        return slots;
      }

      case 'minimal-micro': {
        for (let bar = 0; bar < bars; bar++) {
          const isTurnaround = Boolean(config.turnaroundFills) && bars >= 2 && ((bar + 1) % 4 === 0 || bar === bars - 1);
          // Wide negative space, autonomic sparse hits
          pushSlot(bar, 0.0, isPad ? 2.5 : 0.3, 106, 'minimal-anchor', true, isTurnaround, 0);
          if (bar % 2 === 0) {
            pushSlot(bar, 2.25, 0.2, 74, 'minimal-micro', false, isTurnaround, 1);
          } else {
            pushSlot(bar, 1.5, 0.2, 78, 'minimal-micro', false, isTurnaround, 1);
            pushSlot(bar, 3.25, 0.18, 66, 'minimal-micro', false, isTurnaround, 2);
          }
        }
        return slots;
      }

      case 'buildup-riser': {
        // Accelerating subdivision density (1/4 -> 1/8 -> 1/16 -> 1/32) with rising velocity
        for (let bar = 0; bar < bars; bar++) {
          const progress = bars <= 1 ? 0.5 : bar / (bars - 1);
          const stepSize = progress < 0.25 ? 1.0 : progress < 0.55 ? 0.5 : progress < 0.85 ? 0.25 : 0.125;
          const stepsInBar = Math.floor(4 / stepSize);
          for (let s = 0; s < stepsInBar; s++) {
            const localProg = (bar + s / stepsInBar) / Math.max(1, bars);
            const vel = Math.round(68 + localProg * 58);
            pushSlot(bar, s * stepSize, stepSize * 0.85, vel, 'buildup-riser', s === 0, bar === bars - 1, s);
          }
        }
        return slots;
      }

      case 'ostinato-pulse': {
        for (let bar = 0; bar < bars; bar++) {
          const isTurnaround = Boolean(config.turnaroundFills) && bars >= 2 && ((bar + 1) % 4 === 0 || bar === bars - 1);
          const stepSize = complexity === 'low' ? 0.5 : 0.25;
          const count = Math.floor(4 / stepSize);
          for (let s = 0; s < count; s++) {
            const isAccent = s % 4 === 0 || s % 6 === 0;
            pushSlot(
              bar,
              s * stepSize,
              stepSize * 0.78,
              isAccent ? 116 : 82,
              'ostinato-pulse',
              s === 0,
              isTurnaround,
              s
            );
          }
        }
        return slots;
      }

      case 'broken-chords': {
        for (let bar = 0; bar < bars; bar++) {
          const isTurnaround = Boolean(config.turnaroundFills) && bars >= 2 && ((bar + 1) % 4 === 0 || bar === bars - 1);
          // Rolled / broken-chord liquid DNB piano/synth voicings
          const chordBeats = [0.0, 1.5, 2.75];
          chordBeats.forEach((cb, cIdx) => {
            if (isPad) {
              pushSlot(bar, cb, 1.1, 96, 'broken-chord', cb === 0, isTurnaround, cIdx, 0.125);
            } else {
              // For monophonic/lead channels, arpeggiate 4 notes across the chord window
              for (let a = 0; a < 4; a++) {
                pushSlot(bar, cb + a * 0.25, 0.22, a === 0 ? 112 : 90, 'broken-chord', cb === 0 && a === 0, isTurnaround, cIdx * 4 + a);
              }
            }
          });
        }
        return slots;
      }

      case 'counterpoint-duo': {
        for (let bar = 0; bar < bars; bar++) {
          const isTurnaround = Boolean(config.turnaroundFills) && bars >= 2 && ((bar + 1) % 4 === 0 || bar === bars - 1);
          // Lower anchor voice on beats 0 & 2, upper answering voice on offbeats
          pushSlot(bar, 0.0, 1.4, 112, 'counterpoint-low', true, isTurnaround, 0);
          pushSlot(bar, 0.75, 0.65, 96, 'counterpoint-high', false, isTurnaround, 1);
          pushSlot(bar, 1.5, 0.45, 92, 'counterpoint-high', false, isTurnaround, 2);
          pushSlot(bar, 2.0, 1.4, 110, 'counterpoint-low', false, isTurnaround, 3);
          pushSlot(bar, 2.75, 0.5, 98, 'counterpoint-high', false, isTurnaround, 4);
          pushSlot(bar, 3.5, 0.45, 102, 'counterpoint-high', false, isTurnaround, 5);
        }
        return slots;
      }

      case 'glitch-stutter': {
        for (let bar = 0; bar < bars; bar++) {
          const isTurnaround = Boolean(config.turnaroundFills) && bars >= 2 && ((bar + 1) % 4 === 0 || bar === bars - 1);
          for (let s = 0; s < 16; s++) {
            const beat = s * 0.25;
            const roll = rng.next();
            if (roll < 0.28) continue; // Sudden rhythmic dropout
            if (roll > 0.84) {
              // Micro-ratchet stutter
              pushSlot(bar, beat, 0.1, 114, 'glitch-ratchet', s === 0, isTurnaround, s);
              pushSlot(bar, beat + 0.125, 0.1, 96, 'glitch-ratchet', false, isTurnaround, s);
            } else {
              pushSlot(bar, beat, 0.18, s === 0 ? 118 : Math.round(78 + rng.nextInt(0, 36)), 'glitch-hit', s === 0, isTurnaround, s);
            }
          }
        }
        return slots;
      }

      case 'ambient-drift': {
        for (let bar = 0; bar < bars; bar++) {
          const isTurnaround = Boolean(config.turnaroundFills) && bars >= 2 && ((bar + 1) % 4 === 0 || bar === bars - 1);
          // Overlapping non-grid-locked lush swells
          const driftOffset = bar % 2 === 0 ? 0.0 : 0.375;
          pushSlot(bar, driftOffset, 3.6, 82, 'ambient-drift', bar % 2 === 0, isTurnaround, 0, isPad ? 0.1875 : 0);
        }
        return slots;
      }

      case 'acid-303': {
        for (let bar = 0; bar < bars; bar++) {
          const isTurnaround = Boolean(config.turnaroundFills) && bars >= 2 && ((bar + 1) % 4 === 0 || bar === bars - 1);
          // Classic 16th-note accent + slide + octave-jump sequence
          for (let s = 0; s < 16; s++) {
            if (s > 0 && rng.chance(0.22)) continue;
            const isAccent = s === 0 || s === 3 || s === 6 || s === 10 || s === 14;
            const isSlide = s === 2 || s === 7 || s === 11;
            pushSlot(
              bar,
              s * 0.25,
              isSlide ? 0.32 : 0.18,
              isAccent ? 124 : 88,
              isAccent ? 'acid-accent' : isSlide ? 'acid-slide' : 'acid-step',
              s === 0,
              isTurnaround,
              s
            );
          }
        }
        return slots;
      }

      default:
        return null;
    }
  }

  private static buildKickRhythm(
    config: MusicalAssetConfig,
    archetype: Exclude<PatternArchetype, 'auto'>,
    rng: SeededRandom
  ): RhythmSlot[] {
    const slots: RhythmSlot[] = [];
    const { bars, genre, energy, complexity } = config;
    const cWeight = this.complexityWeight(complexity);
    const eNorm = energy / 100;

    const eucPattern =
      archetype === 'euclidean'
        ? generateBjorklund(config.euclideanHits ?? 5, config.euclideanSteps ?? 16, config.euclideanRotation ?? 0)
        : null;

    for (let bar = 0; bar < bars; bar++) {
      const bStart = bar * 4;
      const isTurnaround = Boolean(config.turnaroundFills) && bars >= 2 && ((bar + 1) % 4 === 0 || bar === bars - 1);

      if (eucPattern) {
        eucPattern.forEach((hit, idx) => {
          const stepBeats = (idx / eucPattern.length) * 4;
          if (hit || idx === 0) {
            slots.push({
              bar,
              canonicalBeat: bStart + stepBeats,
              duration: 0.25,
              baseVelocity: idx === 0 ? 124 : Math.round(92 + eNorm * 22),
              roleTag: idx === 0 ? 'anchor' : 'euclidean',
              isDownbeat: idx === 0,
              isTurnaround
            });
          }
        });
        continue;
      }

      if (this.isFourOnFloor(genre)) {
        for (let beat = 0; beat < 4; beat++) {
          slots.push({
            bar,
            canonicalBeat: bStart + beat,
            duration: 0.25,
            baseVelocity: beat === 0 ? 124 : 114,
            roleTag: 'anchor',
            isDownbeat: beat === 0,
            isTurnaround
          });
        }
        if ((complexity === 'high' || complexity === 'insane') && rng.chance(0.45 * eNorm)) {
          const ghostPos = rng.pick([1.75, 3.5, 3.75]);
          slots.push({
            bar,
            canonicalBeat: bStart + ghostPos,
            duration: 0.2,
            baseVelocity: 84,
            roleTag: 'pickup',
            isDownbeat: false,
            isTurnaround
          });
        }
      } else if (this.isHalftimeGenre(genre)) {
        // Beat 1 anchor + syncopated 808 halftime hits
        slots.push({ bar, canonicalBeat: bStart, duration: 0.3, baseVelocity: 124, roleTag: 'anchor', isDownbeat: true, isTurnaround });
        const candidateSteps = genre === 'trap' ? [0.75, 1.5, 2.75, 3.5] : [1.5, 2.75, 3.25];
        candidateSteps.forEach(st => {
          if (rng.chance(0.55 * cWeight * eNorm)) {
            slots.push({
              bar,
              canonicalBeat: bStart + st,
              duration: 0.25,
              baseVelocity: Math.round(96 + rng.nextInt(0, 18)),
              roleTag: 'sync',
              isDownbeat: false,
              isTurnaround
            });
          }
        });
      } else {
        // DNB / Neuro / Jungle / Breakcore: Beat 1 anchor + 2.5 push
        slots.push({ bar, canonicalBeat: bStart, duration: 0.25, baseVelocity: 124, roleTag: 'anchor', isDownbeat: true, isTurnaround });
        if (complexity !== 'low' || eNorm > 0.45) {
          const secondKickStep = genre.includes('jungle') && rng.chance(0.4) ? 2.75 : 2.5;
          slots.push({
            bar,
            canonicalBeat: bStart + secondKickStep,
            duration: 0.25,
            baseVelocity: 114,
            roleTag: 'push',
            isDownbeat: false,
            isTurnaround
          });
        }

        // Optional double-kick pickup on neuro/breakcore or turnaround
        if ((isTurnaround || complexity === 'high' || complexity === 'insane') && rng.chance(0.5 * eNorm * cWeight)) {
          const pickupBeat = rng.pick([0.75, 1.75, 3.5, 3.75]);
          slots.push({
            bar,
            canonicalBeat: bStart + pickupBeat,
            duration: 0.2,
            baseVelocity: 88,
            roleTag: 'pickup',
            isDownbeat: false,
            isTurnaround
          });
        }

        if (genre === 'breakcore' && complexity === 'insane') {
          for (let d = 0; d < 4; d++) {
            if (rng.chance(0.5)) {
              slots.push({
                bar,
                canonicalBeat: bStart + 3.0 + d * 0.125,
                duration: 0.1,
                baseVelocity: Math.round(90 + d * 8),
                roleTag: 'drill',
                isDownbeat: false,
                isTurnaround
              });
            }
          }
        }
      }
    }

    return slots;
  }

  private static buildSnareRhythm(
    config: MusicalAssetConfig,
    archetype: Exclude<PatternArchetype, 'auto'>,
    rng: SeededRandom
  ): RhythmSlot[] {
    const slots: RhythmSlot[] = [];
    const { bars, genre, energy, complexity } = config;
    const cWeight = this.complexityWeight(complexity);
    const eNorm = energy / 100;
    const halftime = this.isHalftimeGenre(genre);

    const eucPattern =
      archetype === 'euclidean'
        ? generateBjorklund(config.euclideanHits ?? 5, config.euclideanSteps ?? 16, config.euclideanRotation ?? 0)
        : null;

    for (let bar = 0; bar < bars; bar++) {
      const bStart = bar * 4;
      const isTurnaround = Boolean(config.turnaroundFills) && bars >= 2 && ((bar + 1) % 4 === 0 || bar === bars - 1);

      if (eucPattern) {
        eucPattern.forEach((hit, idx) => {
          if (!hit) return;
          const stepBeats = (idx / eucPattern.length) * 4;
          const isBackbeat = Math.abs(stepBeats - 1) < 0.05 || Math.abs(stepBeats - 3) < 0.05;
          slots.push({
            bar,
            canonicalBeat: bStart + stepBeats,
            duration: isBackbeat ? 0.22 : 0.14,
            baseVelocity: isBackbeat ? 120 : 68,
            roleTag: isBackbeat ? 'backbeat' : 'ghost',
            isDownbeat: isBackbeat,
            isTurnaround
          });
        });
        continue;
      }

      if (halftime) {
        slots.push({
          bar,
          canonicalBeat: bStart + 2.0,
          duration: 0.25,
          baseVelocity: 122,
          roleTag: 'backbeat',
          isDownbeat: false,
          isTurnaround
        });
      } else {
        slots.push(
          { bar, canonicalBeat: bStart + 1.0, duration: 0.24, baseVelocity: 120, roleTag: 'backbeat', isDownbeat: false, isTurnaround },
          { bar, canonicalBeat: bStart + 3.0, duration: 0.24, baseVelocity: 124, roleTag: 'backbeat', isDownbeat: false, isTurnaround }
        );
      }

      // Skippy DNB offbeat ghost snares (steps 0.75, 1.75, 2.25, 3.75 etc.)
      if (complexity !== 'low') {
        const ghostCandidates = [0.75, 1.25, 1.75, 2.25, 2.75, 3.25, 3.75];
        const ghostProb = (complexity === 'insane' ? 0.65 : complexity === 'high' ? 0.45 : 0.24) * eNorm;
        ghostCandidates.forEach(gs => {
          if (halftime && Math.abs(gs - 2.0) < 0.1) return;
          if (rng.chance(ghostProb)) {
            slots.push({
              bar,
              canonicalBeat: bStart + gs,
              duration: 0.125,
              baseVelocity: Math.round(38 + rng.nextInt(0, 26) * cWeight * 0.6),
              roleTag: 'ghost',
              isDownbeat: false,
              isTurnaround
            });
          }
        });
      }

      // Phrase turnaround snare roll / flam
      if (isTurnaround && complexity !== 'low') {
        const rollCount = complexity === 'insane' ? 8 : 4;
        const rollStep = 1.0 / rollCount;
        for (let r = 0; r < rollCount; r++) {
          slots.push({
            bar,
            canonicalBeat: bStart + 3.0 + r * rollStep,
            duration: rollStep * 0.85,
            baseVelocity: Math.min(126, Math.round(62 + (r / rollCount) * 60)),
            roleTag: 'roll',
            isDownbeat: false,
            isTurnaround: true
          });
        }
      }
    }

    return slots;
  }

  private static buildBreaksRhythm(
    config: MusicalAssetConfig,
    archetype: Exclude<PatternArchetype, 'auto'>,
    rng: SeededRandom
  ): RhythmSlot[] {
    const slots: RhythmSlot[] = [];
    const { bars, energy, complexity, genre } = config;
    const eNorm = energy / 100;
    const stepsCount = Math.max(4, config.euclideanSteps ?? 16);
    const hitsCount = Math.min(stepsCount, config.euclideanHits ?? (complexity === 'low' ? 4 : complexity === 'medium' ? 7 : 11));

    for (let bar = 0; bar < bars; bar++) {
      const bStart = bar * 4;
      const isTurnaround = Boolean(config.turnaroundFills) && bars >= 2 && ((bar + 1) % 4 === 0 || bar === bars - 1);

      if (archetype === 'euclidean' || genre === 'jungle' || genre === 'breakcore') {
        const rotation = ((config.euclideanRotation ?? 0) + (bar % 4)) % stepsCount;
        const pattern = generateBjorklund(hitsCount, stepsCount, rotation);
        const dnaSteps = applyGrooveDNA(pattern, config.grooveDNA, 1.0, Math.round(80 + eNorm * 35));

        dnaSteps.forEach((stepObj, idx) => {
          if (stepObj.active || (complexity === 'insane' && rng.chance(0.35))) {
            slots.push({
              bar,
              canonicalBeat: bStart + (idx / stepsCount) * 4,
              duration: 4 / stepsCount * 0.85,
              baseVelocity: Math.max(40, stepObj.velocity || 82),
              roleTag: isTurnaround ? 'slice-fill' : 'slice',
              isDownbeat: idx === 0,
              isTurnaround,
              slotIndexInBar: idx
            });
          }
        });

        // Add subtle offbeat shaker/hat glue
        if (complexity === 'high' || complexity === 'insane') {
          for (let q = 0; q < 8; q++) {
            const hatBeat = q * 0.5;
            if (!dnaSteps[Math.min(dnaSteps.length - 1, q * 2)]?.active && rng.chance(0.55 * eNorm)) {
              slots.push({
                bar,
                canonicalBeat: bStart + hatBeat,
                duration: 0.14,
                baseVelocity: q % 2 === 1 ? 82 : 60,
                roleTag: q % 2 === 1 ? 'open-hat' : 'hat',
                isDownbeat: false,
                isTurnaround,
                slotIndexInBar: q
              });
            }
          }
        }
      } else {
        // crisp 8th/16th hi-hat groove with open hat accents & fill
        const subdiv = complexity === 'low' ? 8 : 16;
        const stepSize = 4 / subdiv;
        for (let s = 0; s < subdiv; s++) {
          const isQuarter = s % (subdiv / 4) === 0;
          const isOffEighth = s % (subdiv / 4) === Math.floor(subdiv / 8);
          const keepProb = isQuarter ? 0.96 : isOffEighth ? 0.85 * eNorm : (complexity === 'insane' ? 0.8 : 0.48) * eNorm;
          if (!rng.chance(keepProb)) continue;

          const role = isOffEighth && rng.chance(0.35) ? 'open-hat' : s % 4 === 2 ? 'ride' : 'hat';
          slots.push({
            bar,
            canonicalBeat: bStart + s * stepSize,
            duration: role === 'open-hat' ? 0.25 : 0.12,
            baseVelocity: isQuarter ? 102 : isOffEighth ? 86 : Math.round(52 + rng.nextInt(0, 20)),
            roleTag: role,
            isDownbeat: s === 0,
            isTurnaround,
            slotIndexInBar: s
          });
        }
      }
    }

    return slots;
  }

  private static buildSubBassRhythm(
    config: MusicalAssetConfig,
    archetype: Exclude<PatternArchetype, 'auto'>,
    rng: SeededRandom
  ): RhythmSlot[] {
    const slots: RhythmSlot[] = [];
    const { bars, complexity, energy } = config;
    const eNorm = energy / 100;

    for (let bar = 0; bar < bars; bar++) {
      const bStart = bar * 4;
      const isTurnaround = Boolean(config.turnaroundFills) && bars >= 2 && ((bar + 1) % 4 === 0 || bar === bars - 1);

      if (archetype === 'sustained') {
        slots.push({
          bar,
          canonicalBeat: bStart,
          duration: 3.75,
          baseVelocity: 118,
          roleTag: 'sub-anchor',
          isDownbeat: true,
          isTurnaround
        });
      } else if (archetype === 'call-response') {
        const isCallBar = bar % 2 === 0;
        if (isCallBar) {
          slots.push(
            { bar, canonicalBeat: bStart, duration: 1.75, baseVelocity: 120, roleTag: 'sub-anchor', isDownbeat: true, isTurnaround },
            { bar, canonicalBeat: bStart + 2.5, duration: 1.25, baseVelocity: 110, roleTag: 'sub-move', isDownbeat: false, isTurnaround }
          );
        } else {
          const responseGates = complexity === 'high' || complexity === 'insane'
            ? [0, 1.5, 2.5, 3.25]
            : [0, 1.75, 3.0];
          responseGates.forEach((g, idx) => {
            slots.push({
              bar,
              canonicalBeat: bStart + g,
              duration: idx === responseGates.length - 1 ? 0.6 : 0.75,
              baseVelocity: idx === 0 ? 118 : 104,
              roleTag: idx === 0 ? 'sub-anchor' : 'sub-answer',
              isDownbeat: idx === 0,
              isTurnaround
            });
          });
        }
      } else {
        // Rolling Sub
        const candidateMasks = [
          [0, 0.75, 1.75, 2.5, 3.25],
          [0, 1.0, 1.75, 2.5, 3.5],
          [0, 0.75, 1.5, 2.5, 3.0, 3.75]
        ];
        const mask = rng.pick(candidateMasks);
        mask.forEach((st, idx) => {
          if (complexity === 'low' && idx > 2) return;
          if (idx > 0 && !rng.chance(0.65 + eNorm * 0.35)) return;
          slots.push({
            bar,
            canonicalBeat: bStart + st,
            duration: idx === mask.length - 1 ? 0.5 : 0.65,
            baseVelocity: idx === 0 ? 122 : Math.round(98 + rng.nextInt(0, 18)),
            roleTag: idx === 0 ? 'sub-anchor' : 'sub-roll',
            isDownbeat: idx === 0,
            isTurnaround
          });
        });
      }
    }

    return slots;
  }

  private static buildMidBassRhythm(
    config: MusicalAssetConfig,
    archetype: Exclude<PatternArchetype, 'auto'>,
    rng: SeededRandom
  ): RhythmSlot[] {
    const slots: RhythmSlot[] = [];
    const { bars, complexity, energy } = config;
    const eNorm = energy / 100;

    for (let bar = 0; bar < bars; bar++) {
      const bStart = bar * 4;
      const isTurnaround = Boolean(config.turnaroundFills) && bars >= 2 && ((bar + 1) % 4 === 0 || bar === bars - 1);

      // Tech-step stutter drill on turnaround bar for high/insane neuro bass
      if (isTurnaround && (complexity === 'high' || complexity === 'insane')) {
        slots.push(
          { bar, canonicalBeat: bStart, duration: 1.5, baseVelocity: 118, roleTag: 'bass-anchor', isDownbeat: true, isTurnaround },
          { bar, canonicalBeat: bStart + 1.75, duration: 0.75, baseVelocity: 112, roleTag: 'bass-move', isDownbeat: false, isTurnaround }
        );
        const drillCount = complexity === 'insane' ? 8 : 6;
        const stepSize = 1.0 / drillCount;
        for (let d = 0; d < drillCount; d++) {
          slots.push({
            bar,
            canonicalBeat: bStart + 2.75 + d * stepSize,
            duration: stepSize * 0.8,
            baseVelocity: Math.round(80 + d * 5),
            roleTag: 'stutter',
            isDownbeat: false,
            isTurnaround
          });
        }
        continue;
      }

      if (archetype === 'euclidean') {
        const pattern = generateBjorklund(config.euclideanHits ?? 5, config.euclideanSteps ?? 16, config.euclideanRotation ?? 0);
        pattern.forEach((active, idx) => {
          if (!active && idx !== 0) return;
          const stepDur = 4 / pattern.length;
          slots.push({
            bar,
            canonicalBeat: bStart + idx * stepDur,
            duration: Math.max(0.2, stepDur * 1.4),
            baseVelocity: idx === 0 ? 120 : 104,
            roleTag: idx === 0 ? 'bass-anchor' : 'bass-euc',
            isDownbeat: idx === 0,
            isTurnaround
          });
        });
      } else if (archetype === 'sustained') {
        slots.push(
          { bar, canonicalBeat: bStart, duration: 2.25, baseVelocity: 116, roleTag: 'bass-anchor', isDownbeat: true, isTurnaround },
          { bar, canonicalBeat: bStart + 2.5, duration: 1.25, baseVelocity: 110, roleTag: 'bass-move', isDownbeat: false, isTurnaround }
        );
      } else if (archetype === 'stabs') {
        const stabPositions = rng.pick([
          [0.75, 1.5, 2.25, 3.5],
          [0.0, 0.75, 2.0, 2.75, 3.5],
          [0.5, 1.25, 2.5, 3.25]
        ]);
        stabPositions.forEach((pos, idx) => {
          if (complexity === 'low' && idx % 2 === 1) return;
          slots.push({
            bar,
            canonicalBeat: bStart + pos,
            duration: complexity === 'insane' ? 0.25 : 0.4,
            baseVelocity: idx === 0 ? 118 : 104,
            roleTag: 'bass-stab',
            isDownbeat: pos === 0,
            isTurnaround
          });
        });
      } else if (archetype === 'call-response') {
        if (bar % 2 === 0) {
          // Call phrase: punchy neuro motif leaving Beat 1 breathing room or anchoring Beat 0.75
          const callGates = rng.pick([
            [0.0, 1.5, 2.5],
            [0.75, 1.75, 2.75],
            [0.0, 1.25, 2.25, 3.5]
          ]);
          callGates.forEach((g, idx) => {
            slots.push({
              bar,
              canonicalBeat: bStart + g,
              duration: idx === 0 ? 0.75 : 0.5,
              baseVelocity: idx === 0 ? 118 : 106,
              roleTag: idx === 0 ? 'bass-anchor' : 'bass-call',
              isDownbeat: g === 0,
              isTurnaround
            });
          });
        } else {
          // Response phrase: answering variation
          const respGates = [0.5, 1.25, 2.0, 3.0, 3.5];
          respGates.forEach((g, idx) => {
            if (!rng.chance(0.55 + eNorm * 0.45)) return;
            slots.push({
              bar,
              canonicalBeat: bStart + g,
              duration: 0.35,
              baseVelocity: 108 - idx * 4,
              roleTag: 'bass-response',
              isDownbeat: false,
              isTurnaround
            });
          });
        }
      } else {
        // Rolling Reese / Bassline
        const gatePoints = [0.0, 0.75, 1.25, 2.0, 2.5, 3.25];
        gatePoints.forEach((gp, idx) => {
          const threshold = idx === 0 ? 1.0 : (0.5 + eNorm * 0.45);
          if (rng.chance(threshold)) {
            slots.push({
              bar,
              canonicalBeat: bStart + gp,
              duration: idx === 0 ? 0.65 : 0.45,
              baseVelocity: idx === 0 ? 118 : 102,
              roleTag: idx === 0 ? 'bass-anchor' : 'bass-roll',
              isDownbeat: idx === 0,
              isTurnaround
            });
          }
        });
      }
    }

    return slots;
  }

  private static buildPadChordRhythm(
    config: MusicalAssetConfig,
    archetype: Exclude<PatternArchetype, 'auto'>,
    rng: SeededRandom
  ): RhythmSlot[] {
    const slots: RhythmSlot[] = [];
    const { bars, complexity } = config;
    const voiceCount = complexity === 'low' ? 3 : complexity === 'medium' ? 4 : 5;

    for (let bar = 0; bar < bars; bar++) {
      const bStart = bar * 4;
      const isTurnaround = Boolean(config.turnaroundFills) && bars >= 2 && ((bar + 1) % 4 === 0 || bar === bars - 1);

      if (archetype === 'stabs') {
        const stabBeats = rng.pick([
          [0.0, 1.5, 2.75],
          [0.75, 2.25, 3.5],
          [0.0, 0.75, 2.0, 3.0]
        ]);
        stabBeats.forEach((sb, cIdx) => {
          for (let v = 0; v < voiceCount; v++) {
            slots.push({
              bar,
              canonicalBeat: bStart + sb,
              duration: 0.35,
              baseVelocity: Math.round(90 - v * 3),
              roleTag: 'chord-stab',
              isDownbeat: sb === 0,
              isTurnaround,
              voiceCount,
              voiceIndex: v,
              slotIndexInBar: cIdx
            });
          }
        });
      } else if (archetype === 'rolling' || archetype === 'arp-cascade') {
        // Strummed / cascading harmonic pad entrance
        const hitStarts = complexity === 'high' || complexity === 'insane' ? [0.0, 2.0] : [0.0];
        hitStarts.forEach((hs, cIdx) => {
          const chordDur = hitStarts.length === 2 ? 1.85 : 3.8;
          for (let v = 0; v < voiceCount; v++) {
            slots.push({
              bar,
              canonicalBeat: bStart + hs + v * 0.0625,
              duration: Math.max(0.5, chordDur - v * 0.0625),
              baseVelocity: Math.round(86 - v * 2),
              roleTag: 'chord-strum',
              isDownbeat: hs === 0,
              isTurnaround,
              voiceCount,
              voiceIndex: v,
              slotIndexInBar: cIdx
            });
          }
        });
      } else {
        // Sustained lush pad block
        for (let v = 0; v < voiceCount; v++) {
          slots.push({
            bar,
            canonicalBeat: bStart,
            duration: 3.85,
            baseVelocity: Math.round(84 - v * 3),
            roleTag: 'chord-pad',
            isDownbeat: true,
            isTurnaround,
            voiceCount,
            voiceIndex: v,
            slotIndexInBar: 0
          });
        }
      }
    }

    return slots;
  }

  private static buildLeadArpRhythm(
    config: MusicalAssetConfig,
    archetype: Exclude<PatternArchetype, 'auto'>,
    rng: SeededRandom
  ): RhythmSlot[] {
    const slots: RhythmSlot[] = [];
    const { bars, complexity, energy } = config;
    const eNorm = energy / 100;

    if (archetype === 'euclidean') {
      const steps = Math.max(4, config.euclideanSteps ?? 16);
      const hits = Math.min(steps, config.euclideanHits ?? 7);
      for (let bar = 0; bar < bars; bar++) {
        const bStart = bar * 4;
        const rot = ((config.euclideanRotation ?? 0) + (bar % 2)) % steps;
        const pat = generateBjorklund(hits, steps, rot);
        const stepDur = 4 / steps;
        pat.forEach((on, sIdx) => {
          if (!on) return;
          slots.push({
            bar,
            canonicalBeat: bStart + sIdx * stepDur,
            duration: Math.max(0.15, stepDur * 0.85),
            baseVelocity: sIdx === 0 ? 108 : 88,
            roleTag: 'lead-euc',
            isDownbeat: sIdx === 0,
            isTurnaround: false,
            slotIndexInBar: sIdx
          });
        });
      }
      return slots;
    }

    if (archetype === 'motif-develop' || archetype === 'call-response') {
      // Build 1-bar Motif A timing template (used in A -> A' -> B -> C form)
      const motifARhythm: Array<{ beat: number; dur: number; vel: number }> = [];
      const candidateBeats = complexity === 'low'
        ? [0.0, 1.0, 2.5]
        : complexity === 'medium'
        ? [0.0, 0.75, 1.5, 2.0, 2.75, 3.5]
        : [0.0, 0.5, 0.75, 1.5, 2.0, 2.5, 3.0, 3.5];

      candidateBeats.forEach((b, idx) => {
        if (idx === 0 || rng.chance(0.55 + eNorm * 0.4)) {
          motifARhythm.push({
            beat: b,
            dur: idx === 0 ? 0.5 : rng.pick([0.25, 0.375, 0.5]),
            vel: idx === 0 ? 112 : rng.nextInt(80, 105)
          });
        }
      });

      for (let bar = 0; bar < bars; bar++) {
        const bStart = bar * 4;
        const formPos = bar % 4; // 0: A, 1: A', 2: B, 3: C
        const isTurnaround = Boolean(config.turnaroundFills) && formPos === 3;

        motifARhythm.forEach((ev, idx) => {
          // A' / C slightly vary tail timing
          let beat = ev.beat;
          let dur = ev.dur;
          if (formPos === 1 && idx === motifARhythm.length - 1 && rng.chance(0.5)) {
            beat = Math.min(3.5, beat + 0.25);
          }
          if (formPos === 3 && idx === motifARhythm.length - 1) {
            dur = Math.max(0.5, 4.0 - beat - 0.15); // resolve sustain at cadence
          }
          slots.push({
            bar,
            canonicalBeat: bStart + beat,
            duration: dur,
            baseVelocity: ev.vel,
            roleTag: formPos === 0 ? 'motif-A' : formPos === 1 ? 'motif-Aprime' : formPos === 2 ? 'motif-B' : 'motif-C',
            isDownbeat: idx === 0,
            isTurnaround,
            slotIndexInBar: idx
          });
        });
      }
      return slots;
    }

    // Cascading Arpeggiator / Rolling Lead
    const subdiv = complexity === 'low' ? 8 : 16;
    const stepSize = 4 / subdiv;
    for (let bar = 0; bar < bars; bar++) {
      const bStart = bar * 4;
      const isTurnaround = Boolean(config.turnaroundFills) && bars >= 2 && ((bar + 1) % 4 === 0 || bar === bars - 1);

      for (let s = 0; s < subdiv; s++) {
        const keepProb = archetype === 'arp-cascade'
          ? (0.65 + eNorm * 0.35)
          : (s % 2 === 0 ? 0.85 : 0.45 * eNorm);
        if (s > 0 && !rng.chance(keepProb)) continue;

        slots.push({
          bar,
          canonicalBeat: bStart + s * stepSize,
          duration: Math.max(0.14, stepSize * 0.85),
          baseVelocity: s % 4 === 0 ? 104 : Math.round(74 + (s % 4) * 5),
          roleTag: archetype,
          isDownbeat: s === 0,
          isTurnaround,
          slotIndexInBar: s
        });
      }
    }

    return slots;
  }

  private static buildFxRhythm(config: MusicalAssetConfig, rng: SeededRandom): RhythmSlot[] {
    const slots: RhythmSlot[] = [];
    const { bars } = config;

    slots.push({
      bar: 0,
      canonicalBeat: 0,
      duration: 2.5,
      baseVelocity: 118,
      roleTag: 'fx-impact',
      isDownbeat: true,
      isTurnaround: false
    });

    for (let bar = 0; bar < bars; bar++) {
      const bStart = bar * 4;
      const isTurnaround = ((bar + 1) % 4 === 0 || bar === bars - 1);
      if (isTurnaround) {
        slots.push(
          {
            bar,
            canonicalBeat: bStart + 2.0,
            duration: 1.75,
            baseVelocity: 102,
            roleTag: 'fx-riser',
            isDownbeat: false,
            isTurnaround: true
          },
          {
            bar,
            canonicalBeat: bStart + 3.75,
            duration: 0.75,
            baseVelocity: 112,
            roleTag: 'fx-crash',
            isDownbeat: false,
            isTurnaround: true
          }
        );
      } else if (rng.chance(0.4)) {
        slots.push({
          bar,
          canonicalBeat: bStart + 1.5,
          duration: 1.0,
          baseVelocity: 84,
          roleTag: 'fx-texture',
          isDownbeat: false,
          isTurnaround: false
        });
      }
    }

    return slots;
  }

  // ============================================================================
  // PHASE 2: HARMONY-CONFORMED PITCH RESOLUTION (Isolated to pitchRng)
  // ============================================================================

  private static resolveSlotPitches(
    slots: RhythmSlot[],
    config: MusicalAssetConfig,
    archetype: Exclude<PatternArchetype, 'auto'>,
    pitchRng: SeededRandom,
    dnaCode: string
  ): MidiNote[] {
    const notes: MidiNote[] = [];
    const rhythmRngVel = new SeededRandom(config.rhythmSeed ?? 1);

    // State for Motif Development (A-A'-B-C) across bars
    const motifADegrees: number[] = [];
    let prevPadVoicing: number[] = [];
    let lastBarGrouped = -1;
    let lastSlotIndexGrouped = -1;
    let currentPadChord: number[] = [];

    // Choose arp direction once from pitchSeed
    const arpMode = pitchRng.pick(['up', 'down', 'converge', 'roller'] as const);
    // Markov bass intervals from pitchSeed
    let prevScaleDegree = 1;

    slots.forEach((slot, idx) => {
      const container = this.resolveContainerAtBeat(slot.canonicalBeat, config);
      const chordPitches = SymbolicHarmonicEngine.getChordPitches(container, 4);
      const scaleIntervals = this.SCALE_INTERVALS[container.scaleMode] || this.SCALE_INTERVALS.dorian;

      let midiPitch = 60;

      // Channel-specific pitch assignment using ONLY pitchRng + container
      if (config.channel === 10) {
        // Strict C1 Kick anchor (required by TrackGeneration.spec.ts)
        midiPitch = 36;
      } else if (config.channel === 11) {
        midiPitch = slot.roleTag === 'backbeat'
          ? 38
          : pitchRng.pick([38, 38, 38, 37, 39]); // crisp snare with rare rim/clap spice on fills
      } else if (config.channel === 12) {
        if (slot.roleTag === 'slice' || slot.roleTag === 'slice-fill') {
          const sliceOffset = pitchRng.nextInt(0, 15);
          midiPitch = 36 + sliceOffset;
        } else if (slot.roleTag === 'open-hat') {
          midiPitch = 46;
        } else if (slot.roleTag === 'ride') {
          midiPitch = pitchRng.pick([51, 53, 42]);
        } else {
          midiPitch = pitchRng.pick([42, 42, 42, 44]);
        }
      } else if (config.channel === 1) {
        // Sub Bass: fold to 40-55Hz sweet spot [24..36] at octaveOffset 0, shift by 12 * octaveOffset when non-zero
        const baseRoot = 24 + container.rootKey;
        let targetPitch = baseRoot + config.octaveOffset * 12;
        if (config.octaveOffset === 0) {
          while (targetPitch < 24) targetPitch += 12;
          while (targetPitch > 36) targetPitch -= 12;
        }

        if (slot.isDownbeat || slot.roleTag === 'sub-anchor') {
          midiPitch = targetPitch;
        } else {
          const intervalOffset = pitchRng.weightedPick([
            { item: 0, weight: 5 },
            { item: scaleIntervals[4] ?? 7, weight: 2 }, // 5th
            { item: scaleIntervals[6] ?? 10, weight: 1.5 }, // 7th
            { item: 12, weight: 1.5 }
          ]);
          midiPitch = targetPitch + intervalOffset;
          if (config.octaveOffset === 0 && midiPitch > 43) midiPitch -= 12;
        }
      } else if (config.channel === 2) {
        // Mid Bass / Reese: Octave 3 (MIDI 36 + root) + octaveOffset * 12
        const baseOctave = Math.max(1, Math.min(6, 3 + config.octaveOffset));
        if (slot.isDownbeat || slot.roleTag === 'bass-anchor') {
          prevScaleDegree = 1;
          midiPitch = SymbolicHarmonicEngine.degreeToPitch(1, 0, container.rootKey, container.scaleMode, baseOctave);
        } else if (slot.roleTag === 'stutter') {
          const stutterStep = pitchRng.pick([1, 1, 2, 5, 8]);
          midiPitch = SymbolicHarmonicEngine.degreeToPitch(stutterStep, 0, container.rootKey, container.scaleMode, baseOctave);
        } else {
          // Markov walk favoring root, Phrygian b2, minor 3rd, 5th, b7th
          const candidates = container.scaleMode === 'phrygian'
            ? [1, 2, 3, 5, 7]
            : [1, 3, 4, 5, 7];
          const nextDeg = prevScaleDegree === 2 ? 1 : pitchRng.pick(candidates);
          prevScaleDegree = nextDeg;
          const octJump = nextDeg === 1 && pitchRng.chance(0.25) ? 1 : 0;
          midiPitch = SymbolicHarmonicEngine.degreeToPitch(nextDeg, octJump, container.rootKey, container.scaleMode, baseOctave);
        }
      } else if (config.channel === 3) {
        // Harmonic Pad / Chords with Smooth Voice Leading
        if (slot.bar !== lastBarGrouped || (slot.slotIndexInBar ?? 0) !== lastSlotIndexGrouped) {
          lastBarGrouped = slot.bar;
          lastSlotIndexGrouped = slot.slotIndexInBar ?? 0;
          const padBaseOct = Math.max(2, Math.min(6, 4 + config.octaveOffset));
          const rawChord = SymbolicHarmonicEngine.getChordPitches(container, padBaseOct);
          const voiceLed = prevPadVoicing.length > 0
            ? SymbolicHarmonicEngine.applyVoiceLeading(prevPadVoicing, rawChord)
            : rawChord;

          // Pitch seed chooses subtle voicing extension/inversion without changing note count
          const targetVoices = slot.voiceCount || 4;
          const extended: number[] = [...voiceLed];
          while (extended.length < targetVoices) {
            const upperDeg = pitchRng.pick([9, 11, 5, 7]);
            extended.push(
              SymbolicHarmonicEngine.degreeToPitch(upperDeg, 0, container.rootKey, container.scaleMode, padBaseOct)
            );
          }
          // Randomize inversion rotation on non-bar-0 chords
          if (pitchRng.chance(0.4) && extended.length > 2) {
            const first = extended[0];
            extended[0] = first + 12 <= 84 ? first + 12 : first;
            extended.sort((a, b) => a - b);
          }
          currentPadChord = extended;
          prevPadVoicing = currentPadChord;
        }

        const vIdx = slot.voiceIndex ?? 0;
        midiPitch = currentPadChord[vIdx % currentPadChord.length] ?? chordPitches[0];
      } else if (config.channel === 5) {
        // FX & Transitions
        const fxBase = slot.roleTag === 'fx-crash'
          ? 49
          : slot.roleTag === 'fx-riser'
          ? pitchRng.pick([64, 67, 72])
          : pitchRng.pick([60, 55, 62]);
        midiPitch = fxBase + config.octaveOffset * 12;
      } else {
        // Melodic Lead / Arp (Ch 4 & any custom tonal track)
        const baseOctave = Math.max(2, Math.min(7, 5 + config.octaveOffset));
        const slotIdx = slot.slotIndexInBar ?? idx;

        if (archetype === 'motif-develop' || archetype === 'call-response') {
          if (slot.roleTag === 'motif-A') {
            const deg = slot.isDownbeat ? 1 : pitchRng.pick([1, 2, 3, 5, 6, 7]);
            motifADegrees[slotIdx] = deg;
            midiPitch = SymbolicHarmonicEngine.degreeToPitch(deg, 0, container.rootKey, container.scaleMode, baseOctave);
          } else {
            const seedDeg = motifADegrees[slotIdx % Math.max(1, motifADegrees.length)] ?? 1;
            let developedDeg = seedDeg;
            if (slot.roleTag === 'motif-Aprime') {
              // Keep head, vary tail
              developedDeg = slotIdx >= 2 ? pitchRng.pick([3, 5, 7]) : seedDeg;
            } else if (slot.roleTag === 'motif-B') {
              // Sequence shift +2 degrees
              developedDeg = seedDeg + 2;
            } else if (slot.roleTag === 'motif-C') {
              // Cadence back toward root / 5th
              developedDeg = slot.isTurnaround && slotIdx > 2 ? (pitchRng.chance(0.6) ? 1 : 5) : seedDeg + 1;
            }
            midiPitch = SymbolicHarmonicEngine.degreeToPitch(developedDeg, 0, container.rootKey, container.scaleMode, baseOctave);
          }
        } else {
          // Cascading / Rolling Arpeggio over chord tones & 9th/11th extensions
          const arpDegrees = [1, 3, 5, 7, 9, 11];
          const len = arpDegrees.length;
          let pickedIdx = slotIdx % len;
          if (arpMode === 'down') pickedIdx = len - 1 - (slotIdx % len);
          else if (arpMode === 'converge') pickedIdx = slotIdx % 2 === 0 ? slotIdx % len : len - 1 - (slotIdx % len);
          else if (arpMode === 'roller') pickedIdx = pitchRng.nextInt(0, len - 1);

          const targetDeg = arpDegrees[pickedIdx];
          midiPitch = SymbolicHarmonicEngine.degreeToPitch(targetDeg, 0, container.rootKey, container.scaleMode, baseOctave);
        }
      }

      const clampedPitch = Math.max(0, Math.min(127, Math.round(midiPitch)));
      const { startBeat, velocity } = this.applyMicroTimingAndHumanize(
        slot.canonicalBeat,
        slot.baseVelocity,
        config,
        rhythmRngVel
      );

      notes.push({
        id: `mag_${dnaCode}_${idx}`,
        note: clampedPitch,
        velocity,
        start: startBeat,
        duration: Number(Math.max(0.0625, slot.duration).toFixed(4)),
        track: config.trackIndex ?? 0,
        channel: config.channel
      });
    });

    return notes.sort((a, b) => a.start - b.start);
  }
}

