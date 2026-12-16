import { describe, it, expect } from 'vitest';
import {
  ArrangerClip,
  ArrangerMidiNote,
  splitClipAtTime,
  setClipStartAtTime,
  setClipEndAtTime,
  consolidateClips,
  compileClipsToTimelineNotes,
  resizeClipLeftNonDestructive,
  scaleClipContent,
  scaleTimeSelectionAcrossClips,
  quickSliceClip,
  slideClipContent,
  computeSnappedClipTime,
  fadeInClipToTime,
  fadeOutClipFromTime,
  collectRelevantTimelineEvents,
  navigateRelevantEvents,
  findClipsHappeningAtTime,
  consolidateClipsByTrack,
  doubleClipContent,
  makeClipNotesLegato,
  reverseClipContent,
  scaleSelectedClips,
  quantizeClipNotes,
  transposeClipNotes,
  sliceClipInPlace,
  sliceClipToDrumOrSampler,
  foldClipToTakes,
  selectClipTake,
  detectClipTempo,
  setClipEventTempo,
  normalizeClipVelocity,
  resetClipFades,
  applyAutoFadeToClip,
  applyAutoCrossfadeAcrossClips,
  bounceClipInPlace,
  computeLoopRangeForSelectedClips
} from '../types/ArrangerClipTypes';

