/**
 * Bitwig Studio-Style Arranger Clip Data Structures
 * Reference: https://www.bitwig.com/userguide/latest/arranger_clips_and_the_browser_panel/
 */

export interface ArrangerMidiNote {
  note: number;
  velocity: number;
  start: number;       // Start offset relative to the clip (beats)
  duration: number;    // Length of note (beats)
  id: string;
  selected?: boolean;
  muted?: boolean;
}

export interface ArrangerClip {
  id: string;
  name: string;
  trackId: string;
  channel: number;
  color: string;

  // Timeline boundaries (in quarter-note beats)
  start: number;         // Start position on the track timeline (e.g. Bar 1.1 = 0)
  duration: number;      // Visible duration on the timeline (e.g. 16 beats = 4 bars)
  contentOffset: number; // Internal offset into note content (beats)

  // Looping properties (Bitwig Clip Loop Brace)
  loopEnabled: boolean;
  loopStart: number;     // Start of loop window inside the clip (beats)
  loopLength: number;    // Length of loop cycle (e.g. 16 beats = 4 bars)

  // Clip Inspector Expressions
  transpose: number;     // Semitones shift (-24 to +24)
  velocityScale: number; // Velocity multiplier (0.1 to 2.0)
  muted: boolean;

  // Contained Note Events
  notes: ArrangerMidiNote[];

  // Bitwig Chapter 5 Arranger Clip Extensions
  timeSignature?: string;   // e.g. '4/4', '3/4', '6/8', '5/4', '7/8'
  fadeIn?: number;          // Fade-in length in beats (0 to duration)
  fadeOut?: number;         // Fade-out length in beats (0 to duration)
  fadeCurve?: number;       // Fade curvature (-1.0 to +1.0, default 0)
  shuffle?: number;         // Shuffle amount (0.0 to 1.0)
  seed?: number;            // Deterministic random seed for variation
  takes?: Array<{ id: string; name: string; notes: ArrangerMidiNote[] }>;
  activeTakeIndex?: number;
  eventTempo?: number;

  // Clip-Relative Automation Layers (Absolute / Additive / Multiplicative + Polymetric Loops)
  automationLayers?: Array<{
    id: string;
    parameter: string;
    label?: string;
    operator: 'absolute' | 'additive' | 'multiplicative';
    points: { id?: string; time: number; value: number; curve?: number }[];
    freeRunning?: boolean;
    startOffset?: number;
    customLoop?: boolean;
    loopStart?: number;
    loopLength?: number;
    enabled?: boolean;
  }>;

  // NeuroMod Harmony Dynamic Figure Linking & Harmony Follower
  figureId?: string; // If set, clip is a dynamic prototype linked to a NeuroModFigure
  followHarmony?: boolean; // When true, notes dynamically re-harmonize with Master Harmonic Containers
  harmonyMode?: 'bass-root' | 'chord-tones' | 'scale-mode' | 'prototype';
  grooveDNA?: 'Amen' | 'Think' | 'TightenUp' | 'FunkyDrummer' | 'Straight';
  grooveAmount?: number; // 0.0 to 1.0
  interpretationRules?: {
    voiceLeading?: 'smooth' | 'fixed-register' | 'parallel';
    bassRootLock?: boolean;
    registerMin?: number;
    registerMax?: number;
  };
}

function applyFadeCurve(t: number, curve: number): number {
  const clampedT = Math.max(0, Math.min(1, t));
  const c = Math.max(-1, Math.min(1, curve));
  const exponent = c >= 0 ? 1 + c * 2 : 1 / (1 - c * 2);
  return Math.pow(clampedT, exponent);
}

function computeCompiledNoteTransform(
  noteVelocity: number,
  velocityScale: number,
  relPosInClip: number,
  absoluteStart: number,
  clip: ArrangerClip
): { start: number; velocity: number } {
  const clipEnd = clip.start + clip.duration;
  let shiftedStart = absoluteStart;

  if (clip.shuffle && clip.shuffle > 0) {
    const grid16th = Math.round(relPosInClip * 4);
    if (grid16th % 2 === 1 && Math.abs(relPosInClip * 4 - grid16th) < 0.15) {
      shiftedStart = Math.min(clipEnd - 0.05, absoluteStart + clip.shuffle * 0.12);
    }
  }

  let fadeGain = 1.0;
  const curve = clip.fadeCurve ?? 0;
  if (clip.fadeIn && clip.fadeIn > 0 && relPosInClip < clip.fadeIn) {
    fadeGain *= Math.max(0.02, applyFadeCurve(relPosInClip / clip.fadeIn, curve));
  }
  if (clip.fadeOut && clip.fadeOut > 0 && relPosInClip > clip.duration - clip.fadeOut) {
    fadeGain *= Math.max(0.02, applyFadeCurve((clip.duration - relPosInClip) / clip.fadeOut, curve));
  }

  const effectiveVel =
    noteVelocity > 1
      ? Math.max(1, Math.min(127, Math.round(noteVelocity * velocityScale * fadeGain)))
      : Math.max(0.01, Math.min(1.0, noteVelocity * velocityScale * fadeGain));

  return { start: shiftedStart, velocity: effectiveVel };
}

/**
 * Utility: Compiles and unrolls looping ArrangerClips into flat timeline notes
 * for audio engine playback and C++ timeline synchronization.
 */
export function compileClipsToTimelineNotes(clips: ArrangerClip[]): Array<{
  note: number;
  velocity: number;
  start: number;
  duration: number;
  channel: number;
  clipId: string;
}> {
  const result: Array<{
    note: number;
    velocity: number;
    start: number;
    duration: number;
    channel: number;
    clipId: string;
  }> = [];

  clips.forEach(clip => {
    if (clip.muted) return;

    const clipEnd = clip.start + clip.duration;
    const loopLen = clip.loopLength > 0 ? clip.loopLength : clip.duration;

    if (!clip.loopEnabled || loopLen <= 0) {
      // Single non-looped clip playback (preserves unseen out-of-bounds notes non-destructively)
      clip.notes.forEach(note => {
        if (note.muted) return;
        const noteAbsoluteStart = clip.start + (note.start - clip.contentOffset);
        if (noteAbsoluteStart >= clip.start && noteAbsoluteStart < clipEnd) {
          const relPosInClip = noteAbsoluteStart - clip.start;
          const clampedDuration = Math.min(note.duration, clipEnd - noteAbsoluteStart);
          const effectivePitch = Math.max(0, Math.min(127, note.note + clip.transpose));
          const { start: finalStart, velocity: finalVel } = computeCompiledNoteTransform(
            note.velocity,
            clip.velocityScale,
            relPosInClip,
            noteAbsoluteStart,
            clip
          );
          result.push({
            note: effectivePitch,
            velocity: finalVel,
            start: finalStart,
            duration: clampedDuration,
            channel: clip.channel,
            clipId: clip.id
          });
        }
      });
    } else {
      // Bitwig unrolled looping playback
      const numLoops = Math.ceil(clip.duration / loopLen);
      for (let iteration = 0; iteration < numLoops; iteration++) {
        const loopIterationStart = clip.start + iteration * loopLen;

        clip.notes.forEach(note => {
          if (note.muted) return;
          // Filter notes that sit within the loop boundaries
          if (note.start >= clip.loopStart && note.start < clip.loopStart + loopLen) {
            const noteOffsetInLoop = note.start - clip.loopStart;
            const absoluteStart = loopIterationStart + noteOffsetInLoop;

            if (absoluteStart >= clip.start && absoluteStart < clipEnd) {
              const relPosInClip = absoluteStart - clip.start;
              const clampedDuration = Math.min(note.duration, clipEnd - absoluteStart);
              const effectivePitch = Math.max(0, Math.min(127, note.note + clip.transpose));
              const { start: finalStart, velocity: finalVel } = computeCompiledNoteTransform(
                note.velocity,
                clip.velocityScale,
                relPosInClip,
                absoluteStart,
                clip
              );
              result.push({
                note: effectivePitch,
                velocity: finalVel,
                start: finalStart,
                duration: clampedDuration,
                channel: clip.channel,
                clipId: clip.id
              });
            }
          }
        });
      }
    }
  });

  return result;
}

/**
 * Split an ArrangerClip at a specified timeline beat position into two contiguous clips.
 * Returns null if the split position does not strictly intersect the clip.
 */
