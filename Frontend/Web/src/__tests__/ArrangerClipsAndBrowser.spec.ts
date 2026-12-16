import { describe, it, expect } from 'vitest';
import {
  ArrangerClip,
  ArrangerMidiNote,
  compileClipsToTimelineNotes,
  buildClipsFromTracks,
  removeClipsAndGetAffected,
  syncEditedTrackNotesToClips,
  groupTrackNotesIntoClips,
  groupNotesAcrossTracks,
  groupSelectedNotesIntoClip
} from '../types/ArrangerClipTypes';
import { libraryVault } from '../core/LibraryVault';

describe('Bitwig Studio Arranger Clips & Browser Panel Specification', () => {
  it('1. Compiles single looping ArrangerClip into repeated timeline events', () => {
    const testNotes: ArrangerMidiNote[] = [
      { id: 'n1', note: 60, velocity: 100, start: 0, duration: 2 },
      { id: 'n2', note: 64, velocity: 90, start: 2, duration: 2 }
    ];

    const clip: ArrangerClip = {
      id: 'clip_lead_1',
      name: 'Neuro Lead Hook',
      trackId: 'track_lead',
      channel: 3,
      color: '#44ff44',
      start: 0,           // Starts at Beat 0
      duration: 8,        // Visible 8 beats (2 bars)
      contentOffset: 0,
      loopEnabled: true,
      loopStart: 0,
      loopLength: 4,      // 4-beat loop length (1 bar)
      transpose: 0,
      velocityScale: 1.0,
      muted: false,
      notes: testNotes
    };

    const compiled = compileClipsToTimelineNotes([clip]);

    // 8 beats duration with 4 beat loop length => exactly 2 iterations of 2 notes = 4 notes
    expect(compiled.length).toBe(4);

    // Iteration 0
    expect(compiled[0].start).toBe(0);
    expect(compiled[0].note).toBe(60);
    expect(compiled[1].start).toBe(2);
    expect(compiled[1].note).toBe(64);

    // Iteration 1 (offset by loopLength = 4)
    expect(compiled[2].start).toBe(4);
    expect(compiled[2].note).toBe(60);
    expect(compiled[3].start).toBe(6);
    expect(compiled[3].note).toBe(64);
  });

  it('2. Correctly applies Transposition and Velocity Scaling in Clip Inspector', () => {
    const testNotes: ArrangerMidiNote[] = [
      { id: 'n1', note: 48, velocity: 100, start: 0, duration: 1 }
    ];

    const clip: ArrangerClip = {
      id: 'clip_bass_1',
      name: 'Reese Bass',
      trackId: 'track_bass',
      channel: 2,
      color: '#4444ff',
      start: 4,           // Starts at bar 2 (beat 4)
      duration: 4,
      contentOffset: 0,
      loopEnabled: false,
      loopStart: 0,
      loopLength: 4,
      transpose: 7,       // Fifth transposition (+7 st)
      velocityScale: 0.5, // 50% velocity
      muted: false,
      notes: testNotes
    };

    const compiled = compileClipsToTimelineNotes([clip]);
    expect(compiled.length).toBe(1);
    expect(compiled[0].start).toBe(4);
    expect(compiled[0].note).toBe(55); // 48 + 7
    expect(compiled[0].velocity).toBe(50); // 100 * 0.5
  });

  it('3. Suppresses notes when Clip is Muted', () => {
    const testNotes: ArrangerMidiNote[] = [
      { id: 'n1', note: 36, velocity: 120, start: 0, duration: 1 }
    ];

    const clip: ArrangerClip = {
      id: 'clip_mute_1',
      name: 'Muted Kick',
      trackId: 'track_drums',
      channel: 1,
      color: '#ff4444',
      start: 0,
      duration: 16,
      contentOffset: 0,
      loopEnabled: true,
      loopStart: 0,
      loopLength: 4,
      transpose: 0,
      velocityScale: 1.0,
      muted: true,
      notes: testNotes
    };

    const compiled = compileClipsToTimelineNotes([clip]);
    expect(compiled.length).toBe(0);
  });

  it('4. Bitwig Library Browser items are indexed and searchable', () => {
    const allItems = libraryVault.getAllItems();
    expect(allItems.length).toBeGreaterThan(0);

    const midiGrooves = libraryVault.queryItems({ type: 'midi-pattern' as any });
    expect(midiGrooves.length).toBeGreaterThan(0);
    expect(midiGrooves[0].midiPayload).toBeDefined();

    const sampleKits = libraryVault.queryItems({ type: 'sample-kit' });
    expect(sampleKits.length).toBeGreaterThan(0);
    expect(sampleKits[0].kitPayload).toBeDefined();
  });

  it('5. Preserves newly added clips alongside existing clips and compiles track notes', () => {
    const initialClips = buildClipsFromTracks([
      {
        id: 'trk_1',
        name: 'Kick',
        channel: 10,
        color: '#ef4444',
        notes: [{ id: 'k1', note: 36, velocity: 120, start: 0, duration: 0.25 }]
      }
    ]);
    expect(initialClips.length).toBe(1);

    const newClip: ArrangerClip = {
      id: 'clip_gen_2',
      name: 'Kick [Gen neurofunk]',
      trackId: 'trk_1',
      channel: 10,
      color: '#ef4444',
      start: 16,
      duration: 16,
      contentOffset: 0,
      loopEnabled: false,
      loopStart: 0,
      loopLength: 16,
      transpose: 0,
      velocityScale: 1.0,
      muted: false,
      notes: [{ id: 'k2', note: 36, velocity: 118, start: 2.5, duration: 0.25 }]
    };

    const projectClips = [...initialClips, newClip];
    const compiled = compileClipsToTimelineNotes(projectClips);

    expect(projectClips.length).toBe(2);
    expect(compiled.length).toBe(2);
    expect(compiled[0].start).toBe(0);
    expect(compiled[1].start).toBe(18.5); // clip.start(16) + note.start(2.5)
  });

  it('6. Deletes selected clip(s) and removes their notes from compiled timeline', () => {
    const clipA: ArrangerClip = {
      id: 'c_a',
      name: 'Clip A',
      trackId: 'trk_bass',
      channel: 2,
      color: '#6366f1',
      start: 0,
      duration: 16,
      contentOffset: 0,
      loopEnabled: false,
      loopStart: 0,
      loopLength: 16,
      transpose: 0,
      velocityScale: 1.0,
      muted: false,
      notes: [{ id: 'na', note: 38, velocity: 110, start: 0, duration: 1 }]
    };
    const clipB: ArrangerClip = {
      ...clipA,
      id: 'c_b',
      name: 'Clip B',
      start: 16,
      notes: [{ id: 'nb', note: 41, velocity: 115, start: 4, duration: 1 }]
    };

    const { remainingClips, affectedTrackIds, affectedChannels } = removeClipsAndGetAffected(
      [clipA, clipB],
      new Set(['c_b'])
    );

    expect(remainingClips.length).toBe(1);
    expect(remainingClips[0].id).toBe('c_a');
    expect(affectedTrackIds.has('trk_bass')).toBe(true);
    expect(affectedChannels.has(2)).toBe(true);

    const remainingCompiled = compileClipsToTimelineNotes(remainingClips);
    expect(remainingCompiled.length).toBe(1);
    expect(remainingCompiled[0].clipId).toBe('c_a');
  });

  it('7. Syncs MIDI Editor note edits back into matching ArrangerClips without resetting other clips', () => {
    const trackObj = {
      id: 'trk_lead',
      name: 'Lead',
      channel: 4,
      color: '#06b6d4',
      notes: [] as any[]
    };
    const clip1: ArrangerClip = {
      id: 'lead_c1',
      name: 'Part 1',
      trackId: 'trk_lead',
      channel: 4,
      color: '#06b6d4',
      start: 0,
      duration: 16,
      contentOffset: 0,
      loopEnabled: false,
      loopStart: 0,
      loopLength: 16,
      transpose: 0,
      velocityScale: 1.0,
      muted: false,
      notes: [{ id: 'l1', note: 60, velocity: 100, start: 1, duration: 1 }]
    };
    const clip2: ArrangerClip = {
      id: 'lead_c2',
      name: 'Part 2',
      trackId: 'trk_lead',
      channel: 4,
      color: '#06b6d4',
      start: 16,
      duration: 16,
      contentOffset: 0,
      loopEnabled: false,
      loopStart: 0,
      loopLength: 16,
      transpose: 0,
      velocityScale: 1.0,
      muted: false,
      notes: [{ id: 'l2', note: 67, velocity: 105, start: 2, duration: 1 }]
    };

    // User adds a new note in MIDI Editor inside clip2 range (beat 20 = 16 + 4)
    const editedTimelineNotes = [
      { id: 'l1', note: 60, velocity: 100, start: 1, duration: 1 },
      { id: 'l2', note: 67, velocity: 105, start: 18, duration: 1 },
      { id: 'l3', note: 72, velocity: 112, start: 20, duration: 0.5 }
    ];

    const updatedClips = syncEditedTrackNotesToClips(
      [clip1, clip2],
      trackObj,
      6,
      editedTimelineNotes,
      'lead_c2'
    );

    expect(updatedClips.length).toBe(2);
    expect(updatedClips[0].notes.length).toBe(1);
    expect(updatedClips[1].notes.length).toBe(2);
    expect(updatedClips[1].notes[1].start).toBe(4); // 20 - clip2.start(16)
    expect(updatedClips[1].notes[1].note).toBe(72);
  });

  it('8. Groups flat MIDI notes into bar-aligned, auto-phrase, and section ArrangerClips cleanly', () => {
    const bassTrack = {
      id: 'trk_sub',
      name: 'Sub Bass',
      channel: 1,
      color: '#3b82f6',
      notes: [
        { id: 's1', note: 36, velocity: 120, start: 0, duration: 1 },
        { id: 's2', note: 38, velocity: 110, start: 2, duration: 1 },
        // Silence gap >= 2 beats before phrase 2 at beat 8 (Bar 3)
        { id: 's3', note: 41, velocity: 115, start: 8.5, duration: 1.5 },
        { id: 's4', note: 43, velocity: 112, start: 18, duration: 2 }
      ]
    };

    // 1-bar grouping: notes at beats 0 & 2 -> Bar 1 (0..4), beat 8.5 -> Bar 3 (8..12), beat 18 -> Bar 5 (16..20)
    const oneBarClips = groupTrackNotesIntoClips(bassTrack, 3, '1-bar');
    expect(oneBarClips.length).toBe(3);
    expect(oneBarClips[0].start).toBe(0);
    expect(oneBarClips[0].duration).toBe(4);
    expect(oneBarClips[1].start).toBe(8);
    expect(oneBarClips[1].notes[0].start).toBe(0.5);
    expect(oneBarClips[2].start).toBe(16);
    expect(oneBarClips[2].notes[0].start).toBe(2);

    // Round-trip compilation must preserve exact timeline note starts & pitches
    const compiled1Bar = compileClipsToTimelineNotes(oneBarClips);
    expect(compiled1Bar.map(n => [n.note, n.start])).toEqual([
      [36, 0],
      [38, 2],
      [41, 8.5],
      [43, 18]
    ]);

    // 2-bar & 4-bar grouping
    const twoBarClips = groupTrackNotesIntoClips(bassTrack, 3, '2-bars');
    expect(twoBarClips.length).toBe(3); // [0..8), [8..16), [16..24)
    const fourBarClips = groupTrackNotesIntoClips(bassTrack, 3, '4-bars');
    expect(fourBarClips.length).toBe(2); // [0..16), [16..32)

    // Auto-phrase gap detection (>= 2 beats gap splits [s1,s2], [s3], [s4])
    const phraseClips = groupTrackNotesIntoClips(bassTrack, 3, 'auto-phrase');
    expect(phraseClips.length).toBe(3);
    const compiledPhrases = compileClipsToTimelineNotes(phraseClips);
    expect(compiledPhrases.length).toBe(4);
    expect(compiledPhrases[2].start).toBe(8.5);
    expect(compiledPhrases[3].start).toBe(18);

    // Sections grouping
    const sectionClips = groupTrackNotesIntoClips(bassTrack, 3, 'sections', {
      sections: [
        { name: 'Intro', startBar: 0, bars: 2 },
        { name: 'Drop', startBar: 2, bars: 4 }
      ]
    });
    expect(sectionClips.length).toBe(2);
    expect(sectionClips[0].name).toContain('Intro');
    expect(sectionClips[1].name).toContain('Drop');

    // Scoped groupNotesAcrossTracks replaces only target track clips
    const otherClip: ArrangerClip = {
      id: 'keep_kick',
      name: 'Kick Keep',
      trackId: 'trk_kick',
      channel: 10,
      color: '#ef4444',
      start: 0,
      duration: 16,
      contentOffset: 0,
      loopEnabled: false,
      loopStart: 0,
      loopLength: 16,
      transpose: 0,
      velocityScale: 1,
      muted: false,
      notes: []
    };
    const scopedResult = groupNotesAcrossTracks([otherClip], [bassTrack], '4-bars', {
      targetTrackId: 'trk_sub'
    });
    expect(scopedResult.some(c => c.id === 'keep_kick')).toBe(true);
    expect(scopedResult.length).toBe(3);
  });

  it('9. Groups selected note IDs or time range into a new clip while preserving unselected notes', () => {
    const track = {
      id: 'trk_lead',
      name: 'Lead',
      channel: 4,
      color: '#06b6d4',
      notes: [
        { id: 'n1', note: 60, velocity: 100, start: 0, duration: 1 },
        { id: 'n2', note: 64, velocity: 105, start: 8, duration: 1 },
        { id: 'n3', note: 67, velocity: 110, start: 9, duration: 1 },
        { id: 'n4', note: 72, velocity: 115, start: 20, duration: 1 }
      ]
    };

    const res = groupSelectedNotesIntoClip([], [track], new Set(['n2', 'n3']));
    expect(res.createdClips.length).toBe(1);
    expect(res.createdClips[0].start).toBe(8);
    expect(res.createdClips[0].notes.length).toBe(2);
    expect(res.affectedTrackIds.has('trk_lead')).toBe(true);

    // Compiled timeline preserves all 4 notes (selected grouped clip + remaining notes)
    const compiled = compileClipsToTimelineNotes(res.nextClips).sort((a, b) => a.start - b.start);
    expect(compiled.map(n => n.note)).toEqual([60, 64, 67, 72]);

    // Time range selection fallback when selectedNoteIds is empty
    const rangeRes = groupSelectedNotesIntoClip([], [track], new Set(), { start: 8, end: 12 }, 'trk_lead');
    expect(rangeRes.createdClips.length).toBe(1);
    expect(rangeRes.createdClips[0].notes.length).toBe(2);
  });
});
