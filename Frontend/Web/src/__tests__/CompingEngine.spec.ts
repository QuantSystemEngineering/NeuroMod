import { describe, it, expect } from 'vitest';
import { applySwipeCompRange, buildFlattenedCompClips, type CompTakeClipLike } from '../core/CompingEngine';

describe('PRO-DAW-007: CompingEngine (Swipe-Range Comping)', () => {
  it('splits an existing segment cleanly when swiping a middle range from another take', () => {
    let segs = applySwipeCompRange([], 'take1', 0, 16);
    expect(segs).toHaveLength(1);

    segs = applySwipeCompRange(segs, 'take2', 4, 8);
    expect(segs).toHaveLength(3);
    expect(segs[0]).toMatchObject({ takeId: 'take1', startBeat: 0, endBeat: 4 });
    expect(segs[1]).toMatchObject({ takeId: 'take2', startBeat: 4, endBeat: 8 });
    expect(segs[2]).toMatchObject({ takeId: 'take1', startBeat: 8, endBeat: 16 });
  });

  it('merges contiguous swipes from the same take', () => {
    let segs = applySwipeCompRange([], 'take1', 0, 4);
    segs = applySwipeCompRange(segs, 'take1', 4, 8);
    expect(segs).toHaveLength(1);
    expect(segs[0]).toMatchObject({ takeId: 'take1', startBeat: 0, endBeat: 8 });
  });

  it('builds flattened comp clips with accurate source offsets and auto-crossfades at boundaries', () => {
    const takes: CompTakeClipLike[] = [
      { id: 'take1', name: 'Vox [Take 1]', trackIndex: 0, startBeat: 0, sourceOffsetBeats: 0, durationBeats: 16 },
      { id: 'take2', name: 'Vox [Take 2]', trackIndex: 0, startBeat: 0, sourceOffsetBeats: 0, durationBeats: 16 },
    ];
    let segs = applySwipeCompRange([], 'take1', 0, 16);
    segs = applySwipeCompRange(segs, 'take2', 4, 8);

    const flat = buildFlattenedCompClips(takes, segs, 0.05);
    expect(flat).toHaveLength(3);
    expect(flat[0]).toMatchObject({ sourceTakeId: 'take1', startBeat: 0, sourceOffsetBeats: 0, durationBeats: 4, fadeOutBeats: 0.05 });
    expect(flat[1]).toMatchObject({ sourceTakeId: 'take2', startBeat: 4, sourceOffsetBeats: 4, durationBeats: 4, fadeInBeats: 0.05, fadeOutBeats: 0.05 });
    expect(flat[2]).toMatchObject({ sourceTakeId: 'take1', startBeat: 8, sourceOffsetBeats: 8, durationBeats: 8, fadeInBeats: 0.05 });
  });
});
