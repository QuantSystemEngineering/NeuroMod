/**
 * CompingEngine.ts (PRO-DAW-007: Swipe-Range Audio Comping Engine)
 * Pure, deterministic range-splitting & auto-crossfade comp builder for Take Lanes.
 */

export interface CompSegment {
  id: string;
  takeId: string;
  startBeat: number;
  endBeat: number;
}

export interface CompTakeClipLike {
  id: string;
  name: string;
  trackIndex: number;
  startBeat: number;
  sourceOffsetBeats: number;
  durationBeats: number;
}

export interface FlattenedCompClip {
  sourceTakeId: string;
  name: string;
  trackIndex: number;
  startBeat: number;
  sourceOffsetBeats: number;
  durationBeats: number;
  fadeInBeats: number;
  fadeOutBeats: number;
}

/**
 * Applies a newly swiped [rawStart, rawEnd] region for `takeId` onto existing comp segments.
 * - Splits or trims any overlapping segments from other takes.
 * - Merges contiguous/overlapping segments belonging to the same `takeId`.
 * - Returns sorted, non-overlapping CompSegment[].
 */
export function applySwipeCompRange(
  existing: CompSegment[],
  takeId: string,
  rawStart: number,
  rawEnd: number
): CompSegment[] {
  const startBeat = Math.max(0, Math.min(rawStart, rawEnd));
  const endBeat = Math.max(0, Math.max(rawStart, rawEnd));
  if (endBeat - startBeat < 0.05) return [...existing];

  const carved: CompSegment[] = [];
  for (const seg of existing) {
    if (seg.endBeat <= startBeat || seg.startBeat >= endBeat) {
      carved.push(seg);
    } else {
      // Left remnant
      if (seg.startBeat < startBeat) {
        carved.push({
          ...seg,
          id: `${seg.id}_L_${Math.round(startBeat * 100)}`,
          endBeat: startBeat,
        });
      }
      // Right remnant
      if (seg.endBeat > endBeat) {
        carved.push({
          ...seg,
          id: `${seg.id}_R_${Math.round(endBeat * 100)}`,
          startBeat: endBeat,
        });
      }
    }
  }

  carved.push({
    id: `comp_${takeId}_${Math.round(startBeat * 100)}_${Math.round(endBeat * 100)}`,
    takeId,
    startBeat,
    endBeat,
  });

  carved.sort((a, b) => a.startBeat - b.startBeat);

  // Coalesce adjacent segments from the same take
  const merged: CompSegment[] = [];
  for (const seg of carved) {
    const prev = merged[merged.length - 1];
    if (prev && prev.takeId === seg.takeId && Math.abs(prev.endBeat - seg.startBeat) < 1e-4) {
      prev.endBeat = Math.max(prev.endBeat, seg.endBeat);
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

/**
 * Converts a track's Take Clips + CompSegment[] into flattened playback clip regions
 * with automatic crossfade handles (default 0.05 beats ≈ 17ms at 174 BPM) at edit boundaries.
 */
export function buildFlattenedCompClips(
  takes: CompTakeClipLike[],
  segments: CompSegment[],
  crossfadeBeats: number = 0.05
): FlattenedCompClip[] {
  const takeById = new Map(takes.map((t) => [t.id, t]));
  const sorted = [...segments].sort((a, b) => a.startBeat - b.startBeat);
  const out: FlattenedCompClip[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const seg = sorted[i];
    const take = takeById.get(seg.takeId);
    if (!take) continue;

    const takeEnd = take.startBeat + take.durationBeats;
    const clippedStart = Math.max(seg.startBeat, take.startBeat);
    const clippedEnd = Math.min(seg.endBeat, takeEnd);
    const dur = clippedEnd - clippedStart;
    if (dur < 0.05) continue;

    const hasPrevBoundary = i > 0 && Math.abs(sorted[i - 1].endBeat - seg.startBeat) < 0.05;
    const hasNextBoundary = i < sorted.length - 1 && Math.abs(sorted[i + 1].startBeat - seg.endBeat) < 0.05;
    const safeFade = Math.min(crossfadeBeats, dur * 0.25);

    out.push({
      sourceTakeId: take.id,
      name: `${take.name} [Comp ${i + 1}]`,
      trackIndex: take.trackIndex,
      startBeat: clippedStart,
      sourceOffsetBeats: take.sourceOffsetBeats + (clippedStart - take.startBeat),
      durationBeats: dur,
      fadeInBeats: hasPrevBoundary ? safeFade : 0.01,
      fadeOutBeats: hasNextBoundary ? safeFade : 0.01,
    });
  }

  return out;
}
