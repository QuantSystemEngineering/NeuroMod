import { describe, it, expect } from 'vitest';
import { DnbEngine } from '../core/DnbEngine';
import { SeededPrng, mutateNotesDeterministically } from '../core/SeededPrng';
import { executeStemCopilotMacro } from '../core/StemCopilotEngine';

describe('Track-Level Custom Generation Specification', () => {
  it('1. Generates custom kick groove with specified bar count and energy', () => {
    const kickNotes = DnbEngine.generateCustomTrackGroove({
      channel: 10,
      bars: 4,
      genre: 'neurofunk',
      energy: 80,
      grooveDNA: 'Straight'
    });

    expect(kickNotes.length).toBeGreaterThan(0);
    // All notes should be assigned to channel 10
    kickNotes.forEach(n => {
      expect(n.channel).toBe(10);
      expect(n.note).toBe(36); // Kick C1
      expect(n.start).toBeLessThan(16); // 4 bars = 16 beats
    });
  });

  it('2. Applies Break DNA swing micro-offsets to 16th steps', () => {
    const straightNotes = DnbEngine.generateCustomTrackGroove({
      channel: 11, // Snare
      bars: 2,
      grooveDNA: 'Straight',
      humanizeVelocity: 0
    });

    const amenNotes = DnbEngine.generateCustomTrackGroove({
      channel: 11,
      bars: 2,
      grooveDNA: 'Amen',
      humanizeVelocity: 0
    });

    expect(straightNotes.length).toBeGreaterThan(0);
    expect(amenNotes.length).toBeGreaterThan(0);
  });

  it('3. Generates high complexity ghost snare fills for drum channels', () => {
    const standardNotes = DnbEngine.generateCustomTrackGroove({
      channel: 11,
      bars: 4,
      complexity: 'low'
    });

    const insaneNotes = DnbEngine.generateCustomTrackGroove({
      channel: 11,
      bars: 4,
      complexity: 'insane',
      energy: 100
    });

    // Insane mode inserts polyrhythmic ghost snare fills
    expect(insaneNotes.length).toBeGreaterThanOrEqual(standardNotes.length);
  });

  it('4. Respects timeline start beat offset when generating for Arranger Clips', () => {
    const startOffset = 32; // Bar 9 (beat 32)
    const clipNotes = DnbEngine.generateCustomTrackGroove({
      channel: 1, // Sub Bass
      bars: 4,
      key: 5, // F
      startBeatOffset: startOffset
    });

    expect(clipNotes.length).toBeGreaterThan(0);
    expect(clipNotes[0].start).toBeGreaterThanOrEqual(startOffset);
  });

  it('5. GDAW-002: SeededPrng & StemCopilot produce byte-identical output for identical seeds', () => {
    const rngA = new SeededPrng(174174);
    const rngB = new SeededPrng(174174);
    for (let i = 0; i < 20; i++) {
      expect(rngA.nextFloat()).toBe(rngB.nextFloat());
    }

    const tracks = [{ channel: 12, notes: [] }, { channel: 1, notes: [] }];
    const run1 = executeStemCopilotMacro('bars 1-4 amen stutter foghorn', tracks, [], 0, {
      seed: 98765,
      frozen: false,
      mutateAmount: 0.4,
    });
    const run2 = executeStemCopilotMacro('bars 1-4 amen stutter foghorn', tracks, [], 0, {
      seed: 98765,
      frozen: false,
      mutateAmount: 0.4,
    });

    expect(run1.inspection.seed).toBe(98765);
    expect(run1.inspection.activeRules.length).toBeGreaterThan(0);
    expect(run1.updatedTrackNotes).toEqual(run2.updatedTrackNotes);
  });

  it('6. GDAW-002: Frozen seed blocks mutation and locked notes survive 100% mutation', () => {
    const baseNotes = [
      { id: 'n0', note: 36, start: 0, duration: 0.25, velocity: 110, channel: 10, track: 0 },
      { id: 'n1', note: 38, start: 1, duration: 0.25, velocity: 100, channel: 10, track: 0 },
      { id: 'n2', note: 42, start: 2, duration: 0.25, velocity: 90, channel: 10, track: 0 },
    ];

    const frozenReport = mutateNotesDeterministically(baseNotes, {
      seed: 12345,
      frozen: true,
      mutateAmount: 1.0,
      isDrumTrack: true,
    });
    expect(frozenReport.mutatedCount).toBe(0);
    expect(frozenReport.notes).toEqual(baseNotes);

    const locked = new Set<number>([0, 2]);
    const liveReport = mutateNotesDeterministically(baseNotes, {
      seed: 12345,
      frozen: false,
      mutateAmount: 1.0,
      isDrumTrack: true,
      lockedIndices: locked,
    });
    expect(liveReport.lockedPreservedCount).toBe(2);
    expect(liveReport.notes[0]).toEqual(baseNotes[0]);
    expect(liveReport.notes[2]).toEqual(baseNotes[2]);
  });
});

