# Frontend IPC Bridge & JUCE 8 Webview Protocol Investigation

**Author**: `teamwork_explorer` (Phase 1 Subtask 2)  
**Target Codebase**: DSGNRG Raiden Alien DNB DAW & VST3 Plugin  
**State Directory**: `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_phase1_2`

---

## 1. Observation

### 1.1 Status of `JuceBridge.ts` and Frontend Callers
- **Target File Absence**: The target file `Frontend/Web/src/services/JuceBridge.ts` does **not exist** in the repository. Furthermore, the directory `Frontend/Web/src/services/` does not yet exist (`Test-Path "Frontend\Web\src\services"` returned `False`).
- **Dispersed Ad-Hoc Calls in Frontend**:
  - `Frontend/Web/src/App.tsx:67–74`:
    ```typescript
    if (typeof (window as any).__JUCE__?.backend?.call === 'function') {
      await (window as any).__JUCE__.backend.call('toggleMaximizeWindow');
      const maxState = await (window as any).__JUCE__.backend.call('isWindowMaximized');
      setIsMaximized(Boolean(maxState));
    } else if (typeof (window as any).__juce?.toggleMaximizeWindow === 'function') {
      (window as any).__juce.toggleMaximizeWindow();
      setIsMaximized(prev => !prev);
    }
    ```
    *Observation*: Neither `window.__JUCE__.backend.call` nor `window.__juce` exists in JUCE 8. Both checks evaluate to `undefined`, so the call is skipped entirely and falls back to local React state toggling.
  - `Frontend/Web/src/App.tsx:1088, 1147, 1200, 1353, 1395`:
    ```typescript
    if (typeof (window as any).__juce?.syncArrangeGridToNative === 'function') {
      try {
        const payload = updated.map((t, idx) => ({ ... }));
        (window as any).__juce.syncArrangeGridToNative(payload);
      } catch (_) {}
    }
    ```
    *Observation*: Timeline arrange sync is called across 5 places in `App.tsx` via `(window as any).__juce?.syncArrangeGridToNative`. Because `window.__juce` does not exist in JUCE 8, sequence synchronization to the native C++ engine fails silently on every edit.
  - `Frontend/Web/src/App.tsx:365–382`:
    ```typescript
    const handleConnectReaper = async () => {
      setSystemModules(prev => ({ ...prev, reaper: { connected: false, loading: true } }));
      addLog('🎚️ Connecting to Reaper DAW...');
      try {
        await new Promise(resolve => setTimeout(resolve, 1500));
        setSystemModules(prev => ({ ...prev, reaper: { connected: true, loading: false } }));
        addLog('✅ Reaper DAW connected successfully');
      } ...
    ```
    *Observation*: `handleConnectReaper` uses a simulated `setTimeout` and never invokes the native `"connectReaper"` function registered on the C++ side.
  - `Frontend/Web/src/main.tsx:8–16`:
    ```typescript
    const nativeLog = (msg: string) => {
      try {
        if (typeof (window as any).__JUCE__?.backend?.call === 'function') {
          (window as any).__JUCE__.backend.call('logToNative', msg);
        } else if (typeof (window as any).__juce?.logToNative === 'function') {
          (window as any).__juce.logToNative(msg);
        }
      } catch (_) {}
    };
    ```
    *Observation*: Console log redirection fails because neither backend function exists. (C++ actually expects an event emitted to `"jsLog"` via `window.__JUCE__.backend.emitEvent('jsLog', msg)`).
  - `Frontend/Web/src/components/MidiArrangeView2.tsx:205–219`:
    ```typescript
    if (typeof (window as any).__juce?.syncArrangeGridToNative === 'function') {
      try {
        const payload = ...
        (window as any).__juce.syncArrangeGridToNative(payload);
      } catch (err) {
        console.warn('Failed to sync arrange grid to C++ JUCE:', err);
      }
    }
    ```
    *Observation*: Also invokes non-existent `(window as any).__juce`.
  - `Frontend/Web/src/core/MidiEngine.ts:720–724`:
    ```typescript
    if (typeof window !== 'undefined' && (window as any).__juce?.triggerNativeNote) {
      try {
        (window as any).__juce.triggerNativeNote(channel, note.note, note.velocity / 127);
      } catch (_) {}
    }
    ```
    *Observation*: Direct check for `(window as any).__juce?.triggerNativeNote`. Furthermore, there is **zero call for note-off** anywhere in `MidiEngine.ts`.
  - `Frontend/Web/src/components/SoundDesignPanel.tsx:58` & `DnbMixer.tsx`:
    *Observation*: Parameter adjustments only update local Web Audio instances (`soundSynthesizer.setParameters`), never transmitting to C++ `setPluginParameter`.

