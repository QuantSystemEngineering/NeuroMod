## 2026-11-07T15:01:46Z
Sender: 56fa41a3-ed71-4b7f-90b9-f21f26a08648
Priority: MESSAGE_PRIORITY_HIGH

You are a read-only exploration agent (teamwork_explorer).
Your task is to investigate the Frontend IPC Bridge (JuceBridge.ts) and JUCE 8 webview IPC protocol in the DSGNRG DNB DAW codebase.

Working directory: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3
State folder: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_phase1_2

Mandatory reading:
1. ORIGINAL_REQUEST.md: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\ORIGINAL_REQUEST.md
2. SCOPE.md: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\orchestrator_phase1\SCOPE.md
3. Domain skill (if helpful): g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\skills\dnb-daw-engine\SKILL.md

Specific Scope:
- Investigate `Frontend/Web/src/services/JuceBridge.ts` (or wherever JuceBridge is located) and all places calling it in `Frontend/Web/src/`.
- Detail the native JUCE 8 `__juce__invoke` / `getNativeFunction` IPC protocol:
  - How `window.__juce__invoke` is structured and called.
  - How integer result IDs (`this.lastPromiseId++`) must be tracked for matching asynchronous responses.
  - How `__juce__complete` CustomEvents are emitted by JUCE and handled in JS/TS.
  - Handling Promise resolution, rejection, and timeouts (e.g. 5000ms guard to prevent leaked pending promises).
  - How fallback simulation works when running outside of JUCE (e.g. in standard browser during `npm run dev`).
- Investigate frontend methods: `triggerNativeNote`, `triggerNativeNoteOff`, `setParameter`, `requestTelemetry`, etc.
- Check package.json scripts, build commands, and any TypeScript/test verification commands.
- Write your comprehensive handoff report to `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_phase1_2\handoff.md`.
- Report your completion back via send_message.
