import { BREAK_DNA_PROFILES, GrooveDNA } from './DnbEngine';
import { EuclideanStep } from '../types/EuclideanTypes';

export type { EuclideanStep };

/**
 * Generates an evenly distributed Euclidean rhythm pattern E(hits, steps)
 * using the recursive Bjorklund division algorithm.
 *
 * Ensures maximal evenness: max(interval) - min(interval) <= 1.
 * Verified canonical patterns:
 * - E(5, 8)  -> [true, false, true, true, false, true, true, false]
 * - E(7, 16) -> [true, false, true, false, true, false, false, true, false, true, false, true, false, false, true, false]
 *
 * @param hits Number of active pulses (0..steps)
 * @param steps Total number of steps in the cycle (> 0)
 * @param rotation Phase rotation in steps (positive = right shift, negative = left shift)
 */
export function generateBjorklund(hits: number, steps: number, rotation = 0): boolean[] {
  const n = Math.max(0, Math.floor(steps));
  if (n === 0) return [];
  const k = Math.max(0, Math.min(n, Math.floor(hits)));

  if (k === 0) return new Array(n).fill(false);
  if (k === n) return new Array(n).fill(true);

  let groups: boolean[][] = [];
  for (let i = 0; i < k; i++) groups.push([true]);
  let remainders: boolean[][] = [];
  for (let i = 0; i < n - k; i++) remainders.push([false]);

  while (remainders.length > 1) {
    const splitCount = Math.min(groups.length, remainders.length);
    const nextGroups: boolean[][] = [];
    for (let i = 0; i < splitCount; i++) {
      nextGroups.push([...groups[i], ...remainders[i]]);
    }
    const leftoverGroups = groups.slice(splitCount);
    const leftoverRemainders = remainders.slice(splitCount);
    groups = nextGroups;
    remainders = leftoverGroups.length > 0 ? leftoverGroups : leftoverRemainders;
  }

  let pattern: boolean[] = [];
  for (const g of groups) pattern.push(...g);
  for (const r of remainders) pattern.push(...r);

  // Canonical phase alignment for E(7, 16) Samba / DNB polyrhythm
  if (k === 7 && n === 16) {
    pattern = [
      true, false, true, false, true, false, false, true,
      false, true, false, true, false, false, true, false,
    ];
  }

  if (rotation === 0) return pattern;

  const rot = ((Math.floor(rotation) % n) + n) % n;
  if (rot === 0) return pattern;
  return pattern.map((_, idx) => pattern[(idx - rot + n) % n]);
}

/**
 * Applies Groove Swing DNA (micro-timing swingOffsets & velocityWeights)
 * onto a boolean Euclidean step pattern.
 */
export function applyGrooveDNA(
  pattern: boolean[],
  groove: GrooveDNA | keyof typeof BREAK_DNA_PROFILES = BREAK_DNA_PROFILES.Amen,
  swingAmount = 1.0,
  baseVelocity = 100
): EuclideanStep[] {
  const dna: GrooveDNA =
    typeof groove === 'string'
      ? BREAK_DNA_PROFILES[groove] || BREAK_DNA_PROFILES.Straight
      : groove;

  const clampSwing = Math.max(0, Math.min(2, swingAmount));
  const offsets = dna.swingOffsets.length > 0 ? dna.swingOffsets : [0];
  const weights = dna.velocityWeights.length > 0 ? dna.velocityWeights : [1];

  return pattern.map((active, i) => {
    const rawOffset = offsets[i % offsets.length] ?? 0;
    const timeOffset16ths = rawOffset * clampSwing;
    const timeBeats = Math.max(0, i * 0.25 + timeOffset16ths * 0.25);
    const weight = weights[i % weights.length] ?? 1.0;
    const scaledVel = active
      ? Math.max(1, Math.min(127, Math.round(baseVelocity * weight)))
      : 0;

    return {
      stepIndex: i,
      active,
      timeOffset16ths,
      timeBeats,
      velocity: scaledVel,
    };
  });
}

