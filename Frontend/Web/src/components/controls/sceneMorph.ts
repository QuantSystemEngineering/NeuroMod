export type ParamSnapshot = Record<string, number>;

/**
 * Bilinear morph between 4 scenes: A (0,0) B (1,0) C (0,1) D (1,1).
 * Parameters missing from a scene are skipped for that scene's weight
 * (weights renormalized over the scenes that define the parameter).
 */
export function morphScenes(
  scenes: [ParamSnapshot, ParamSnapshot, ParamSnapshot, ParamSnapshot],
  x: number,
  y: number,
): ParamSnapshot {
  x = Math.min(1, Math.max(0, x)); y = Math.min(1, Math.max(0, y));
  const w = [(1 - x) * (1 - y), x * (1 - y), (1 - x) * y, x * y];
  const keys = new Set(scenes.flatMap((s) => Object.keys(s)));
  const out: ParamSnapshot = {};
  keys.forEach((k) => {
    let sum = 0, wsum = 0;
    scenes.forEach((s, i) => { if (k in s) { sum += s[k] * w[i]; wsum += w[i]; } });
    if (wsum > 0) out[k] = sum / wsum;
  });
  return out;
}