---

### 1.2 JUCE 8 Core WebBrowserComponent IPC Implementation
Inspection of `JUCE/modules/juce_gui_extra/misc/juce_WebBrowserComponent.cpp`, `juce_WebBrowserComponent.h`, and `JUCE/modules/juce_gui_extra/native/javascript/index.js` reveals the exact native mechanics:

1. **Injected Low-Level Objects (`juce_WebBrowserComponent.cpp:49–162`)**:
   JUCE 8 automatically injects a JavaScript preamble creating:
   - `window.__JUCE__ = { postMessage: function() {} }`
   - `window.__JUCE__.initialisationData = { __juce__platform: [], __juce__functions: [], ... }`
   - `window.__JUCE__.backend = new Backend()`
   Where `Backend` exposes:
   ```javascript
   addEventListener(eventId, fn);         // returns [eventId, listenerId]
   removeEventListener([eventId, id]);
   emitEvent(eventId, object);            // calls window.__JUCE__.postMessage(JSON.stringify({ eventId, payload: object }))
   emitByBackend(eventId, object);        // calls this.listeners.emitEvent(eventId, JSON.parse(object))
   ```

2. **Native Function Invocation Struct (`juce_WebBrowserComponent.cpp:222–241`)**:
   ```cpp
   struct Invoke
   {
       String name;
       var params;
       int64 resultId;

       static inline const Identifier eventId     { "__juce__invoke" };
       static inline const Identifier completeId  { "__juce__complete" };
   };
   ```

3. **C++ Invocation Handler (`juce_WebBrowserComponent.cpp:298–323`)**:
   ```cpp
   void handleNativeFunctionCall (const var& object)
   {
       const auto invocation = FromVar::convert<NativeEvents::Invoke> (object);
       if (! invocation.has_value()) { jassertfalse; return; }

       auto it = nativeFunctions.find (invocation->name);
       if (it == nativeFunctions.end()) { jassertfalse; return; }

       jassert (invocation->params.isArray());
       it->second (*invocation->params.getArray(),
                   [this, resultId = invocation->resultId] (auto result)
                   {
                       completeNativeFunctionCall (resultId, result);
                   });
   }
   ```
   *Critical Finding*: If `resultId` is missing, not an integer, or passed as a string, `FromVar::convert<NativeEvents::Invoke>` returns `std::nullopt`, triggering a debug assertion (`jassertfalse`) and completely dropping the call.

4. **C++ Completion Dispatch (`juce_WebBrowserComponent.cpp:339–347`)**:
   ```cpp
   void emitCompletionEvent (int64 resultId, const var& object)
   {
       DynamicObject::Ptr eventObject { new DynamicObject() };
       eventObject->setProperty ("promiseId", resultId);
       eventObject->setProperty ("result", object);
       owner.emitEventIfBrowserIsVisible (NativeEvents::Invoke::completeId, eventObject.get());
   }
   ```
   `emitEventIfBrowserIsVisible` executes:
   ```cpp
   evaluateJavascript ("window.__JUCE__.backend.emitByBackend('__juce__complete', " + escaped.quoted ('\'') + ");");
   ```
   Inside JS, this evaluates:
   `window.__JUCE__.backend.listeners.emitEvent('__juce__complete', { promiseId: <int64>, result: <var> })`.

