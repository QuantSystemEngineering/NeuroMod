import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { JuceBridge } from '../services/JuceBridge';

describe('JuceBridge Adversarial Stress & Verification Tests', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Setup window mock in node environment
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
        cbs.forEach(cb => cb(evt));
      }
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (global as any).window;
  });

  it('1. Environment Detection: Simulation fallback when __JUCE__ is absent', () => {
    (JuceBridge as any).instance = undefined;
    const bridge = JuceBridge.getInstance();
    expect(bridge.isNative()).toBe(false);
  });

  it('2. Simulation Mode: Resolves all mock calls immediately', async () => {
    (JuceBridge as any).instance = undefined;
    const bridge = JuceBridge.getInstance();
    
    // Note triggering
    const noteOnResult = await bridge.triggerNativeNote(1, 60, 0.8);
    expect(noteOnResult).toBe(true);

    const noteOffResult = await bridge.triggerNativeNoteOff(1, 60);
    expect(noteOffResult).toBe(true);

    // Transport state
    const transport = await bridge.getDawTransportState();
    expect(transport).toBeDefined();
    expect(transport.bpm).toBe(174);
    expect(transport.isPlaying).toBe(false);

    // Parameters
    const params = await bridge.getPluginParameters();
    expect(params.tempo).toBe(174);

    // Telemetry
    const telemetry = await bridge.requestTelemetry();
    expect(telemetry.fftBins.length).toBe(512);
    expect(telemetry.peakBuses.length).toBe(8);
  });

  it('3. Native Mode IPC: Integer resultId emission and completion resolution', async () => {
    let capturedEventName = '';
    let capturedPayload: any = null;
    let completionHandler: any = null;

    // Mock native JUCE 8 backend
    (window as any).__JUCE__ = {
      backend: {
        addEventListener: vi.fn((event: string, cb: any) => {
          if (event === '__juce__complete') {
            completionHandler = cb;
          }
          return 42; // token
        }),
        removeEventListener: vi.fn(),
        emitEvent: vi.fn((event: string, payload: any) => {
          capturedEventName = event;
          capturedPayload = payload;
        })
      }
    };

    (JuceBridge as any).instance = undefined;
    const nativeBridge = JuceBridge.getInstance();
    expect(nativeBridge.isNative()).toBe(true);

    // Call invoke
    const invokePromise = nativeBridge.triggerNativeNote(2, 64, 1.0);

    // Check payload
    expect(capturedEventName).toBe('__juce__invoke');
    expect(capturedPayload).toBeDefined();
    expect(capturedPayload.name).toBe('triggerNativeNote');
    expect(capturedPayload.params).toEqual([2, 64, 1.0]);
    expect(typeof capturedPayload.resultId).toBe('number');
    expect(Number.isInteger(capturedPayload.resultId)).toBe(true);
    expect(capturedPayload.resultId).toBeGreaterThanOrEqual(0);

    const resultId = capturedPayload.resultId;

    // Simulate native C++ completion event
    completionHandler({ promiseId: resultId, result: true });

    const result = await invokePromise;
    expect(result).toBe(true);
  });

  it('4. Adversarial Timeout & Leak Prevention: Rejects and evicts after 5000ms', async () => {
    (window as any).__JUCE__ = {
      backend: {
        addEventListener: vi.fn(() => 1),
        emitEvent: vi.fn()
      }
    };

    (JuceBridge as any).instance = undefined;
    const nativeBridge = JuceBridge.getInstance();

    const hungPromise = nativeBridge.invoke('unresponsiveFunction');

    // Promises map should have 1 item
    expect((nativeBridge as any).promises.size).toBe(1);

    // Fast-forward 4999ms: still pending
    vi.advanceTimersByTime(4999);
    expect((nativeBridge as any).promises.size).toBe(1);

    // Fast-forward 1ms (reaching 5000ms): should reject
    vi.advanceTimersByTime(1);

    await expect(hungPromise).rejects.toThrow('Timeout waiting for native response');

    // CRITICAL LEAK CHECK: Map must be clean (size == 0)
    expect((nativeBridge as any).promises.size).toBe(0);
  });

  it('5. Rapid Stress Invocations: 1,000 promises with strictly monotonic integer IDs', async () => {
    const emittedIds: number[] = [];
    (window as any).__JUCE__ = {
      backend: {
        addEventListener: vi.fn(() => 1),
        emitEvent: vi.fn((_, payload) => {
          emittedIds.push(payload.resultId);
        })
      }
    };

    (JuceBridge as any).instance = undefined;
    const nativeBridge = JuceBridge.getInstance();

    // Fire 1000 calls rapidly with .catch handler to catch intentional timeout
    for (let i = 0; i < 1000; ++i) {
      nativeBridge.triggerNativeNote(1, i % 128, 0.5).catch(() => {});
    }

    expect(emittedIds.length).toBe(1000);
    // Verify strict monotonicity
    for (let i = 0; i < 1000; ++i) {
      expect(emittedIds[i]).toBe(i);
    }

    // Clean up timers to prevent memory leaks
    vi.advanceTimersByTime(5000);
  });
});
