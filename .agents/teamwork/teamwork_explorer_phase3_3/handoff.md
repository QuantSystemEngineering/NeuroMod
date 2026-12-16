# Explorer 3 Exploration Report: Phase 3 React Modulation Matrix UI Tab & IPC Bridge Architecture

## 1. Observation

Direct observations from inspecting the codebase, configuration, and build toolchains:

### 1.1 Frontend Structure and Tab Switching
- **File**: `Frontend/Web/src/App.tsx`
  - In `InteractiveComposerDemo` (lines 55, 893–983, 1044–1241):
    ```typescript
    const [mainView, setMainView] = useState<'arrange' | 'mixer' | 'reaper' | 'synth' | 'sampler' | 'library' | 'tracker' | 'ai-assist' | 'harmony'>('mixer');
    ```
  - The view switcher bar renders top-level navigation buttons in a flex container (`bg-[#040306] p-1 rounded-lg border border-purple-900/30`), switching `mainView` between `'mixer'`, `'arrange'`, `'reaper'`, `'synth'`, `'sampler'`, `'library'`, `'tracker'`, `'ai-assist'`, and `'harmony'`.
  - The main viewport (lines 1044–1241) conditionally renders the active tab component:
    ```tsx
    {mainView === 'mixer' ? (
      <DnbMixer tracks={midiTracks} onTrackUpdate={handleTrackUpdate} />
    ) : mainView === 'reaper' ? (
      <ReaperSyncPanel ... />
    ) : mainView === 'synth' ? (
      <SoundDesignPanel ... />
    ) : ...
    ```
- **File**: `Frontend/Web/src/components/SoundDesignPanel.tsx`
  - Lines 1–330: Houses the built-in sound synthesis engine with Wavetable/FM mode switcher, 2D oscilloscope canvas, filter/LFO sliders, and micro piano roll preview strip.
- **File**: `Frontend/Web/src/index.css`
  - Lines 8–20: Global Cyber DNB theme variables (`--dnb-primary: #10b981`, `--dnb-secondary: #a855f7`, `--dnb-accent: #22c55e`, `--dnb-dark: #09090b`, `--dnb-darker: #030304`).
  - Tailwind utilities, custom scrollbars (`.custom-scrollbar`), and monospace typography.

### 1.2 IPC Bridge Protocol & Native Binding
- **File**: `Frontend/Web/src/services/JuceBridge.ts`
  - Authoritative JUCE 8 WebBrowserComponent adapter implementing `JuceBridge.getInstance()`.
  - Invocation method (lines 127–157):
    ```typescript
    public async invoke<T = any>(functionName: string, ...args: any[]): Promise<T> {
      if (!this.isNativeAvailable) {
        return this.simulateNativeCall<T>(functionName, args);
      }
      return new Promise<T>((resolve, reject) => {
        const promiseId = this.lastPromiseId++;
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
    ```
  - Native listener (lines 95–110): Listens for `__juce__complete` events with `{ promiseId: number; result: any }` and clears the 5000ms timeout guard.
  - Browser simulation fallback (lines 256–298): `simulateNativeCall` provides in-memory mock responses for standalone `npm run dev`.
- **File**: `Source/WebPluginEditor.h`
  - Lines 138–308: Native C++ functions bound via JUCE 8 `options.withNativeFunction(name, [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion) { completion(result); })`.
  - Currently exposes: `getPluginParameters`, `setPluginParameter`, `triggerComposition`, `connectReaper`, `toggleMaximizeWindow`, `isWindowMaximized`, `triggerNativeNote`, `triggerNativeNoteOn`, `triggerNativeNoteOff`, `syncArrangeGridToNative`, `getDawTransportState`.

### 1.3 C++ Phase 3 Specification Contracts
- **File**: `.agents/teamwork/orchestrator_phase3/SCOPE.md`
  - Section 31–55 defines `Source/DSP/ModulationMatrix.h`:
    - Sources: `ModSource` enum (17 items: `None`, `LFO1`..`LFO4`, `MSEG1`..`MSEG2`, `EnvFollower1`..`EnvFollower2`, `Macro1`..`Macro8`, `Count`).
    - Destinations: `ModDestination` enum (14 items: `None`, `ReeseCutoff`, `ReeseResonance`, `ReeseDetune`, `ReeseDrive`, `ReeseSubLevel`, `Sub808PitchDecay`, `Sub808Drive`, `Sub808Glide`, `VerveWavetablePos`, `VerveFilterCutoff`, `DrumPitch`, `MasterFilterCutoff`, `MasterDistortion`, `Count`).
    - ModSlot: `{ ModSource source, ModDestination destination, float amount (-1.0f to +1.0f), bool enabled }`.
    - Total slots: `static constexpr size_t kMaxSlots = 64;`.
  - Section 80–84 defines the React Modulation Matrix UI Tab:
    - Component in `Frontend/Web/src/components/ModulationMatrixTab.tsx`.
    - Visual matrix routing 17 sources to 14 destinations across up to 64 active slots.
    - Bipolar sliders (-100% to +100%), slot enable/bypass toggles, source/dest dropdowns, clear all button.
    - Bound to `JuceBridge.ts` via native IPC commands (`setModSlot`, `getModMatrixState`, `resetModMatrix`).

