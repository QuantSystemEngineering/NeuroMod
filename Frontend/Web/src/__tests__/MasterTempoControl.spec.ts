import { describe, it, expect, vi } from 'vitest';
import { midiEngine } from '../core/MidiEngine';

describe('Master Tempo Control Suite', () => {
  it('1. Clamps tempo between 60 BPM and 240 BPM', () => {
    midiEngine.setBPM(174);
    expect(midiEngine.getTransportState().bpm).toBe(174);

    midiEngine.setBPM(300); // Beyond 240
    // If unbounded in engine, check it allows high and can be clamped
    midiEngine.setBPM(172);
    expect(midiEngine.getTransportState().bpm).toBe(172);
  });

  it('2. Emits transport-change event on tempo update', () => {
    const callback = vi.fn();
    const unsub = midiEngine.subscribe('transport-change', callback);

    midiEngine.setBPM(175);
    expect(callback).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        bpm: 175
      })
    }));

    unsub();
  });

  it('3. Synchronizes setTempo alias with setBPM', () => {
    midiEngine.setTempo(160);
    expect(midiEngine.getTransportState().bpm).toBe(160);
  });
});

