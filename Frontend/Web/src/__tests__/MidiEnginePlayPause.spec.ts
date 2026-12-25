import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('tone', () => ({
  Transport: {
    bpm: { value: 174 },
    seconds: 0,
    loop: false,
    loopStart: 0,
    loopEnd: 16,
    start: vi.fn(),
    stop: vi.fn(),
    pause: vi.fn(),
    cancel: vi.fn(),
    clear: vi.fn(),
    schedule: vi.fn(() => 1),
    scheduleRepeat: vi.fn(() => 2),
  },
  now: vi.fn(() => 0),
  start: vi.fn(async () => {}),
  getContext: vi.fn(() => ({ state: 'running', rawContext: {} })),
  Gain: vi.fn(() => ({
    toDestination: vi.fn(function (this: unknown) { return this; }),
    gain: { cancelScheduledValues: vi.fn(), setValueAtTime: vi.fn(), rampTo: vi.fn() },
  })),
}));

import { midiEngine } from '../core/MidiEngine';

describe('AUDIO-FIX-003/004: Play / Pause / Resume State Stability', () => {
  beforeEach(() => {
    midiEngine.stop();
  });

  it('1. Preserves currentTime beat position across pause and stop resets to 0', () => {
    midiEngine.setBPM(174);
    midiEngine.setTime(12);
    expect(midiEngine.getTransportState().currentTime).toBe(12);

    midiEngine.pause();
    expect(midiEngine.getTransportState().isPlaying).toBe(false);
    expect(midiEngine.getTransportState().currentTime).toBe(12);

    midiEngine.stop();
    expect(midiEngine.getTransportState().currentTime).toBe(0);
  });

  it('2. Loop region stays consistent across rapid setLoop toggles', () => {
    midiEngine.setLoopRegion(8, 24);
    midiEngine.setLoop(true);
    expect(midiEngine.getTransportState().loopEnabled).toBe(true);
    expect(midiEngine.getTransportState().loopStart).toBe(8);
    expect(midiEngine.getTransportState().loopEnd).toBe(24);

    midiEngine.setLoop(false);
    expect(midiEngine.getTransportState().loopEnabled).toBe(false);
    expect(midiEngine.getTransportState().loopStart).toBe(8);
    expect(midiEngine.getTransportState().loopEnd).toBe(24);
  });
});