5. **Official JUCE 8 Helper (`native/javascript/index.js:37–93`)**:
   JUCE 8's own reference implementation implements:
   ```javascript
   class PromiseHandler {
     constructor() {
       this.lastPromiseId = 0;
       this.promises = new Map();
       window.__JUCE__.backend.addEventListener("__juce__complete", ({ promiseId, result }) => {
         if (this.promises.has(promiseId)) {
           this.promises.get(promiseId).resolve(result);
           this.promises.delete(promiseId);
         }
       });
     }
     createPromise() {
       const promiseId = this.lastPromiseId++;
       const result = new Promise((resolve, reject) => {
         this.promises.set(promiseId, { resolve, reject });
       });
       return [promiseId, result];
     }
   }
   ```
   *Flaw in default JUCE helper*: Default JUCE 8 `PromiseHandler` has **no timeout mechanism**. If C++ drops a call or encounters an uncaught error, promises leak in `this.promises` forever.

---

### 1.3 Native Functions Registered in `Source/WebPluginEditor.h`
Inspection of `Source/WebPluginEditor.h` reveals all currently registered native functions:
1. `getPluginParameters`: returns APVTS `{ tempo, complexity, swing }`.
2. `setPluginParameter`: takes `args[0]` (paramId), `args[1]` (normalized or raw value). Normalizes and calls `param->setValueNotifyingHost(normalizedValue)`. Returns `true/false`.
3. `triggerComposition`: calls `audioProcessor.triggerComposition()`. Returns `true`.
4. `connectReaper`: calls `audioProcessor.sendToReaper()`. Returns `true`.
5. `toggleMaximizeWindow`: toggles full screen asynchronously. Returns `true`.
6. `isWindowMaximized`: queries full screen state. Returns `bool`.
7. `triggerNativeNote`: takes `args[0]` (channel), `args[1]` (midiNote), `args[2]` (velocity).
   *Defect observed*: Directly invokes `audioProcessor.get*Synth().noteOn(...)` on the UI thread without threading protection, and **no `triggerNativeNoteOff` exists**.
8. `syncArrangeGridToNative`: takes `args[0]` (tracks array) and calls `audioProcessor.syncArrangeSequence(args[0])`. Returns `true/false`.
9. `getDawTransportState`: queries host playhead, returns `{ isPlaying, bpm, samplePosition, currentBar, currentBeat }`.
10. Event Listener `"jsLog"`: registered via `browserOptions.withEventListener("jsLog", ...)`, receives `{ eventId: "jsLog", payload: message }`.

---

### 1.4 Frontend Build and Test System
- `Frontend/Web/package.json` scripts:
  - `npm run dev`: starts Vite dev server (`localhost:3000`).
  - `npm run build`: runs `vite build`. Executed synchronously: built in 19.71s, outputting `dist/index.html` (3.54 kB), `dist/assets/index-*.css` (84.55 kB), `dist/assets/index-*.js` (711.74 kB).
  - `npm run type-check`: runs `tsc --noEmit`. Executed synchronously: passed with 0 errors.
  - `npm run test`: runs `vitest`.
- `CMakeLists.txt:222–234`:
  ```cmake
  add_custom_target(frontend-build
      COMMAND ${NPM_EXECUTABLE} run build
      WORKING_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR}/Frontend/Web
      COMMENT "Building React frontend"
  )
  add_dependencies(DSGNRGMidiComposer frontend-build)
  ```
  *CMake Invariant*: Any TypeScript or bundling error during `npm run build` will fail the C++ plugin compilation.

---

## 2. Logic Chain

1. **Root Cause of IPC Failure**:
   - React components currently probe `(window as any).__juce` and `window.__JUCE__.backend.call`.
   - In JUCE 8, native functions are invoked strictly through the event `"__juce__invoke"` passed to `window.__JUCE__.backend.emitEvent(...)`.
   - Because neither `window.__juce` nor `window.__JUCE__.backend.call` exists, all native calls are silently bypassed.