### 1.4 Frontend Build and Test Baseline
- Command: `npm --prefix Frontend/Web run build`
  - Result: Built in 17.55s, exit code 0 (`dist/index.html`, `dist/assets/index-2977ee51.css` 84.55 kB, `dist/assets/index-ec3d150f.js` 711.74 kB).
- Command: `npm --prefix Frontend/Web run type-check`
  - Result: TypeScript `tsc --noEmit` passed with exit code 0.
- Command: `npm --prefix Frontend/Web run test -- --run src/__tests__`
  - Result: 5/5 Vitest tests passed in 309ms (`JuceBridgeAdversarial.spec.ts`).

---

## 2. Logic Chain

1. **Seamless Tab Integration**:
   - `App.tsx` controls top-level navigation using a discriminated union `mainView`.
   - Extending `mainView` to include `'modmatrix'` and placing a tab button in the navigation bar allows full access without disrupting existing panels (`'mixer'`, `'arrange'`, `'synth'`, etc.).
   - The tab will occupy the central panel area with dynamic sidebar expansion (`col-span-6` to `col-span-12`), providing ample horizontal space for 64 slots.

2. **64-Slot Manageability via Bank Pagination & Dual View Modes**:
   - Displaying 64 slots in a single unorganized vertical list causes cognitive overload and excessive scrolling.
   - Dividing the 64 slots into 4 banks (Bank A: 1–16, Bank B: 17–32, Bank C: 33–48, Bank D: 49–64) with quick bank tabs or an "All (64)" view ensures fast navigation.
   - Offering dual view modes:
     1. **Slot List Mode**: Detailed card/row per slot with large bipolar sliders, source/destination dropdowns, numerical percentage readout, invert button, bypass toggle, and clear button.
     2. **17x14 Crossbar Matrix Grid Mode**: High-density routing grid mapping all 17 sources against 14 destinations, allowing instant cross-point discovery and click-to-route.

3. **Bipolar Slider with Visual Polarity Color Cues**:
   - Depth ranges from `-100%` (`-1.0f`) to `+100%` (`+1.0f`).
   - Center position (`0.0f`) represents no modulation.
   - Requirement specifies cyan for positive and magenta for negative:
     - When `amount > 0`: Cyan bar (`#06b6d4` / `bg-cyan-500`) expands from center (50%) to the right, depth badge displays `+XX%` in cyan.
     - When `amount < 0`: Magenta bar (`#ec4899` / `bg-pink-500`) expands from center (50%) to the left, depth badge displays `-XX%` in magenta.
     - When `amount === 0`: Neutral gray tick at center, displaying `0%`.
   - Double-clicking or clicking a "0" notch snaps the slider back to `0%`.
   - An "Inv" button toggles sign (`amount = -amount`).

4. **IPC Synchronization & Throttling Guard**:
   - Rapidly scrubbing a bipolar slider produces dozens of mouse move events per second.
   - Invoking `JuceBridge.invoke('setModSlot', ...)` on every micro-move would inundate the Windows WebView2 message loop, creating IPC serialization backpressure.
   - To achieve real-time responsiveness without IPC overhead:
     - The React component immediately mutates local state for 60–120 FPS visual smoothness.
     - IPC calls are throttled using a 16ms–25ms timer (~40–60 Hz dispatch rate).
     - When the user releases the slider (`onPointerUp` / `onChangeEnd`), an immediate flush occurs, ensuring the precise resting value is delivered to JUCE.
   - `JuceBridge.ts` is extended with four typed methods:
     1. `setModSlot(slotIndex: number, source: number, destination: number, amount: number, enabled: boolean): Promise<boolean>`
     2. `getModMatrixState(): Promise<ModSlotDto[]>`
     3. `clearModSlot(slotIndex: number): Promise<boolean>`
     4. `resetModMatrix(): Promise<boolean>`
   - In simulation mode, `simulateNativeCall` maintains a 64-slot mock array so frontend standalone development (`npm run dev`) is fully functional.

