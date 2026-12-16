// SPDX-FileCopyrightText: Conceptual Machines
// SPDX-License-Identifier: GPL-3.0-or-later
// Adapted from MAGDA (magda/daw/ui/interaction/ArrangementHitTester.hpp) for NeuroMod WebUI.

export const ClipMetrics = {
  RESIZE_HANDLE_WIDTH: 8,
  HEADER_HEIGHT: 18,
  /** Clips shorter than this drop the header bar and overlay the name on the body. */
  COMPACT_CLIP_HEIGHT: 44,
  /** Track height below which headers collapse to compact mode. */
  COMPACT_TRACK_HEIGHT: 48,
  FADE_HANDLE_HIT_WIDTH: 14,
  FADE_HANDLE_HIT_HEIGHT: 14,
  VOLUME_HANDLE_HIT_BAND: 6,
  /** Empty drop space below the last track so dropping audio creates a new track (#3217). */
  DROP_SPACE_BELOW_TRACKS: 80,
  headerHeightFor(clipHeight: number): number {
    return clipHeight < this.COMPACT_CLIP_HEIGHT ? 0 : this.HEADER_HEIGHT;
  },
} as const;

export type ClipZone =
  | 'FadeIn'
  | 'FadeOut'
  | 'Volume'
  | 'EdgeLeft'
  | 'EdgeRight'
  | 'StretchLeft'
  | 'StretchRight'
  | 'Body';

export interface ClipHitSnapshot {
  width: number;
  height: number;
  isAudio: boolean;
  isSelected: boolean;
  fadeInPx: number;
  fadeOutPx: number;
  /** Y coordinate of the clip gain/volume line in clip-local pixels (optional). */
  volumeLineY?: number;
  altKey?: boolean;
}

export interface ClipHitResult {
  zone: ClipZone;
  onLeftEdge: boolean;
  onRightEdge: boolean;
  onFadeIn: boolean;
  onFadeOut: boolean;
  onVolume: boolean;
}

/**
 * Pure, headless-testable hit test for a clip surface (MAGDA ArrangementHitTester pattern).
 * Guarantees that the hover cursor always truthfully predicts what mousedown will do.
 */
export function clipHit(x: number, y: number, s: ClipHitSnapshot): ClipHitResult {
  const headerH = ClipMetrics.headerHeightFor(s.height);
  const edgeW = Math.min(ClipMetrics.RESIZE_HANDLE_WIDTH, Math.max(4, s.width * 0.2));

  const onLeftEdge = x >= 0 && x <= edgeW;
  const onRightEdge = x >= s.width - edgeW && x <= s.width;

  const fadeTop = headerH;
  const fadeBottom = headerH + ClipMetrics.FADE_HANDLE_HIT_HEIGHT;
  const inFadeBandY = y >= fadeTop && y <= fadeBottom;

  const fadeInX = Math.max(0, Math.min(s.width * 0.5, s.fadeInPx));
  const fadeOutX = Math.max(s.width * 0.5, s.width - Math.max(0, Math.min(s.width * 0.5, s.fadeOutPx)));

  const onFadeIn =
    s.isAudio &&
    inFadeBandY &&
    Math.abs(x - fadeInX) <= ClipMetrics.FADE_HANDLE_HIT_WIDTH * 0.5;

  const onFadeOut =
    s.isAudio &&
    inFadeBandY &&
    Math.abs(x - fadeOutX) <= ClipMetrics.FADE_HANDLE_HIT_WIDTH * 0.5;

  const onVolume =
    s.isAudio &&
    s.isSelected &&
    s.volumeLineY !== undefined &&
    !onLeftEdge &&
    !onRightEdge &&
    !onFadeIn &&
    !onFadeOut &&
    y > headerH &&
    Math.abs(y - s.volumeLineY) <= ClipMetrics.VOLUME_HANDLE_HIT_BAND;

  let zone: ClipZone = 'Body';
  if (onFadeIn) {
    zone = 'FadeIn';
  } else if (onFadeOut) {
    zone = 'FadeOut';
  } else if (onLeftEdge) {
    zone = s.isAudio && s.altKey ? 'StretchLeft' : 'EdgeLeft';
  } else if (onRightEdge) {
    zone = s.isAudio && s.altKey ? 'StretchRight' : 'EdgeRight';
  } else if (onVolume) {
    zone = 'Volume';
  }

  return { zone, onLeftEdge, onRightEdge, onFadeIn, onFadeOut, onVolume };
}

/** CSS cursor string corresponding to a ClipZone + modifiers. */
export function clipCursor(zone: ClipZone, altKey = false): string {
  switch (zone) {
    case 'FadeIn':
    case 'FadeOut':
      return 'ew-resize';
    case 'EdgeLeft':
    case 'EdgeRight':
    case 'StretchLeft':
    case 'StretchRight':
      return 'ew-resize';
    case 'Volume':
      return 'ns-resize';
    case 'Body':
    default:
      return altKey ? 'copy' : 'grab';
  }
}

/**
 * Power-of-2 auto-grid interval in beats (MAGDA GridConstants::computeGridInterval).
 */
export function computeAutoGridBeats(
  pixelsPerBeat: number,
  beatsPerBar = 4,
  minPixelSpacing = 18
): number {
  if (pixelsPerBeat <= 0) return 1;
  // Beat subdivisions: 2^-4 (1/16 beat = 1/64 note) .. 2^1 (2 beats)
  for (let p = -4; p <= 1; p++) {
    const frac = p >= 0 ? 1 << p : 1 / (1 << -p);
    if (frac * pixelsPerBeat >= minPixelSpacing) {
      return frac;
    }
  }
  // Bar multiples: 1, 2, 4, 8, 16, 32 bars
  for (let p = 0; p <= 5; p++) {
    const mult = 1 << p;
    if (beatsPerBar * mult * pixelsPerBeat >= minPixelSpacing) {
      return beatsPerBar * mult;
    }
  }
  return beatsPerBar * 32;
}
