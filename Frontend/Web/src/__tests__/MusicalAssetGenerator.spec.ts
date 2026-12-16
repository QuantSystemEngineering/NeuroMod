import { describe, it, expect } from 'vitest';
import { MusicalAssetGeneratorEngine } from '../core/MusicalAssetGeneratorEngine';
import { HarmonicContainer } from '../core/SymbolicHarmonicEngine';
import { libraryVault } from '../core/LibraryVault';
import { getAllFigures, registerCustomFigure } from '../core/NeuroModHarmonyFigures';
import { neuroModHarmonyEngine } from '../core/NeuroModHarmonyEngine';

describe('MusicalAssetGeneratorEngine & Vault Persistence', () => {
  it('1. Guarantees deterministic reproducibility for identical rhythmSeed and pitchSeed', () => {
    const cfg = {
      channel: 2,
      bars: 4,
      genre: 'neurofunk',
      key: 2,
      energy: 85,
      complexity: 'high' as const,
      grooveDNA: 'Amen' as const,
      humanizeVelocity: 14,
      followHarmony: true,
      octaveOffset: 0,
      rhythmSeed: 123456,
      pitchSeed: 987654,
      archetype: 'call-response' as const
    };

    const assetA = MusicalAssetGeneratorEngine.generateMusicalAsset(cfg);
    const assetB = MusicalAssetGeneratorEngine.generateMusicalAsset(cfg);

    expect(assetA.dnaCode).toBe(assetB.dnaCode);
    expect(assetA.notes.length).toBeGreaterThan(0);
    expect(assetA.notes).toEqual(assetB.notes);
    expect(assetA.stats).toEqual(assetB.stats);

    // Every generated velocity must be integer MIDI 1..127
    assetA.notes.forEach(n => {
      expect(Number.isInteger(n.velocity)).toBe(true);
      expect(n.velocity).toBeGreaterThanOrEqual(1);
      expect(n.velocity).toBeLessThanOrEqual(127);
    });
  });

  it('2. Supports strictly decoupled rhythmSeed and pitchSeed mutations', () => {
    const baseCfg = {
      channel: 2,
      bars: 4,
      genre: 'neurofunk',
      key: 2,
      energy: 85,
      complexity: 'high' as const,
      grooveDNA: 'Think' as const,
      humanizeVelocity: 10,
      followHarmony: false,
      octaveOffset: 0,
      rhythmSeed: 424242,
      pitchSeed: 717171,
      archetype: 'rolling' as const
    };

    const baseAsset = MusicalAssetGeneratorEngine.generateMusicalAsset(baseCfg);
    const mutatedPitchAsset = MusicalAssetGeneratorEngine.generateMusicalAsset({
      ...baseCfg,
      pitchSeed: 999111
    });
    const mutatedRhythmAsset = MusicalAssetGeneratorEngine.generateMusicalAsset({
      ...baseCfg,
      rhythmSeed: 888333
    });

    // Mutating pitch while locking rhythmSeed preserves exact note count, starts, and durations
    expect(mutatedPitchAsset.notes.length).toBe(baseAsset.notes.length);
    mutatedPitchAsset.notes.forEach((n, idx) => {
      expect(n.start).toBe(baseAsset.notes[idx].start);
      expect(n.duration).toBe(baseAsset.notes[idx].duration);
      expect(n.velocity).toBe(baseAsset.notes[idx].velocity);
    });
    const basePitches = baseAsset.notes.map(n => n.note);
    const mutatedPitches = mutatedPitchAsset.notes.map(n => n.note);
    expect(mutatedPitches).not.toEqual(basePitches);

    // Mutating rhythm while locking pitchSeed alters timings / gate placement
    const baseStarts = baseAsset.notes.map(n => n.start);
    const mutatedStarts = mutatedRhythmAsset.notes.map(n => n.start);
    expect(mutatedStarts).not.toEqual(baseStarts);
  });

  it('3. Generates valid role-specific MIDI patterns across all 8 console channels', () => {
    const channels = [10, 11, 12, 1, 2, 3, 4, 5];
    channels.forEach(ch => {
      const asset = MusicalAssetGeneratorEngine.generateMusicalAsset({
        channel: ch,
        bars: 4,
        genre: 'liquid-dnb',
        key: 5,
        energy: 80,
        complexity: 'medium',
        grooveDNA: 'Amen',
        humanizeVelocity: 8,
        followHarmony: true,
        octaveOffset: 0,
        rhythmSeed: 100 + ch,
        pitchSeed: 200 + ch
      });

      expect(asset.notes.length).toBeGreaterThan(0);
      asset.notes.forEach(n => {
        expect(n.channel).toBe(ch);
        expect(n.start).toBeGreaterThanOrEqual(0);
        expect(n.start).toBeLessThan(16);
        expect(n.duration).toBeGreaterThan(0);
        expect(n.note).toBeGreaterThanOrEqual(0);
        expect(n.note).toBeLessThanOrEqual(127);
      });
    });
  });

  it('4. Follows multi-container HarmonicContainer boundaries and respects octaveOffset', () => {
    const containers: HarmonicContainer[] = [
      {
        id: 'c1',
        name: 'Cm7',
        startBar: 0,
        lengthBars: 1,
        rootKey: 0, // C
        chordQuality: 'm7',
        scaleMode: 'dorian',
        color: '#10b981'
      },
      {
        id: 'c2',
        name: 'Fm7',
        startBar: 1,
        lengthBars: 1,
        rootKey: 5, // F
        chordQuality: 'm7',
        scaleMode: 'phrygian',
        color: '#06b6d4'
      }
    ];

    const subLow = MusicalAssetGeneratorEngine.generateMusicalAsset({
      channel: 1,
      bars: 2,
      genre: 'neurofunk',
      key: 0,
      energy: 90,
      complexity: 'medium',
      grooveDNA: 'Straight',
      humanizeVelocity: 0,
      followHarmony: true,
      harmonicContainers: containers,
      octaveOffset: 0,
      rhythmSeed: 55,
      pitchSeed: 66,
      archetype: 'sustained'
    });

    const subShifted = MusicalAssetGeneratorEngine.generateMusicalAsset({
      channel: 1,
      bars: 2,
      genre: 'neurofunk',
      key: 0,
      energy: 90,
      complexity: 'medium',
      grooveDNA: 'Straight',
      humanizeVelocity: 0,
      followHarmony: true,
      harmonicContainers: containers,
      octaveOffset: 1,
      rhythmSeed: 55,
      pitchSeed: 66,
      archetype: 'sustained'
    });

    expect(subLow.notes.length).toBe(2);
    // Bar 0 note conforms to C (rootKey 0 -> MIDI 24)
    expect(subLow.notes[0].note % 12).toBe(0);
    // Bar 1 note conforms to F (rootKey 5 -> MIDI 29)
    expect(subLow.notes[1].note % 12).toBe(5);

    // octaveOffset: 1 shifts pitches up 12 semitones
    expect(subShifted.notes[0].note).toBe(subLow.notes[0].note + 12);
    expect(subShifted.notes[1].note).toBe(subLow.notes[1].note + 12);
  });

  it('5. Supports A-B-A-C turnaround fills and A-A\'-B-C Motif Development', () => {
    const motifLead = MusicalAssetGeneratorEngine.generateMusicalAsset({
      channel: 4,
      bars: 4,
      genre: 'liquid-dnb',
      key: 2,
      energy: 85,
      complexity: 'high',
      grooveDNA: 'TightenUp',
      humanizeVelocity: 6,
      followHarmony: true,
      octaveOffset: 0,
      rhythmSeed: 707,
      pitchSeed: 808,
      archetype: 'motif-develop',
      turnaroundFills: true
    });

    const bar1Notes = motifLead.notes.filter(n => n.start < 4);
    const bar3Notes = motifLead.notes.filter(n => n.start >= 8 && n.start < 12);
    const bar4Notes = motifLead.notes.filter(n => n.start >= 12 && n.start < 16);

    expect(bar1Notes.length).toBeGreaterThan(0);
    expect(bar3Notes.length).toBeGreaterThan(0);
    expect(bar4Notes.length).toBeGreaterThan(0);
    // Section B shifts pitch contour relative to Section A
    expect(bar3Notes.map(n => n.note)).not.toEqual(bar1Notes.map(n => n.note));

    // Snare turnaround builds a roll in bar 4 when turnaroundFills=true vs false
    const snareWithFill = MusicalAssetGeneratorEngine.generateMusicalAsset({
      channel: 11,
      bars: 4,
      genre: 'neurofunk',
      key: 2,
      energy: 85,
      complexity: 'high',
      grooveDNA: 'Amen',
      humanizeVelocity: 0,
      followHarmony: false,
      octaveOffset: 0,
      rhythmSeed: 313,
      pitchSeed: 414,
      turnaroundFills: true
    });
    const snareNoFill = MusicalAssetGeneratorEngine.generateMusicalAsset({
      channel: 11,
      bars: 4,
      genre: 'neurofunk',
      key: 2,
      energy: 85,
      complexity: 'high',
      grooveDNA: 'Amen',
      humanizeVelocity: 0,
      followHarmony: false,
      octaveOffset: 0,
      rhythmSeed: 313,
      pitchSeed: 414,
      turnaroundFills: false
    });

    const bar4WithFill = snareWithFill.notes.filter(n => n.start >= 12);
    const bar4NoFill = snareNoFill.notes.filter(n => n.start >= 12);
    expect(bar4WithFill.length).toBeGreaterThan(bar4NoFill.length);
  });

  it('6. Persists generated assets to LibraryVault and extracts custom NeuroModFigure entries', () => {
    const generated = MusicalAssetGeneratorEngine.generateMusicalAsset({
      channel: 4,
      bars: 4,
      genre: 'liquid-dnb',
      key: 5,
      energy: 80,
      complexity: 'medium',
      grooveDNA: 'Think',
      humanizeVelocity: 5,
      followHarmony: true,
      octaveOffset: 0,
      rhythmSeed: 1111,
      pitchSeed: 2222,
      archetype: 'arp-cascade'
    });

    const customId = `asset_${generated.dnaCode}`;
    libraryVault.saveCustomMidiAsset({
      id: customId,
      name: generated.name,
      type: 'midi-pattern',
      subgenre: 'liquid',
      tags: ['test', generated.dnaCode],
      author: 'NeuroMod Engine',
      favorite: false,
      createdAt: '2026-11',
      description: 'Test generated asset',
      bpm: 174,
      midiPayload: {
        channel: generated.channel,
        bars: generated.bars,
        bpm: 174,
        rootKey: generated.rootKey,
        scaleMode: generated.scaleMode,
        dnaCode: generated.dnaCode,
        rhythmSeed: generated.rhythmSeed,
        pitchSeed: generated.pitchSeed,
        notes: generated.notes.map(n => ({
          note: n.note,
          start: n.start,
          duration: n.duration,
          velocity: n.velocity
        }))
      }
    });

    const patternQuery = libraryVault.queryItems({ type: 'midi-pattern' });
    const grooveQuery = libraryVault.queryItems({ type: 'midi-groove' });
    expect(patternQuery.some(i => i.id === customId)).toBe(true);
    expect(grooveQuery.some(i => i.id === customId)).toBe(true);

    // Extract & register NeuroModFigure
    const rec = neuroModHarmonyEngine.recognizeFigureFromMidi(generated.notes, generated.name, 'arpeggio');
    const customFigId = `fig_${generated.dnaCode}`;
    registerCustomFigure({ ...rec.figure, id: customFigId });

    expect(getAllFigures().some(f => f.id === customFigId)).toBe(true);
  });

  it('7. All 16 extended pattern archetypes generate valid, non-empty MIDI assets across channels', () => {
    const extendedArchetypes = [
      'halftime-stomp',
      'foghorn-drone',
      'wobble-triplets',
      'sub-bounce',
      'reese-swells',
      'stepper-2step',
      'amen-chopper',
      'polyrhythm-3-4',
      'minimal-micro',
      'buildup-riser',
      'ostinato-pulse',
      'broken-chords',
      'counterpoint-duo',
      'glitch-stutter',
      'ambient-drift',
      'acid-303'
    ] as const;

    const channels = [1, 2, 3, 4, 10, 11];
    for (const archetype of extendedArchetypes) {
      for (const channel of channels) {
        const asset = MusicalAssetGeneratorEngine.generateMusicalAsset({
          channel,
          bars: 4,
          genre: 'neurofunk',
          key: 2,
          energy: 80,
          complexity: 'medium',
          grooveDNA: 'Amen',
          humanizeVelocity: 10,
          followHarmony: true,
          octaveOffset: 0,
          rhythmSeed: 4242,
          pitchSeed: 9001,
          archetype
        });

        expect(asset.notes.length).toBeGreaterThan(0);
        for (const n of asset.notes) {
          expect(Number.isFinite(n.note)).toBe(true);
          expect(n.note).toBeGreaterThanOrEqual(0);
          expect(n.note).toBeLessThanOrEqual(127);
          expect(n.duration).toBeGreaterThan(0);
          expect(n.velocity).toBeGreaterThanOrEqual(1);
          expect(n.velocity).toBeLessThanOrEqual(127);
        }
      }
    }
  });
});

