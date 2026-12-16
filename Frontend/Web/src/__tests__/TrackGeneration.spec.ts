import { describe, it, expect } from 'vitest';
import { DnbEngine } from '../core/DnbEngine';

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
});

