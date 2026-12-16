import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { JuceBridge, DawTransportState, PluginParameters, TelemetryFrame } from '../../services/JuceBridge';
import { JuceBridge as CoreJuceBridge } from '../../core/JuceBridge';

// Setup browser-like window environment in Node
const eventTarget = new EventTarget();
const mockWindow: any = {
  setTimeout: (...args: any[]) => (globalThis as any).setTimeout(...args),
  clearTimeout: (...args: any[]) => (globalThis as any).clearTimeout(...args),
  setInterval: (...args: any[]) => (globalThis as any).setInterval(...args),
  clearInterval: (...args: any[]) => (globalThis as any).clearInterval(...args),
  addEventListener: eventTarget.addEventListener.bind(eventTarget),
  removeEventListener: eventTarget.removeEventListener.bind(eventTarget),
  dispatchEvent: eventTarget.dispatchEvent.bind(eventTarget),
  CustomEvent: globalThis.CustomEvent,
};
(globalThis as any).window = mockWindow;

describe('JuceBridge Adversarial Stress & Protocol Verification Suite', () => {
  beforeEach(() => {
    vi.useRealTimers();
    delete mockWindow.__JUCE__;
    const bridge = JuceBridge.getInstance();
    (bridge as any).lastPromiseId = 0;
    (bridge as any).promises.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete mockWindow.__JUCE__;
  });

  // =========================================================================
  // SECTION 1: Architectural Invariants & Singleton / Re-export Parity
  // =========================================================================
  describe('1. Architectural Invariants & Parity', () => {
    it('1.1 should enforce singleton across calls and across services/core re-export', () => {
      const bridgeFromService = JuceBridge.getInstance();
      const bridgeFromCore = CoreJuceBridge.getInstance();

      expect(bridgeFromService).toBeDefined();
      expect(bridgeFromCore).toBeDefined();
      expect(bridgeFromService).toBe(bridgeFromCore);
    });

    it('1.2 should detect standalone environment when window.__JUCE__ is absent', () => {
      delete mockWindow.__JUCE__;
      const bridge = JuceBridge.getInstance();
      (bridge as any).detectEnvironment();
      expect(bridge.isNative()).toBe(false);
    });
  });

  // =========================================================================
  // SECTION 2: Standalone Simulation Mode Robustness
  // =========================================================================
  describe('2. Standalone Simulation Mode Fallbacks', () => {
    let bridge: JuceBridge;

    beforeEach(() => {
      delete mockWindow.__JUCE__;
      bridge = JuceBridge.getInstance();
      (bridge as any).isNativeAvailable = false;
    });

    it('2.1 should resolve getPluginParameters with default state without throwing', async () => {
      const params = await bridge.getPluginParameters();
      expect(params).toBeDefined();
      expect(params.tempo).toBe(174);
      expect(params.complexity).toBe(0.5);
      expect(params.swing).toBe(0.0);
    });

    it('2.2 should allow setting and retrieving plugin parameters in simulation', async () => {
      const setResult = await bridge.setParameter('tempo', 178);
      expect(setResult).toBe(true);

      const params = await bridge.getPluginParameters();
      expect(params.tempo).toBe(178);
    });

    it('2.3 should resolve getDawTransportState with valid structure', async () => {
      const transport = await bridge.getDawTransportState();
      expect(transport).toBeDefined();
      expect(transport.bpm).toBe(174);
      expect(typeof transport.isPlaying).toBe('boolean');
      expect(typeof transport.samplePosition).toBe('number');
      expect(typeof transport.currentBar).toBe('number');
      expect(typeof transport.currentBeat).toBe('number');
    });

    it('2.4 should resolve noteOn and noteOff in simulation mode', async () => {
      const noteOnRes = await bridge.triggerNativeNote(1, 60, 0.85);
      expect(noteOnRes).toBe(true);

      const noteOffRes = await bridge.triggerNativeNoteOff(1, 60);
      expect(noteOffRes).toBe(true);

      const noteOffWithVelRes = await bridge.triggerNativeNoteOff(1, 60, 0.2);
      expect(noteOffWithVelRes).toBe(true);
    });

    it('2.5 should handle window maximize toggle in simulation mode', async () => {
      const initialMax = await bridge.isWindowMaximized();
      const toggleRes = await bridge.toggleMaximizeWindow();
      expect(toggleRes).toBe(true);
      const afterMax = await bridge.isWindowMaximized();
      expect(afterMax).toBe(!initialMax);
    });

    it('2.6 should resolve workflow hooks (syncTimeline, connectReaper, triggerComposition)', async () => {
      expect(await bridge.syncTimeline([{ id: 'track-1', notes: [] }])).toBe(true);
      expect(await bridge.syncArrangeGridToNative([{ id: 'track-1' }])).toBe(true);
      expect(await bridge.connectReaper()).toBe(true);
      expect(await bridge.triggerComposition()).toBe(true);
    });

    it('2.7 should resolve telemetry frame with valid 512 FFT bins in simulation', async () => {
      const telem = await bridge.requestTelemetry();
      expect(telem).toBeDefined();
      expect(typeof telem.peakMasterL).toBe('number');
      expect(typeof telem.peakMasterR).toBe('number');
      expect(Array.isArray(telem.peakBuses)).toBe(true);
      expect(telem.peakBuses.length).toBe(8);
      expect(Array.isArray(telem.fftBins)).toBe(true);
      expect(telem.fftBins.length).toBe(512);
    });

    it('2.8 should stream simulated telemetry via on() and clean up on unsubscribe', async () => {
      vi.useFakeTimers();
      let frameCount = 0;
      let lastFrame: TelemetryFrame | null = null;

      const unsubscribe = bridge.on('telemetry', (frame: TelemetryFrame) => {
        frameCount++;
        lastFrame = frame;
      });

      expect(frameCount).toBe(0);
      vi.advanceTimersByTime(110);
      expect(frameCount).toBeGreaterThanOrEqual(2);
      expect(lastFrame).toBeDefined();
      expect(lastFrame!.fftBins.length).toBe(512);

      const countBeforeUnsub = frameCount;
      unsubscribe();
      vi.advanceTimersByTime(200);
      expect(frameCount).toBe(countBeforeUnsub);
      vi.useRealTimers();
    });

    it('2.9 should handle logToNative without throwing', () => {
      expect(() => bridge.logToNative('Adversarial stress log test')).not.toThrow();
    });

    it('2.10 should resolve arbitrary unknown functions gracefully in simulation', async () => {
      const res = await (bridge as any).invoke('nonExistentNativeMethod', 1, 2, 3);
      expect(res).toBe(true);
    });
  });

  // =========================================================================
  // SECTION 3: JUCE 8 IPC Protocol, Integer resultId & Wrapping
  // =========================================================================
  describe('3. JUCE 8 IPC Protocol & Integer resultId Behavior', () => {
    let bridge: JuceBridge;
    let mockBackend: {
      addEventListener: any;
      removeEventListener: any;
      emitEvent: any;
      listeners: Map<string, Array<(data: any) => void>>;
      emittedEvents: Array<{ event: string; data: any }>;
    };

    beforeEach(() => {
      mockBackend = {
        listeners: new Map(),
        emittedEvents: [],
        addEventListener: vi.fn((event: string, cb: (data: any) => void) => {
          if (!mockBackend.listeners.has(event)) {
            mockBackend.listeners.set(event, []);
          }
          mockBackend.listeners.get(event)!.push(cb);
          return { event, cb };
        }),
        removeEventListener: vi.fn(),
        emitEvent: vi.fn((event: string, data: any) => {
          mockBackend.emittedEvents.push({ event, data });
        })
      };

      mockWindow.__JUCE__ = { backend: mockBackend };
      bridge = JuceBridge.getInstance();
      (bridge as any).isNativeAvailable = true;
      (bridge as any).lastPromiseId = 0;
      (bridge as any).promises.clear();
      (bridge as any).setupEventListeners();
    });

    it('3.1 should emit __juce__invoke with integer resultId and correct structure', async () => {
      const invokePromise = bridge.invoke('testMethod', 'paramA', 42);

      expect(mockBackend.emitEvent).toHaveBeenCalledTimes(1);
      const emitted = mockBackend.emittedEvents[0];
      expect(emitted.event).toBe('__juce__invoke');
      expect(emitted.data.name).toBe('testMethod');
      expect(emitted.data.params).toEqual(['paramA', 42]);
      expect(typeof emitted.data.resultId).toBe('number');
      expect(Number.isInteger(emitted.data.resultId)).toBe(true);
      expect(Number.isSafeInteger(emitted.data.resultId)).toBe(true);

      // Simulate native completion
      const completeListeners = mockBackend.listeners.get('__juce__complete') || [];
      expect(completeListeners.length).toBeGreaterThan(0);
      completeListeners.forEach(cb => cb({ promiseId: emitted.data.resultId, result: 'successResponse' }));

      const res = await invokePromise;
      expect(res).toBe('successResponse');
    });

    it('3.2 should increment resultId monotonically across sequential invocations', async () => {
      const ids: number[] = [];

      for (let i = 0; i < 10; i++) {
        const p = bridge.invoke(`func_${i}`);
        const lastEmitted = mockBackend.emittedEvents[mockBackend.emittedEvents.length - 1];
        ids.push(lastEmitted.data.resultId);
        // Complete immediately
        const completeListeners = mockBackend.listeners.get('__juce__complete') || [];
        completeListeners.forEach(cb => cb({ promiseId: lastEmitted.data.resultId, result: i }));
        await p;
      }

      for (let i = 0; i < ids.length; i++) {
        expect(ids[i]).toBe(i);
        expect(Number.isInteger(ids[i])).toBe(true);
      }
    });

    it('3.3 stress test: integer safety under heavy call volume (10,000 invocations)', () => {
      const startId = (bridge as any).lastPromiseId;
      const testVolume = 10000;

      for (let i = 0; i < testVolume; i++) {
        const promiseId = (bridge as any).lastPromiseId++;
        expect(Number.isInteger(promiseId)).toBe(true);
        expect(Number.isSafeInteger(promiseId)).toBe(true);
      }

      const endId = (bridge as any).lastPromiseId;
      expect(endId).toBe(startId + testVolume);
      expect(Number.isSafeInteger(endId)).toBe(true);
    });

    it('3.4 adversarial challenge: resultId counter wrapping and boundary behavior', () => {
      // In JS, numbers lose precision beyond Number.MAX_SAFE_INTEGER (2^53 - 1 = 9007199254740991).
      // Here we empirically test the behavior when approaching and exceeding MAX_SAFE_INTEGER.
      const initialId = Number.MAX_SAFE_INTEGER - 1;
      (bridge as any).lastPromiseId = initialId;

      const id1 = (bridge as any).lastPromiseId++;
      expect(id1).toBe(Number.MAX_SAFE_INTEGER - 1);
      expect(Number.isSafeInteger(id1)).toBe(true);

      const id2 = (bridge as any).lastPromiseId++;
      expect(id2).toBe(Number.MAX_SAFE_INTEGER);
      expect(Number.isSafeInteger(id2)).toBe(true);

      // Past MAX_SAFE_INTEGER:
      const id3 = (bridge as any).lastPromiseId++;
      expect(id3).toBe(Number.MAX_SAFE_INTEGER + 1);
      // Beyond MAX_SAFE_INTEGER, JS float loses increment precision:
      const id4 = (bridge as any).lastPromiseId++;
      // Demonstrates lack of explicit integer wrap-around (e.g., modulo 0x7FFFFFFF or reset to 0)
      const didWrap = (bridge as any).lastPromiseId < Number.MAX_SAFE_INTEGER;
      expect(didWrap).toBe(false); // Confirms current implementation does not wrap
    });

    it('3.5 should support out-of-order completions from native side', async () => {
      const p0 = bridge.invoke('call0');
      const p1 = bridge.invoke('call1');
      const p2 = bridge.invoke('call2');

      const id0 = mockBackend.emittedEvents[0].data.resultId;
      const id1 = mockBackend.emittedEvents[1].data.resultId;
      const id2 = mockBackend.emittedEvents[2].data.resultId;

      const completeListeners = mockBackend.listeners.get('__juce__complete') || [];

      // Complete in reverse order: 2, then 0, then 1
      completeListeners.forEach(cb => cb({ promiseId: id2, result: 'result2' }));
      const r2 = await p2;
      expect(r2).toBe('result2');

      completeListeners.forEach(cb => cb({ promiseId: id0, result: 'result0' }));
      const r0 = await p0;
      expect(r0).toBe('result0');

      completeListeners.forEach(cb => cb({ promiseId: id1, result: 'result1' }));
      const r1 = await p1;
      expect(r1).toBe('result1');

      // Verify all promises were cleanly evicted
      expect((bridge as any).promises.size).toBe(0);
    });

    it('3.6 should safely ignore duplicate or unknown completion IDs without errors', () => {
      const completeListeners = mockBackend.listeners.get('__juce__complete') || [];
      expect(() => {
        completeListeners.forEach(cb => {
          cb({ promiseId: 999999, result: 'orphan' });
          cb({ promiseId: -1, result: 'negative' });
          cb(null);
          cb(undefined);
          cb({ result: 'noId' } as any);
        });
      }).not.toThrow();
    });

    it('3.7 should support window CustomEvent __juce__complete fallback', async () => {
      const p = bridge.invoke('customEventTest');
      const lastEmitted = mockBackend.emittedEvents[mockBackend.emittedEvents.length - 1];
      const resultId = lastEmitted.data.resultId;

      // Dispatch native completion via DOM CustomEvent
      mockWindow.dispatchEvent(new CustomEvent('__juce__complete', {
        detail: { promiseId: resultId, result: 'domFallbackSuccess' }
      }));

      const res = await p;
      expect(res).toBe('domFallbackSuccess');
      expect((bridge as any).promises.size).toBe(0);
    });
  });

  // =========================================================================
  // SECTION 4: 5000ms Timeout Rejection & Memory Leak Guard
  // =========================================================================
  describe('4. 5000ms Timeout Guard & Memory Leak Prevention', () => {
    let bridge: JuceBridge;
    let mockBackend: any;

    beforeEach(() => {
      vi.useFakeTimers();
      mockBackend = {
        listeners: new Map(),
        emittedEvents: [],
        addEventListener: vi.fn((event: string, cb: (data: any) => void) => {
          if (!mockBackend.listeners.has(event)) mockBackend.listeners.set(event, []);
          mockBackend.listeners.get(event)!.push(cb);
          return { event, cb };
        }),
        removeEventListener: vi.fn(),
        emitEvent: vi.fn((event: string, data: any) => {
          mockBackend.emittedEvents.push({ event, data });
        })
      };

      mockWindow.__JUCE__ = { backend: mockBackend };
      bridge = JuceBridge.getInstance();
      (bridge as any).isNativeAvailable = true;
      (bridge as any).lastPromiseId = 0;
      (bridge as any).promises.clear();
      (bridge as any).setupEventListeners();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('4.1 should reject with timeout error after 5000ms and evict promise from map', async () => {
      const p = bridge.invoke('hungNativeFunction');
      const emitted = mockBackend.emittedEvents[0];
      const promiseId = emitted.data.resultId;

      expect((bridge as any).promises.has(promiseId)).toBe(true);
      expect((bridge as any).promises.size).toBe(1);

      // Advance by 4999ms - should still be pending
      vi.advanceTimersByTime(4999);
      expect((bridge as any).promises.has(promiseId)).toBe(true);

      // Advance past 5000ms threshold
      let caughtError: any = null;
      p.catch(err => { caughtError = err; });

      vi.advanceTimersByTime(2);

      await vi.runAllTimersAsync();

      expect(caughtError).toBeDefined();
      expect(caughtError.message).toContain('Timeout waiting for native response: hungNativeFunction');
      expect(caughtError.message).toContain(`resultId: ${promiseId}`);

      // MEMORY LEAK CHECK: Promise MUST be evicted from map
      expect((bridge as any).promises.has(promiseId)).toBe(false);
      expect((bridge as any).promises.size).toBe(0);
    });

    it('4.2 should not crash or double-reject if completion arrives after 5000ms timeout', async () => {
      const p = bridge.invoke('delayedResponse');
      const emitted = mockBackend.emittedEvents[0];
      const promiseId = emitted.data.resultId;

      let caughtError: any = null;
      p.catch(err => { caughtError = err; });

      // Trigger timeout
      vi.advanceTimersByTime(5001);
      await vi.runAllTimersAsync();
      expect(caughtError).toBeDefined();

      // Late native completion arriving at 6000ms
      const completeListeners = mockBackend.listeners.get('__juce__complete') || [];
      expect(() => {
        completeListeners.forEach(cb => cb({ promiseId, result: 'tooLateResult' }));
      }).not.toThrow();

      // Map remains clean
      expect((bridge as any).promises.size).toBe(0);
    });

    it('4.3 should clean up timer and promise immediately if emitEvent throws synchronously', async () => {
      mockBackend.emitEvent = vi.fn(() => {
        throw new Error('IPC socket failure');
      });

      let caughtError: any = null;
      try {
        await bridge.invoke('faultyCall');
      } catch (err) {
        caughtError = err;
      }

      expect(caughtError).toBeDefined();
      expect(caughtError.message).toContain('IPC socket failure');
      expect((bridge as any).promises.size).toBe(0);
    });

    it('4.4 adversarial flood: 100 unanswered calls must all reject with ZERO memory leak', async () => {
      const count = 100;
      const promises: Array<Promise<any>> = [];
      const errors: any[] = [];

      for (let i = 0; i < count; i++) {
        const p = bridge.invoke(`flood_${i}`);
        p.catch(err => errors.push(err));
        promises.push(p);
      }

      expect((bridge as any).promises.size).toBe(count);

      // Fast forward past 5000ms
      vi.advanceTimersByTime(5005);
      await vi.runAllTimersAsync();

      expect(errors.length).toBe(count);
      for (const err of errors) {
        expect(err.message).toContain('Timeout waiting for native response');
      }

      // Final memory leak verification: zero leaked promises
      expect((bridge as any).promises.size).toBe(0);
    });
  });

  // =========================================================================
  // SECTION 5: Note Lifecycle & Parameter Delivery Verification
  // =========================================================================
  describe('5. Note Lifecycle & Clamped Parameter Invariants', () => {
    let bridge: JuceBridge;
    let mockBackend: any;

    beforeEach(() => {
      mockBackend = {
        listeners: new Map(),
        emittedEvents: [],
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        emitEvent: vi.fn((event: string, data: any) => {
          mockBackend.emittedEvents.push({ event, data });
        })
      };

      mockWindow.__JUCE__ = { backend: mockBackend };
      bridge = JuceBridge.getInstance();
      (bridge as any).isNativeAvailable = true;
      (bridge as any).lastPromiseId = 0;
      (bridge as any).promises.clear();
    });

    it('5.1 triggerNativeNote should emit functionName "triggerNativeNote" with [channel, note, velocity]', () => {
      bridge.triggerNativeNote(1, 60, 0.8);

      expect(mockBackend.emitEvent).toHaveBeenCalledTimes(1);
      const call = mockBackend.emittedEvents[0];
      expect(call.data.name).toBe('triggerNativeNote');
      expect(call.data.params).toEqual([1, 60, 0.8]);
    });

    it('5.2 triggerNativeNoteOff should support 2-arg invocation [channel, note]', () => {
      bridge.triggerNativeNoteOff(2, 64);

      expect(mockBackend.emitEvent).toHaveBeenCalledTimes(1);
      const call = mockBackend.emittedEvents[0];
      expect(call.data.name).toBe('triggerNativeNoteOff');
      expect(call.data.params).toEqual([2, 64]);
    });

    it('5.3 triggerNativeNoteOff should support 3-arg invocation with release velocity [channel, note, velocity]', () => {
      bridge.triggerNativeNoteOff(3, 72, 0.4);

      expect(mockBackend.emitEvent).toHaveBeenCalledTimes(1);
      const call = mockBackend.emittedEvents[0];
      expect(call.data.name).toBe('triggerNativeNoteOff');
      expect(call.data.params).toEqual([3, 72, 0.4]);
    });

    it('5.4 noteOn -> noteOff sequence maintains matching channel and note parameters', () => {
      const channel = 2; // NeuroReese channel
      const midiNote = 48; // C3

      bridge.triggerNativeNote(channel, midiNote, 0.95);
      bridge.triggerNativeNoteOff(channel, midiNote);

      expect(mockBackend.emittedEvents.length).toBe(2);
      expect(mockBackend.emittedEvents[0].data.name).toBe('triggerNativeNote');
      expect(mockBackend.emittedEvents[0].data.params[0]).toBe(channel);
      expect(mockBackend.emittedEvents[0].data.params[1]).toBe(midiNote);

      expect(mockBackend.emittedEvents[1].data.name).toBe('triggerNativeNoteOff');
      expect(mockBackend.emittedEvents[1].data.params[0]).toBe(channel);
      expect(mockBackend.emittedEvents[1].data.params[1]).toBe(midiNote);
    });
  });
});
