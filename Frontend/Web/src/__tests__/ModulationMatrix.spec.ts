import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { JuceBridge } from '../services/JuceBridge';
import {
  ModSource,
  ModDestination,
  MOD_SOURCES,
  MOD_DESTINATIONS
} from '../types/ModulationMatrixTypes';

describe('Modulation Matrix & JuceBridge Verification Suite', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    const eventListeners: Record<string, Array<(...args: any[]) => void>> = {};
    (global as any).window = {
      setTimeout: (fn: (...args: any[]) => void, ms: number) => setTimeout(fn, ms),
      clearTimeout: (id: any) => clearTimeout(id),
      addEventListener: (evt: string, cb: (...args: any[]) => void) => {
        if (!eventListeners[evt]) eventListeners[evt] = [];
        eventListeners[evt].push(cb);
      },
      dispatchEvent: (evt: any) => {
        const cbs = eventListeners[evt.type] || [];
        cbs.forEach((cb) => cb(evt));
      }
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (global as any).window;
  });

  it('1. Type & Metadata Parity: 20 sources (incl. Harmony/Audio) and 14 destinations accurately defined', () => {
    expect(MOD_SOURCES.length).toBe(20);
    expect(MOD_DESTINATIONS.length).toBe(14);

    expect(MOD_SOURCES[0].id).toBe(ModSource.None);
    expect(MOD_SOURCES[1].id).toBe(ModSource.LFO1);
    expect(MOD_SOURCES[5].id).toBe(ModSource.MSEG1);
    expect(MOD_SOURCES[7].id).toBe(ModSource.EnvFollower1);
    expect(MOD_SOURCES[9].id).toBe(ModSource.Macro1);
    expect(MOD_SOURCES[16].id).toBe(ModSource.Macro8);

    expect(MOD_DESTINATIONS[0].id).toBe(ModDestination.None);
    expect(MOD_DESTINATIONS[1].id).toBe(ModDestination.ReeseCutoff);
    expect(MOD_DESTINATIONS[6].id).toBe(ModDestination.Sub808PitchDecay);
    expect(MOD_DESTINATIONS[9].id).toBe(ModDestination.VerveWavetablePos);
    expect(MOD_DESTINATIONS[11].id).toBe(ModDestination.DrumPitch);
    expect(MOD_DESTINATIONS[12].id).toBe(ModDestination.MasterFilterCutoff);
  });

  it('2. Simulation Mode: getModMatrixState returns 64 slots with valid structure', async () => {
    (JuceBridge as any).instance = undefined;
    const bridge = JuceBridge.getInstance();

    const state = await bridge.getModMatrixState();
    expect(state).toBeDefined();
    expect(state.length).toBe(64);

    state.forEach((slot, idx) => {
      expect(slot.index).toBe(idx);
      expect(typeof slot.amount).toBe('number');
      expect(typeof slot.enabled).toBe('boolean');
      expect(slot.source).toBeGreaterThanOrEqual(0);
      expect(slot.source).toBeLessThanOrEqual(16);
      expect(slot.destination).toBeGreaterThanOrEqual(0);
      expect(slot.destination).toBeLessThanOrEqual(13);
    });
  });

  it('3. Slot Updates & Bipolar Clamping: setModSlot updates slot in simulation', async () => {
    (JuceBridge as any).instance = undefined;
    const bridge = JuceBridge.getInstance();

    // Update slot 5
    const success = await bridge.setModSlot(
      5,
      ModSource.LFO2,
      ModDestination.ReeseCutoff,
      0.75,
      true
    );
    expect(success).toBe(true);

    const state = await bridge.getModMatrixState();
    expect(state[5].source).toBe(ModSource.LFO2);
    expect(state[5].destination).toBe(ModDestination.ReeseCutoff);
    expect(state[5].amount).toBeCloseTo(0.75, 4);
    expect(state[5].enabled).toBe(true);
  });

  it('4. Slot Clearing: clearModSlot resets single slot to None', async () => {
    (JuceBridge as any).instance = undefined;
    const bridge = JuceBridge.getInstance();

    await bridge.setModSlot(10, ModSource.Macro3, ModDestination.VerveWavetablePos, 0.9, true);
    let state = await bridge.getModMatrixState();
    expect(state[10].source).toBe(ModSource.Macro3);

    const clearSuccess = await bridge.clearModSlot(10);
    expect(clearSuccess).toBe(true);

    state = await bridge.getModMatrixState();
    expect(state[10].source).toBe(ModSource.None);
    expect(state[10].destination).toBe(ModDestination.None);
    expect(state[10].amount).toBe(0.0);
  });

  it('5. Full Reset: resetModMatrix clears all 64 slots', async () => {
    (JuceBridge as any).instance = undefined;
    const bridge = JuceBridge.getInstance();

    // Set several slots
    await bridge.setModSlot(0, ModSource.LFO1, ModDestination.ReeseCutoff, 0.5, true);
    await bridge.setModSlot(20, ModSource.MSEG2, ModDestination.Sub808Drive, -0.4, true);

    const resetSuccess = await bridge.resetModMatrix();
    expect(resetSuccess).toBe(true);

    const state = await bridge.getModMatrixState();
    expect(state.length).toBe(64);
    for (let i = 0; i < 64; ++i) {
      expect(state[i].source).toBe(ModSource.None);
      expect(state[i].destination).toBe(ModDestination.None);
      expect(state[i].amount).toBe(0.0);
    }
  });

  it('6. Native Mode IPC: setModSlot dispatches __juce__invoke with correct payload', async () => {
    let capturedEventName = '';
    let capturedPayload: any = null;
    let completionHandler: any = null;

    (window as any).__JUCE__ = {
      backend: {
        addEventListener: vi.fn((event: string, cb: any) => {
          if (event === '__juce__complete') completionHandler = cb;
        }),
        removeEventListener: vi.fn(),
        emitEvent: vi.fn((eventName: string, payload: any) => {
          capturedEventName = eventName;
          capturedPayload = payload;
          if (completionHandler) {
            setTimeout(() => {
              completionHandler({ promiseId: payload.resultId, result: true });
            }, 10);
          }
        })
      }
    };

    (JuceBridge as any).instance = undefined;
    const bridge = JuceBridge.getInstance();
    expect(bridge.isNative()).toBe(true);

    const promise = bridge.setModSlot(3, ModSource.Macro1, ModDestination.ReeseDrive, -0.6, true);
    expect(capturedEventName).toBe('__juce__invoke');
    expect(capturedPayload.name).toBe('setModSlot');
    expect(capturedPayload.params).toEqual([3, ModSource.Macro1, ModDestination.ReeseDrive, -0.6, true]);

    vi.advanceTimersByTime(20);
    const result = await promise;
    expect(result).toBe(true);
  });
});
