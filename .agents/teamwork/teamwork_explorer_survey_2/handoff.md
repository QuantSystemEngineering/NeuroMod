# Handoff Report: Frontend Architecture & UX Telemetry Survey
**Explorer**: Explorer 2 (Frontend Telemetry Surveyor)
**Working Directory**: `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3`
**State Folder**: `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_survey_2`
**Target Report**: `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_survey_2\survey_frontend.md`

---

## 1. Observation

1. **DOM Meter Bottleneck**:
   - In `Frontend/Web/src/components/DnbMixer.tsx` (lines 410–421 and 502–512), meters are rendered using standard HTML divs with inline CSS styles tied to track volume:
     ```tsx
     <div className="w-3 h-28 bg-gray-900 rounded-sm overflow-hidden flex flex-col-reverse p-0.5 border border-gray-800">
       <div
         className="w-full rounded-sm transition-all duration-75"
         style={{
           height: track.muted ? '0%' : `${Math.min(100, (track.volume ?? 0.8) * 85)}%`,
           background: (track.volume ?? 0.8) > 1.0
             ? 'linear-gradient(to top, #10b981 70%, #f59e0b 85%, #ef4444 100%)'
             : 'linear-gradient(to top, #10b981 80%, #f59e0b 100%)'
         }}
       />
     </div>
     ```
   - These meters do not reflect actual audio thread true peak, RMS, or frequency spectrum. If telemetry were routed to React state, it would trigger 60 VDOM reconciliations per second across all channels.
2. **C++ Telemetry FIFO Parity**:
   - In `Source/Audio/TelemetryFifo.h` (lines 15–26), `struct TelemetryFrame` is already fully implemented with:
     ```cpp
     struct alignas(16) TelemetryFrame {
         float peakMasterL = 0.0f;
         float peakMasterR = 0.0f;
         float rmsMasterL  = 0.0f;
         float rmsMasterR  = 0.0f;
         float peakKick    = 0.0f;
         float peakSub     = 0.0f;
         float peakReese   = 0.0f;
         float playheadPos = 0.0f;
         std::array<float, 512> spectrumBins{}; // 512-bin FFT magnitude summary (from 1024-point FFT)
     };
     ```
   - In `Source/PluginProcessor.cpp` line 707, `telemetryFifo.pushAudioBlock(...)` streams audio blocks with zero allocations and zero locks.
   - In `Source/WebPluginEditor.h`, `requestTelemetry` native function was not yet registered to pop from `telemetryFifo`.
3. **Frontend Bridge Architecture**:
   - In `Frontend/Web/src/services/JuceBridge.ts` lines 28–36 and 185–198:
     `TelemetryFrame` interface exists and `on('telemetry', ...)` provides a standalone simulation fallback with `new Array(512).fill(0)` and mock peaks.
   - `Frontend/Web/src/core/JuceBridge.ts` re-exports `services/JuceBridge.ts`.
4. **Rotary Controls & Layout Status**:
   - All parameter inputs in `Frontend/Web/src/components` (`DnbMixer.tsx`, `SoundDesignPanel.tsx`, `App.tsx`) use standard HTML range sliders (`<input type="range">`). There are zero rotary knob components.
   - In `App.tsx` lines 893–994, `LibraryBrowser` and `ModulationMatrixTab` are configured as full-screen modal/page tabs rather than a docked 3-pane layout. No `DeviceInspector` or performance macro scene morphing engine currently exists.
5. **Build & Test Verification**:
   - `npm run build` executed in `Frontend/Web` transformed 2295 modules and completed in 17.44s with exit code 0 (`dist/index.html` generated).
   - `npx vitest run` executed 38 passing tests in `src/__tests__/ModulationMatrix.spec.ts` (6 tests), `src/tests/core/JuceBridgeAdversarial.test.ts` (27 tests), and `src/__tests__/JuceBridgeAdversarial.spec.ts` (5 tests).

---

## 2. Logic Chain

1. From **Observation 1**, high-frequency audio telemetry passed into React component state forces full VDOM subtree re-evaluation, generating garbage collection spikes and dropped frames in WebView2.
2. Therefore, to fulfill **Requirement R4**, telemetry must bypass React's render pipeline entirely by maintaining a singleton typed buffer (`TelemetryService.ts`) and rendering directly via `requestAnimationFrame` on HTML5 `<canvas>` elements (`CanvasAudioMeter.tsx`, `CanvasOscilloscope.tsx`, `CanvasStereoMeter.tsx`, `CanvasFftSpectrum.tsx`).
3. From **Observation 2 and 3**, the C++ backend (`TelemetryFifo.h`) already produces the exact required telemetry structure (512 FFT bins, peak L/R, RMS L/R, stem peaks). Registering `requestTelemetry` in `Source/WebPluginEditor.h` completes the end-to-end native data pipeline.
4. From **Observation 4**, the user interface requires restructuring into a docked Bitwig/Ableton-style workspace (**Requirement R5**). This requires:
   - A 3-pane responsive shell (`DockedWorkspace.tsx`) with collapsible left dock (`LibraryBrowser`), center workspace (`DnbMixer` / `MidiArrangeView2`), and right dock (`ModulationMatrixTab`, `DeviceInspector`, `PerformanceMacroScenes`).
   - A dedicated `RotaryKnob.tsx` component implementing linear, logarithmic ($20\text{ Hz} - 20\text{ kHz}$), and bipolar center-detented drag physics with pointer capture.
   - A 4-scene snapshot interpolation engine (`PerformanceMacroScenes.tsx`) executing real-time 2D bilinear morphing across Scenes A, B, C, D with audio-thread slew filtering.

---

## 3. Caveats

1. **WebView2 vs. Headless Browser**: Standalone web development (`npm run dev`) lacks JUCE's native `window.__JUCE__.backend`. The specification incorporates a high-fidelity synthetic 174 BPM telemetry generator within `TelemetryService` to allow seamless visual debugging in standard browsers.
2. **Audio Unit / VST3 DPI Scaling**: On Windows high-DPI displays (125%, 150%, 200%), `<canvas>` elements must multiply their buffer size by `window.devicePixelRatio` and scale the context, otherwise visualizers appear blurry. The specification includes DPI-aware canvas scaling.

---

## 4. Conclusion

The frontend architecture and C++ telemetry pipeline have been mapped in detail. Comprehensive architectural blueprints, mathematical formulas, and code specifications for Requirements R4 and R5 have been documented in:
`g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_survey_2\survey_frontend.md`.

The implementation is partitioned into clear, self-contained components:
- **R4**: `TelemetryService.ts`, `CanvasAudioMeter.tsx`, `CanvasOscilloscope.tsx`, `CanvasStereoMeter.tsx`, `CanvasFftSpectrum.tsx`.
- **R5**: `RotaryKnob.tsx`, `DockedWorkspace.tsx`, `DeviceInspector.tsx`, `PerformanceMacroScenes.tsx`.
- **Bridge**: Registration of `requestTelemetry` in `Source/WebPluginEditor.h`.

---

## 5. Verification Method

1. **Verify Survey Report**:
   Inspect `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_survey_2\survey_frontend.md`.
2. **Verify Frontend Build**:
   ```powershell
   cd Frontend/Web
   npm run build
   ```
   Must output `✓ built in ...` with zero TypeScript or Rollup errors.
3. **Verify Vitest Test Runner**:
   ```powershell
   cd Frontend/Web
   npx vitest run src/__tests__
   ```
   All test suites in `src/__tests__` must pass with zero failures.