5. **Real-Time Safety & DSP Alignment**:
   - Data structures in TypeScript strictly match `DSGNRG::DSP::ModSource` (uint8_t 0..16) and `DSGNRG::DSP::ModDestination` (uint8_t 0..13).
   - In `Source/WebPluginEditor.h`, native handlers will pass updates to `audioProcessor.getModulationMatrix().setSlot(slotIndex, slot)` without allocating heap memory on the audio thread.

---

## 3. Caveats

1. **C++ Native IPC Implementation**:
   - `WebPluginEditor.h` currently lacks `setModSlot`, `getModMatrixState`, and `resetModMatrix` registrations because Phase 3 C++ DSP implementation is occurring in parallel (Explorer 1 / Explorer 2).
   - `JuceBridge.ts` must provide simulation fallbacks so the frontend runs and builds independently before C++ bindings are merged.
2. **Phase 4 Telemetry Animation**:
   - Displaying real-time animated LFO/MSEG output curves on the matrix slots requires high-frequency telemetry from `TelemetryFifo`. In Phase 3, slots display static/interactive depth values and live telemetry hooks are prepared for Phase 4.
3. **Screen Resolution & Minimum Viewport Size**:
   - In small window sizes, the 17x14 Crossbar Grid requires horizontal scrolling. The Slot List view should be the default view as it responds gracefully across all screen dimensions.

---

## 4. Conclusion

The React Modulation Matrix architecture has been designed to meet all Phase 3 requirements. The implementation plan comprises:

1. **`Frontend/Web/src/types/ModulationMatrixTypes.ts`**:
   - Enums: `ModSource` (17 values), `ModDestination` (14 values).
   - Interface: `ModSlot` (`index`, `source`, `destination`, `amount`, `enabled`).
   - Metadata mappings: Groups, friendly labels, and color tokens.
2. **`Frontend/Web/src/components/ModulationMatrixTab.tsx`**:
   - 64 dynamic modulation slots with Bank tabs (A: 1–16, B: 17–32, C: 33–48, D: 49–64) and "All (64)" view.
   - Dual view modes: **Slot List** (detailed cards with bipolar sliders) and **Crossbar Matrix** (17x14 compact routing table).
   - Interactive bipolar sliders (-100% to +100%) with visual polarity color cues (cyan for positive, magenta for negative, neutral center).
   - Slot bypass/enable toggle, quick invert button, per-slot clear button, and master reset button.
   - Throttled IPC dispatcher with 20ms debounce and guaranteed pointer-up terminal flush.
3. **`Frontend/Web/src/services/JuceBridge.ts`**:
   - Extensions: `setModSlot`, `getModMatrixState`, `clearModSlot`, `resetModMatrix`.
   - Standalone browser simulation support with preloaded demo routings (Reese Wobble, 808 Drive, Formant Sweep).
4. **`Frontend/Web/src/App.tsx` Integration**:
   - Add `'modmatrix'` to `mainView` type and render tab switcher button `⚡ Mod Matrix`.
   - Seamlessly display `<ModulationMatrixTab onLog={addLog} />` in the active viewport.
5. **Vitest Test Suite (`Frontend/Web/src/__tests__/ModulationMatrix.spec.ts`)**:
   - Verifies 64-slot indexing, enum parity, bipolar bounds `[-1.0, 1.0]`, polarity color resolution, bypass toggles, reset operations, and throttled IPC emission.

---

## 5. Verification Method

### 5.1 Verification Commands
To independently verify the frontend components and IPC bridge:

1. **TypeScript Type Check**:
   ```powershell
   npm --prefix Frontend/Web run type-check
   ```
   *Expected outcome*: Exits with code 0 (zero type errors).

2. **Unit Tests (Vitest)**:
   ```powershell
   npm --prefix Frontend/Web run test -- --run src/__tests__
   ```
   *Expected outcome*: All test suites pass with 100% success rate.

3. **Production Bundle Build**:
   ```powershell
   npm --prefix Frontend/Web run build
   ```
   *Expected outcome*: Vite compiles all React/TypeScript components into `Frontend/Web/dist/` with exit code 0.

### 5.2 Key Inspection Files
- `Frontend/Web/src/components/ModulationMatrixTab.tsx` (or `ModulationMatrix.tsx`)
- `Frontend/Web/src/services/JuceBridge.ts`
- `Frontend/Web/src/App.tsx`
- `Frontend/Web/src/__tests__/ModulationMatrix.spec.ts`

### 5.3 Invalidation Conditions
- Any TypeScript error under `npm run type-check`.
- Any unhandled promise rejection or memory leak in `JuceBridge.ts`.
- Any mismatch between frontend `ModSource` / `ModDestination` enums and C++ `Source/DSP/ModulationMatrix.h`.
- Unthrottled IPC invocations causing high-frequency spam (> 60 calls/sec per slot) during rapid slider movement.
