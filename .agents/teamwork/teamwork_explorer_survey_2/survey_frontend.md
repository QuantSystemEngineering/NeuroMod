# Comprehensive Frontend Architecture Survey & Implementation Specification
## DSGNRG DNB MIDI VST3 DAW & Web Console
### Phase 4: High-Performance UX Telemetry, HTML5 Canvas Visualizers & Docked 3-Pane Workspace

---

## 1. Executive Summary & Survey Objectives

This survey investigates the frontend architecture of the **DSGNRG DNB MIDI VST3 DAW** (`Frontend/Web/...`) to design specifications for:
- **Requirement R4: High-Performance UX Telemetry & Canvas Visualizers**  
  Eliminating React DOM-meter components and replacing them with zero-reconciliation, GPU-accelerated HTML5 Canvas components (`CanvasAudioMeter.tsx`, oscilloscope, stereo meters, 512-point FFT spectrum visualizer) rendering continuously at 60 FPS without triggering React component re-renders.
- **Requirement R5: Modern Docked 3-Pane Responsive Workspace & Performance Macro Scenes**  
  Restructuring the interface into a Bitwig/Ableton-style docked workspace with collapsible sidebars (Library Browser, Modulation Matrix, Inspector), high-precision rotary knobs featuring linear, logarithmic, and bipolar drag physics, and a real-time 4-scene snapshot morphing engine.

### Key Invariants & Architectural Directives
1. **Zero React Re-renders on Audio Telemetry**: Under 60 FPS audio streaming, React's virtual DOM reconciliation loop must **never** be invoked. Canvas drawing loops run independently via `requestAnimationFrame` and read directly from typed memory buffers (`Float32Array`, scalar primitives).
2. **Deterministic Native Interop**: All JUCE 8 `WebBrowserComponent` bridge communications adhere to strictly typed JSON-RPC with monotonic integer promise IDs (`resultId`), 5000ms timeout rejection guards, and simulation fallbacks for standalone browser development (`npm run dev`).
3. **Responsive Docked Layout**: All sidebars must support independent collapse/expand states with animated width transitions, preserving arrange view and mixer viewport context without full-page navigation.
4. **Perceptually Accurate Rotary Controls**: Logarithmic mapping for audio frequencies ($20\text{ Hz} - 20\text{ kHz}$), linear mapping for standard levels, and bipolar center-detented physics for modulation/pan, with `Shift`-key fine adjustment and double-click default reset.

---

## 2. Current Frontend Codebase Inventory & Topology

### 2.1 Directory Structure (`Frontend/Web`)

```
Frontend/Web/
├── index.html
├── package.json           # React 18.2, Lucide, Tailwind 3.3, Vite 4.4, Vitest 0.34
├── vite.config.ts         # base: './', alias '@', proxy to 8080/8081
├── tsconfig.json          # TypeScript 5.0, ESNext target
├── src/
│   ├── main.tsx           # HashRouter, nativeLog WebView2 error/log capture
│   ├── App.tsx            # Main DAW container (1442 LOC)
│   ├── index.css          # Tailwind utilities, neon glows, scrollbars
│   ├── components/
│   │   ├── DnbMixer.tsx                 # 8-track strips, 4 AUX sends, routing matrix (705 LOC)
│   │   ├── MidiArrangeView2.tsx         # Multi-track arrange timeline & piano roll (1914 LOC)
│   │   ├── LibraryBrowser.tsx           # Presets, sample kits & MIDI patterns vault (318 LOC)
│   │   ├── ModulationMatrixTab.tsx      # 64-slot modulation matrix (566 LOC)
│   │   ├── SoundDesignPanel.tsx         # Built-in wavetable & FM synth (330 LOC)
│   │   ├── FuturisticDnbPanel.tsx       # ReeseMorph, BreakMutator, SubLock (696 LOC)
│   │   ├── TrackerMatrixView.tsx        # Hex pattern tracker view (635 LOC)
│   │   ├── HarmonicProgressionCanvas.tsx# Synfire harmonic progression editor (582 LOC)
│   │   ├── ReaperSyncPanel.tsx          # Reaper DAW WebSocket sync (420 LOC)
│   │   ├── AiComposerAssistant.tsx      # AI idea generation panel
│   │   ├── AiOrchestratorModal.tsx      # Full-song auto-arranger modal
│   │   ├── GenreTemplateModal.tsx       # Sub-genre template selector
│   │   └── PatternVisualization.tsx     # Legacy 2D canvas pattern grid (224 LOC)
│   ├── core/
│   │   ├── MidiEngine.ts                # Audio playback, tracks, note scheduler (1220 LOC)
│   │   ├── DnbEngine.ts                 # DNB pattern generation algorithms
│   │   ├── JuceBridge.ts                # Re-export of services/JuceBridge
│   │   ├── LibraryVault.ts              # Preset and sound metadata store
│   │   ├── CommandHistory.ts            # Undo/Redo stack manager
│   │   └── SymbolicHarmonicEngine.ts    # Chord math and modal voice leading
│   ├── services/
│   │   └── JuceBridge.ts                # Authoritative JUCE 8 WebBrowser bridge (366 LOC)
│   ├── types/
│   │   └── ModulationMatrixTypes.ts     # ModSource, ModDestination, ModSlotDto
│   └── __tests__/
│       ├── JuceBridgeAdversarial.spec.ts# 5 Vitest tests for bridge robustness
│       └── ModulationMatrix.spec.ts     # 6 Vitest tests for mod matrix slots
```