2. **Integer Result ID Requirement**:
   - When `__juce__invoke` is dispatched, C++ deserializes the payload into `NativeEvents::Invoke` where `resultId` is an `int64`.
   - String or UUID identifiers cause deserialization failure (`FromVar::convert` returns `std::nullopt`), triggering `jassertfalse` and dropping the invocation.
   - Therefore, `JuceBridge` must maintain an integer counter (`this.lastPromiseId++`) starting at 0.

3. **Event Listener Mechanism**:
   - Native completion does NOT fire a standard DOM `CustomEvent` on `window`.
   - C++ evaluates `window.__JUCE__.backend.emitByBackend('__juce__complete', ...)` which calls internal listeners in `window.__JUCE__.backend.addEventListener('__juce__complete', ...)`.
   - Therefore, `JuceBridge` must register its completion listener on `window.__JUCE__.backend.addEventListener('__juce__complete', ...)`. (Additionally, supporting `window.addEventListener('__juce__complete', ...)` provides backward compatibility for synthetic test runners).

4. **Timeout Guards (5000ms)**:
   - In a DAW environment, webview teardown, plugin destruction, or thread starvation can leave a native completion uncalled.
   - Without a timeout, pending promises remain indefinitely in memory, leading to memory leaks and hanging UI operations.
   - Adding a 5000ms `window.setTimeout` per invocation ensures that unresolved promises are cleanly rejected and deleted from the tracking map.

5. **Standalone Simulation Mode**:
   - In development mode (`npm run dev`), the app runs in standard Google Chrome or Edge without the JUCE webview wrapper.
   - `window.__JUCE__` is undefined in this environment.
   - `JuceBridge` must check `isNativeAvailable`. If `false`, it enters simulation mode, returning mock data for queries (`getPluginParameters`, `getDawTransportState`) and resolving `true` for mutations (`triggerNativeNote`, `setPluginParameter`, `syncArrangeGridToNative`), preventing runtime exceptions in development.

6. **Missing Note-Off Handlers**:
   - In `WebPluginEditor.h`, only `triggerNativeNote` exists; `triggerNativeNoteOff` is absent.
   - In `MidiEngine.ts`, notes are only triggered on; note-off is never sent.
   - This causes hanging notes in native synths. Phase 1 must supply both `triggerNativeNote` and `triggerNativeNoteOff`.

---

## 3. Caveats

1. **Location Convention**:
   - `DAW_ARCHITECTURAL_AUDIT_AND_PROPOSAL.md` references `Frontend/Web/src/core/JuceBridge.ts`.
   - `SCOPE.md` and the dispatch message reference `Frontend/Web/src/services/JuceBridge.ts`.
   - *Resolution*: Author `Frontend/Web/src/services/JuceBridge.ts` as the primary implementation and create `Frontend/Web/src/core/JuceBridge.ts` as a re-export module (`export * from '../services/JuceBridge';`). This guarantees 100% compatibility across all current and future imports.
2. **Existing Frontend Tests**:
   - Existing files in `Frontend/Web/src/tests/` define custom execution functions (`runMidiEngineTests()`) rather than standard Vitest `describe()` / `it()` blocks. As a result, `vitest --run` reported "No test suite found".
   - A dedicated test file `Frontend/Web/src/tests/services/JuceBridge.test.ts` using standard Vitest assertions must be provided to test the bridge in isolation.
3. **Native Drum Voice Routing**:
   - Native C++ engine currently has synths on channels 1 (Sub), 2 (Reese), 3/4 (Pads). Drum voices (channel 10) are scheduled for Phase 2. `triggerNativeNote` in Phase 1 handles channels 1–4, and will gracefully accept drum channels once `DrumSamplerVoice` is deployed.

---

## 4. Conclusion & Concrete Design Specification

### 4.1 Architectural Blueprint for `JuceBridge.ts`

