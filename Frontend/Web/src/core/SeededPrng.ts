/**
 * SeededPrng.ts (GDAW-002: Inspectable Generative Control Plane)
 * Deterministic Mulberry32 PRNG and bounded note mutation engine upholding
 * NeuroMod Manifesto boundaries:
 *  - Deterministic Seed & Freeze (identical seed -> identical musical output)
 *  - Bounded Mutation (mutateAmount 0..1 perturbs only a controlled fraction)
 *  - Human Override Precedence (locked notes are never overwritten by mutations)
 */
import type { MidiNote } from './MidiEngine';

export class SeededPrng {
  private state: number;
  public readonly initialSeed: number;

  constructor(seed: number) {
    const normalized = (Math.floor(Math.abs(seed)) >>> 0) || 0x9e3779b9;
    this.initialSeed = normalized;
    this.state = normalized;
  }

  /** Returns deterministic float in [0, 1). */
  public nextFloat(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Returns deterministic integer in [min, max] inclusive. */
  public nextInt(min: number, max: number): number {
    if (max <= min) return min;
    return min + Math.floor(this.nextFloat() * (max - min + 1));
  }

  /** Returns true with given probability in [0, 1]. */
  public nextBool(probability: number): boolean {
    return this.nextFloat() < Math.max(0, Math.min(1, probability));
  }

  public static createSeed(): number {
    return ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0) % 9999999 + 1;
  }
}

export interface DeterministicMutationOptions {
  seed: number;
  frozen: boolean;
  mutateAmount: number; // 0.0 to 1.0
  isDrumTrack?: boolean;
  lockedIndices?: ReadonlySet<number>;
}

export interface DeterministicMutationReport {
  notes: MidiNote[];
  seed: number;
  frozen: boolean;
  mutateAmount: number;
  mutatedCount: number;
  lockedPreservedCount: number;
  stepProbabilities: number[]; // 16-step inspection array (0..100)
}

/**
 * Deterministically mutates a note array while strictly preserving frozen state
 * and human-locked notes.
 */
export function mutateNotesDeterministically(
  baseNotes: MidiNote[],
  options: DeterministicMutationOptions
): DeterministicMutationReport {
  const clampedMutate = Math.max(0, Math.min(1, options.mutateAmount));
  const locked = options.lockedIndices ?? new Set<number>();

  // Compute 16-step probability inspection profile
  const stepCounts = new Array<number>(16).fill(0);
  baseNotes.forEach((n) => {
    const step = ((Math.round(n.start * 4) % 16) + 16) % 16;
    stepCounts[step] += 1;
  });
  const maxStep = Math.max(1, ...stepCounts);
  const stepProbabilities = stepCounts.map((c) => Math.round((c / maxStep) * 100));

  if (options.frozen || clampedMutate <= 0.001 || baseNotes.length === 0) {
    return {
      notes: baseNotes.map((n) => ({ ...n })),
      seed: options.seed,
      frozen: options.frozen,
      mutateAmount: clampedMutate,
      mutatedCount: 0,
      lockedPreservedCount: locked.size,
      stepProbabilities,
    };
  }

  const rng = new SeededPrng(options.seed ^ 0x51a7c3d1);
  let mutatedCount = 0;
  let lockedPreservedCount = 0;

  const mutated = baseNotes.map((note, idx) => {
    if (locked.has(idx)) {
      lockedPreservedCount++;
      return { ...note };
    }

    if (!rng.nextBool(clampedMutate)) {
      return { ...note };
    }

    mutatedCount++;
    const next: MidiNote = { ...note };

    // Bounded velocity perturbation (+/- 18 scaled by mutateAmount)
    const velDelta = Math.round((rng.nextFloat() * 2 - 1) * 18 * clampedMutate);
    next.velocity = Math.max(24, Math.min(127, (note.velocity ?? 100) + velDelta));

    // Bounded micro-timing or pitch variation
    if (options.isDrumTrack) {
      // Subtle 16th-note ghost probability & micro-timing nudge
      const nudge = (rng.nextFloat() * 2 - 1) * 0.04 * clampedMutate;
      next.start = Math.max(0, Number((note.start + nudge).toFixed(4)));
      next.probability = Math.max(35, Math.min(100, Math.round(100 - clampedMutate * 35 * rng.nextFloat())));
    } else {
      // Melodic/bass: occasional octave or fifth/step perturbation
      if (rng.nextBool(0.35 * clampedMutate)) {
        const shiftChoices = [-12, -5, 5, 7, 12];
        const shift = shiftChoices[rng.nextInt(0, shiftChoices.length - 1)];
        next.note = Math.max(24, Math.min(96, note.note + shift));
      }
      next.probability = Math.max(50, Math.min(100, Math.round(100 - clampedMutate * 25 * rng.nextFloat())));
    }

    return next;
  });

  return {
    notes: mutated,
    seed: options.seed,
    frozen: options.frozen,
    mutateAmount: clampedMutate,
    mutatedCount,
    lockedPreservedCount,
    stepProbabilities,
  };
}
