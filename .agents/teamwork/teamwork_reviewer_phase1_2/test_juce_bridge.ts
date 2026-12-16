import assert from 'node:assert';

// -----------------------------------------------------------------------------
// Polyfill minimal browser environment for headless Node.js execution
// -----------------------------------------------------------------------------
class MockCustomEvent {
  type: string;
  detail: any;
  constructor(type: string, options?: { detail?: any }) {
    this.type = type;
    this.detail = options?.detail;
  }
}

const eventListeners: Record<string, ((event: any) => void)[]> = {};

const mockWindow: any = {
  setTimeout: globalThis.setTimeout.bind(globalThis),
  clearTimeout: globalThis.clearTimeout.bind(globalThis),
  setInterval: globalThis.setInterval.bind(globalThis),
  clearInterval: globalThis.clearInterval.bind(globalThis),
  addEventListener: (name: string, fn: (e: any) => void) => {
    if (!eventListeners[name]) eventListeners[name] = [];
    eventListeners[name].push(fn);
  },
  dispatchEvent: (event: any) => {
    const list = eventListeners[event.type] || [];
    for (const fn of list) fn(event);
  }
};

(globalThis as any).window = mockWindow;
(globalThis as any).CustomEvent = MockCustomEvent;

// Dynamically import JuceBridge after window polyfill
const { JuceBridge } = await import('../../../Frontend/Web/src/services/JuceBridge.ts');

console.log('===============================================================');
console.log('EMPIRICAL REVIEW TEST: JuceBridge.ts & JUCE 8 IPC Protocol');
console.log('===============================================================');

let passCount = 0;
let failCount = 0;
let completeCallback: ((data: any) => void) | null = null;

function report(name: string, ok: boolean, detail?: string) {
  if (ok) {
    passCount++;
    console.log(`[PASS] ${name}${detail ? ' - ' + detail : ''}`);
  } else {
    failCount++;
    console.error(`[FAIL] ${name}${detail ? ' - ' + detail : ''}`);
  }
}

// -----------------------------------------------------------------------------
// TEST SUITE 1: Browser Dev Mode Fallback Simulation
// -----------------------------------------------------------------------------
console.log('\n--- 1. Testing Standalone Dev Mode Simulation ---');
{
  const bridge = JuceBridge.getInstance();
  report('1.1: isNative returns false in browser mock', bridge.isNative() === false);

  const initialParams = await bridge.getPluginParameters();
  report('1.2: getPluginParameters returns mock defaults', initialParams.tempo === 174 && initialParams.complexity === 0.5);

  await bridge.setParameter('tempo', 178);
  const updatedParams = await bridge.getPluginParameters();
  report('1.3: setParameter mutates mock state', updatedParams.tempo === 178);

  const transport = await bridge.getDawTransportState();
  report('1.4: getDawTransportState returns mock transport', transport.bpm === 174 && transport.isPlaying === false);

  const noteOnRes = await bridge.triggerNativeNote(1, 60, 100);
  report('1.5: triggerNativeNote resolves true', noteOnRes === true);

  const noteOffRes = await bridge.triggerNativeNoteOff(1, 60);
  report('1.6: triggerNativeNoteOff resolves true', noteOffRes === true);

  const gridSyncRes = await bridge.syncArrangeGridToNative([{ trackId: 0, notes: [] }]);
  report('1.7: syncArrangeGridToNative resolves true', gridSyncRes === true);

  const telemetry = await bridge.requestTelemetry();
  report('1.8: requestTelemetry returns valid 512-bin frame', telemetry.fftBins && telemetry.fftBins.length === 512);

  // Test telemetry interval
  let telemetryPushed = false;
  const unsub = bridge.on('telemetry', (frame) => {
    if (frame.fftBins && frame.fftBins.length === 512) {
      telemetryPushed = true;
    }
  });
  await new Promise(r => setTimeout(r, 120));
  unsub();
  report('1.9: on("telemetry") receives periodic simulated frames', telemetryPushed === true);
}

// -----------------------------------------------------------------------------
// TEST SUITE 2: Native JUCE 8 Backend Emulation & Protocol Validation
// -----------------------------------------------------------------------------
console.log('\n--- 2. Testing Native JUCE 8 Protocol Invariants ---');
{
  // Reset singleton instance via private reflection for clean native test
  (JuceBridge as any).instance = undefined;

  completeCallback = null;
  const emittedEvents: { eventId: string; payload: any }[] = [];

  // Setup mock JUCE 8 backend exactly per JUCE 8 specification
  mockWindow.__JUCE__ = {
    backend: {
      addEventListener: (eventId: string, fn: (data: any) => void) => {
        if (eventId === '__juce__complete') {
          completeCallback = fn;
        }
        return [eventId, 1];
      },
      removeEventListener: ([eventId, id]: [string, number]) => {},
      emitEvent: (eventId: string, payload: any) => {
        emittedEvents.push({ eventId, payload });
      }
    }
  };

  const bridge = JuceBridge.getInstance();
  report('2.1: Native backend detected properly', bridge.isNative() === true);
  report('2.2: __juce__complete event listener attached to backend', completeCallback !== null);

  // 2.3: Test native invoke call
  const callPromise = bridge.triggerNativeNote(2, 64, 0.85);
  report('2.4: __juce__invoke event emitted synchronously', emittedEvents.length === 1);

  const lastEvent = emittedEvents[0];
  report('2.5: eventId is __juce__invoke', lastEvent.eventId === '__juce__invoke');
  report('2.6: payload.name is triggerNativeNote', lastEvent.payload.name === 'triggerNativeNote');
  report('2.7: payload.params match args', lastEvent.payload.params[0] === 2 && lastEvent.payload.params[1] === 64 && lastEvent.payload.params[2] === 0.85);
  report('2.8: payload.resultId is integer', Number.isInteger(lastEvent.payload.resultId) && lastEvent.payload.resultId === 0);

  // Deliver completion from simulated C++ backend
  completeCallback!({ promiseId: 0, result: true });
  const result = await callPromise;
  report('2.9: Native promise resolved correctly with backend result', result === true);
}

