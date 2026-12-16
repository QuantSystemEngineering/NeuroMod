import { describe, it, expect } from 'vitest';
import { generateBjorklund, applyGrooveDNA } from '../core/EuclideanEngine';
import { BREAK_DNA_PROFILES, DnbEngine } from '../core/DnbEngine';

describe('EuclideanEngine (M3 Bjorklund & Groove DNA)', () => {
  it('generates canonical E(5, 8) Cinquillo pattern', () => {
    const p = generateBjorklund(5, 8);
    expect(p).toEqual([true, false, true, true, false, true, true, false]);
  });

  it('generates canonical E(7, 16) Samba / DNB polyrhythm with maximal evenness', () => {
    const p = generateBjorklund(7, 16);
    expect(p).toEqual([
      true, false, true, false, true, false, false, true,
      false, true, false, true, false, false, true, false
    ]);
    expect(p.filter(Boolean).length).toBe(7);

    // Check maximal evenness: intervals between hits differ by at most 1
    const hitIndices = p.map((v, i) => (v ? i : -1)).filter((i) => i >= 0);
    const intervals = hitIndices.map((idx, i) => {
      const next = hitIndices[(i + 1) % hitIndices.length];
      return (next - idx + 16) % 16;
    });
    expect(Math.max(...intervals) - Math.min(...intervals)).toBeLessThanOrEqual(1);
  });

  it('handles rotations (positive and negative)', () => {
    const base = generateBjorklund(3, 8, 0); // [true, false, false, true, false, false, true, false]
    const rotRight1 = generateBjorklund(3, 8, 1);
    expect(rotRight1[1]).toBe(true);
    expect(rotRight1[0]).toBe(base[7]);

    const rotLeft1 = generateBjorklund(3, 8, -1);
    expect(rotLeft1[0]).toBe(base[1]);
    expect(generateBjorklund(5, 8, 8)).toEqual(generateBjorklund(5, 8, 0));
  });

  it('handles edge cases (0, 16), (16, 16), and out-of-range inputs', () => {
    const empty = generateBjorklund(0, 16);
    expect(empty.length).toBe(16);
    expect(empty.every((x) => x === false)).toBe(true);

    const full = generateBjorklund(16, 16);
    expect(full.length).toBe(16);
    expect(full.every((x) => x === true)).toBe(true);

    expect(generateBjorklund(0, 0)).toEqual([]);
    expect(generateBjorklund(20, 8)).toEqual(new Array(8).fill(true));
    expect(generateBjorklund(-3, 8)).toEqual(new Array(8).fill(false));
  });

  it('applies Groove DNA swing offsets and velocity weights accurately', () => {
    const pattern = generateBjorklund(5, 8);
    const amenSteps = applyGrooveDNA(pattern, BREAK_DNA_PROFILES.Amen, 1.0, 100);
    expect(amenSteps.length).toBe(8);

    // Step 0 is active, offset 0, weight 1.2 -> vel 120
    expect(amenSteps[0].active).toBe(true);
    expect(amenSteps[0].timeOffset16ths).toBeCloseTo(0);
    expect(amenSteps[0].velocity).toBe(120);

    // Step 1 is inactive -> velocity 0, but still carries swing offset
    expect(amenSteps[1].active).toBe(false);
    expect(amenSteps[1].velocity).toBe(0);
    expect(amenSteps[1].timeOffset16ths).toBeCloseTo(BREAK_DNA_PROFILES.Amen.swingOffsets[1]);

    // Step 3 is active, swing offset +0.06
    expect(amenSteps[3].active).toBe(true);
    expect(amenSteps[3].timeOffset16ths).toBeCloseTo(0.06);
    expect(amenSteps[3].timeBeats).toBeCloseTo(3 * 0.25 + 0.06 * 0.25);

    // Straight DNA with swing 0 has zero offset
    const straightSteps = applyGrooveDNA(pattern, 'Straight', 0, 100);
    expect(straightSteps.every((s) => s.timeOffset16ths === 0)).toBe(true);
  });

  it('exposes DnbEngine.generateEuclideanPattern helper', () => {
    const steps = DnbEngine.generateEuclideanPattern(5, 8, 0, 'Think', 0.5, 95);
    expect(steps.length).toBe(8);
    expect(steps.filter((s) => s.active).length).toBe(5);
  });
});

