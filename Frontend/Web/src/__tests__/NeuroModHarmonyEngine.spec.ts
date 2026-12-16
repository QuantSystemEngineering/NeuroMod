import { describe, it, expect } from 'vitest';
import { NeuroModHarmonyEngine, neuroModHarmonyEngine } from '../core/NeuroModHarmonyEngine';
import { HarmonicContainer } from '../core/SymbolicHarmonicEngine';
import { FACTORY_FIGURES } from '../core/NeuroModHarmonyFigures';

describe('NeuroMod Harmony Music Prototyping Specification', () => {
  const containerFm9: HarmonicContainer = {
    id: 'c1',
    name: 'Fm9',
    startBar: 0,
    lengthBars: 4,
    rootKey: 5, // F
    chordQuality: 'm9',
    scaleMode: 'dorian',
    color: '#10b981'
  };

  const containerEbMaj7: HarmonicContainer = {
    id: 'c2',
    name: 'Ebmaj7',
    startBar: 4,
    lengthBars: 4,
    rootKey: 3, // Eb
    chordQuality: 'maj7',
    scaleMode: 'dorian',
    color: '#8b5cf6'
  };

  it('1. Model Interpretation: Dynamically resolves an abstract Figure against chord tones', () => {
    const figure = FACTORY_FIGURES[0]; // Neurofunk Reese Stutter
    expect(figure).toBeDefined();

    const resolvedFm = neuroModHarmonyEngine.resolveFigureToPitches(figure, containerFm9);
    expect(resolvedFm.length).toBe(figure.notes.length);

    // Degree 1 on Fm9 with octave -1
    // Base chord tone for F on 4th octave = 4*12 + 5 = 53
    // Octave -1 => 41 (F2)
    expect(resolvedFm[0].note).toBe(41);
    expect(resolvedFm[0].velocity).toBe(115);

    // Now re-voice the exact same Figure against Ebmaj7
    const resolvedEb = neuroModHarmonyEngine.resolveFigureToPitches(figure, containerEbMaj7);
    expect(resolvedEb.length).toBe(figure.notes.length);

    // Degree 1 on Ebmaj7 with octave -1
    // Base chord tone for Eb on 4th octave = 4*12 + 3 = 51
    // Octave -1 => 39 (Eb2)
    expect(resolvedEb[0].note).toBe(39);
  });

  it('2. Sub-Bass Root Lock: Forces lowest register voice to pure harmonic root', () => {
    const figure = FACTORY_FIGURES[0];
    const resolvedLocked = neuroModHarmonyEngine.resolveFigureToPitches(figure, containerFm9, {
      bassRootLock: true
    });

    // Sub Octave 2 for Root Key 5 (F) = 2 * 12 + 5 = 29 (F0/F1 mono-safe sub range)
    expect(resolvedLocked[0].note).toBe(29);
  });

  it('3. Figure Recognition: Extracts scale degrees and rhythm from raw MIDI events', () => {
    const rawMidi = [
      { note: 60, start: 0, duration: 1, velocity: 100 }, // C4
      { note: 63, start: 1, duration: 1, velocity: 95 },  // Eb4
      { note: 67, start: 2, duration: 2, velocity: 110 }  // G4
    ];

    const result = neuroModHarmonyEngine.recognizeFigureFromMidi(rawMidi, 'Recognized Test Riff');
    expect(result.confidence).toBeGreaterThan(0.5);
    expect(result.figure.notes.length).toBe(3);
    expect(result.figure.notes[0].start).toBe(0);
    expect(result.figure.notes[1].start).toBe(1);
    expect(result.figure.notes[2].start).toBe(2);
  });

  it('4. Factory Figures Library provides diverse production-ready prototypes', () => {
    expect(FACTORY_FIGURES.length).toBeGreaterThanOrEqual(3);
    const categories = FACTORY_FIGURES.map(f => f.category);
    expect(categories).toContain('bass-riff');
    expect(categories).toContain('arpeggio');
    expect(categories).toContain('pad-voicing');
  });

  it('5. Temporal Voice-Leading: Resolves notes across multiple Arranger harmonic containers', () => {
    // 2 containers: Bar 0-4 (beats 0-16) = Fm9; Bar 4-8 (beats 16-32) = Ebmaj7
    const containers = [containerFm9, containerEbMaj7];

    // Clip starts at beat 0, length 32 beats (8 bars), containing notes in Bar 0 and Bar 5 (beat 20)
    const clipNotes = [
      { id: 'n1', note: 65, start: 0, duration: 2, velocity: 100 },  // F4 (beat 0 -> containerFm9)
      { id: 'n2', note: 65, start: 20, duration: 2, velocity: 100 } // beat 20 -> bar 5 -> containerEbMaj7
    ];

    const resolved = neuroModHarmonyEngine.resolveNotesAcrossContainers(
      clipNotes,
      containers,
      0, // clipStartBeat
      undefined,
      { voiceLeading: 'smooth' },
      'chord-tones'
    );

    expect(resolved.length).toBe(2);
    // In containerFm9 (Fm9: F, Ab, C, Eb, G), note 65 (F4) is root of Fm9 -> snapped to F4 (65)
    expect(resolved[0].note % 12).toBe(5); // F

    // In containerEbMaj7 (Ebmaj7: Eb, G, Bb, D), note 65 is pitch 5 (F). Closest chord tone in Ebmaj7 is G (67) or Eb (63)
    const pc = resolved[1].note % 12;
    // Should snap to an Ebmaj7 chord tone: Eb(3), G(7), Bb(10), D(2)
    expect([3, 7, 10, 2]).toContain(pc);
  });

  it('6. Reverse Chord Extraction: Detects scale and root from clip notes', () => {
    // F minor triad: F4 (65), Ab4 (68), C5 (72)
    const chordNotes = [
      { note: 65, start: 0, duration: 4, velocity: 100 },
      { note: 68, start: 0, duration: 4, velocity: 100 },
      { note: 72, start: 0, duration: 4, velocity: 100 }
    ];

    const result = neuroModHarmonyEngine.recognizeFigureFromMidi(chordNotes, 'Extracted Pad');
    expect(result.detectedKey).toBe(5); // F
    expect(result.detectedMode).toBeDefined();
    expect(result.figure.notes.length).toBe(3);
  });
});