export function splitClipAtTime(clip: ArrangerClip, splitBeat: number): [ArrangerClip, ArrangerClip] | null {
  if (splitBeat <= clip.start || splitBeat >= clip.start + clip.duration) {
    return null;
  }

  const leftDuration = splitBeat - clip.start;
  const rightDuration = (clip.start + clip.duration) - splitBeat;

  // Clone notes into left and right boundaries
  const leftNotes: ArrangerMidiNote[] = [];
  const rightNotes: ArrangerMidiNote[] = [];

  clip.notes.forEach(note => {
    // Note position relative to clip start
    const noteStart = note.start;
    const noteEnd = note.start + note.duration;

    if (noteStart < leftDuration) {
      leftNotes.push({
        ...note,
        duration: Math.min(note.duration, leftDuration - noteStart)
      });
    }

    if (noteEnd > leftDuration) {
      const rightRelativeStart = Math.max(0, noteStart - leftDuration);
      const rightRelativeDur = noteEnd - Math.max(leftDuration, noteStart);
      rightNotes.push({
        ...note,
        id: `split_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        start: rightRelativeStart,
        duration: rightRelativeDur
      });
    }
  });

  const leftClip: ArrangerClip = {
    ...clip,
    id: `${clip.id}_L_${Date.now()}`,
    name: `${clip.name} (Part 1)`,
    duration: leftDuration,
    notes: leftNotes
  };

  const rightClip: ArrangerClip = {
    ...clip,
    id: `${clip.id}_R_${Date.now()}`,
    name: `${clip.name} (Part 2)`,
    start: splitBeat,
    duration: rightDuration,
    contentOffset: clip.contentOffset + leftDuration,
    notes: rightNotes
  };

  return [leftClip, rightClip];
}

/**
 * Crop clip start to a new timeline beat position, adjusting internal contentOffset and discarding prior events.
 */
export function setClipStartAtTime(clip: ArrangerClip, newStartBeat: number): ArrangerClip {
  if (newStartBeat <= clip.start) return clip;
  const clipEnd = clip.start + clip.duration;
  if (newStartBeat >= clipEnd) return clip;

  const deltaBeats = newStartBeat - clip.start;
  const newDuration = clipEnd - newStartBeat;

  const trimmedNotes = clip.notes
    .filter(n => n.start + n.duration > deltaBeats)
    .map(n => ({
      ...n,
      start: Math.max(0, n.start - deltaBeats),
      duration: Math.min(n.duration, (n.start + n.duration) - deltaBeats)
    }));

  return {
    ...clip,
    start: newStartBeat,
    duration: newDuration,
    contentOffset: clip.contentOffset + deltaBeats,
    notes: trimmedNotes
  };
}

/**
 * Crop clip end to a new timeline beat position, discarding events beyond that boundary.
 */
export function setClipEndAtTime(clip: ArrangerClip, newEndBeat: number): ArrangerClip {
  if (newEndBeat >= clip.start + clip.duration) return clip;
  if (newEndBeat <= clip.start) return clip;

  const newDuration = newEndBeat - clip.start;
  const trimmedNotes = clip.notes
    .filter(n => n.start < newDuration)
    .map(n => ({
      ...n,
      duration: Math.min(n.duration, newDuration - n.start)
    }));

  return {
    ...clip,
    duration: newDuration,
    notes: trimmedNotes
  };
}

/**
 * Consolidate multiple clips on a track into a single contiguous ArrangerClip.
 * Bakes loop iterations, transpositions, and velocity scalings into permanent note events.
 */
export function consolidateClips(clips: ArrangerClip[], trackId: string, channel: number): ArrangerClip | null {
  if (clips.length === 0) return null;

  const minStart = Math.min(...clips.map(c => c.start));
  const maxEnd = Math.max(...clips.map(c => c.start + c.duration));
  const totalDuration = maxEnd - minStart;

  // Flatten and unroll all selected clips
  const compiledNotes = compileClipsToTimelineNotes(clips);

  // Map compiled absolute notes relative to minStart
  const consolidatedNotes: ArrangerMidiNote[] = compiledNotes.map((cn, idx) => ({
    id: `cons_${Date.now()}_${idx}`,
    note: cn.note,
    velocity: cn.velocity,
    start: cn.start - minStart,
    duration: cn.duration
  }));

  return {
    id: `clip_consolidated_${Date.now()}`,
    name: `${clips[0].name} (Consolidated)`,
    trackId,
    channel,
    color: clips[0].color,
    start: minStart,
    duration: totalDuration,
    contentOffset: 0,
    loopEnabled: false,
    loopStart: 0,
    loopLength: totalDuration,
    transpose: 0,
    velocityScale: 1.0,
    muted: false,
    notes: consolidatedNotes
  };
}

export interface ClipTrackLike {
  id: string;
  name: string;
  channel: number;
  color: string;
  notes: Array<{
    id: string;
    note: number;
    velocity: number;
    start: number;
    duration: number;
  }>;
}

const matchesClipTrack = (clip: ArrangerClip, track: ClipTrackLike): boolean =>
  clip.trackId === track.id || clip.channel === track.channel;

/**
 * Builds default single-container ArrangerClips for all tracks that currently contain notes.
 */
export function buildClipsFromTracks(tracks: ClipTrackLike[]): ArrangerClip[] {
  const clips: ArrangerClip[] = [];
  tracks.forEach((track, idx) => {
    const rawNotes = track.notes || [];
    if (rawNotes.length === 0) return;
    const clipNotes: ArrangerMidiNote[] = rawNotes.map(n => ({
      id: n.id,
      note: n.note,
      velocity: n.velocity,
      start: n.start,
      duration: n.duration
    }));
    const maxEnd = clipNotes.reduce((max, n) => Math.max(max, n.start + n.duration), 16);
    const clipDuration = Math.max(16, Math.ceil(maxEnd / 4) * 4);
    clips.push({
      id: `clip_${track.id || idx}_0`,
      name: `${track.name || `Track ${idx + 1}`} Clip`,
      trackId: track.id || idx.toString(),
      channel: track.channel || idx + 1,
      color: track.color || '#38bdf8',
      start: 0,
      duration: clipDuration,
      contentOffset: 0,
      loopEnabled: false,
      loopStart: 0,
      loopLength: clipDuration,
      transpose: 0,
      velocityScale: 1.0,
      muted: false,
      notes: clipNotes
    });
  });
  return clips;
}

/**
 * Removes one or more clips and reports affected trackIds and channels so callers
 * can immediately update track timelines and the audio engine.
 */
export function removeClipsAndGetAffected(
  clips: ArrangerClip[],
  clipIdsToDelete: Set<string>
): {
  remainingClips: ArrangerClip[];
  affectedTrackIds: Set<string>;
  affectedChannels: Set<number>;
} {
  const affectedTrackIds = new Set<string>();
  const affectedChannels = new Set<number>();
  const remainingClips = clips.filter(c => {
    if (clipIdsToDelete.has(c.id)) {
      affectedTrackIds.add(c.trackId);
      affectedChannels.add(c.channel);
      return false;
    }
    return true;
  });
  return { remainingClips, affectedTrackIds, affectedChannels };
}

/**
 * Duplicates a clip immediately after its end boundary.
 */
export function duplicateArrangerClip(
  clips: ArrangerClip[],
  clipId: string
): { nextClips: ArrangerClip[]; duplicatedClip: ArrangerClip | null } {
  const src = clips.find(c => c.id === clipId);
  if (!src) return { nextClips: clips, duplicatedClip: null };

  const duplicatedClip: ArrangerClip = {
    ...src,
    id: `clip_dup_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    name: `${src.name} (Copy)`,
    start: src.start + src.duration,
    notes: src.notes.map((n, idx) => ({
      ...n,
      id: `dup_n_${Date.now()}_${idx}`
    }))
  };

  return {
    nextClips: [...clips, duplicatedClip],
    duplicatedClip
  };
}

function compiledNotesMatchRawNotes(
  compiled: Array<{ note: number; velocity: number; start: number; duration: number }>,
  raw: Array<{ note: number; velocity: number; start: number; duration: number }>
): boolean {
  if (compiled.length !== raw.length) return false;
  const sortFn = (a: { start: number; note: number }, b: { start: number; note: number }) =>
    a.start - b.start || a.note - b.note;
  const cSorted = [...compiled].sort(sortFn);
  const rSorted = [...raw].sort(sortFn);
  const normV = (v: number) => (v > 1 ? v / 127 : v);

  for (let i = 0; i < cSorted.length; i++) {
    const a = cSorted[i];
    const b = rSorted[i];
    if (a.note !== b.note) return false;
    if (Math.abs(a.start - b.start) > 0.002) return false;
    if (Math.abs(a.duration - b.duration) > 0.002) return false;
    if (Math.abs(normV(a.velocity) - normV(b.velocity)) > 0.03) return false;
  }
  return true;
}

/**
 * Synchronizes concrete timeline note edits (e.g., from MidiEditorView) back into
 * the track's ArrangerClips without discarding other clips or losing multi-clip layout.
 */
export function syncEditedTrackNotesToClips(
  prevClips: ArrangerClip[],
  track: ClipTrackLike,
  trackIndex: number,
  afterNotes: Array<{ id: string; note: number; velocity: number; start: number; duration: number }>,
  preferredClipId?: string | null
): ArrangerClip[] {
  const trackClips = prevClips
    .filter(c => matchesClipTrack(c, track))
    .sort((a, b) => a.start - b.start);

  if (trackClips.length === 0) {
    if (afterNotes.length === 0) return prevClips;
    return [...prevClips, ...buildClipsFromTracks([{ ...track }])];
  }

  // Avoid overwriting loop/transpose clip metadata if compiled clip notes already match
  const compiledForTrack = compileClipsToTimelineNotes(trackClips);
  if (compiledNotesMatchRawNotes(compiledForTrack, afterNotes)) {
    return prevClips;
  }

  // Partition edited timeline notes back into existing clips on this track
  const bucketMap = new Map<string, ArrangerMidiNote[]>();
  const minStartOverrides = new Map<string, number>();
  const maxEndOverrides = new Map<string, number>();
  trackClips.forEach(c => {
    bucketMap.set(c.id, []);
    minStartOverrides.set(c.id, c.start);
    maxEndOverrides.set(c.id, c.start + c.duration);
  });

  afterNotes.forEach(n => {
    // Prefer a clip covering [start, start+duration) matching preferredClipId first
    let targetClip = preferredClipId
      ? trackClips.find(c => c.id === preferredClipId && n.start >= c.start && n.start < c.start + c.duration)
      : undefined;

    if (!targetClip) {
      targetClip = trackClips.find(c => n.start >= c.start && n.start < c.start + c.duration);
    }

    if (!targetClip) {
      // Fallback: nearest preceding clip, or preferred/first clip
      for (let i = trackClips.length - 1; i >= 0; i--) {
        if (n.start >= trackClips[i].start) {
          targetClip = trackClips[i];
          break;
        }
      }
      if (!targetClip) {
        targetClip = (preferredClipId && trackClips.find(c => c.id === preferredClipId)) || trackClips[0];
      }
    }

    const curMin = minStartOverrides.get(targetClip.id)!;
    if (n.start < curMin) {
      minStartOverrides.set(targetClip.id, Math.max(0, Math.floor(n.start / 4) * 4));
    }
    const noteEnd = n.start + n.duration;
    const curMax = maxEndOverrides.get(targetClip.id)!;
    if (noteEnd > curMax) {
      maxEndOverrides.set(targetClip.id, Math.ceil(noteEnd / 4) * 4);
    }

    bucketMap.get(targetClip.id)!.push({
      id: n.id,
      note: n.note,
      velocity: n.velocity,
      start: n.start,
      duration: n.duration
    });
  });

  return prevClips.map(c => {
    if (!matchesClipTrack(c, track)) return c;
    const bucket = bucketMap.get(c.id) || [];
    const newStart = minStartOverrides.get(c.id) ?? c.start;
    const newEnd = maxEndOverrides.get(c.id) ?? (c.start + c.duration);
    const newDuration = Math.max(c.duration, newEnd - newStart);

    // Check whether notes inside this specific clip actually changed vs its compiled output
    const prevCompiledThisClip = compileClipsToTimelineNotes([c]);
    if (compiledNotesMatchRawNotes(prevCompiledThisClip, bucket)) {
      return c;
    }

    return {
      ...c,
      start: newStart,
      duration: newDuration,
      loopEnabled: false,
      loopStart: 0,
      loopLength: newDuration,
      transpose: 0,
      velocityScale: 1.0,
      notes: bucket.map(bn => ({
        ...bn,
        start: Math.max(0, bn.start - newStart)
      }))
    };
  });
}

export type ClipGroupingMode =
  | 'auto-phrase'
  | '1-bar'
  | '2-bars'
  | '4-bars'
  | '8-bars'
  | 'sections'
  | 'single';

export interface GroupingSectionMarker {
  name: string;
  startBar: number;
  bars: number;
  color?: string;
}

function createClipFromRawNotes(
  track: ClipTrackLike,
  trackIndex: number,
  id: string,
  name: string,
  start: number,
  duration: number,
  rawNotes: Array<{ id: string; note: number; velocity: number; start: number; duration: number }>
): ArrangerClip {
  const clipStart = Math.max(0, start);
  const clipDuration = Math.max(1, duration);
  return {
    id,
    name,
    trackId: track.id || trackIndex.toString(),
    channel: track.channel || trackIndex + 1,
    color: track.color || '#38bdf8',
    start: clipStart,
    duration: clipDuration,
    contentOffset: 0,
    loopEnabled: false,
    loopStart: 0,
    loopLength: clipDuration,
    transpose: 0,
    velocityScale: 1.0,
    muted: false,
    notes: rawNotes.map(n => {
      const relStart = Math.max(0, n.start - clipStart);
      const relDuration = Math.max(0.05, Math.min(n.duration, clipDuration - relStart));
      return {
        id: n.id,
        note: n.note,
        velocity: n.velocity,
        start: relStart,
        duration: relDuration
      };
    })
  };
}

/**
 * Splits/groups a track's flat MIDI notes into non-overlapping ArrangerClip containers
 * according to bar-aligned grids, silence-gap phrase detection, or song sections.
 */
export function groupTrackNotesIntoClips(
  track: ClipTrackLike,
  trackIndex: number,
  mode: ClipGroupingMode,
  options?: {
    sections?: GroupingSectionMarker[];
    gapThresholdBeats?: number;
  }
): ArrangerClip[] {
  const rawNotes = track.notes || [];
  if (rawNotes.length === 0) return [];

  const sortedNotes = [...rawNotes].sort((a, b) => a.start - b.start || a.note - b.note);
  const trackKey = track.id || trackIndex.toString();
  const stamp = Date.now();

  if (mode === 'single') {
    const built = buildClipsFromTracks([track]);
    if (built.length > 0) {
      built[0] = {
        ...built[0],
        id: `clip_grp_${trackKey}_single_${stamp}`,
        name: `${track.name || `Track ${trackIndex + 1}`} [Single]`
      };
    }
    return built;
  }

  if (mode === '1-bar' || mode === '2-bars' || mode === '4-bars' || mode === '8-bars') {
    const windowBeats = mode === '1-bar' ? 4 : mode === '2-bars' ? 8 : mode === '4-bars' ? 16 : 32;
    const buckets = new Map<number, typeof sortedNotes>();

    sortedNotes.forEach(n => {
      const clampedStart = Math.max(0, n.start);
      const bucketIdx = Math.floor(clampedStart / windowBeats);
      const list = buckets.get(bucketIdx) || [];
      list.push(n);
      buckets.set(bucketIdx, list);
    });

    const sortedBucketIndices = Array.from(buckets.keys()).sort((a, b) => a - b);
    return sortedBucketIndices.map(bucketIdx => {
      const bucketStart = bucketIdx * windowBeats;
      const startBarNum = Math.floor(bucketStart / 4) + 1;
      const endBarNum = Math.floor((bucketStart + windowBeats) / 4);
      const labelSuffix = windowBeats > 4 ? `Bar ${startBarNum}-${endBarNum}` : `Bar ${startBarNum}`;
      return createClipFromRawNotes(
        track,
        trackIndex,
        `clip_grp_${trackKey}_${mode}_${bucketIdx}_${stamp}`,
        `${track.name || `Track ${trackIndex + 1}`} [${labelSuffix}]`,
        bucketStart,
        windowBeats,
        buckets.get(bucketIdx)!
      );
    });
  }

  if (mode === 'sections') {
    const sectionsList = options?.sections && options.sections.length > 0
      ? [...options.sections].sort((a, b) => a.startBar - b.startBar)
      : (() => {
          const maxEnd = sortedNotes.reduce((max, n) => Math.max(max, n.start + n.duration), 64);
          const totalBars = Math.max(16, Math.ceil(maxEnd / 4));
          const generated: GroupingSectionMarker[] = [];
          for (let bar = 0; bar < totalBars; bar += 16) {
            generated.push({
              name: `Section ${Math.floor(bar / 16) + 1}`,
              startBar: bar,
              bars: 16
            });
          }
          return generated;
        })();

    const result: ArrangerClip[] = [];
    const assignedIds = new Set<string>();

    sectionsList.forEach((sec, secIdx) => {
      const secStartBeat = sec.startBar * 4;
      const secDurationBeats = Math.max(4, sec.bars * 4);
      const secEndBeat = secStartBeat + secDurationBeats;
      const secNotes = sortedNotes.filter(n => n.start >= secStartBeat && n.start < secEndBeat);
      if (secNotes.length > 0) {
        secNotes.forEach(n => assignedIds.add(n.id));
        result.push(
          createClipFromRawNotes(
            track,
            trackIndex,
            `clip_grp_${trackKey}_sec_${secIdx}_${stamp}`,
            `${track.name || `Track ${trackIndex + 1}`} [${sec.name}]`,
            secStartBeat,
            secDurationBeats,
            secNotes
          )
        );
      }
    });

    // Preserve any notes lying outside defined sections cleanly in a fallback clip
    const unassigned = sortedNotes.filter(n => !assignedIds.has(n.id));
    if (unassigned.length > 0) {
      const minStart = Math.floor(Math.min(...unassigned.map(n => n.start)) / 4) * 4;
      const maxEnd = Math.ceil(Math.max(...unassigned.map(n => n.start + n.duration)) / 4) * 4;
      result.push(
        createClipFromRawNotes(
          track,
          trackIndex,
          `clip_grp_${trackKey}_sec_extra_${stamp}`,
          `${track.name || `Track ${trackIndex + 1}`} [Extra]`,
          minStart,
          Math.max(4, maxEnd - minStart),
          unassigned
        )
      );
    }

    return result;
  }

  // 'auto-phrase': split by silence gaps >= gapThresholdBeats
  const gapThreshold = options?.gapThresholdBeats ?? 2;
  const clusters: Array<typeof sortedNotes> = [];
  let currentCluster: typeof sortedNotes = [];
  let currentMaxEnd = 0;

  sortedNotes.forEach(n => {
    if (currentCluster.length === 0) {
      currentCluster = [n];
      currentMaxEnd = n.start + n.duration;
    } else if (n.start - currentMaxEnd >= gapThreshold) {
      clusters.push(currentCluster);
      currentCluster = [n];
      currentMaxEnd = n.start + n.duration;
    } else {
      currentCluster.push(n);
      currentMaxEnd = Math.max(currentMaxEnd, n.start + n.duration);
    }
  });
  if (currentCluster.length > 0) clusters.push(currentCluster);

  const firstStart = sortedNotes[0].start;
  const overallEnd = sortedNotes.reduce((m, n) => Math.max(m, n.start + n.duration), 0);
  if (clusters.length === 1 && overallEnd - firstStart > 16 && options?.gapThresholdBeats === undefined) {
    return groupTrackNotesIntoClips(track, trackIndex, '4-bars', options);
  }

  const phraseClips: ArrangerClip[] = [];
  clusters.forEach((cluster, clusterIdx) => {
    const rawMinStart = Math.min(...cluster.map(n => n.start));
    const rawMaxEnd = Math.max(...cluster.map(n => n.start + n.duration));
    const prevClipEnd =
      phraseClips.length > 0
        ? phraseClips[phraseClips.length - 1].start + phraseClips[phraseClips.length - 1].duration
        : 0;
    const idealStart = Math.floor(rawMinStart / 4) * 4;
    const clipStart = Math.min(rawMinStart, Math.max(prevClipEnd, idealStart));

    const nextRawMin =
      clusterIdx + 1 < clusters.length
        ? Math.min(...clusters[clusterIdx + 1].map(n => n.start))
        : Infinity;
    const idealEnd = Math.max(clipStart + 4, Math.ceil(rawMaxEnd / 4) * 4);
    const maxAllowedEnd =
      nextRawMin === Infinity ? idealEnd : Math.max(rawMaxEnd, Math.min(idealEnd, Math.floor(nextRawMin)));
    const clipEnd = Math.max(rawMaxEnd, Math.min(idealEnd, maxAllowedEnd));

    phraseClips.push(
      createClipFromRawNotes(
        track,
        trackIndex,
        `clip_grp_${trackKey}_phrase_${clusterIdx}_${stamp}`,
        `${track.name || `Track ${trackIndex + 1}`} [Phrase ${clusterIdx + 1}]`,
        clipStart,
        Math.max(1, clipEnd - clipStart),
        cluster
      )
    );
  });

  return phraseClips;
}

/**
 * Applies `groupTrackNotesIntoClips` to either a single targeted track or all tracks.
 */
export function groupNotesAcrossTracks(
  prevClips: ArrangerClip[],
  tracks: ClipTrackLike[],
  mode: ClipGroupingMode,
  options?: {
    targetTrackId?: string;
    targetChannel?: number;
    sections?: GroupingSectionMarker[];
    gapThresholdBeats?: number;
  }
): ArrangerClip[] {
  const isSingleTarget = options?.targetTrackId !== undefined || options?.targetChannel !== undefined;

  if (!isSingleTarget) {
    return tracks.flatMap((trk, idx) => groupTrackNotesIntoClips(trk, idx, mode, options));
  }

  const targetMatch = (c: { trackId?: string; id?: string; channel: number }) =>
    (options?.targetTrackId !== undefined && (c.trackId === options.targetTrackId || c.id === options.targetTrackId)) ||
    (options?.targetChannel !== undefined && c.channel === options.targetChannel);

  const untouchedClips = prevClips.filter(c => !targetMatch({ trackId: c.trackId, channel: c.channel }));
  const groupedTargetClips = tracks.flatMap((trk, idx) =>
    targetMatch({ id: trk.id, channel: trk.channel })
      ? groupTrackNotesIntoClips(trk, idx, mode, options)
      : []
  );

  return [...untouchedClips, ...groupedTargetClips];
}

/**
 * Extracts selected note IDs (or notes falling in `timeRange` on `activeTrackId`)
 * into dedicated ArrangerClips while keeping unselected notes in separate non-lost clips.
 */
export function groupSelectedNotesIntoClip(
  prevClips: ArrangerClip[],
  tracks: ClipTrackLike[],
  selectedNoteIds: Set<string>,
  timeRange?: { start: number; end: number } | null,
  activeTrackId?: string
): {
  nextClips: ArrangerClip[];
  createdClips: ArrangerClip[];
  affectedTrackIds: Set<string>;
  affectedChannels: Set<number>;
} {
  const nextClips: ArrangerClip[] = [];
  const createdClips: ArrangerClip[] = [];
  const affectedTrackIds = new Set<string>();
  const affectedChannels = new Set<number>();
  const stamp = Date.now();

  tracks.forEach((track, idx) => {
    const existingTrackClips = prevClips.filter(c => matchesClipTrack(c, track));
    const sourceNotes =
      track.notes && track.notes.length > 0
        ? track.notes
        : compileClipsToTimelineNotes(existingTrackClips).map((cn, nIdx) => ({
            id: `compiled_${track.id}_${nIdx}`,
            note: cn.note,
            velocity: cn.velocity,
            start: cn.start,
            duration: cn.duration
          }));

    const matching: typeof sourceNotes = [];
    const remaining: typeof sourceNotes = [];

    sourceNotes.forEach(n => {
      const matchedBySelection = selectedNoteIds.size > 0 && selectedNoteIds.has(n.id);
      const matchedByRange =
        selectedNoteIds.size === 0 &&
        timeRange != null &&
        (!activeTrackId || track.id === activeTrackId) &&
        n.start >= timeRange.start &&
        n.start < timeRange.end;

      if (matchedBySelection || matchedByRange) {
        matching.push(n);
      } else {
        remaining.push(n);
      }
    });

    if (matching.length === 0) {
      nextClips.push(...existingTrackClips);
      return;
    }

    affectedTrackIds.add(track.id);
    affectedChannels.add(track.channel);

    const minStart =
      timeRange && selectedNoteIds.size === 0
        ? Math.max(0, timeRange.start)
        : Math.max(0, Math.floor(Math.min(...matching.map(n => n.start))));
    const rawMaxEnd = Math.max(...matching.map(n => n.start + n.duration));
    const maxEnd =
      timeRange && selectedNoteIds.size === 0
        ? Math.max(rawMaxEnd, timeRange.end)
        : Math.max(minStart + 1, Math.ceil(rawMaxEnd));

    const groupedClip = createClipFromRawNotes(
      track,
      idx,
      `clip_sel_${track.id || idx}_${stamp}`,
      `${track.name || `Track ${idx + 1}`} [Group]`,
      minStart,
      Math.max(1, maxEnd - minStart),
      matching
    );
    createdClips.push(groupedClip);
    nextClips.push(groupedClip);

    // Preserve remaining unselected notes without discarding them
    if (remaining.length > 0) {
      const beforeNotes = remaining.filter(n => n.start < minStart);
      const insideNotes = remaining.filter(n => n.start >= minStart && n.start < maxEnd);
      const afterNotes = remaining.filter(n => n.start >= maxEnd);

      if (beforeNotes.length > 0) {
        const bStart = Math.max(0, Math.floor(Math.min(...beforeNotes.map(n => n.start)) / 4) * 4);
        const bEnd = Math.max(minStart, ...beforeNotes.map(n => n.start + n.duration));
        nextClips.push(
          createClipFromRawNotes(
            track,
            idx,
            `clip_rem_pre_${track.id || idx}_${stamp}`,
            `${track.name || `Track ${idx + 1}`} (Pre)`,
            bStart,
            Math.max(1, Math.min(minStart, bEnd) - bStart),
            beforeNotes
          )
        );
      }

      if (insideNotes.length > 0) {
        const iStart = Math.max(0, Math.floor(Math.min(...insideNotes.map(n => n.start))));
        const iEnd = Math.max(iStart + 1, Math.ceil(Math.max(...insideNotes.map(n => n.start + n.duration))));
        nextClips.push(
          createClipFromRawNotes(
            track,
            idx,
            `clip_rem_mid_${track.id || idx}_${stamp}`,
            `${track.name || `Track ${idx + 1}`} (Rest)`,
            iStart,
            Math.max(1, iEnd - iStart),
            insideNotes
          )
        );
      }

      if (afterNotes.length > 0) {
        const aStart = Math.max(maxEnd, Math.floor(Math.min(...afterNotes.map(n => n.start))));
        const aEnd = Math.max(aStart + 4, Math.ceil(Math.max(...afterNotes.map(n => n.start + n.duration)) / 4) * 4);
        nextClips.push(
          createClipFromRawNotes(
            track,
            idx,
            `clip_rem_post_${track.id || idx}_${stamp}`,
            `${track.name || `Track ${idx + 1}`} (Post)`,
            aStart,
            Math.max(1, aEnd - aStart),
            afterNotes
          )
        );
      }
    }
  });

  return { nextClips, createdClips, affectedTrackIds, affectedChannels };
}

/**
 * Non-destructively adjusts clip left boundary (`clip.start` and `contentOffset`)
 * while preserving all underlying `clip.notes` so extending back recovers hidden material.
 */
export function resizeClipLeftNonDestructive(
  clip: ArrangerClip,
  newStartBeat: number
): ArrangerClip {
  const clipEnd = clip.start + clip.duration;
  const clampedStart = Math.max(0, Math.min(clipEnd - 0.25, newStartBeat));
  const delta = clampedStart - clip.start;
  const nextDuration = Math.max(0.25, clipEnd - clampedStart);

  return {
    ...clip,
    start: clampedStart,
    duration: nextDuration,
    contentOffset: (clip.contentOffset || 0) + delta
  };
}

/**
 * Freely scales/stretches a clip and its internal note content and loop length
 * anchored at either the left edge or right edge (`Alt`-drag bracket behavior).
 */
export function scaleClipContent(
  clip: ArrangerClip,
  newDuration: number,
  anchor: 'left' | 'right' = 'left'
): ArrangerClip {
  const oldDuration = Math.max(0.25, clip.duration);
  const clampedDur = Math.max(0.25, newDuration);
  const nextStart =
    anchor === 'right' ? Math.max(0, clip.start + (oldDuration - clampedDur)) : clip.start;
  const effectiveDur =
    anchor === 'right' ? Math.max(0.25, clip.start + oldDuration - nextStart) : clampedDur;
  const factor = effectiveDur / oldDuration;

  return {
    ...clip,
    start: nextStart,
    duration: effectiveDur,
    contentOffset: (clip.contentOffset || 0) * factor,
    loopLength: Math.max(0.25, (clip.loopLength || oldDuration) * factor),
    fadeIn: clip.fadeIn ? Math.min(effectiveDur, clip.fadeIn * factor) : clip.fadeIn,
    fadeOut: clip.fadeOut ? Math.min(effectiveDur, clip.fadeOut * factor) : clip.fadeOut,
    notes: clip.notes.map(n => ({
      ...n,
      start: n.start * factor,
      duration: Math.max(0.05, n.duration * factor)
    }))
  };
}

/**
 * Freely scales a horizontal time selection `[rangeStart, rangeEnd]` to `[rangeStart, newRangeEnd]`,
 * scaling enclosed clips and shifting subsequent clips cleanly.
 */
export function scaleTimeSelectionAcrossClips(
  clips: ArrangerClip[],
  rangeStart: number,
  rangeEnd: number,
  newRangeEnd: number
): ArrangerClip[] {
  const oldSpan = Math.max(0.25, rangeEnd - rangeStart);
  const newSpan = Math.max(0.25, newRangeEnd - rangeStart);
  const factor = newSpan / oldSpan;
  const delta = newSpan - oldSpan;

  return clips.map(clip => {
    const clipEnd = clip.start + clip.duration;
    if (clip.start >= rangeEnd) {
      return { ...clip, start: Math.max(0, clip.start + delta) };
    }
    if (clip.start >= rangeStart && clipEnd <= rangeEnd) {
      const scaledStart = rangeStart + (clip.start - rangeStart) * factor;
      const scaled = scaleClipContent(clip, clip.duration * factor, 'left');
      return { ...scaled, start: Math.max(0, scaledStart) };
    }
    if (clip.start < rangeEnd && clipEnd > rangeStart) {
      const overlapDur = Math.min(clipEnd, rangeEnd) - Math.max(clip.start, rangeStart);
      const nextDur = Math.max(0.25, clip.duration + overlapDur * (factor - 1));
      return scaleClipContent(clip, nextDur, 'left');
    }
    return clip;
  });
}

/**
 * Bitwig Knife Tool Quick Slice (`Alt`-Click + Drag):
 * Inserts successive cuts across a clip between `firstCutBeat` and `lastCutBeat` spaced by `intervalBeats`.
 */
export function quickSliceClip(
  clip: ArrangerClip,
  firstCutBeat: number,
  lastCutBeat: number,
  intervalBeats: number
): ArrangerClip[] {
  const step = Math.max(0.125, intervalBeats);
  const lo = Math.min(firstCutBeat, lastCutBeat);
  const hi = Math.max(firstCutBeat, lastCutBeat);
  const cutBeats: number[] = [];

  for (let b = lo; b <= hi + 0.0001; b += step) {
    const rounded = Math.round(b * 1000) / 1000;
    if (rounded > clip.start + 0.001 && rounded < clip.start + clip.duration - 0.001) {
      cutBeats.push(rounded);
    }
  }

  if (cutBeats.length === 0) return [clip];

  let slices: ArrangerClip[] = [clip];
  cutBeats.forEach((cutBeat, idx) => {
    const nextSlices: ArrangerClip[] = [];
    slices.forEach(s => {
      const res = splitClipAtTime(s, cutBeat);
      if (res) {
        nextSlices.push(
          { ...res[0], id: `${res[0].id}_qs${idx}a` },
          { ...res[1], id: `${res[1].id}_qs${idx}b` }
        );
      } else {
        nextSlices.push(s);
      }
    });
    slices = nextSlices;
  });

  return slices;
}

/**
 * Bitwig Sliding Clip Content (`Ctrl`-Drag inside clip):
 * Preserves `clip.start` and `clip.duration` while sliding contained notes horizontally.
 */
export function slideClipContent(clip: ArrangerClip, deltaBeats: number): ArrangerClip {
  const loopLen = clip.loopLength > 0 ? clip.loopLength : clip.duration;
  return {
    ...clip,
    notes: clip.notes.map(n => {
      let nextStart = n.start + deltaBeats;
      if (clip.loopEnabled && loopLen > 0) {
        nextStart = ((nextStart % loopLen) + loopLen) % loopLen;
      }
      return {
        ...n,
        start: nextStart
      };
    })
  };
}

/**
 * Bitwig 3-Rule Independent Snap Calculator (`Grid`, `Grid Offset`, `Events`).
 */
export function computeSnappedClipTime(
  rawBeat: number,
  options: {
    snapGrid: boolean;
    snapGridOffset: boolean;
    snapEvents: boolean;
    gridStep: number;
    originalStart?: number;
    otherClips?: ArrangerClip[];
    clipDuration?: number;
  }
): number {
  const step = Math.max(0.0625, options.gridStep || 0.25);
  const candidates: number[] = [];

  if (options.snapGrid) {
    candidates.push(Math.max(0, Math.round(rawBeat / step) * step));
  }

  if (options.snapGridOffset) {
    const offset = (((options.originalStart ?? 0) % step) + step) % step;
    const snappedWithOffset = Math.round((rawBeat - offset) / step) * step + offset;
    candidates.push(Math.max(0, snappedWithOffset));
  }

  if (options.snapEvents && options.otherClips && options.otherClips.length > 0) {
    const threshold = step * 0.45;
    const dur = options.clipDuration ?? 0;
    let bestEventCandidate: number | null = null;
    let bestEventDist = threshold;

    options.otherClips.forEach(c => {
      const anchors = [c.start, c.start + c.duration];
      anchors.forEach(anchor => {
        const startDist = Math.abs(rawBeat - anchor);
        if (startDist < bestEventDist) {
          bestEventDist = startDist;
          bestEventCandidate = Math.max(0, anchor);
        }
        if (dur > 0) {
          const endTarget = anchor - dur;
          const endDist = Math.abs(rawBeat - endTarget);
          if (endDist < bestEventDist && endTarget >= 0) {
            bestEventDist = endDist;
            bestEventCandidate = endTarget;
          }
        }
      });
    });

    if (bestEventCandidate !== null) {
      candidates.push(bestEventCandidate);
    }
  }

  if (candidates.length === 0) {
    return Math.max(0, rawBeat);
  }

  let best = candidates[0];
  let minDiff = Math.abs(rawBeat - best);
  for (let i = 1; i < candidates.length; i++) {
    const d = Math.abs(rawBeat - candidates[i]);
    if (d < minDiff) {
      minDiff = d;
      best = candidates[i];
    }
  }
  return Math.max(0, best);
}

/**
 * Deterministic clip seed re-variation for Inspector `Seed` section.
 */
export function applyClipSeedVariation(clip: ArrangerClip, nextSeed: number): ArrangerClip {
  let state = (Math.floor(nextSeed) || 1) >>> 0;
  const rand = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  return {
    ...clip,
    seed: nextSeed,
    notes: clip.notes.map(n => {
      const velFactor = 0.88 + rand() * 0.24;
      const nextVel = n.velocity > 1
        ? Math.max(1, Math.min(127, Math.round(n.velocity * velFactor)))
        : Math.max(0.05, Math.min(1, Number((n.velocity * velFactor).toFixed(3))));
      return {
        ...n,
        velocity: nextVel
      };
    })
  };
}

/**
 * Bitwig Time Edit (`Shift + 7`): Fade In to Here.
 * Sets clip fade-in end to `targetBeat`, clamping any overlapping fade-out cleanly.
 */
export function fadeInClipToTime(clip: ArrangerClip, targetBeat: number): ArrangerClip {
  if (targetBeat <= clip.start || targetBeat > clip.start + clip.duration) {
    return clip;
  }
  const nextFadeIn = Math.round((targetBeat - clip.start) * 1000) / 1000;
  const nextFadeOut = Math.min(clip.fadeOut || 0, Math.max(0, clip.duration - nextFadeIn));
  return {
    ...clip,
    fadeIn: nextFadeIn,
    fadeOut: nextFadeOut
  };
}

/**
 * Bitwig Time Edit (`Shift + 0`): Fade Out from Here.
 * Sets clip fade-out start to `targetBeat`, clamping any overlapping fade-in cleanly.
 */
export function fadeOutClipFromTime(clip: ArrangerClip, targetBeat: number): ArrangerClip {
  if (targetBeat < clip.start || targetBeat >= clip.start + clip.duration) {
    return clip;
  }
  const nextFadeOut = Math.round((clip.start + clip.duration - targetBeat) * 1000) / 1000;
  const nextFadeIn = Math.min(clip.fadeIn || 0, Math.max(0, clip.duration - nextFadeOut));
  return {
    ...clip,
    fadeIn: nextFadeIn,
    fadeOut: nextFadeOut
  };
}

/**
 * Collects sorted, deduplicated relevant timeline event positions (in beats) for
 * Bitwig Time Selection Navigation: note starts/ends, clip bounds, pre-fade offsets,
 * fade bounds, loop dividers, Arranger loop braces, and cue markers.
 */
export function collectRelevantTimelineEvents(options: {
  clips: ArrangerClip[];
  trackIds?: Set<string>;
  channels?: Set<number>;
  loop?: { enabled: boolean; start: number; end: number };
  cueMarkerBeats?: number[];
}): number[] {
  const hasFilter =
    Boolean(options.trackIds && options.trackIds.size > 0) ||
    Boolean(options.channels && options.channels.size > 0);

  const filteredClips = hasFilter
    ? options.clips.filter(
        c => (options.trackIds?.has(c.trackId) ?? false) || (options.channels?.has(c.channel) ?? false)
      )
    : options.clips;

  const eventSet = new Set<number>();
  const pushEvent = (beat: number) => {
    if (!Number.isFinite(beat) || beat < 0) return;
    eventSet.add(Math.round(beat * 10000) / 10000);
  };

  filteredClips.forEach(clip => {
    const clipEnd = clip.start + clip.duration;
    pushEvent(clip.start);
    pushEvent(clipEnd);

    if ((clip.contentOffset || 0) > 0) {
      pushEvent(Math.max(0, clip.start - clip.contentOffset));
    }

    if (clip.fadeIn && clip.fadeIn > 0 && clip.fadeIn < clip.duration) {
      pushEvent(clip.start + clip.fadeIn);
    }
    if (clip.fadeOut && clip.fadeOut > 0 && clip.fadeOut < clip.duration) {
      pushEvent(clipEnd - clip.fadeOut);
    }

    if (clip.loopEnabled && clip.loopLength > 0) {
      for (let b = clip.start + clip.loopLength; b < clipEnd - 0.0005; b += clip.loopLength) {
        pushEvent(b);
      }
    }
  });

  const compiledNotes = compileClipsToTimelineNotes(filteredClips);
  compiledNotes.forEach(n => {
    pushEvent(n.start);
    pushEvent(n.start + n.duration);
  });

  if (options.loop?.enabled) {
    pushEvent(options.loop.start);
    pushEvent(options.loop.end);
  }

  (options.cueMarkerBeats || []).forEach(pushEvent);

  return Array.from(eventSet).sort((a, b) => a - b);
}

/**
 * Jumps from `currentBeat` to the previous, next, first, or last relevant event beat.
 */
export function navigateRelevantEvents(
  events: number[],
  currentBeat: number,
  direction: 'prev' | 'next' | 'first' | 'last'
): number {
  if (events.length === 0) return Math.max(0, currentBeat);
  if (direction === 'first') return events[0];
  if (direction === 'last') return events[events.length - 1];

  const eps = 0.0005;
  if (direction === 'prev') {
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i] < currentBeat - eps) return events[i];
    }
    return events[0];
  }

  for (let i = 0; i < events.length; i++) {
    if (events[i] > currentBeat + eps) return events[i];
  }
  return events[events.length - 1];
}

/**
 * Finds all clips intersecting a point-in-time or time-range selection,
 * optionally constrained to selected tracks/channels.
 */
export function findClipsHappeningAtTime(
  clips: ArrangerClip[],
  timeRange: { start: number; end: number },
  trackIds?: Set<string>,
  channels?: Set<number>
): ArrangerClip[] {
  const hasFilter =
    Boolean(trackIds && trackIds.size > 0) ||
    Boolean(channels && channels.size > 0);

  const trackClips = hasFilter
    ? clips.filter(c => (trackIds?.has(c.trackId) ?? false) || (channels?.has(c.channel) ?? false))
    : clips;

  const eps = 0.0005;
  const isPoint = Math.abs(timeRange.end - timeRange.start) < eps;
  if (isPoint) {
    const t = timeRange.start;
    return trackClips.filter(c => c.start <= t + eps && t <= c.start + c.duration + eps);
  }

  return trackClips.filter(c => c.start < timeRange.end - eps && c.start + c.duration > timeRange.start + eps);
}

/**
 * Bitwig Clip Menu: Consolidate selected clips on a track-by-track basis.
 */
export function consolidateClipsByTrack(
  clips: ArrangerClip[],
  selectedIds: Set<string>
): {
  nextClips: ArrangerClip[];
  consolidatedClips: ArrangerClip[];
  affectedTrackIds: Set<string>;
  affectedChannels: Set<number>;
} {
  const selectedClips = clips.filter(c => selectedIds.has(c.id));
  if (selectedClips.length === 0) {
    return {
      nextClips: clips,
      consolidatedClips: [],
      affectedTrackIds: new Set(),
      affectedChannels: new Set()
    };
  }

  const byTrack = new Map<string, ArrangerClip[]>();
  selectedClips.forEach(c => {
    const key = c.trackId || `ch_${c.channel}`;
    const bucket = byTrack.get(key) || [];
    bucket.push(c);
    byTrack.set(key, bucket);
  });

  const consolidatedClips: ArrangerClip[] = [];
  const affectedTrackIds = new Set<string>();
  const affectedChannels = new Set<number>();

  byTrack.forEach((group, idxKey) => {
    const first = group[0];
    const merged = consolidateClips(group, first.trackId, first.channel);
    if (merged) {
      consolidatedClips.push({
        ...merged,
        id: `clip_cons_${idxKey}_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`
      });
      affectedTrackIds.add(first.trackId);
      affectedChannels.add(first.channel);
    }
  });

  const untouched = clips.filter(c => !selectedIds.has(c.id));
  return {
    nextClips: [...untouched, ...consolidatedClips],
    consolidatedClips,
    affectedTrackIds,
    affectedChannels
  };
}

/**
 * Bitwig Clip Menu: Double Content — makes clip twice its length and duplicates contents.
 */
export function doubleClipContent(clip: ArrangerClip): ArrangerClip {
  const origDur = Math.max(0.25, clip.duration);
  const stamp = Date.now();
  const baseNotes = clip.notes.filter(n => n.start >= 0 && n.start < origDur);
  const doubledNotes: ArrangerMidiNote[] = [
    ...clip.notes,
    ...baseNotes.map((n, idx) => ({
      ...n,
      id: `${n.id}_dbl_${stamp}_${idx}`,
      start: n.start + origDur
    }))
  ];
  const nextLoopLen = (clip.loopLength > 0 ? clip.loopLength : origDur) * 2;
  return {
    ...clip,
    duration: origDur * 2,
    loopLength: nextLoopLen,
    notes: doubledNotes
  };
}

/**
 * Bitwig Clip Menu: Make Legato — extends notes across rests and trims overlaps to the next event start.
 */
export function makeClipNotesLegato(clip: ArrangerClip): ArrangerClip {
  if (clip.notes.length === 0) return clip;
  const sorted = [...clip.notes].sort((a, b) => a.start - b.start || a.note - b.note);
  const distinctStarts: number[] = [];
  sorted.forEach(n => {
    if (distinctStarts.length === 0 || n.start - distinctStarts[distinctStarts.length - 1] > 0.001) {
      distinctStarts.push(n.start);
    }
  });

  const updated = sorted.map(n => {
    const nextStart = distinctStarts.find(s => s - n.start > 0.001);
    const nextDuration =
      nextStart !== undefined
        ? Math.max(0.05, Math.round((nextStart - n.start) * 10000) / 10000)
        : Math.max(0.05, Math.min(n.duration, Math.max(0.05, clip.duration - n.start)));
    return {
      ...n,
      duration: nextDuration
    };
  });

  return {
    ...clip,
    notes: updated
  };
}

/**
 * Bitwig Clip Menu: Reverse — flips note positions inside the clip so contents play backwards.
 */
export function reverseClipContent(clip: ArrangerClip): ArrangerClip {
  const dur = Math.max(0.25, clip.duration);
  return {
    ...clip,
    notes: clip.notes
      .map(n => ({
        ...n,
        start: Math.max(0, Math.round((dur - (n.start + n.duration)) * 10000) / 10000)
      }))
      .sort((a, b) => a.start - b.start || a.note - b.note)
  };
}

/**
 * Bitwig Clip Menu: Content Scaling (Scale..., Scale Each 50%/200%, Scale 50%/200%).
 */
export function scaleSelectedClips(
  clips: ArrangerClip[],
  selectedIds: Set<string>,
  factor: number,
  keepPosition: boolean
): ArrangerClip[] {
  const safeFactor = Math.max(0.05, Math.min(16, factor));
  const selected = clips.filter(c => selectedIds.has(c.id));
  if (selected.length === 0) return clips;

  const firstStart = Math.min(...selected.map(c => c.start));

  return clips.map(c => {
    if (!selectedIds.has(c.id)) return c;
    const scaled = scaleClipContent(c, c.duration * safeFactor, 'left');
    const nextStart = keepPosition
      ? c.start
      : Math.max(0, Math.round((firstStart + (c.start - firstStart) * safeFactor) * 10000) / 10000);
    return {
      ...scaled,
      start: nextStart
    };
  });
}

/**
 * Bitwig Clip Menu: Quantize & Quantize...
 */
export function quantizeClipNotes(
  clip: ArrangerClip,
  options: { gridStep: number; amount?: number; quantizeStart?: boolean; quantizeEnd?: boolean }
): ArrangerClip {
  const step = Math.max(0.0625, options.gridStep || 0.25);
  const amount = Math.max(0, Math.min(1, options.amount ?? 1));
  const qStart = options.quantizeStart ?? true;
  const qEnd = options.quantizeEnd ?? false;

  return {
    ...clip,
    notes: clip.notes.map(n => {
      const snappedStart = Math.round(n.start / step) * step;
      const nextStart = qStart
        ? Math.max(0, Math.round((n.start + (snappedStart - n.start) * amount) * 10000) / 10000)
        : n.start;

      let nextDur = n.duration;
      if (qEnd) {
        const origEnd = n.start + n.duration;
        const snappedEnd = Math.max(nextStart + step, Math.round(origEnd / step) * step);
        const blendedEnd = origEnd + (snappedEnd - origEnd) * amount;
        nextDur = Math.max(0.05, Math.round((blendedEnd - nextStart) * 10000) / 10000);
      }

      return {
        ...n,
        start: nextStart,
        duration: nextDur
      };
    })
  };
}

/**
 * Bitwig Clip Menu: Transpose Semitone Up/Down & Octave Up/Down directly on contained notes.
 */
export function transposeClipNotes(clip: ArrangerClip, semitones: number): ArrangerClip {
  return {
    ...clip,
    notes: clip.notes.map(n => ({
      ...n,
      note: Math.max(0, Math.min(127, n.note + semitones))
    }))
  };
}

/**
 * Bitwig Clip Menu: Slice In Place... ('beat-grid' | 'onsets' | 'beat-markers').
 */
export function sliceClipInPlace(
  clip: ArrangerClip,
  mode: 'beat-grid' | 'onsets' | 'beat-markers',
  gridStep: number
): ArrangerClip[] {
  const clipEnd = clip.start + clip.duration;
  if (mode === 'beat-grid') {
    const step = Math.max(0.125, gridStep || 1);
    return quickSliceClip(clip, clip.start + step, clipEnd - 0.001, step);
  }

  if (mode === 'beat-markers') {
    const markerStep =
      clip.loopEnabled && clip.loopLength > 0 && clip.loopLength < clip.duration
        ? clip.loopLength
        : Math.min(4, Math.max(1, clip.duration / 2));
    return quickSliceClip(clip, clip.start + markerStep, clipEnd - 0.001, markerStep);
  }

  // 'onsets': slice at unique note onset beats strictly inside the clip bounds
  const offset = clip.contentOffset || 0;
  const onsetBeats = Array.from(
    new Set(
      clip.notes
        .map(n => Math.round((clip.start + (n.start - offset)) * 1000) / 1000)
        .filter(b => b > clip.start + 0.001 && b < clipEnd - 0.001)
    )
  ).sort((a, b) => a - b);

  if (onsetBeats.length === 0) return [clip];

  let slices: ArrangerClip[] = [clip];
  onsetBeats.forEach((cutBeat, idx) => {
    const nextSlices: ArrangerClip[] = [];
    slices.forEach(s => {
      const res = splitClipAtTime(s, cutBeat);
      if (res) {
        nextSlices.push(
          { ...res[0], id: `${res[0].id}_on${idx}a` },
          { ...res[1], id: `${res[1].id}_on${idx}b` }
        );
      } else {
        nextSlices.push(s);
      }
    });
    slices = nextSlices;
  });

  return slices;
}

/**
 * Bitwig Clip Menu: Slice to Drum Machine... / Slice to Multisample...
 * Produces a chromatic trigger pattern clip starting at C1 (36) or C3 (60).
 */
export function sliceClipToDrumOrSampler(
  clip: ArrangerClip,
  target: 'drum-machine' | 'multisample',
  gridStep: number
): ArrangerClip {
  const slices =
    clip.notes.length > 0
      ? sliceClipInPlace(clip, 'onsets', gridStep)
      : sliceClipInPlace(clip, 'beat-grid', Math.max(0.25, gridStep));

  const basePitch = target === 'drum-machine' ? 36 : 60;
  const stamp = Date.now();

  const triggerNotes: ArrangerMidiNote[] = slices.map((s, idx) => ({
    id: `slice_trig_${stamp}_${idx}`,
    note: Math.min(127, basePitch + idx),
    velocity: clip.notes[idx]?.velocity ?? 100,
    start: Math.max(0, Math.round((s.start - clip.start) * 1000) / 1000),
    duration: Math.max(0.125, Math.round(s.duration * 1000) / 1000)
  }));

  return {
    ...clip,
    id: `clip_${target}_${stamp}`,
    name: `${clip.name} [${target === 'drum-machine' ? 'Drum Slice' : 'Multisample'}]`,
    contentOffset: 0,
    loopEnabled: false,
    loopStart: 0,
    loopLength: clip.duration,
    notes: triggerNotes
  };
}

/**
 * Bitwig Clip Menu: Fold to Takes...
 */
export function foldClipToTakes(clip: ArrangerClip, numTakes: number): ArrangerClip {
  const count = Math.max(2, Math.min(16, Math.round(numTakes)));
  const takeLen = Math.max(0.25, clip.duration / count);
  const stamp = Date.now();

  const takes = Array.from({ length: count }, (_, idx) => {
    const winStart = idx * takeLen;
    const winEnd = (idx + 1) * takeLen;
    const takeNotes: ArrangerMidiNote[] = clip.notes
      .filter(n => n.start >= winStart - 0.0005 && n.start < winEnd - 0.0005)
      .map((n, nIdx) => ({
        ...n,
        id: `${n.id}_t${idx}_${nIdx}_${stamp}`,
        start: Math.max(0, Math.round((n.start - winStart) * 10000) / 10000),
        duration: Math.max(0.05, Math.min(n.duration, winEnd - n.start))
      }));
    return {
      id: `take_${idx}_${stamp}`,
      name: `Take ${idx + 1}`,
      notes: takeNotes
    };
  });

  return {
    ...clip,
    duration: takeLen,
    loopLength: takeLen,
    takes,
    activeTakeIndex: 0,
    notes: takes[0].notes
  };
}

/**
 * Switches active take lane on a clip folded via `foldClipToTakes`.
 */
export function selectClipTake(clip: ArrangerClip, takeIndex: number): ArrangerClip {
  if (!clip.takes || takeIndex < 0 || takeIndex >= clip.takes.length) return clip;
  return {
    ...clip,
    activeTakeIndex: takeIndex,
    notes: clip.takes[takeIndex].notes
  };
}

/**
 * Bitwig Clip Menu: Detect Event Tempo...
 */
export function detectClipTempo(
  clip: ArrangerClip,
  projectBpm: number,
  range?: { minBpm: number; maxBpm: number }
): number {
  const minBpm = range?.minBpm ?? 80;
  const maxBpm = range?.maxBpm ?? 200;
  const clampToRange = (rawBpm: number) => {
    let val = rawBpm;
    while (val > 0 && val < minBpm) val *= 2;
    while (val > maxBpm) val /= 2;
    return Math.round(Math.max(minBpm, Math.min(maxBpm, val)) * 10) / 10;
  };

  const nameMatch = clip.name.match(/(?:^|[\s_-])(\d{2,3}(?:\.\d+)?)\s*(?:bpm)?(?:$|[\s_-])/i);
  if (nameMatch) {
    const parsed = Number(nameMatch[1]);
    if (parsed >= 40 && parsed <= 300) {
      return clampToRange(parsed);
    }
  }

  if (clip.eventTempo && clip.eventTempo > 0) {
    return clampToRange(clip.eventTempo);
  }

  if (clip.notes.length >= 2) {
    const sorted = [...clip.notes].sort((a, b) => a.start - b.start);
    const intervals: number[] = [];
    for (let i = 1; i < sorted.length; i++) {
      const diff = sorted[i].start - sorted[i - 1].start;
      if (diff > 0.05) intervals.push(diff);
    }
    if (intervals.length > 0) {
      const avgInterval = intervals.reduce((acc, v) => acc + v, 0) / intervals.length;
      if (avgInterval > 0) {
        return clampToRange(projectBpm / Math.max(0.25, Math.min(2, avgInterval)));
      }
    }
  }

  return clampToRange(projectBpm);
}

/**
 * Bitwig Clip Menu: Set Event Tempo...
 */
export function setClipEventTempo(
  clip: ArrangerClip,
  eventBpm: number,
  projectBpm: number,
  preserveLength = false
): ArrangerClip {
  const safeEvent = Math.max(20, eventBpm);
  const ratio = Math.max(0.1, Math.min(8, projectBpm / safeEvent));
  const scaled = scaleClipContent(clip, clip.duration * ratio, 'left');
  if (!preserveLength) {
    return {
      ...scaled,
      eventTempo: safeEvent
    };
  }
  return {
    ...scaled,
    duration: clip.duration,
    loopLength: clip.loopLength,
    eventTempo: safeEvent
  };
}

/**
 * Bitwig Clip Menu: Normalize — raises peak note velocity to 127 (or 1.0) and resets scale.
 */
export function normalizeClipVelocity(clip: ArrangerClip): ArrangerClip {
  if (clip.notes.length === 0) {
    return { ...clip, velocityScale: 1.0 };
  }
  const peak = Math.max(...clip.notes.map(n => n.velocity));
  if (peak <= 0) return { ...clip, velocityScale: 1.0 };
  const isNormalizedFloat = peak <= 1.0;
  const targetPeak = isNormalizedFloat ? 1.0 : 127;
  const gain = targetPeak / peak;

  return {
    ...clip,
    velocityScale: 1.0,
    notes: clip.notes.map(n => ({
      ...n,
      velocity: isNormalizedFloat
        ? Math.max(0.05, Math.min(1.0, Number((n.velocity * gain).toFixed(3))))
        : Math.max(1, Math.min(127, Math.round(n.velocity * gain)))
    }))
  };
}

/**
 * Bitwig Clip Menu: Reset Fades.
 */
export function resetClipFades(clip: ArrangerClip): ArrangerClip {
  return {
    ...clip,
    fadeIn: 0,
    fadeOut: 0,
    fadeCurve: 0
  };
}

/**
 * Bitwig Clip Menu: Auto-Fade.
 */
export function applyAutoFadeToClip(clip: ArrangerClip): ArrangerClip {
  const fadeAmt = Math.max(0.25, Math.min(2, Number((clip.duration * 0.15).toFixed(2))));
  return {
    ...clip,
    fadeIn: fadeAmt,
    fadeOut: fadeAmt
  };
}

/**
 * Bitwig Clip Menu: Auto-Crossfade across adjacent or overlapping selected clips.
 */
export function applyAutoCrossfadeAcrossClips(
  clips: ArrangerClip[],
  selectedIds: Set<string>,
  crossfadeBeats = 1
): ArrangerClip[] {
  const xfade = Math.max(0.25, Math.min(2, crossfadeBeats));
  const selectedByTrack = new Map<string, ArrangerClip[]>();

  clips.forEach(c => {
    if (!selectedIds.has(c.id)) return;
    const key = c.trackId || `ch_${c.channel}`;
    const arr = selectedByTrack.get(key) || [];
    arr.push(c);
    selectedByTrack.set(key, arr);
  });

  const updates = new Map<string, Partial<ArrangerClip>>();
  selectedByTrack.forEach(list => {
    const sorted = [...list].sort((a, b) => a.start - b.start);
    for (let i = 0; i < sorted.length - 1; i++) {
      const cur = sorted[i];
      const next = sorted[i + 1];
      if (next.start <= cur.start + cur.duration + xfade) {
        const curPrev = updates.get(cur.id) || {};
        const nextPrev = updates.get(next.id) || {};
        updates.set(cur.id, { ...curPrev, fadeOut: Math.min(cur.duration * 0.5, xfade) });
        updates.set(next.id, { ...nextPrev, fadeIn: Math.min(next.duration * 0.5, xfade) });
      }
    }
  });

  return clips.map(c => (updates.has(c.id) ? { ...c, ...updates.get(c.id) } : c));
}

/**
 * Bitwig Clip Menu: Bounce In Place (Pre-FX) & Bounce — compiles loops, fades,
 * shuffle, offsets, and transpositions into a flat unlooped clip.
 */
export function bounceClipInPlace(
  clip: ArrangerClip,
  mode: 'pre-fx' | 'post-fx'
): ArrangerClip {
  const compiled = compileClipsToTimelineNotes([clip]);
  const stamp = Date.now();
  const bakedNotes: ArrangerMidiNote[] = compiled.map((cn, idx) => ({
    id: `bounced_${stamp}_${idx}`,
    note: cn.note,
    velocity: cn.velocity,
    start: Math.max(0, Math.round((cn.start - clip.start) * 10000) / 10000),
    duration: cn.duration
  }));

  return {
    ...clip,
    id: `clip_bounce_${stamp}_${Math.random().toString(36).substring(2, 5)}`,
    name: `${clip.name} [${mode === 'pre-fx' ? 'Bounce Pre-FX' : 'Bounced'}]`,
    contentOffset: 0,
    loopEnabled: false,
    loopStart: 0,
    loopLength: clip.duration,
    transpose: 0,
    velocityScale: 1.0,
    fadeIn: 0,
    fadeOut: 0,
    fadeCurve: 0,
    shuffle: 0,
    notes: bakedNotes
  };
}

/**
 * Bitwig Clip Menu: Loop Selected Region — computes enclosing [start, end] beats of selected clips.
 */
export function computeLoopRangeForSelectedClips(
  clips: ArrangerClip[],
  selectedIds: Set<string>
): { start: number; end: number } | null {
  const selected = clips.filter(c => selectedIds.has(c.id));
  if (selected.length === 0) return null;
  const start = Math.min(...selected.map(c => c.start));
  const end = Math.max(...selected.map(c => c.start + c.duration));
  if (end <= start) return null;
  return { start, end };
}