The complete, authoritative TypeScript implementation of `JuceBridge.ts` must provide:
1. **Singleton access** via `JuceBridge.getInstance()`.
2. **Environment detection** verifying `window.__JUCE__?.backend?.emitEvent` and `addEventListener`.
3. **Promise tracking** with integer `resultId: this.lastPromiseId++`.
4. **Timeout guard** defaulting to 5000ms.
5. **Bidirectional listeners** on `window.__JUCE__.backend.addEventListener` and DOM fallback.
6. **Graceful browser simulation** for all native DAW methods.

#### Proposed `Frontend/Web/src/services/JuceBridge.ts`:
```typescript
/**
 * Authoritative JUCE 8 WebBrowserComponent Native IPC Bridge Adapter
 * Conforms strictly to JUCE 8 WebBrowserComponent protocol:
 * - Emits integer resultId via '__juce__invoke' matching C++ int64
 * - Listens for '__juce__complete' via window.__JUCE__.backend.addEventListener
 * - Supports custom push events (e.g. 'telemetry', 'jsLog')
 * - 5000ms timeout rejection guard against leaked pending promises
 * - Full simulation fallback for standalone browser development (npm run dev)
 */

export interface DawTransportState {
  isPlaying: boolean;
  bpm: number;
  samplePosition: number;
  currentBar: number;
  currentBeat: number;
}

export interface PluginParameters {
  tempo: number;
  complexity: number;
  swing: number;
  [key: string]: number;
}

export interface TelemetryFrame {
  peakMasterL: number;
  peakMasterR: number;
  rmsMasterL: number;
  rmsMasterR: number;
  peakBuses: number[];
  fftBins: number[];
}

interface PendingPromise {
  resolve: (value: any) => void;
  reject: (reason?: any) => void;
  timer: any;
  functionName: string;
}

export class JuceBridge {
  private static instance: JuceBridge;
  private lastPromiseId: number = 0;
  private promises: Map<number, PendingPromise> = new Map();
  private isNativeAvailable: boolean = false;
  private completionToken: any = null;
  private mockState: {
    transport: DawTransportState;
    parameters: PluginParameters;
    maximized: boolean;
  } = {
    transport: { isPlaying: false, bpm: 174, samplePosition: 0, currentBar: 1, currentBeat: 1 },
    parameters: { tempo: 174, complexity: 0.5, swing: 0.0 },
    maximized: false
  };

  private constructor() {
    this.detectEnvironment();
    this.setupEventListeners();
  }

  public static getInstance(): JuceBridge {
    if (!JuceBridge.instance) {
      JuceBridge.instance = new JuceBridge();
    }
    return JuceBridge.instance;
  }

  public isNative(): boolean {
    return this.isNativeAvailable;
  }

  private detectEnvironment(): void {
    if (typeof window === 'undefined') {
      this.isNativeAvailable = false;
      return;
    }

    const juceBackend = (window as any).__JUCE__?.backend;
    this.isNativeAvailable = typeof juceBackend?.addEventListener === 'function' &&
                             typeof juceBackend?.emitEvent === 'function';

    if (this.isNativeAvailable) {
      console.log('[JuceBridge] Native JUCE 8 WebBrowser backend detected.');
    } else {
      console.info('[JuceBridge] Standalone web browser detected: running in simulation mode.');
    }
  }

  private setupEventListeners(): void {
    if (typeof window === 'undefined') return;

    // 1. Native JUCE 8 Backend Event Listener
    if (this.isNativeAvailable) {
      const backend = (window as any).__JUCE__.backend;
      this.completionToken = backend.addEventListener(
        '__juce__complete',
        (eventData: { promiseId: number; result: any }) => {
          this.handleCompletion(eventData);
        }
      );
    }

    // 2. DOM CustomEvent fallback (for test harnesses or synthetic polyfills)
    window.addEventListener('__juce__complete', ((event: CustomEvent) => {
      this.handleCompletion(event.detail);
    }) as EventListener);
  }

  private handleCompletion(data: { promiseId: number; result: any } | undefined): void {
    if (!data || typeof data.promiseId !== 'number') return;
    const { promiseId, result } = data;

    if (this.promises.has(promiseId)) {
      const pending = this.promises.get(promiseId)!;
      window.clearTimeout(pending.timer);
      this.promises.delete(promiseId);
      pending.resolve(result);
    }
  }

  /**
   * Invoke a registered native function with integer resultId and 5000ms timeout guard
   */
  public async invoke<T = any>(functionName: string, ...args: any[]): Promise<T> {
    if (!this.isNativeAvailable) {
      return this.simulateNativeCall<T>(functionName, args);
    }

    return new Promise<T>((resolve, reject) => {
      const promiseId = this.lastPromiseId++;

      // 5000ms timeout guard against hung or unhandled native calls
      const timer = window.setTimeout(() => {
        if (this.promises.has(promiseId)) {
          this.promises.delete(promiseId);
          reject(new Error(`[JuceBridge] Timeout waiting for native response: ${functionName} (resultId: ${promiseId})`));
        }
      }, 5000);

      this.promises.set(promiseId, { resolve, reject, timer, functionName });

      try {
        (window as any).__JUCE__.backend.emitEvent('__juce__invoke', {
          name: functionName,
          params: args,
          resultId: promiseId
        });
      } catch (err) {
        window.clearTimeout(timer);
        this.promises.delete(promiseId);
        reject(err);
      }
    });
  }

  /**
   * Subscribe to native backend events (telemetry, automation, logging)
   */
  public on(eventName: string, callback: (data: any) => void): () => void {
    if (typeof window === 'undefined') return () => {};

    if (this.isNativeAvailable && typeof (window as any).__JUCE__?.backend?.addEventListener === 'function') {
      const token = (window as any).__JUCE__.backend.addEventListener(eventName, callback);
      return () => {
        if (typeof (window as any).__JUCE__?.backend?.removeEventListener === 'function') {
          (window as any).__JUCE__.backend.removeEventListener(token);
        }
      };
    }

    // Browser simulation fallback for telemetry
    if (eventName === 'telemetry') {
      const interval = window.setInterval(() => {
        callback({
          peakMasterL: Math.random() * 0.15,
          peakMasterR: Math.random() * 0.15,
          rmsMasterL: 0.05,
          rmsMasterR: 0.05,
          peakBuses: [0, 0, 0, 0, 0, 0, 0, 0],
          fftBins: new Array(512).fill(0)
        });
      }, 50);
      return () => window.clearInterval(interval);
    }

    return () => {};
  }

  // --- High-Level Native Function Wrappers ---

  public async triggerNativeNote(channel: number, midiNote: number, velocity: number): Promise<boolean> {
    return this.invoke<boolean>('triggerNativeNote', channel, midiNote, velocity);
  }

  public async triggerNativeNoteOff(channel: number, midiNote: number): Promise<boolean> {
    return this.invoke<boolean>('triggerNativeNoteOff', channel, midiNote);
  }

  public async setParameter(paramId: string, value: number): Promise<boolean> {
    return this.invoke<boolean>('setPluginParameter', paramId, value);
  }

  public async getPluginParameters(): Promise<PluginParameters> {
    return this.invoke<PluginParameters>('getPluginParameters');
  }

  public async getDawTransportState(): Promise<DawTransportState> {
    return this.invoke<DawTransportState>('getDawTransportState');
  }

  public async syncTimeline(tracksData: any): Promise<boolean> {
    return this.invoke<boolean>('syncArrangeGridToNative', tracksData);
  }

  public async toggleMaximizeWindow(): Promise<boolean> {
    return this.invoke<boolean>('toggleMaximizeWindow');
  }

  public async isWindowMaximized(): Promise<boolean> {
    return this.invoke<boolean>('isWindowMaximized');
  }

  public async connectReaper(): Promise<boolean> {
    return this.invoke<boolean>('connectReaper');
  }

  public async triggerComposition(): Promise<boolean> {
    return this.invoke<boolean>('triggerComposition');
  }

  public logToNative(message: string): void {
    if (this.isNativeAvailable) {
      (window as any).__JUCE__.backend.emitEvent('jsLog', message);
    } else {
      // In browser, already logged to standard console
    }
  }

  // --- Browser Simulation Fallbacks ---

  private simulateNativeCall<T>(functionName: string, args: any[]): Promise<T> {
    switch (functionName) {
      case 'getPluginParameters':
        return Promise.resolve({ ...this.mockState.parameters } as unknown as T);
      case 'setPluginParameter':
        if (args.length >= 2) this.mockState.parameters[args[0]] = args[1];
        return Promise.resolve(true as unknown as T);
      case 'getDawTransportState':
        return Promise.resolve({ ...this.mockState.transport } as unknown as T);
      case 'triggerNativeNote':
        console.debug(`[JuceBridge Sim] NoteOn ch=${args[0]} note=${args[1]} vel=${args[2]}`);
        return Promise.resolve(true as unknown as T);
      case 'triggerNativeNoteOff':
        console.debug(`[JuceBridge Sim] NoteOff ch=${args[0]} note=${args[1]}`);
        return Promise.resolve(true as unknown as T);
      case 'syncArrangeGridToNative':
        console.debug(`[JuceBridge Sim] Sync timeline (${args[0]?.length || 0} tracks)`);
        return Promise.resolve(true as unknown as T);
      case 'toggleMaximizeWindow':
        this.mockState.maximized = !this.mockState.maximized;
        return Promise.resolve(true as unknown as T);
      case 'isWindowMaximized':
        return Promise.resolve(this.mockState.maximized as unknown as T);
      case 'connectReaper':
        console.debug('[JuceBridge Sim] connectReaper simulated');
        return Promise.resolve(true as unknown as T);
      case 'triggerComposition':
        console.debug('[JuceBridge Sim] triggerComposition simulated');
        return Promise.resolve(true as unknown as T);
      default:
        return Promise.resolve(true as unknown as T);
    }
  }
}
```

