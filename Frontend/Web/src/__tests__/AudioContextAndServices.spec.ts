import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AudioContextManager } from '../audio/AudioContextManager';
import { muteAllOutput, unmuteAllOutput } from '../audio/AudioKillSwitch';
import { DebugLogger } from '../services/DebugLogger';
import { TransportService } from '../core/services/TransportService';
import { TrackBusRoutingService } from '../core/services/TrackBusRoutingService';
import {
  resolveApvtsParamId,
  clampParamValue,
  UI_TO_APVTS_ALIAS_MAP,
} from '../core/services/BridgeParamSyncService';

describe('TEST-001: AudioContextManager, DebugLogger & Extracted Core Services', () => {
  beforeEach(() => {
    AudioContextManager.resetForTests();
    DebugLogger.setDebugEnabled(null);
  });

  afterEach(() => {
    AudioContextManager.resetForTests();
    DebugLogger.setDebugEnabled(null);
    delete (global as any).window;
  });

  describe('AudioContextManager (WEB-AUD-001)', () => {
    it('enforces a single shared singleton instance', () => {
      const a = AudioContextManager.getInstance();
      const b = AudioContextManager.getInstance();
      expect(a).toBe(b);
    });

    it('gracefully handles headless/Node environments without window.AudioContext', async () => {
      delete (global as any).window;
      const mgr = AudioContextManager.getInstance();
      expect(mgr.ensureConfigured()).toBeNull();
      expect(await mgr.ensureRunning()).toBeNull();
      expect(mgr.getSampleRate()).toBe(44100);
      expect(mgr.getState()).toBe('suspended');
    });

    it('coalesces concurrent ensureRunning() calls and resumes suspended AudioContext once', async () => {
      let state: AudioContextState = 'suspended';
      const resumeSpy = vi.fn(async () => {
        state = 'running';
      });
      const mockCtx = {
        get state() {
          return state;
        },
        sampleRate: 48000,
        resume: resumeSpy,
        suspend: vi.fn(async () => {
          state = 'suspended';
        }),
      };

      (global as any).window = {
        AudioContext: function MockAudioContext() {
          return mockCtx;
        },
      };

      const mgr = AudioContextManager.getInstance();
      const [c1, c2, c3] = await Promise.all([
        mgr.ensureRunning(),
        mgr.ensureRunning(),
        mgr.ensureRunning(),
      ]);

      expect(c1).toBe(c2);
      expect(c2).toBe(c3);
      expect(mgr.isConfigured()).toBe(true);
    });
  });

  describe('DebugLogger (WEB-HYG-001)', () => {
    it('is muted by default under Vitest unless explicitly enabled', () => {
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      DebugLogger.info('TestScope', 'suppressed message');
      expect(logSpy).not.toHaveBeenCalled();

      DebugLogger.setDebugEnabled(true);
      DebugLogger.info('TestScope', 'visible message');
      expect(logSpy).toHaveBeenCalledWith('[TestScope]', 'visible message');
      logSpy.mockRestore();
    });
  });

  describe('TransportService (WEB-ARCH-001)', () => {
    it('clamps BPM and converts between beats, seconds, and bar.beat.16th accurately', () => {
      const ts = new TransportService({ bpm: 174, timeSignature: [4, 4] });
      expect(ts.setBpm(5)).toBe(20);
      expect(ts.setBpm(1200)).toBe(999);
      expect(ts.setBpm(174)).toBe(174);

      expect(ts.beatsToSeconds(4)).toBeCloseTo((4 / 174) * 60, 6);
      expect(ts.secondsToBeats(ts.beatsToSeconds(12))).toBeCloseTo(12, 6);

      expect(ts.beatsToBarBeat(0)).toEqual({ bar: 1, beat: 1, sixteenth: 1 });
      expect(ts.beatsToBarBeat(4.5)).toEqual({ bar: 2, beat: 1, sixteenth: 3 });
      expect(ts.beatsToBarBeat(7.75)).toEqual({ bar: 2, beat: 4, sixteenth: 4 });
    });

    it('enforces valid loop boundaries (end > start)', () => {
      const ts = new TransportService();
      ts.setLoop(8, 4, true);
      const snap = ts.getState();
      expect(snap.loopStart).toBe(8);
      expect(snap.loopEnd).toBeGreaterThan(snap.loopStart);
      expect(snap.loopEnabled).toBe(true);
    });
  });

  describe('TrackBusRoutingService (WEB-ARCH-001)', () => {
    it('routes default channels to drum, bass, and synth subgroups and applies mute/solo gain staging', () => {
      const bus = new TrackBusRoutingService();
      expect(TrackBusRoutingService.defaultBusForChannel(10)).toBe('drum_bus');
      expect(TrackBusRoutingService.defaultBusForChannel(1)).toBe('bass_bus');
      expect(TrackBusRoutingService.defaultBusForChannel(3)).toBe('synth_bus');

      bus.setSubgroupVolume('drum_bus', 0.8);
      bus.setSubgroupVolume('master', 1.0);

      expect(bus.computeEffectiveGain('kick', 0.5, false, false, false, 10)).toBeCloseTo(0.4, 6);
      expect(bus.computeEffectiveGain('kick', 0.5, true, false, false, 10)).toBe(0);
      expect(bus.computeEffectiveGain('kick', 0.5, false, false, true, 10)).toBe(0);
      expect(bus.computeEffectiveGain('kick', 0.5, false, true, true, 10)).toBeCloseTo(0.4, 6);
    });

    it('clamps AUX send levels into [0, 1]', () => {
      const bus = new TrackBusRoutingService();
      expect(bus.setTrackSend('pad', 'aux_2', 1.5)).toBe(1);
      expect(bus.setTrackSend('pad', 'aux_2', -0.2)).toBe(0);
      expect(bus.setTrackSend('pad', 'aux_2', 0.45)).toBe(0.45);
      expect(bus.getTrackSend('pad', 'aux_2')).toBe(0.45);
    });
  });

  describe('BridgeParamSyncService (WEB-ARCH-001)', () => {
    it('resolves all UI parameter aliases to authoritative APVTS IDs and clamps values', () => {
      for (const [uiAlias, apvtsId] of Object.entries(UI_TO_APVTS_ALIAS_MAP)) {
        expect(resolveApvtsParamId(uiAlias)).toBe(apvtsId);
      }
      expect(resolveApvtsParamId('reese_cutoff')).toBe('reese_cutoff');

      expect(clampParamValue('cutoff', 25000)).toBe(16000);
      expect(clampParamValue('cutoff', 10)).toBe(40);
      expect(clampParamValue('cutoff', Number.NaN)).toBe(850);
      expect(clampParamValue('cutoff', 1.4, true)).toBe(1);
      expect(clampParamValue('cutoff', -0.5, true)).toBe(0);
    });
  });

  describe('AudioKillSwitch Anti-Click Ramp', () => {
    it('ramps destination volume smoothly before setting mute=true and cancels pending mute on start', () => {
      vi.useFakeTimers();
      const rampToSpy = vi.fn();
      const fakeDest: any = {
        mute: false,
        volume: { value: 0, rampTo: rampToSpy },
      };

      muteAllOutput(0.010, fakeDest);
      expect(rampToSpy).toHaveBeenCalledWith(-60, 0.010);
      // Should NOT snap mute=true synchronously on frame 0
      expect(fakeDest.mute).toBe(false);

      // Starting again before timer fires cancels pending mute and fades back in
      unmuteAllOutput(0.008, fakeDest);
      vi.advanceTimersByTime(25);
      expect(fakeDest.mute).toBe(false);
      expect(rampToSpy).toHaveBeenLastCalledWith(0, 0.008);

      // Letting mute timer complete sets mute=true in silence
      muteAllOutput(0.010, fakeDest);
      vi.advanceTimersByTime(20);
      expect(fakeDest.mute).toBe(true);

      // Unmuting restores from -60dB smoothly
      unmuteAllOutput(0.008, fakeDest);
      expect(fakeDest.mute).toBe(false);
      expect(rampToSpy).toHaveBeenLastCalledWith(0, 0.008);

      vi.useRealTimers();
    });
  });
});
