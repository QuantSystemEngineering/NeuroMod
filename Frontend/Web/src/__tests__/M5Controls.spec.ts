import { describe, it, expect } from 'vitest';
import { normToValue, valueToNorm, dragNorm } from '../components/controls/knobMath';
import { morphScenes } from '../components/controls/sceneMorph';

describe('knob math', () => {
  it('linear maps ends and mid', () => {
    const c = { mode: 'linear' as const, min: 0, max: 100 };
    expect(normToValue(0, c)).toBe(0); expect(normToValue(1, c)).toBe(100); expect(normToValue(0.5, c)).toBe(50);
  });
  it('log maps 20Hz-20kHz geometrically and guards min<=0 or v<=0', () => {
    const c = { mode: 'log' as const, min: 20, max: 20000 };
    expect(normToValue(0, c)).toBeCloseTo(20); expect(normToValue(1, c)).toBeCloseTo(20000);
    expect(normToValue(0.5, c)).toBeCloseTo(632.455, 2);
    expect(valueToNorm(normToValue(0.3, c), c)).toBeCloseTo(0.3);

    // Guard against min <= 0 or v <= 0
    const badCfg = { mode: 'log' as const, min: 0, max: 1000 };
    expect(Number.isFinite(normToValue(0.5, badCfg))).toBe(true);
    expect(valueToNorm(0, badCfg)).toBe(0);
    expect(valueToNorm(-50, c)).toBe(0);
  });
  it('bipolar snaps to center detent', () => {
    const c = { mode: 'bipolar' as const, min: -1, max: 1 };
    expect(normToValue(0.51, c)).toBe(0); expect(normToValue(0.8, c)).toBeCloseTo(0.6);
  });
  it('drag clamps and fine mode is slower', () => {
    expect(dragNorm(0.9, 500)).toBe(1); expect(dragNorm(0.1, -500)).toBe(0);
    expect(dragNorm(0.5, 15, true)).toBeLessThan(dragNorm(0.5, 15, false));
  });
});

describe('scene morph', () => {
  const s: [any, any, any, any] = [{ a: 0 }, { a: 10 }, { a: 20 }, { a: 30 }];
  it('hits corners exactly', () => {
    expect(morphScenes(s, 0, 0).a).toBe(0); expect(morphScenes(s, 1, 0).a).toBe(10);
    expect(morphScenes(s, 0, 1).a).toBe(20); expect(morphScenes(s, 1, 1).a).toBe(30);
  });
  it('interpolates center and clamps', () => {
    expect(morphScenes(s, 0.5, 0.5).a).toBeCloseTo(15); expect(morphScenes(s, 2, -1).a).toBe(10);
  });
  it('ignores scenes missing a param', () => {
    expect(morphScenes([{ a: 4 }, {}, {}, {}], 0.5, 0.5).a).toBe(4);
  });
});
