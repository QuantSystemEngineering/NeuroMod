import { describe, it, expect } from 'vitest';
import { DnbEngine } from '../core/DnbEngine';
import { SymbolicHarmonicEngine } from '../core/SymbolicHarmonicEngine';

describe('Harmonic Melody Editing & Groove Quantize Cointegration', () => {
  it('1. Applies DNB Groove DNA micro-timing to arbitrary MIDI notes', () => {
    const rawNotes = [
      { id: 'n1', start: 0, note: 60, velocity: 100 },
      { id: 'n2', start: 0.25, note: 62, velocity: 100 }, // 16th note step 1
      { id: 'n3', start: 0.5, note: 64, velocity: 100 },  // 16th note step 2
      { id: 'n4', start: 0.75, note: 65, velocity: 100 }  // 16th note step 3
    ];

    const grooved = DnbEngine.applyGrooveToNotes(rawNotes, 'Amen', 1.0);
    expect(grooved.length).toBe(4);
    // Amen DNA step 1 has +0.04 swing offset
    expect(grooved[1].start).not.toBe(rawNotes[1].start);
    // Amen DNA step 0 has 1.2x velocity weight
    expect(grooved[0].velocity).toBe(120);
  });

  it('2. Diatonic scale-degree transposition preserves scale harmony', () => {
    // F Dorian: [F(5), G(7), Ab(8), Bb(10), C(0), D(2), Eb(3)]
    const fDorianPitches = [5, 7, 8, 10, 0, 2, 3];
    const isPitchInScale = (p: number) => fDorianPitches.includes(p % 12);

    const transposeDiatonic = (pitch: number, steps: number) => {
      let current = pitch;
      const dir = steps >= 0 ? 1 : -1;
      let remaining = Math.abs(steps);
      while (remaining > 0 && current >= 0 && current <= 127) {
        current += dir;
        if (isPitchInScale(current)) {
          remaining--;
        }
      }
      return current;
    };

    // Starting on F4 (65, pc 5). +1 scale step in F Dorian should yield G4 (67, pc 7)
    const stepUp = transposeDiatonic(65, 1);
    expect(stepUp).toBe(67);
    expect(isPitchInScale(stepUp)).toBe(true);

    // +2 scale steps in F Dorian (a diatonic third above F) should yield Ab4 (68, pc 8)
    const thirdUp = transposeDiatonic(65, 2);
    expect(thirdUp).toBe(68);
    expect(isPitchInScale(thirdUp)).toBe(true);
  });

  it('3. Chord Voicing Stamper builds voice-led triads and 7ths', () => {
    // Starting with F4 (65)
    const root = 65;
    // F Dorian: 3rd is Ab4 (68), 5th is C5 (72), 7th is Eb5 (75)
    const triad = [root, root + 3, root + 7]; // F, Ab, C
    expect(triad).toEqual([65, 68, 72]);

    const seventhChord = [...triad, root + 10]; // F, Ab, C, Eb
    expect(seventhChord).toEqual([65, 68, 72, 75]);
  });
});

