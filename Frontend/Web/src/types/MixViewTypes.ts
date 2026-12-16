/**
 * Pure helper types and DSP/UI math for Bitwig Studio Chapter 7: The Mix View
 * Reference: https://www.bitwig.com/userguide/latest/the_mix_view/
 */

export type CrossfaderAssign = 'A' | 'both' | 'B';

export interface MixViewToggles {
  clipLauncher: boolean;
  bigMeters: boolean;
  trackRemotes: boolean;
  devices: boolean;
  sends: boolean;
  trackIO: boolean;
  crossfader: boolean;
  comments: boolean;
  showFxTracks: boolean;
  fillHeaderBackgrounds: boolean;
}

export const DEFAULT_MIX_VIEW_TOGGLES: MixViewToggles = {
  clipLauncher: false,
  bigMeters: true,
  trackRemotes: true,
  devices: true,
  sends: true,
  trackIO: true,
  crossfader: true,
  comments: false,
  showFxTracks: true,
  fillHeaderBackgrounds: true
};

/**
 * Bitwig Crossfader Gain Law:
 * - `crossfaderPos` in [-1 (full A), 0 (center), +1 (full B)].
 * - Assign `'A'`: unaffected in [-1, 0], linearly fades out from 1.0 -> 0.0 over [0, +1].
 * - Assign `'B'`: unaffected in [0, +1], linearly fades out from 1.0 -> 0.0 over [0, -1].
 * - Assign `'both'`: always 1.0 (unaffected).
 */
export function computeCrossfaderGain(assign: CrossfaderAssign, crossfaderPos: number): number {
  const pos = Math.max(-1, Math.min(1, crossfaderPos));
  if (assign === 'both') return 1.0;
  if (assign === 'A') {
    return pos <= 0 ? 1.0 : Math.max(0, Number((1 - pos).toFixed(4)));
  }
  return pos >= 0 ? 1.0 : Math.max(0, Number((1 + pos).toFixed(4)));
}

/**
 * Formats a linear gain value (0..1.25) into a dB readout string matching Bitwig's Channel Strip.
 */
export function linearToDbString(gain: number): string {
  if (gain <= 0.0001) return '-∞ dB';
  const db = 20 * Math.log10(gain);
  return `${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`;
}

/**
 * Bitwig "Disable All Unused Sends": disables any send slot whose level is 0.
 */
export function disableUnusedTrackSends(
  sends: Record<string, number>,
  enabledMap: Record<string, boolean>
): Record<string, boolean> {
  const next: Record<string, boolean> = { ...enabledMap };
  Object.entries(sends).forEach(([key, val]) => {
    if (val <= 0.001) {
      next[key] = false;
    }
  });
  return next;
}