describe('Bitwig Studio Precise Editing of Clips Specification', () => {
  const baseNotes: ArrangerMidiNote[] = [
    { id: 'n1', note: 60, velocity: 100, start: 0, duration: 2 },
    { id: 'n2', note: 64, velocity: 90, start: 2, duration: 2 },
    { id: 'n3', note: 67, velocity: 110, start: 4, duration: 4 }
  ];

  const testClip: ArrangerClip = {
    id: 'clip_main',
    name: 'Main Lead',
    trackId: 'track_1',
    channel: 1,
    color: '#00ffff',
    start: 0,
    duration: 8,
    contentOffset: 0,
    loopEnabled: false,
    loopStart: 0,
    loopLength: 8,
    transpose: 0,
    velocityScale: 1.0,
    muted: false,
    notes: baseNotes
  };

  it('1. Splits an ArrangerClip at a specified time position cleanly into two parts', () => {
    const split = splitClipAtTime(testClip, 4);
    expect(split).not.toBeNull();
    if (!split) return;

    const [left, right] = split;

    // Left Clip checks
    expect(left.start).toBe(0);
    expect(left.duration).toBe(4);
    expect(left.notes.length).toBe(2);
    expect(left.notes[0].note).toBe(60);
    expect(left.notes[1].note).toBe(64);

    // Right Clip checks
    expect(right.start).toBe(4);
    expect(right.duration).toBe(4);
    expect(right.contentOffset).toBe(4);
    expect(right.notes.length).toBe(1);
    expect(right.notes[0].note).toBe(67);
    expect(right.notes[0].start).toBe(0); // Relative to right clip start
    expect(right.notes[0].duration).toBe(4);
  });

  it('2. Does not split when position is outside clip bounds', () => {
    expect(splitClipAtTime(testClip, -1)).toBeNull();
    expect(splitClipAtTime(testClip, 0)).toBeNull();
    expect(splitClipAtTime(testClip, 8)).toBeNull();
    expect(splitClipAtTime(testClip, 12)).toBeNull();
  });

  it('3. Sets Object Start (crops left boundary) and recalculates note offsets', () => {
    // Crop clip start to beat 2
    const cropped = setClipStartAtTime(testClip, 2);

    expect(cropped.start).toBe(2);
    expect(cropped.duration).toBe(6);
    expect(cropped.contentOffset).toBe(2);

    // Notes: n1 (0-2) is discarded. n2 (2-4) shifts to 0. n3 (4-8) shifts to 2.
    expect(cropped.notes.length).toBe(2);
    expect(cropped.notes[0].note).toBe(64);
    expect(cropped.notes[0].start).toBe(0);
    expect(cropped.notes[1].note).toBe(67);
    expect(cropped.notes[1].start).toBe(2);
  });

  it('4. Sets Object End (crops right boundary) and truncates exceeding notes', () => {
    // Crop clip end to beat 3
    const cropped = setClipEndAtTime(testClip, 3);

    expect(cropped.start).toBe(0);
    expect(cropped.duration).toBe(3);

    // Notes: n1 (0-2) kept. n2 (2-4) clamped to 1 beat (ends at 3). n3 (4-8) discarded.
    expect(cropped.notes.length).toBe(2);
    expect(cropped.notes[0].duration).toBe(2);
    expect(cropped.notes[1].duration).toBe(1); // 3 - 2 = 1
  });

  it('5. Consolidates multiple clips, unrolling loops and baking transpositions', () => {
    const clipA: ArrangerClip = {
      ...testClip,
      id: 'clip_a',
      start: 0,
      duration: 4,
      transpose: 12, // +1 octave
      notes: [{ id: 'na', note: 48, velocity: 100, start: 0, duration: 2 }]
    };

    const clipB: ArrangerClip = {
      ...testClip,
      id: 'clip_b',
      start: 4,
      duration: 4,
      transpose: 0,
      notes: [{ id: 'nb', note: 60, velocity: 80, start: 0, duration: 2 }]
    };

    const consolidated = consolidateClips([clipA, clipB], 'track_1', 1);
    expect(consolidated).not.toBeNull();
    if (!consolidated) return;

    expect(consolidated.start).toBe(0);
    expect(consolidated.duration).toBe(8);
    expect(consolidated.transpose).toBe(0); // Baked in
    expect(consolidated.notes.length).toBe(2);

    // First note was transposed from 48 -> 60
    expect(consolidated.notes[0].note).toBe(60);
    expect(consolidated.notes[0].start).toBe(0);

    // Second note at timeline beat 4
    expect(consolidated.notes[1].note).toBe(60);
    expect(consolidated.notes[1].start).toBe(4);
  });

  it('6. Performs non-destructive left bracket trim without deleting unseen notes', () => {
    const trimmed = resizeClipLeftNonDestructive(testClip, 4);
    expect(trimmed.start).toBe(4);
    expect(trimmed.duration).toBe(4);
    expect(trimmed.contentOffset).toBe(4);
    expect(trimmed.notes.length).toBe(3);

    // Compiled timeline hides notes before beat 4
    const compiledTrimmed = compileClipsToTimelineNotes([trimmed]);
    expect(compiledTrimmed.map(n => n.note)).toEqual([67]);

    // Extending left edge back to beat 0 restores earlier notes automatically
    const restored = resizeClipLeftNonDestructive(trimmed, 0);
    expect(restored.contentOffset).toBe(0);
    expect(compileClipsToTimelineNotes([restored]).length).toBe(3);
  });

  it('7. Freely scales clip content (left and right anchors) and time ranges', () => {
    const scaledHalf = scaleClipContent({ ...testClip, loopEnabled: true, loopLength: 8 }, 4, 'left');
    expect(scaledHalf.duration).toBe(4);
    expect(scaledHalf.loopLength).toBe(4);
    expect(scaledHalf.notes[1].start).toBe(1);
    expect(scaledHalf.notes[2].duration).toBe(2);

    const scaledRightAnchor = scaleClipContent(testClip, 4, 'right');
    expect(scaledRightAnchor.start).toBe(4);
    expect(scaledRightAnchor.duration).toBe(4);

    const nextClip: ArrangerClip = { ...testClip, id: 'clip_after', start: 8, duration: 4 };
    const rangeScaled = scaleTimeSelectionAcrossClips([testClip, nextClip], 0, 8, 4);
    expect(rangeScaled[0].duration).toBe(4);
    expect(rangeScaled[1].start).toBe(4);
  });

  it('8. Supports Knife Quick Slice and Sliding clip content', () => {
    const slices = quickSliceClip(testClip, 2, 6, 2);
    expect(slices.length).toBe(4);
    expect(slices.map(s => [s.start, s.duration])).toEqual([
      [0, 2],
      [2, 2],
      [4, 2],
      [6, 2]
    ]);

    const slid = slideClipContent(testClip, 1.5);
    expect(slid.start).toBe(0);
    expect(slid.duration).toBe(8);
    expect(slid.notes[0].start).toBe(1.5);

    const loopedSlid = slideClipContent({ ...testClip, loopEnabled: true, loopLength: 4 }, 2.5);
    expect(loopedSlid.notes[1].start).toBe(0.5); // (2 + 2.5) % 4 = 0.5
  });

  it('9. Applies Bitwig 3-rule snapping (Grid, Grid Offset, Events) and Fade/Shuffle curves', () => {
    const other: ArrangerClip = { ...testClip, id: 'other', start: 6, duration: 4 };
    expect(
      computeSnappedClipTime(1.12, { snapGrid: true, snapGridOffset: false, snapEvents: false, gridStep: 0.25 })
    ).toBeCloseTo(1.0, 5);
    expect(
      computeSnappedClipTime(1.12, {
        snapGrid: false,
        snapGridOffset: true,
        snapEvents: false,
        gridStep: 1,
        originalStart: 0.35
      })
    ).toBeCloseTo(1.35, 5);
    expect(
      computeSnappedClipTime(5.92, {
        snapGrid: false,
        snapGridOffset: false,
        snapEvents: true,
        gridStep: 0.5,
        otherClips: [other],
        clipDuration: 2
      })
    ).toBe(6);

    const fadedAndShuffled: ArrangerClip = {
      ...testClip,
      fadeIn: 4,
      fadeOut: 2,
      fadeCurve: 0,
      shuffle: 0.5,
      notes: [
        { id: 'f1', note: 60, velocity: 100, start: 2, duration: 1 }, // midpoint of fadeIn=4 -> 50%
        { id: 'f2', note: 62, velocity: 100, start: 4.25, duration: 0.25 } // odd 16th (grid 17) -> shuffled
      ]
    };
    const compiled = compileClipsToTimelineNotes([fadedAndShuffled]);
    expect(compiled[0].velocity).toBe(50);
    expect(compiled[1].start).toBeGreaterThan(4.25);
  });

  it('10. Supports Bitwig Fade In to Here (Shift+7) and Fade Out from Here (Shift+0) with overlap clamping', () => {
    const fadedIn = fadeInClipToTime(testClip, 3);
    expect(fadedIn.fadeIn).toBe(3);
    expect(fadeInClipToTime(testClip, 0)).toEqual(testClip); // outside/at start no-op

    // Adding a Fade Out starting at beat 4 (length 4) on top of fadeIn=5 clamps fadeIn to 4
    const fadedOut = fadeOutClipFromTime({ ...testClip, fadeIn: 5 }, 4);
    expect(fadedOut.fadeOut).toBe(4);
    expect(fadedOut.fadeIn).toBe(4);
    expect(fadeOutClipFromTime(testClip, 8)).toEqual(testClip); // outside/at end no-op
  });

  it('11. Collects relevant timeline events (notes, clip edges, fades, loops, cues) filtered by track', () => {
    const clipA: ArrangerClip = { ...testClip, id: 'cA', trackId: 'track_1', channel: 1, fadeIn: 1, fadeOut: 1 };
    const clipB: ArrangerClip = {
      ...testClip,
      id: 'cB',
      trackId: 'track_2',
      channel: 2,
      start: 20,
      duration: 4,
      notes: [{ id: 'nb', note: 65, velocity: 90, start: 0, duration: 2 }]
    };

    const track1Events = collectRelevantTimelineEvents({
      clips: [clipA, clipB],
      trackIds: new Set(['track_1']),
      loop: { enabled: true, start: 0, end: 16 },
      cueMarkerBeats: [12]
    });

    expect(track1Events).toContain(0);  // clipA start & loop start & n1 start
    expect(track1Events).toContain(1);  // fadeIn boundary
    expect(track1Events).toContain(2);  // n1 end / n2 start
    expect(track1Events).toContain(4);  // n2 end / n3 start
    expect(track1Events).toContain(7);  // fadeOut start
    expect(track1Events).toContain(8);  // clipA end / n3 end
    expect(track1Events).toContain(12); // cue marker
    expect(track1Events).toContain(16); // arranger loop end
    expect(track1Events).not.toContain(20);
    expect(track1Events).not.toContain(24);
  });

  it('12. Navigates prev, next, first, and last relevant timeline events accurately', () => {
    const events = [0, 2, 4, 7, 8, 12, 16];
    expect(navigateRelevantEvents(events, 4, 'prev')).toBe(2);
    expect(navigateRelevantEvents(events, 4, 'next')).toBe(7);
    expect(navigateRelevantEvents(events, 4, 'first')).toBe(0);
    expect(navigateRelevantEvents(events, 4, 'last')).toBe(16);
    expect(navigateRelevantEvents(events, 0, 'prev')).toBe(0);
    expect(navigateRelevantEvents(events, 16, 'next')).toBe(16);
  });

  it('13. Resolves clips happening at a single-point or range Time Selection across selected tracks', () => {
    const clip1: ArrangerClip = { ...testClip, id: 'c1', trackId: 'track_1', channel: 1, start: 0, duration: 4 };
    const clip2: ArrangerClip = { ...testClip, id: 'c2', trackId: 'track_2', channel: 2, start: 6, duration: 4 };

    expect(findClipsHappeningAtTime([clip1, clip2], { start: 2, end: 2 }).map(c => c.id)).toEqual(['c1']);
    expect(
      findClipsHappeningAtTime([clip1, clip2], { start: 3, end: 7 }, new Set(['track_2'])).map(c => c.id)
    ).toEqual(['c2']);
    expect(
      findClipsHappeningAtTime([clip1, clip2], { start: 12, end: 14 }).map(c => c.id)
    ).toEqual([]);
  });

  it('14. Supports Consolidate by track, Double Content, Make Legato, and Reverse', () => {
    const c1: ArrangerClip = { ...testClip, id: 'c1', trackId: 't1', channel: 1, start: 0, duration: 4, notes: [{ id: 'a', note: 60, velocity: 100, start: 0, duration: 1 }] };
    const c2: ArrangerClip = { ...testClip, id: 'c2', trackId: 't1', channel: 1, start: 4, duration: 4, notes: [{ id: 'b', note: 62, velocity: 100, start: 0, duration: 1 }] };
    const c3: ArrangerClip = { ...testClip, id: 'c3', trackId: 't2', channel: 2, start: 0, duration: 4, notes: [{ id: 'c', note: 48, velocity: 100, start: 0, duration: 1 }] };

    const { consolidatedClips } = consolidateClipsByTrack([c1, c2, c3], new Set(['c1', 'c2', 'c3']));
    expect(consolidatedClips.length).toBe(2);
    expect(consolidatedClips.find(c => c.trackId === 't1')?.duration).toBe(8);

    const doubled = doubleClipContent(c1);
    expect(doubled.duration).toBe(8);
    expect(doubled.notes.length).toBe(2);
    expect(doubled.notes[1].start).toBe(4);

    const legato = makeClipNotesLegato({
      ...testClip,
      duration: 8,
      notes: [
        { id: 'l1', note: 60, velocity: 100, start: 0, duration: 0.5 },
        { id: 'l2', note: 62, velocity: 100, start: 2, duration: 5 },
        { id: 'l3', note: 64, velocity: 100, start: 4, duration: 2 }
      ]
    });
    expect(legato.notes[0].duration).toBe(2);
    expect(legato.notes[1].duration).toBe(2);
    expect(legato.notes[2].duration).toBe(2);

    const reversed = reverseClipContent(testClip);
    expect(reversed.notes.find(n => n.id === 'n3')?.start).toBe(0);
    expect(reversed.notes.find(n => n.id === 'n1')?.start).toBe(6);
  });

  it('15. Scales selected clips cleanly preserving positions (Scale Each) or scaling offsets', () => {
    const c1: ArrangerClip = { ...testClip, id: 'c1', start: 0, duration: 4 };
    const c2: ArrangerClip = { ...testClip, id: 'c2', start: 8, duration: 4 };

    const keepPos50 = scaleSelectedClips([c1, c2], new Set(['c1', 'c2']), 0.5, true);
    expect(keepPos50.map(c => [c.start, c.duration])).toEqual([[0, 2], [8, 2]]);

    const rel50 = scaleSelectedClips([c1, c2], new Set(['c1', 'c2']), 0.5, false);
    expect(rel50.map(c => [c.start, c.duration])).toEqual([[0, 2], [4, 2]]);

    const rel200 = scaleSelectedClips([c1, c2], new Set(['c1', 'c2']), 2.0, false);
    expect(rel200.map(c => [c.start, c.duration])).toEqual([[0, 8], [16, 8]]);
  });

  it('16. Quantizes note starts/ends and transposes clip pitches directly', () => {
    const qClip: ArrangerClip = {
      ...testClip,
      notes: [
        { id: 'q1', note: 60, velocity: 100, start: 0.12, duration: 0.9 },
        { id: 'q2', note: 64, velocity: 100, start: 0.2, duration: 0.5 }
      ]
    };

    const fullQ = quantizeClipNotes(qClip, { gridStep: 0.25, amount: 1, quantizeStart: true, quantizeEnd: true });
    expect(fullQ.notes[0].start).toBe(0);
    expect(fullQ.notes[0].duration).toBe(1);

    const halfQ = quantizeClipNotes(qClip, { gridStep: 0.25, amount: 0.5, quantizeStart: true, quantizeEnd: false });
    expect(halfQ.notes[1].start).toBeCloseTo(0.225, 4);

    const transposedUp = transposeClipNotes(testClip, 12);
    expect(transposedUp.notes[0].note).toBe(72);
    expect(transposeClipNotes(transposedUp, -1).notes[0].note).toBe(71);
  });

  it('17. Slices In Place, Slices to Drum Machine / Multisample, and Folds to Takes', () => {
    const gridSlices = sliceClipInPlace(testClip, 'beat-grid', 2);
    expect(gridSlices.length).toBe(4);

    const onsetSlices = sliceClipInPlace(testClip, 'onsets', 1);
    expect(onsetSlices.map(s => [s.start, s.duration])).toEqual([[0, 2], [2, 2], [4, 4]]);

    const drumTrig = sliceClipToDrumOrSampler(testClip, 'drum-machine', 2);
    expect(drumTrig.notes.map(n => n.note)).toEqual([36, 37, 38]);

    const samplerTrig = sliceClipToDrumOrSampler(testClip, 'multisample', 2);
    expect(samplerTrig.notes.map(n => n.note)).toEqual([60, 61, 62]);

    const folded = foldClipToTakes(testClip, 2);
    expect(folded.duration).toBe(4);
    expect(folded.takes?.length).toBe(2);
    expect(folded.notes.map(n => n.note)).toEqual([60, 64]);

    const take2 = selectClipTake(folded, 1);
    expect(take2.activeTakeIndex).toBe(1);
    expect(take2.notes.map(n => n.note)).toEqual([67]);
  });

  it('18. Detects clip BPM and applies Event Tempo scaling with position or length preservation', () => {
    const named = { ...testClip, name: 'Amen_174_BPM_Chop' };
    expect(detectClipTempo(named, 170)).toBe(174);

    const stretchedPos = setClipEventTempo(testClip, 87, 174, false);
    expect(stretchedPos.duration).toBe(16);
    expect(stretchedPos.eventTempo).toBe(87);

    const stretchedLen = setClipEventTempo(testClip, 87, 174, true);
    expect(stretchedLen.duration).toBe(8);
  });

  it('19. Normalizes peak velocity and applies Auto-Fade, Reset Fades, and Auto-Crossfade', () => {
    const quietClip: ArrangerClip = {
      ...testClip,
      velocityScale: 0.5,
      notes: [
        { id: 'v1', note: 60, velocity: 50, start: 0, duration: 1 },
        { id: 'v2', note: 64, velocity: 64, start: 1, duration: 1 }
      ]
    };
    const norm = normalizeClipVelocity(quietClip);
    expect(norm.velocityScale).toBe(1.0);
    expect(Math.max(...norm.notes.map(n => n.velocity))).toBe(127);

    const autoFaded = applyAutoFadeToClip(testClip);
    expect(autoFaded.fadeIn).toBeGreaterThan(0);
    expect(autoFaded.fadeOut).toBeGreaterThan(0);

    const reset = resetClipFades(autoFaded);
    expect(reset.fadeIn).toBe(0);
    expect(reset.fadeOut).toBe(0);

    const left: ArrangerClip = { ...testClip, id: 'l', start: 0, duration: 4 };
    const right: ArrangerClip = { ...testClip, id: 'r', start: 4, duration: 4 };
    const xFaded = applyAutoCrossfadeAcrossClips([left, right], new Set(['l', 'r']), 1);
    expect(xFaded[0].fadeOut).toBe(1);
    expect(xFaded[1].fadeIn).toBe(1);
  });

  it('20. Bounces clip in place (baking loops/transpose) and computes Loop Selected Region', () => {
    const loopedClip: ArrangerClip = {
      ...testClip,
      start: 4,
      duration: 8,
      loopEnabled: true,
      loopLength: 4,
      transpose: 12,
      notes: [{ id: 'b1', note: 60, velocity: 100, start: 0, duration: 1 }]
    };

    const bounced = bounceClipInPlace(loopedClip, 'post-fx');
    expect(bounced.loopEnabled).toBe(false);
    expect(bounced.transpose).toBe(0);
    expect(bounced.notes.length).toBe(2);
    expect(bounced.notes[0].note).toBe(72);
    expect(bounced.notes[1].start).toBe(4);

    const cA: ArrangerClip = { ...testClip, id: 'ca', start: 2, duration: 4 };
    const cB: ArrangerClip = { ...testClip, id: 'cb', start: 10, duration: 4 };
    expect(computeLoopRangeForSelectedClips([cA, cB], new Set(['ca', 'cb']))).toEqual({ start: 2, end: 14 });
  });
});