---

## 5. Verification Method

### 5.1 Verification Commands
1. **TypeScript Type Verification**:
   ```powershell
   npm --prefix "Frontend/Web" run type-check
   ```
   *Expected Result*: Exits with code 0 (`tsc --noEmit` verifies all types, interfaces, and function signatures).

2. **Frontend Production Build Verification**:
   ```powershell
   npm --prefix "Frontend/Web" run build
   ```
   *Expected Result*: Exits with code 0; generates `dist/index.html` and bundled assets in `dist/assets/`.

3. **Isolated Vitest Unit Test Verification**:
   Create `Frontend/Web/src/tests/services/JuceBridge.test.ts` testing:
   - Environment detection (native vs. standalone simulation).
   - Invocations emitting integer `resultId: 0, 1, 2...` via `window.__JUCE__.backend.emitEvent`.
   - Promise resolution upon receiving `__juce__complete` event.
   - 5000ms timeout rejection when no response is sent.
   - Custom event subscription via `window.__JUCE__.backend.addEventListener`.
   Execute via:
   ```powershell
   npx --prefix "Frontend/Web" vitest run src/tests/services/JuceBridge.test.ts
   ```

4. **CMake & VST3 Verification**:
   ```powershell
   cmake --build build --target DSGNRGMidiComposer_Standalone --config Debug
   ```
   *Expected Result*: CMake's `frontend-build` custom target triggers `npm run build`, producing an updated `dist/`, which compiles cleanly into the standalone executable.

### 5.2 Invalidation Conditions
- Any call to `__juce__invoke` emitting string or non-integer `resultId` (will invalidate C++ deserialization and fail assertions).
- Listening for `__juce__complete` exclusively via `window.addEventListener` without registering on `window.__JUCE__.backend.addEventListener`.
- Unresolved promises exceeding 5000ms without rejection.
- Throwing exceptions when `window.__JUCE__` is undefined during browser development.