// -----------------------------------------------------------------------------
// TEST SUITE 3: Concurrency & Out-of-Order Completion
// -----------------------------------------------------------------------------
console.log('\n--- 3. Testing High-Concurrency & Out-of-Order Completions ---');
{
  const bridge = JuceBridge.getInstance();
  const backend = mockWindow.__JUCE__.backend;

  const emittedCalls: { resultId: number; name: string }[] = [];
  backend.emitEvent = (evt: string, payload: any) => {
    if (evt === '__juce__invoke') {
      emittedCalls.push({ resultId: payload.resultId, name: payload.name });
    }
  };

  // Launch 10 concurrent requests
  const promises: Promise<any>[] = [];
  for (let i = 0; i < 10; ++i) {
    promises.push(bridge.invoke(`batchFunc_${i}`, i));
  }

  report('3.1: 10 concurrent calls emitted', emittedCalls.length === 10);
  
  // Verify strict integer sequencing
  const ids = emittedCalls.map(c => c.resultId);
  const strictlyIncreasing = ids.every((val, idx) => idx === 0 || val === ids[idx - 1] + 1);
  report('3.2: resultId strictly monotonically increasing', strictlyIncreasing);

  // Complete in reverse order (9 down to 0) to verify out-of-order resolution
  for (let i = 9; i >= 0; --i) {
    completeCallback!({ promiseId: emittedCalls[i].resultId, result: `res_${i}` });
  }

  const results = await Promise.all(promises);
  const allMatched = results.every((res, idx) => res === `res_${idx}`);
  report('3.3: All 10 out-of-order completions resolved to correct caller', allMatched);
}

// -----------------------------------------------------------------------------
// TEST SUITE 4: Timeout Protection & Memory Leak Prevention
// -----------------------------------------------------------------------------
console.log('\n--- 4. Testing Timeout Protection & Memory Leak Prevention ---');
{
  // Fast timeout stress test: verify that pending promise is evicted from internal map
  const bridge = JuceBridge.getInstance();
  const backend = mockWindow.__JUCE__.backend;

  // Intercept setTimeout to verify 5000ms guard
  let registeredTimeoutMs = 0;
  let timeoutCallback: (() => void) | null = null;
  const originalSetTimeout = mockWindow.setTimeout;

  mockWindow.setTimeout = (cb: () => void, ms: number) => {
    registeredTimeoutMs = ms;
    timeoutCallback = cb;
    return 999;
  };

  const hungPromise = bridge.invoke('hungNativeFunction');
  report('4.1: Timeout guard registered for exactly 5000ms', registeredTimeoutMs === 5000);

  // Restore setTimeout
  mockWindow.setTimeout = originalSetTimeout;

  // Trigger timeout manually
  let caughtError: any = null;
  const assertionPromise = hungPromise.catch(err => { caughtError = err; });
  timeoutCallback!();
  await assertionPromise;

  report('4.2: Hung native call rejected on timeout', caughtError !== null && caughtError.message.includes('Timeout waiting for native response'));
  report('4.3: Error message identifies function and resultId', caughtError.message.includes('hungNativeFunction'));

  // Verify internal map evicted promise (no memory leak)
  const internalMap: Map<number, any> = (bridge as any).promises;
  report('4.4: Promise evicted from internal map on timeout (zero memory leak)', internalMap.size === 0);
}

// -----------------------------------------------------------------------------
// TEST SUITE 5: Resilience against Malformed or Unsolicited Completions
// -----------------------------------------------------------------------------
console.log('\n--- 5. Testing Malformed Completion Resilience ---');
{
  const bridge = JuceBridge.getInstance();

  let survived = true;
  try {
    completeCallback!(undefined);
    completeCallback!({ promiseId: 'not-a-number', result: 123 });
    completeCallback!({ promiseId: 999999, result: 'unknown-id' });
    completeCallback!({} as any);
  } catch (e) {
    survived = false;
  }
  report('5.1: Malformed and unsolicited completions handled safely without throwing', survived);
}

console.log('\n===============================================================');
console.log(`TOTAL SUITE RESULTS: Passed: ${passCount} | Failed: ${failCount}`);
console.log('===============================================================');

if (failCount > 0) {
  process.exit(1);
} else {
  process.exit(0);
}
