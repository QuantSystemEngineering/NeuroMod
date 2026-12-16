/**
 * Centralized DAW UI layout & density tokens, modeled after MAGDA's LayoutConfig.hpp.
 * Provides a single source of truth for timeline ruler, track header, and panel dimensions.
 */
export interface DawLayoutConfig {
  markerLaneHeight: number;
  timeRulerHeight: number;
  loopStripHeight: number;
  playheadRowHeight: number;
  minGridPixelSpacing: number;
  defaultTrackHeight: number;
  minTrackHeight: number;
  maxTrackHeight: number;
  defaultTrackHeaderWidth: number;
  minTrackHeaderWidth: number;
  maxTrackHeaderWidth: number;
  densityScale: number;
}

export const DEFAULT_DAW_LAYOUT: DawLayoutConfig = {
  markerLaneHeight: 24,
  timeRulerHeight: 50,
  loopStripHeight: 12,
  playheadRowHeight: 10,
  minGridPixelSpacing: 50,
  defaultTrackHeight: 80,
  minTrackHeight: 40,
  maxTrackHeight: 200,
  defaultTrackHeaderWidth: 200,
  minTrackHeaderWidth: 200,
  maxTrackHeaderWidth: 300,
  densityScale: 1.0,
};

export type FocusRegion = 'none' | 'content' | 'bottom' | 'left' | 'right';

/**
 * Power-of-2 auto-grid subdivision helper modeled after MAGDA's GridConstants
 * (g:/magda-core/magda/daw/ui/state/TimelineState.hpp).
 * Returns the finest beat fraction (2^pow, from 1/64 beat up to 32 bars) whose
 * rendered width is at least `minGridPixelSpacing`.
 */
export function computeAutoGridBeats(
  pixelsPerBeat: number,
  minGridPixelSpacing: number = DEFAULT_DAW_LAYOUT.minGridPixelSpacing
): number {
  const safePpb = Math.max(1, pixelsPerBeat);
  // Test powers of 2 from 2^-6 (1/64 beat) up to 2^7 (128 beats / 32 bars)
  for (let pow = -6; pow <= 7; pow++) {
    const beats = pow >= 0 ? (1 << pow) : 1 / (1 << -pow);
    if (beats * safePpb >= minGridPixelSpacing) {
      return beats;
    }
  }
  return 16;
}
