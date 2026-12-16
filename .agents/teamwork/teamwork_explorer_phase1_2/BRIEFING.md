# BRIEFING — 2026-11-07T15:08:50Z

## Mission
Investigate Frontend IPC Bridge (JuceBridge.ts) and JUCE 8 webview IPC protocol in DSGNRG DNB DAW.

## 🔒 My Identity
- Archetype: explorer
- Roles: explorer, investigator, synthesizer
- Working directory: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3
- State folder: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_phase1_2
- Original parent: 56fa41a3-ed71-4b7f-90b9-f21f26a08648
- Milestone: phase1_subtask2

## 🔒 Key Constraints
- Read-only investigation — do NOT implement
- Confine all file writes exclusively to `.agents/teamwork/teamwork_explorer_phase1_2/`
- Report results to parent via send_message

## Current Parent
- Conversation ID: 56fa41a3-ed71-4b7f-90b9-f21f26a08648
- Updated: 2026-11-07T15:08:50Z

## Investigation State
- **Explored paths**:
  - `Frontend/Web/src/services/` (Directory does not exist yet)
  - `Frontend/Web/src/core/` (ReaperWebSocketBridge.ts, MidiEngine.ts, etc.)
  - `Frontend/Web/src/App.tsx`, `main.tsx`, `components/MidiArrangeView2.tsx`, `components/DnbMixer.tsx`
  - `Source/WebPluginEditor.h` (Native function registrations and injected UserScript)
  - `JUCE/modules/juce_gui_extra/misc/juce_WebBrowserComponent.cpp` & `juce_WebBrowserComponent.h`
  - `JUCE/modules/juce_gui_extra/native/javascript/index.js` & `check_native_interop.js`
  - `Frontend/Web/package.json`, `tsconfig.json`, `vite.config.ts`, `CMakeLists.txt`
- **Key findings**:
  1. `Frontend/Web/src/services/JuceBridge.ts` does not exist yet; currently React code calls non-existent `(window as any).__juce` and `window.__JUCE__.backend.call` which fail silently.
  2. Native JUCE 8 WebBrowserComponent IPC uses `window.__JUCE__.backend.emitEvent('__juce__invoke', { name, params, resultId })`.
  3. The `resultId` MUST be an integer (`int64`), matching C++ deserialization struct `NativeEvents::Invoke`. A non-integer/string triggers C++ `jassertfalse` and drops the invocation.
  4. Response completion is delivered by C++ via `evaluateJavascript("window.__JUCE__.backend.emitByBackend('__juce__complete', ...)")`.
  5. JS listens via `window.__JUCE__.backend.addEventListener('__juce__complete', ({ promiseId, result }) => { ... })`. For extra safety, DOM CustomEvent listener can also be supported.
  6. A 5000ms timeout guard is required to prevent leaking unresolved promises in `promises` map.
  7. When running outside JUCE (Vite dev server), simulation fallback must detect lack of `window.__JUCE__.backend` and resolve mock values immediately without throwing errors.
  8. Missing C++ note-off handler: `WebPluginEditor.h` has `triggerNativeNote` but lacks `triggerNativeNoteOff`, and calls `noteOn` directly on UI thread.
  9. Frontend build verification: `npm run type-check` and `npm run build` pass cleanly. CMake builds the frontend via custom target `frontend-build`.
- **Unexplored areas**: None within the Phase 1 JuceBridge scope.

## Key Decisions Made
- Confirmed exact IPC contract between JUCE 8 WebBrowserComponent and TypeScript frontend.
- Documented complete architecture for `JuceBridge.ts` (with dual export in `src/services/` and `src/core/`).

## Artifact Index
- DISPATCH.md — incoming dispatch records
- BRIEFING.md — persistent working memory
- progress.md — liveness heartbeat
- handoff.md — final handoff report
