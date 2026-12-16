// SPDX-FileCopyrightText: Conceptual Machines
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, it, expect } from 'vitest';
import {
  ClipMetrics,
  clipHit,
  clipCursor,
  computeAutoGridBeats,
} from '../core/ArrangementHitTester';

describe('ArrangementHitTester (MAGDA parity)', () => {
  it('collapses clip header below COMPACT_CLIP_HEIGHT', () => {
    expect(ClipMetrics.headerHeightFor(32)).toBe(0);
    expect(ClipMetrics.headerHeightFor(43)).toBe(0);
    expect(ClipMetrics.headerHeightFor(44)).toBe(ClipMetrics.HEADER_HEIGHT);
    expect(ClipMetrics.headerHeightFor(84)).toBe(ClipMetrics.HEADER_HEIGHT);
  });

  it('detects FadeIn, FadeOut, EdgeLeft/Right, StretchLeft/Right, Volume, and Body zones', () => {
    const base = {
      width: 200,
      height: 80,
      isAudio: true,
      isSelected: true,
      fadeInPx: 20,
      fadeOutPx: 20,
      volumeLineY: 48,
      altKey: false,
    };

    expect(clipHit(20, 22, base).zone).toBe('FadeIn');
    expect(clipHit(180, 22, base).zone).toBe('FadeOut');
    expect(clipHit(3, 50, base).zone).toBe('EdgeLeft');
    expect(clipHit(197, 50, base).zone).toBe('EdgeRight');
    expect(clipHit(3, 50, { ...base, altKey: true }).zone).toBe('StretchLeft');
    expect(clipHit(197, 50, { ...base, altKey: true }).zone).toBe('StretchRight');
    expect(clipHit(100, 48, base).zone).toBe('Volume');
    expect(clipHit(100, 70, base).zone).toBe('Body');
  });

  it('maps zones to truthful CSS cursors', () => {
    expect(clipCursor('FadeIn')).toBe('ew-resize');
    expect(clipCursor('StretchRight', true)).toBe('ew-resize');
    expect(clipCursor('Volume')).toBe('ns-resize');
    expect(clipCursor('Body', false)).toBe('grab');
    expect(clipCursor('Body', true)).toBe('copy');
  });

  it('computes power-of-2 auto-grid intervals from pixelsPerBeat', () => {
    expect(computeAutoGridBeats(400, 4, 18)).toBe(0.0625); // 1/16 beat
    expect(computeAutoGridBeats(80, 4, 18)).toBe(0.25);    // 1/4 beat
    expect(computeAutoGridBeats(20, 4, 18)).toBe(1);       // 1 beat
    expect(computeAutoGridBeats(5, 4, 18)).toBe(4);        // 1 bar
  });
});
