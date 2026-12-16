export type KnobMode = 'linear' | 'log' | 'bipolar';

export interface KnobConfig { mode: KnobMode; min: number; max: number; }

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const EPS = 1e-6;

/** Normalized position (0..1) -> parameter value. */
export function normToValue(n: number, { mode, min, max }: KnobConfig): number {
  n = clamp01(n);
  if (mode === 'log') {
    const safeMin = Math.max(EPS, min);
    const safeMax = Math.max(safeMin + EPS, max);
    return safeMin * Math.pow(safeMax / safeMin, n);
  }
  if (mode === 'bipolar') {
    // Center detent: |n-0.5| < 0.02 snaps to the midpoint value.
    if (Math.abs(n - 0.5) < 0.02) return (min + max) / 2;
    return min + n * (max - min);
  }
  return min + n * (max - min);
}

/** Parameter value -> normalized position (0..1). */
export function valueToNorm(v: number, { mode, min, max }: KnobConfig): number {
  if (max === min) return 0;
  if (mode === 'log') {
    const safeMin = Math.max(EPS, min);
    const safeMax = Math.max(safeMin + EPS, max);
    const safeVal = Math.max(safeMin, Math.min(safeMax, v));
    return clamp01(Math.log(safeVal / safeMin) / Math.log(safeMax / safeMin));
  }
  return clamp01((v - min) / (max - min));
}

/** Drag delta in pixels (up = positive) -> new normalized position. Shift = fine. */
export function dragNorm(startNorm: number, deltaPx: number, fine = false, pxRange = 150): number {
  return clamp01(startNorm + deltaPx / (fine ? pxRange * 8 : pxRange));
}
