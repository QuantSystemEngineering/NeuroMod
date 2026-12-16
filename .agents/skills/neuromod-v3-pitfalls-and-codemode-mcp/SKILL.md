---
name: neuromod-v3-pitfalls-and-codemode-mcp
description: Hard-won NeuroMod v3 debugging invariants (WebView2 cache-busting, Tracktion UIBehaviour VST3 windows, MIDI channel mapping, out-of-process scanner CLI contract, fast MP3 waveform peaks) and Cloudflare Code Mode MCP v3.0 (search + execute + v3.batch) patterns.
---

# NeuroMod v3 Pitfalls & Cloudflare Code Mode MCP Skill

Use this skill whenever debugging or extending **NeuroMod v3** (`Source/TracktionV3/`), **VST3/LV2 hosting**, **Audio Track MP3 waveforms**, **Unified Project Folders / Bounce**, or the **Cloudflare Code Mode `neuromod-daw` MCP server** (`mcp/neuromod-daw/`).

---

## 1. WebView2 Stale Cache Trap (Always Cache-Bust `index.html`)
- **Pitfall:** Windows WebView2 aggressively caches `https://juce.backend/index.html` across launches when `goToURL(getResourceProviderRoot())` is called with the same URL, causing freshly built React features (`Frontend/Web/dist/`) to appear missing.
- **Invariant:**
  1. Always call `webView->goToURL(juce::WebBrowserComponent::getResourceProviderRoot() + "?v=" + juce::String(juce::Time::currentTimeMillis()));` in `NeuroModV3Main.cpp`.
  2. Always sync `Frontend/Web/dist` → `build_v3/NeuroModV3_Tracktion_artefacts/Debug/dist` after `npm run build`.
  3. Put high-level studio actions (`💾 Save As`, `📁 Folder`, `⚡ Bounce / Export`) in the **global top header (`App.tsx`)**, not buried in a single tab's secondary toolbar.

---