### 2.2 Existing DOM Meter Implementation & Bottlenecks

In `Frontend/Web/src/components/DnbMixer.tsx` (lines 410–421 and 502–512):
```tsx
{/* Simulated Peak Meter in DnbMixer.tsx */}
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

#### Bottleneck Analysis:
1. **Static / Tied to Volume Slider**: The meter does not reflect actual audio waveform peaks or RMS amplitudes; it is merely an animation of the volume slider's static value.
2. **React Reconciliation Penalty**: If actual telemetry metrics (e.g. 60 updates/sec across 8 channels + 4 AUX busses + Master = 780 values/sec) were fed into React state (`setMidiTracks` or `setTelemetry`), React would:
   - Run VDOM diffing for every channel strip 60 times per second.
   - Generate string concatenations for inline styles (`style={{ height: '74.2%' }}`).
   - Trigger browser layout reflows and CSS style recalculations in WebView2.
   - Consume 30–50% of the render thread's CPU time, causing UI micro-stutters and audio dropouts.
3. **No True Peak, RMS, or FFT**: No true peak overshooting hold lines, no RMS level integration, no stereo balance goniometer, and no 512-point spectral visualizer.

### 2.3 Existing Workspace Layout in `App.tsx`

`App.tsx` currently manages workspace panes using a 12-column grid:
- **Left Sidebar** (Col 3, collapsible): houses `Neural DNB Generator`, `Sonic Controls` (Tempo, Sub-Genre, Root Key), and `Engine Modules`.
- **Right Sidebar** (Col 3, collapsible): houses `Snapshot Archive`, `Neural/DSP Logs`, and `Test Suite`.
- **Center Pane** (Col 6 / Col 9 / Col 12):
  - View switcher buttons toggle full-screen view components: `mixer`, `arrange`, `reaper`, `synth`, `matrix`, `sampler`, `library`, `tracker`, `ai-assist`, `harmony`.
- **Deficiencies against R5**:
  - `LibraryBrowser` is isolated as a full-page tab rather than a docked expandable left browser panel.
  - `ModulationMatrixTab` is isolated as a full-page tab rather than a docked collapsible bottom/right panel.
  - No `DeviceInspector` exists to show real-time track and voice parameters while arranging notes.
  - All parameter controls use basic HTML `<input type="range">` sliders without rotary knob physics, logarithmic audio taper, or center-detented bipolar interaction.
  - No performance macro scene morphing pad exists.

---

## 3. Telemetry Bridging: JUCE C++ to Web

### 3.1 C++ Real-Time Telemetry Engine (`Source/Audio/TelemetryFifo.h`)

The C++ backend already contains an ultra-low-latency, lock-free SPSC (Single Producer Single Consumer) ring buffer designed specifically for streaming audio metrics to the UI:

```cpp
// Source/Audio/TelemetryFifo.h
struct alignas(16) TelemetryFrame
{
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

- In `Source/PluginProcessor.cpp` line 707:
  ```cpp
  telemetryFifo.pushAudioBlock(masterBuffer, kickBuffer, subBuffer, reeseBuffer, 0, numSamples, playheadBeats);
  ```
- **Real-Time Safety Compliance**: Zero heap allocations (`malloc`, `new`), zero locks (`std::mutex`), zero system calls. The sliding window Hann FFT uses pre-allocated buffers and JUCE's vector-accelerated `juce::dsp::FFT`.
- **Capacity**: 128 frames. Consumer retrieves via `telemetryFifo.popLatestFrame(TelemetryFrame& outFrame)` which skips old frames and returns the latest metrics instantly.

### 3.2 Native Bridge Gap Analysis (`Source/WebPluginEditor.h`)

In `Source/WebPluginEditor.h`, native functions `getPluginParameters`, `setPluginParameter`, `triggerNativeNote`, `syncArrangeGridToNative`, and `setModSlot` are registered.
However, `requestTelemetry` is declared in TypeScript (`services/JuceBridge.ts`), but was not yet registered in `WebPluginEditor.h`.

#### Required Native Implementation in `WebPluginEditor.h`:
```cpp
browserOptions = browserOptions.withNativeFunction("requestTelemetry", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
{
    DSGNRG::Audio::TelemetryFrame frame;
    if (audioProcessor.getTelemetryFifo().popLatestFrame(frame))
    {
        juce::DynamicObject::Ptr obj = new juce::DynamicObject();
        obj->setProperty("peakMasterL", frame.peakMasterL);
        obj->setProperty("peakMasterR", frame.peakMasterR);
        obj->setProperty("rmsMasterL",  frame.rmsMasterL);
        obj->setProperty("rmsMasterR",  frame.rmsMasterR);
        obj->setProperty("peakKick",    frame.peakKick);
        obj->setProperty("peakSub",     frame.peakSub);
        obj->setProperty("peakReese",   frame.peakReese);
        obj->setProperty("playheadPos", frame.playheadPos);

        juce::Array<juce::var> bins;
        bins.ensureStorageAllocated(DSGNRG::Audio::TelemetryFifo::NUM_BINS);
        for (int i = 0; i < DSGNRG::Audio::TelemetryFifo::NUM_BINS; ++i)
            bins.add(frame.spectrumBins[i]);
        obj->setProperty("fftBins", bins);

        completion(juce::var(obj.get()));
        return;
    }
    completion(juce::var());
});
```

Alternatively, `WebPluginEditor` can run a 60 FPS `juce::Timer` on the message thread and call `webView->emitEventIfBrowserIsVisible("telemetry", telemetryVar)` to push frames directly without client round-trip latency.

---

## 4. Requirement R4 Specification: High-Performance Canvas Visualizers

### 4.1 The Zero-Reconciliation Architecture (`TelemetryService.ts`)

To guarantee **zero React DOM re-renders**, telemetry data flows through a dedicated singleton `TelemetryService`:

```
┌─────────────────────────────────┐
│ JUCE C++ Engine (60 FPS push)   │
│ Or Standalone Browser Generator │
└────────────────┬────────────────┘
                 │ (Raw Float/Array payload)
                 ▼
┌────────────────────────────────────────────────────────┐
│ TelemetryService (Singleton Store)                     │
│ - Float32Array fftBins (512 floats)                    │
│ - Float32Array channelPeaks (16 floats)                │
│ - Float32Array channelRms (16 floats)                  │
│ - Scalar masterPeaks, RMS, playhead                    │
│ ⚠️ NO React useState / NO component re-renders         │
└──────────┬─────────────────────────────┬───────────────┘
           │ Direct memory read          │ Direct memory read
           ▼ (inside RAF loop)           ▼ (inside RAF loop)
┌────────────────────────┐      ┌────────────────────────┐
│ CanvasAudioMeter.tsx   │      │ CanvasFftSpectrum.tsx  │
│ - canvas.getContext(2d)│      │ - canvas.getContext(2d)│
│ - 60 FPS RAF loop      │      │ - 60 FPS RAF loop      │
└────────────────────────┘      └────────────────────────┘
```

#### Core Data Structures (`TelemetryService.ts`):
```typescript
export interface TelemetryData {
  peakMasterL: number;
  peakMasterR: number;
  rmsMasterL: number;
  rmsMasterR: number;
  peakBuses: Float32Array; // 16 channels / busses
  rmsBuses: Float32Array;
  fftBins: Float32Array;   // 512 bins
  playheadPos: number;
}
```

#### Simulation Engine for Standalone Development (`npm run dev`):
When running outside the VST3 host, `TelemetryService` generates synthetic DNB telemetry matching a 174 BPM groove:
- **Sub-Bass (35–65 Hz)**: Continuous high-energy sinusoidal wave with gentle wobble.
- **Kick Pulse (55–100 Hz)**: Sharp exponential transient bursts on beats 1.1 and 1.3.
- **Snare Crack (200–250 Hz & 4–6 kHz)**: High-amplitude transient on beats 1.2 and 1.4.
- **Cymbal / Shuffle (> 8 kHz)**: Shuffling 16th-note noise carpet.
- **Stereo Variance**: Controlled phase offsets creating natural stereo meter width.

### 4.2 Component 1: `CanvasAudioMeter.tsx`

Replaces the DOM meter divs in `DnbMixer.tsx` and the master output strip.

#### Functional Requirements:
1. **Dual Display (Peak + RMS)**:
   - Inner solid bar: RMS level (integrated average energy over 300ms window).
   - Outer lighter bar: Instantaneous True Peak.
   - Thin horizontal indicator line: Peak Hold with 1.5-second hold time followed by exponential decay ($20\text{ dB/second}$).
2. **True Peak Clip LED**:
   - Indicator square at the top of the meter that illuminates bright red (`#ff0033`) with neon glow when signal reaches or exceeds $0.0\text{ dBFS}$ ($\ge 1.0$).
   - Stays latched until clicked by the user to reset.
3. **Graduated dB Color Palette**:
   - $- \infty \text{ to } -12\text{ dBFS}$: Matrix Green (`#10b981`)
   - $-12 \text{ to } -6\text{ dBFS}$: Cyan / Electric Emerald (`#06b6d4`)
   - $-6 \text{ to } -2\text{ dBFS}$: Cyber Amber (`#f59e0b`)
   - $-2 \text{ to } 0\text{ dBFS}$: Warn Orange (`#f97316`)
   - $> 0\text{ dBFS}$: Danger Crimson (`#ef4444`)
4. **Decibel Graticule Markings**:
   - Linear pixel scaling mapped to non-linear dB:
     $$y(\text{dB}) = H \cdot \left(1 - \frac{\text{dB} - \text{dB}_{\min}}{\text{dB}_{\max} - \text{dB}_{\min}}\right)$$
     with $\text{dB}_{\min} = -60\text{ dB}$, $\text{dB}_{\max} = +3\text{ dB}$.

#### Component Props Interface:
```typescript
export interface CanvasAudioMeterProps {
  sourceId: 'masterL' | 'masterR' | 'kick' | 'sub' | 'reese' | string; // Track/channel identifier
  channelIndex?: number;
  width?: number;          // Default: 12px for mixer strip, 18px for master
  height?: number;         // Default: 128px
  orientation?: 'vertical' | 'horizontal';
  showScale?: boolean;     // Draws dB ticks alongside meter
  showClipLed?: boolean;   // Draws top clip indicator
  className?: string;
}
```

#### Rendering Loop Implementation Pattern:
```typescript
export const CanvasAudioMeter: React.FC<CanvasAudioMeterProps> = ({
  sourceId,
  channelIndex = 0,
  width = 12,
  height = 128,
  showClipLed = true,
  className = ''
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    // Retina / High-DPI support
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    let peakHold = 0;
    let peakHoldTimer = 0;
    let clipLatched = false;
    let animId: number;

    const render = (now: number) => {
      // 1. Fetch raw telemetry without React state
      const telemetry = TelemetryService.getInstance().getTelemetry();
      const rawPeak = TelemetryService.getInstance().getChannelPeak(sourceId, channelIndex);
      const rawRms = TelemetryService.getInstance().getChannelRms(sourceId, channelIndex);

      // 2. Ballistics calculation
      if (rawPeak >= 1.0) clipLatched = true;
      if (rawPeak >= peakHold) {
        peakHold = rawPeak;
        peakHoldTimer = now + 1500; // Hold for 1.5s
      } else if (now > peakHoldTimer) {
        peakHold = Math.max(0, peakHold - 0.015); // Decay
      }

      // 3. Clear and render canvas gradients
      ctx.clearRect(0, 0, width, height);

      // Draw background channel
      ctx.fillStyle = '#0a0910';
      ctx.fillRect(0, 0, width, height);

      // Convert levels to pixel heights via dB mapping
      const peakY = dbToY(ampToDb(rawPeak), height);
      const rmsY = dbToY(ampToDb(rawRms), height);
      const holdY = dbToY(ampToDb(peakHold), height);

      // Draw RMS fill
      const grad = ctx.createLinearGradient(0, height, 0, 0);
      grad.addColorStop(0.0, '#10b981');
      grad.addColorStop(0.7, '#06b6d4');
      grad.addColorStop(0.85, '#f59e0b');
      grad.addColorStop(1.0, '#ef4444');

      ctx.fillStyle = grad;
      ctx.fillRect(1, rmsY, width - 2, height - rmsY);

      // Draw Peak needle
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(0, peakY, width, 1.5);

      // Draw Peak Hold bar
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(0, holdY, width, 1.5);

      // Draw Clip LED
      if (showClipLed) {
        ctx.fillStyle = clipLatched ? '#ff0033' : '#330a10';
        ctx.fillRect(1, 1, width - 2, 4);
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, [sourceId, channelIndex, width, height, showClipLed]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: `${width}px`, height: `${height}px` }}
      className={`rounded cursor-pointer select-none ${className}`}
    />
  );
};
```

### 4.3 Component 2: `CanvasOscilloscope.tsx`

#### Functional Requirements:
1. **Real-Time Time-Domain Trace**: Visualizes input audio waveform directly in real-time.
2. **Rising-Edge Triggering**: Implements an edge-detection search over recent buffer samples so periodic waveforms (e.g., 44 Hz sub sine, 110 Hz Reese bass) stay locked and stationary on screen rather than jittering erratically.
3. **Phosphor Persistence Tail**: Clears the canvas using `ctx.fillStyle = 'rgba(6, 5, 10, 0.2)'` on each frame, producing an authentic analog cathode-ray oscilloscope phosphor decay trail.
4. **Neon Glow Styling**: Path stroke configured with `ctx.shadowBlur = 10` and `ctx.shadowColor = '#10b981'`.

### 4.4 Component 3: `CanvasStereoMeter.tsx`

#### Functional Requirements:
1. **Dual Independent Channels (Left & Right)**: Side-by-side vertical meters with true-peak markers.
2. **Phase Correlation Goniometer / Meter**: Horizontal phase indicator bar spanning from $-1.0$ (complete antiphase cancellation) through $0.0$ (true stereo width) to $+1.0$ (perfect mono compatibility).
3. **Stereo Balance Vector**: Real-time readout of Left/Right energy center of gravity.

### 4.5 Component 4: `CanvasFftSpectrum.tsx` (512-Point FFT Spectrum Visualizer)

#### Functional Requirements:
1. **Direct Ingestion of 512 FFT Magnitude Bins**: Consumes `TelemetryFrame.spectrumBins[512]` from the C++ DSP engine.
2. **Logarithmic Frequency Warping**:
   Acoustic frequencies are logarithmically distributed across the horizontal axis:
   $$x(i) = W \cdot \frac{\log_{10}(f_i / f_{\min})}{\log_{10}(f_{\max} / f_{\min})}$$
   where $f_i = i \cdot \frac{f_s}{N}$ ($f_s = 44100$, $N = 1024$), $f_{\min} = 20\text{ Hz}$, $f_{\max} = 20000\text{ Hz}$.
3. **Decibel Dynamic Range**:
   Magnitude mapped from $-80\text{ dBFS}$ (floor) to $+6\text{ dBFS}$ (ceiling).
4. **Smooth Curve Generation & Peak Hold**:
   - Spline curve drawing using bezier control points between interpolated bins.
   - Translucent gradient fill beneath the curve (`rgba(6, 182, 212, 0.35)` to `rgba(16, 185, 129, 0.05)`).
   - Peak Hold line with gravity drop ($g = 0.5\text{ dB/frame}$).
5. **DNB Acoustic Range Annotations**:
   Visual highlights identifying essential DNB frequency zones:
   - **SUB**: $30\text{ Hz} - 80\text{ Hz}$ (Sub-bass fundamentals)
   - **PUNCH**: $120\text{ Hz} - 250\text{ Hz}$ (Kick punch & snare fundamental)
   - **BITE**: $1.2\text{ kHz} - 3.5\text{ kHz}$ (Reese formant grit & vocal bite)
   - **AIR**: $> 8\text{ kHz}$ (Hi-hat sizzle & breath)

---

## 5. Requirement R5 Specification: Modern Docked 3-Pane Responsive Workspace & Performance Macro Scenes

### 5.1 Docked 3-Pane Responsive Workspace Layout

Modern production DAWs (Bitwig Studio, Ableton Live, Studio One) utilize docked, collapsible sidebar panels around a central arranger/mixer workspace to avoid disorienting modal screen switches.

#### Proposed Layout Architecture:
```
+---------------------------------------------------------------------------------------------------+
| ⚡ NEUROMOD TOP TRANSPORT & MASTER TELEMETRY BAR                                                    |
| [Play] [Pause] [Bar/Beat] [BPM] [Timecode] [Undo/Redo]  | [CanvasStereoMeter] [Mini-Oscilloscope] |
+------------------+------------------------------------------------------------+--------------------+
| LEFT DOCKED PANE | CENTER WORKSPACE VIEWPORT                                  | RIGHT DOCKED PANE  |
| (Collapsible: B) | (Dynamic: 8-Track Mixer / Arrange Matrix / Hex Tracker)    | (Collapsible: I/M) |
|                  |                                                            |                    |
| Tabs:            | Active View Switcher:                                      | Tabs:              |
| [📦 Vault]       | [🎛️ Mixer Strips] [🎹 Arrange Timeline] [🎚️ Reaper Link]   | [🔍 Inspector]     |
| [📁 Files]       |                                                            | [⚡ Mod Matrix]    |
|                  | +--------------------------------------------------------+ | [🎛️ Macro Scenes]  |
| • Sound Kits     | | Main Workspace Content:                                | |                    |
| • Synth Presets  | | - DnbMixer with CanvasAudioMeter strips               | | • Selected Track |
| • MIDI Grooves   | | - MidiArrangeView2 timeline & automation               | |   Parameters     |
| • Search / Tags  | | - 512-point CanvasFftSpectrum master overlay           | | • Rotary Knobs   |
|                  | +--------------------------------------------------------+ | • 64-Slot Matrix   |
| Width: 320px     | Flex-1 (Expands dynamically on sidebar collapse)           | Width: 340px       |
+------------------+------------------------------------------------------------+--------------------+
```

#### Dock State Management (`useWorkspaceLayout`):
- `leftPaneOpen`: `boolean` (Default: `true`)
- `rightPaneOpen`: `boolean` (Default: `true`)
- `activeLeftTab`: `'vault' | 'files'`
- `activeRightTab`: `'inspector' | 'modmatrix' | 'macroscenes'`
- `centerView`: `'mixer' | 'arrange' | 'tracker' | 'synth' | 'harmony'`
- **Keyboard Accelerators**:
  - `B`: Toggle Left Browser / Vault Dock
  - `I`: Toggle Right Inspector Dock
  - `M`: Toggle Right Modulation Matrix Dock
  - `Tab`: Toggle between Mixer Console and Arrangement Timeline

### 5.2 Rotary Knob Physics Engine (`RotaryKnob.tsx`)

#### Physical Drag Interactions:
1. **Vertical Pointer Drag**: Dragging up increases value; dragging down decreases value. Total travel: $160\text{ pixels}$ for full sweep.
2. **Pointer Capture**: Uses `pointerId.setPointerCapture` so rapid mouse gestures never lose focus or drop events outside the browser window boundary.
3. **High-Precision Fine Adjustment**: Holding `Shift` reduces delta sensitivity by $5\times$ (requires $800\text{ pixels}$ for full sweep).
4. **Double-Click Reset**: Instant reset to specified `defaultValue`.

#### Mathematical Tapers:
1. **Linear (`mode="linear"`)**:
   $$V(t) = V_{\min} + t \cdot (V_{\max} - V_{\min}), \quad t \in [0, 1]$$
   Used for: Volume faders, send amounts, wet/dry mix, macro percentages.
2. **Logarithmic (`mode="logarithmic"`)**:
   Audio frequency parameters must scale exponentially to align with musical octaves:
   $$V(t) = V_{\min} \cdot \left(\frac{V_{\max}}{V_{\min}}\right)^t, \quad V_{\min} > 0$$
   Inverse for normalized angle:
   $$t(V) = \frac{\ln(V / V_{\min})}{\ln(V_{\max} / V_{\min})}$$
   Used for: Filter cutoff ($20\text{ Hz} - 20000\text{ Hz}$), LFO rate ($0.05\text{ Hz} - 50\text{ Hz}$), envelope release ($1\text{ ms} - 10000\text{ ms}$).
3. **Bipolar (`mode="bipolar"`)**:
   Zero-centered at 12 o'clock ($t = 0.5$):
   $$V(t) = (2t - 1) \cdot V_{\max}, \quad t \in [0, 1]$$
   - **Magnetic Center Snap**: If normalized position falls within $\pm 2.5\%$ of center ($t \in [0.475, 0.525]$), $t$ snaps cleanly to $0.5$ ($V = 0.0$).
   - **Arc Rendering**: Arcs sweep clockwise from 12 o'clock in cyan (`#06b6d4`) for positive values, and counter-clockwise in purple/amber (`#a855f7`) for negative values.
   - Used for: Stereo Pan ($-1.0 \text{ to } +1.0$), Pitch Bend ($-24 \text{ to } +24\text{ semitones}$), Mod Matrix Amounts ($-1.0 \text{ to } +1.0$).

#### Visual Rendering:
- Anti-aliased SVG track arc with $270^\circ$ sweep angle (from $135^\circ$ to $405^\circ$).
- Glowing pointer needle and LED track fill.
- Integrated numeric text readout with custom units (`dB`, `Hz`, `%`, `ms`, `st`).

### 5.3 Performance Macro Scenes Engine (`PerformanceMacroScenes.tsx`)

Performance Macro Scenes allow performers and sound designers to store parameter snapshots across multiple synthesis engines and morph seamlessly between them in real-time.

#### Data Structure (`MacroScene.ts`):
```typescript
export interface MacroParameterTarget {
  paramId: string;
  name: string;
  value: number; // Normalized 0..1 or absolute
  unit: string;
}

export interface MacroSceneSnapshot {
  id: 'scene_a' | 'scene_b' | 'scene_c' | 'scene_d';
  name: string;
  color: string;
  parameters: Record<string, number>;
}
```

#### Snapshot Target Parameters:
1. `reeseCutoff`: Mid-bass filter cutoff ($40\text{ Hz} - 12000\text{ Hz}$)
2. `reeseDrive`: Waveshaper Chebyshev drive ($0\% - 100\%$)
3. `subDuck`: SubLock sidechain ducking depth ($0\% - 100\%$)
4. `crushAux`: AUX 1 tape saturation send ($0.0 - 1.0$)
5. `reverbAux`: AUX 2 lush shimmer reverb send ($0.0 - 1.0$)
6. `delayAux`: AUX 3 ping-pong delay send ($0.0 - 1.0$)
7. `tempoBpm`: DAW Master Tempo ($160 - 180\text{ BPM}$)
8. `grooveSwing`: Swing DNA offset ($0\% - 50\%$)

#### Real-Time Bilinear Morphing Math:
For 4 scenes placed on the corners of a 2D morph pad $(x, y) \in [0, 1]^2$:
- Scene A: $(0, 0)$
- Scene B: $(1, 0)$
- Scene C: $(0, 1)$
- Scene D: $(1, 1)$

Weights:
$$w_A = (1 - x)(1 - y)$$
$$w_B = x(1 - y)$$
$$w_C = (1 - x)y$$
$$w_D = xy$$
$$\sum_{i \in \{A, B, C, D\}} w_i = 1$$

Interpolated parameter value:
$$P(x, y) = w_A P_A + w_B P_B + w_C P_C + w_D P_D$$

#### Audio Thread Slew Limiting:
To prevent clicks and zippering during rapid mouse gestures on the 2D morph pad, parameter updates are passed through a first-order slew filter in the dispatch layer:
$$P_{\text{smooth}}[k] = P_{\text{smooth}}[k-1] + \alpha (P_{\text{target}} - P_{\text{smooth}}[k-1])$$
where $\alpha = 1 - e^{-\Delta t / \tau}$ ($\tau \approx 25\text{ ms}$).

---

## 6. Implementation Plan & File Mapping

### 6.1 Files to Create

| File Path | Description | Requirement |
|---|---|---|
| `Frontend/Web/src/services/TelemetryService.ts` | Zero-reconciliation telemetry buffer, event emitter & standalone 174 BPM simulation generator | R4 |
| `Frontend/Web/src/components/visualizers/CanvasAudioMeter.tsx` | High-DPI canvas peak/RMS audio meter with ballistics and clip indicator | R4 |
| `Frontend/Web/src/components/visualizers/CanvasOscilloscope.tsx` | Waveform oscilloscope with rising-edge triggering and phosphor tail decay | R4 |
| `Frontend/Web/src/components/visualizers/CanvasStereoMeter.tsx` | Dual-channel peak/RMS meter with phase correlation goniometer | R4 |
| `Frontend/Web/src/components/visualizers/CanvasFftSpectrum.tsx` | 512-point logarithmic FFT spectrum visualizer with DNB frequency zone highlights | R4 |
| `Frontend/Web/src/components/controls/RotaryKnob.tsx` | Linear, logarithmic, and bipolar rotary knob with pointer capture and Shift fine-tuning | R5 |
| `Frontend/Web/src/components/workspace/DockedWorkspace.tsx` | Bitwig/Ableton-style docked 3-pane responsive layout with collapsible rails | R5 |
| `Frontend/Web/src/components/workspace/DeviceInspector.tsx` | Contextual track and voice parameter inspector | R5 |
| `Frontend/Web/src/components/workspace/PerformanceMacroScenes.tsx` | 4-scene snapshot manager with 2D bilinear morph pad and crossfader | R5 |
| `Frontend/Web/src/__tests__/CanvasVisualizers.spec.ts` | Vitest test suite verifying meter math, FFT mapping, ballistics, and zero re-renders | R4, R6 |
| `Frontend/Web/src/__tests__/RotaryKnobAndMorph.spec.ts` | Vitest test suite verifying knob drag physics (lin/log/bipolar) and bilinear morph math | R5, R6 |

### 6.2 Files to Modify

| File Path | Modifications |
|---|---|
| `Source/WebPluginEditor.h` | Register `requestTelemetry` native function to pop frames from `telemetryFifo` and return 512-point spectrum JSON. |
| `Frontend/Web/src/components/DnbMixer.tsx` | Replace static DOM `div` meters with `<CanvasAudioMeter sourceId={track.id} channelIndex={index} />`. |
| `Frontend/Web/src/App.tsx` | Integrate `DockedWorkspace` embedding `LibraryBrowser`, `ModulationMatrixTab`, and `DeviceInspector`. Add master `CanvasFftSpectrum` overlay. |

---

## 7. Verification & Certification Plan

1. **Unit & Mathematical Testing (`npm test`)**:
   - Verify `dbToY` and `ampToDb` mathematical edge cases ($-\infty$, $0.0$, $+3\text{ dB}$).
   - Verify logarithmic knob mapping at $20\text{ Hz}$, $1\text{ kHz}$, and $20\text{ kHz}$.
   - Verify bipolar knob deadband magnetic snap at center ($0.0$).
   - Verify bilinear morphing weights sum to exactly $1.0$ across all $(x, y) \in [0, 1]^2$.
2. **Re-render Isolation Verification**:
   - Instrument React component render count with `useRef(renderCount)` inside `CanvasAudioMeter`.
   - Assert render count remains constant ($1$) during $60\text{ FPS}$ continuous telemetry updates.
3. **Production Build Verification**:
   - Execute `npm run build` inside `Frontend/Web` to confirm clean compilation and asset bundle generation (`dist/index.html`).
4. **JUCE Desktop Standalone Verification**:
   - Compile desktop standalone target and confirm WebView2 renders canvas visualizers without exceptions or frame drops.
