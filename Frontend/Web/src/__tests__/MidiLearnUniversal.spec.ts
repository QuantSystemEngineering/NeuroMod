import { describe, it, expect, beforeEach } from 'vitest';
import { applyMappingCurve, midiLearnService } from '../services/MidiLearnService';

describe('P9: Universal MIDI Learn & Controller Mapping Engine', () => {
  beforeEach(() => {
    midiLearnService.clearAllMappings();
    midiLearnService.setMapMode(false);
  });

  it('1. Arms and learns a CC binding, then dispatches scaled values', () => {
    let lastVal = -1;
    midiLearnService.armLearn('reese_cutoff', 'Reese Cutoff', (v) => {
      lastVal = v;
    }, { module: 'Instruments' });

    midiLearnService.handleIncomingMidi('cc', 0, 74, 0.5);
    expect(lastVal).toBeCloseTo(0.5, 4);

    const mapping = midiLearnService.getMappingForTarget('reese_cutoff');
    expect(mapping).toBeDefined();
    expect(mapping?.cc).toBe(74);
    expect(mapping?.module).toBe('Instruments');
  });

  it('2. Applies Min/Max range, Invert, Log, and Exp curves accurately', () => {
    expect(applyMappingCurve(0.5, { min: 0.2, max: 0.8, invert: false, curve: 'linear' })).toBeCloseTo(0.5, 4);
    expect(applyMappingCurve(0.0, { min: 0.2, max: 0.8, invert: true, curve: 'linear' })).toBeCloseTo(0.8, 4);
    expect(applyMappingCurve(0.25, { min: 0, max: 1, invert: false, curve: 'log' })).toBeCloseTo(0.5, 4);
    expect(applyMappingCurve(0.5, { min: 0, max: 1, invert: false, curve: 'exp' })).toBeCloseTo(0.25, 4);
  });

  it('3. Supports MIDI Note-On toggle mode for buttons (Play/Freeze/Mute)', () => {
    const received: number[] = [];
    midiLearnService.armLearn('chaos_freeze', 'Chaos Freeze', (v) => received.push(v), {
      module: 'Modulation',
      mode: 'toggle',
    });

    midiLearnService.handleIncomingMidi('note', 0, 36, 1.0); // Binds + toggles ON (1)
    midiLearnService.handleIncomingMidi('note', 0, 36, 1.0); // Toggles OFF (0)
    expect(received).toEqual([1, 0]);
  });

  it('4. Exports and imports open .nmmidi.json controller presets cleanly', () => {
    midiLearnService.armLearn('sub808_drive', 'Sub 808 Drive', () => {}, { module: 'Instruments' });
    midiLearnService.handleIncomingMidi('cc', 1, 21, 0.75);
    midiLearnService.updateMapping('sub808_drive', { min: 0.1, max: 0.9, invert: true, curve: 'exp' });

    const json = midiLearnService.exportMappingsJson();
    midiLearnService.clearAllMappings();
    expect(midiLearnService.getMappings().length).toBe(0);

    const imported = midiLearnService.importMappingsJson(json);
    expect(imported).toBe(1);
    const restored = midiLearnService.getMappingForTarget('sub808_drive');
    expect(restored?.cc).toBe(21);
    expect(restored?.invert).toBe(true);
    expect(restored?.curve).toBe('exp');
  });
});
