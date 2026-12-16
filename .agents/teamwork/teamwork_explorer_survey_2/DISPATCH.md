# Task Assignment: Explorer 2 (Frontend Architecture, Canvas Visualizers & Modern 3-Pane UI)

## Objective
Survey the Frontend codebase (`Frontend/Web/...`) in the DSGNRG DNB MIDI VST3 DAW and plugin codebase. Map existing React components, meter implementations, telemetry bridging with JUCE, layout structures, and prepare specifications for Requirements R4 and R5:
- **R4**: High-Performance UX Telemetry & Canvas Visualizers. Replace DOM-meter React components with GPU-accelerated HTML5 Canvas components (`CanvasAudioMeter.tsx`, oscilloscope, stereo meters, 512-point FFT spectrum visualizer) rendering continuously (e.g. 60fps via requestAnimationFrame / direct typed arrays) without triggering React DOM re-renders.
- **R5**: Modern Docked 3-Pane Responsive Workspace & Performance Macro Scenes. Bitwig/Ableton-style docked workspace layout with collapsible sidebars (Library Browser, Modulation Matrix, Inspector), linear/log/bipolar rotary knob drag physics, and real-time performance macro scene snapshot morphing.

## Mandatory Inputs to Read
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\ORIGINAL_REQUEST.md` (MUST read first)
- `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\skills\dnb-daw-engine\SKILL.md`

## Instructions
1. Inspect `Frontend/Web/src` (components, meters, layout, state/stores, styling, hooks, vite config, bridge functions).
2. Document existing DOM meters and how telemetry currently flows from C++/JUCE to Web (or how mock telemetry is wired).
3. Detail how to implement high-performance HTML5 Canvas visualizers (`CanvasAudioMeter.tsx`, oscilloscope, stereo meters, 512-point FFT) that bypass React reconciliation (e.g. direct canvas ref updates, requestAnimationFrame loop, SharedArrayBuffer/typed array or bridge updates without setState on audio frame).
4. Detail the 3-pane responsive docked layout architecture (Library Browser, Modulation Matrix, Inspector) with collapse/expand toggles, rotary knob physics (linear, logarithmic, bipolar drag), and macro scene morphing engine.
5. Provide a comprehensive survey report saved to your state folder:
   `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_survey_2\survey_frontend.md`
   and a summary in `handoff.md`.
