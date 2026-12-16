import { describe, it, expect, beforeEach } from 'vitest';
import { mixerStateStore } from '../services/MixerStateStore';
import { DEFAULT_CHANNEL_EQ } from '../components/ChannelEqThumbnail';

describe('MixerStateStore (Single Source of Truth)', () => {
  beforeEach(() => {
    mixerStateStore.reset();
  });

  it('persists track EQ across subscribers (simulating tab unmount/remount)', () => {
    const customEq = { ...DEFAULT_CHANNEL_EQ, highGainDb: 4.5, lowGainDb: -3.0, phaseInvert: true };
    mixerStateStore.setTrackEq('track-sub', customEq);

    const restored = mixerStateStore.getTrackEq('track-sub');
    expect(restored.highGainDb).toBe(4.5);
    expect(restored.lowGainDb).toBe(-3.0);
    expect(restored.phaseInvert).toBe(true);
  });

  it('updates aux sends, auto-enables them, and disables unused sends', () => {
    mixerStateStore.ensureTracks([{ id: 'track-snare', channel: 11 }]);
    expect(mixerStateStore.getRouting('track-snare', 11).outputBus).toBe('drum_bus');

    mixerStateStore.updateSend('track-snare', 'aux2', 0.65, 11);
    let r = mixerStateStore.getRouting('track-snare', 11);
    expect(r.sends.aux2).toBe(0.65);
    expect(r.sendsEnabled.aux2).toBe(true);

    mixerStateStore.updateSend('track-snare', 'aux2', 0, 11);
    mixerStateStore.disableAllUnusedSends();
    r = mixerStateStore.getRouting('track-snare', 11);
    expect(r.sendsEnabled.aux2).toBe(false);
  });

  it('persists remotes, recordArm, and notifies subscribers reactively', () => {
    let callCount = 0;
    const unsub = mixerStateStore.subscribe(() => {
      callCount++;
    });

    mixerStateStore.setRemote('track-reese', 0, 0.88);
    expect(mixerStateStore.getRemotes('track-reese')[0]).toBe(0.88);

    expect(mixerStateStore.toggleRecordArm('track-reese')).toBe(true);
    expect(mixerStateStore.toggleRecordArm('track-reese')).toBe(false);
    expect(callCount).toBeGreaterThanOrEqual(4);

    unsub();
  });
});