## 2. Tracktion Engine Floating VST3/LV2 Windows & Analyzer Crash Prevention
- **Pitfall 1:** Default `te::UIBehaviour::createPluginWindow()` returns `nullptr` — calling `plug->showWindowExplicitly()` opens nothing unless you pass a custom `te::UIBehaviour` subclass (`NeuroModUIBehaviour`) to `te::Engine`.
- **Pitfall 2:** Calling `createEditorIfNeeded()` synchronously right after `pluginList.insertPlugin()` crashes Direct2D/OpenGL analyzer plugins (e.g., Blue Cat's FreqAnalyst 2 Mono/Stereo) before Tracktion finishes `prepareToPlay` and bus negotiation.
- **Invariant:**
  1. Defer `showPluginOnTop()` via `juce::Timer::callAfterDelay(180, ...)` after `ensureContextAllocated()`.
  2. Wrap `inst->createEditorIfNeeded()` in a Windows SEH guard (`safeCreatePluginEditor`), falling back to `juce::GenericAudioProcessorEditor`.
  3. In `DocumentWindow::closeButtonPressed()`, call `windowState.closeWindowExplicitly()` asynchronously via `juce::MessageManager::callAsync` so `this` is never deleted mid-callback.
  4. Wire `onDoubleClick={() => onOpenPluginWindow(slot)}` on the loaded VST name in `DnbMixer.tsx`.

---

## 3. Tracktion Engine MIDI Channel & Track Index Mapping
- **Pitfall 1:** `te::MidiClip` emits notes on **MIDI Channel 1**, while wrapped synths filter by original channels (`NeuroReese`=Ch 2, `LiquidVerve`=Ch 3/4, `DrumSampler`=Ch 10/11).
- **Pitfall 2:** React's `midiEngine.getTracks()` array order does **not** match Tracktion's default track order (`0:Kick, 1:Snare, 2:Breaks, 3:SubLock 808, 4:NeuroReese, 5:Liquid Pads, 6:Tech Leads, 7+:Audio`). Passing raw React `trackIndex` to `syncArrangeGridToNative` or `setTracktionTrackSolo` routes notes and solos to the wrong tracks!
- **Invariant:**
  1. Normalize incoming MIDI channel inside each Tracktion plugin wrapper (`SubLock808`→Ch 1, `NeuroReese`→Ch 2, `LiquidVerve`→Ch 3 + `voice->prepare(spec)`, `DrumSampler`→Ch 10).
  2. Always map by MIDI channel (`10→0, 11→1, 12→2, 1→3, 2→4, 3→5, 4→6`) in both `syncArrangeGridToNative` (`NeuroModV3Main.cpp`) and Solo/Mute RPC calls (`App.tsx`).

---

## 4. Out-of-Process `NeuroModPluginScanner.exe` Contract & Thread Safety
- **Exact CLI Contract** (`Source/Host/PluginScannerMain.cpp`):
  ```text
  NeuroModPluginScanner.exe --scan-file <formatName> <pluginPath> --out <xmlPath>
  ```
  *(Never pass `--format`; wrong argument order causes exit code 2 and blacklists every plugin!)*
- **Invariants:**
  - Always guard `engine.getPluginManager().knownPluginList` with `knownPluginsLock` across `getAvailablePlugins`, `loadPlugin`, and `startBackgroundPluginScan`.
  - Never run `PluginDirectoryScanner` synchronously on the JUCE Message Thread.
  - Enable `JUCE_PLUGINHOST_LV2=1`, `JUCE_USE_MP3AUDIOFORMAT=1`, and `JUCE_USE_WINDOWS_MEDIA_FORMAT=1` in `Source/TracktionV3/CMakeLists.txt`.
  - Keep `getAvailablePlugins` timeout ≥ 25s in `JuceBridge.ts` and save `KnownPlugins.xml` incrementally every 10 plugins.

---

## 5. Audio Track MP3 Import & Fast 256-Bin Waveform Peaks
- **Pitfall 1:** `MidiArrangeView2.tsx` (`refreshNativeAudioClips`) requires `startSample`, `lengthSamples`, `sourceOffsetSamples`, `fadeInSamples`, `fadeOutSamples`, `sampleRate`, `numChannels`, `peaks`, and `trackIndex` as a **0-based Audio Track index** (`teTrackIdx = 7 + audioTrackIdx`). Sending `startBeat`/`durationBeats` produces `NaN` CSS coordinates!
- **Pitfall 2:** Calling `reader->read(...)` at 256 random-seek offsets on an `MP3AudioFormatReader` forces sequential re-decoding and exceeds `JuceBridge`'s 5s timeout.
- **Invariant:**
  - Explicitly register `MP3AudioFormat` and `WindowsMediaAudioFormat` on `engine.getAudioFileFormatManager().readFormatManager`.
  - Compute 256-bin `peaks` in a **single forward streaming pass** (`computeWaveformPeaks`) and cache by `filePath:numBins`.
  - Implement `getAudioClips`, `browseAndImportAudioClip`, `importAudioClip`, `updateAudioClip`, `duplicateAudioClip`, `splitAudioClip`, and `removeAudioClip` mapped to `7 + audioTrackIdx`, and raise `getAudioClips` timeout to 25s.

---

## 6. Cloudflare Code Mode MCP v3.0 (`search` + `execute` + `v3.batch`)
- **Pattern:** Keep `mcp/neuromod-daw/src/index.ts` at **strictly 2 tools** (`search` + `execute`) to cut token overhead by ~90%:
  - `search(query)` queries `DAW_API_CATALOG` in `mcp/neuromod-daw/src/codeMode.ts` for on-demand signatures (`daw.v3.*` + `daw.headless.*`).
  - `execute(code)` runs async JS inside a locked-down Node `vm` context (`codeGeneration: { strings: false, wasm: false }`, no `process`/`require`/`fs`/`fetch`, 16 KB output cap) with `daw` injected.
- **Live Bridge (`NeuroModV3McpBridge.h`):** Localhost-only `127.0.0.1:17400` + Bearer token in `%APPDATA%/NeuroMod v3/mcp_bridge.json`, dispatching onto the JUCE Message Thread via `callSync`. Supports `v3.batch` (single `UndoManager` transaction) and `v3.getSessionState({ compact: true, onlySoloed: true })`.
- **Verification:** `cd mcp/neuromod-daw && npm test` (4 E2E tests).
