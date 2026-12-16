## 2026-11-07T15:47:20Z
You are Explorer 3 (teamwork_explorer) on the Phase 2 implementation team.

## Objective
Investigate the codebase and design the decoupled headless library target (`libdsgnrg_engine`), pure C99 ABI (`Source/Headless/dsgnrg_engine_c.h`), standalone CLI (`Source/Headless/CliMain.cpp`), and test execution strategy:
1. Analyze `CMakeLists.txt` and existing build targets:
   - Identify which JUCE modules and source files are needed for the headless audio engine (e.g. `juce_audio_basics`, `juce_audio_processors`, `juce_audio_formats`, `juce_dsp`, `juce_core`).
   - Determine how to cleanly create a separate `libdsgnrg_engine` (or `dsgnrg_engine`) target that excludes `juce_gui_basics`, `juce_gui_extra`, `WebView2Loader`, and webview UI components.
2. Design the Pure C99 ABI (`Source/Headless/dsgnrg_engine_c.h`):
   - Strict C99 compatibility (verifiable via `gcc -std=c99 -Wall -Wextra -pedantic`).
   - Opaque handle types (e.g., `typedef struct dsgnrg_engine_t dsgnrg_engine_t;`).
   - Lifecycle functions: `dsgnrg_engine_create`, `dsgnrg_engine_destroy`, `dsgnrg_engine_init`.
   - Transport controls: `dsgnrg_engine_play`, `dsgnrg_engine_pause`, `dsgnrg_engine_seek`, `dsgnrg_engine_set_bpm`, `dsgnrg_engine_set_loop`.
   - Rendering APIs: `dsgnrg_engine_render_block`, `dsgnrg_engine_export_wav`, `dsgnrg_engine_export_stems`.
   - MIDI triggering APIs: `dsgnrg_engine_send_midi`.
   - Status / Error codes enum (`DSGNRG_OK`, `DSGNRG_ERROR_INVALID_ARGUMENT`, etc.).
3. Design the Headless CLI (`Source/Headless/CliMain.cpp`):
   - Standalone CLI executable `dsgnrg-cli`.
   - CLI flags: `--render`, `--export-stems <dir>`, `--bars <n>`, `--bpm <n>`, `--genre <name>`, `--format wav24`, `--sample-rate 44100|48000`, `--output <file>`.
   - Batch rendering progress indicator and error reporting.
4. Test harness expansion:
   - Inspect `Tests/Verification/test_engine_refinements.cpp`.
   - Design test assertions and test sections for:
     a) `DrumSamplerVoice` zero heap allocation during playback, velocity layer selection, choke group preemption with micro-fade.
     b) `TransportController` loop-wrap sub-slicing continuity and atomic seek.
     c) C99 ABI smoke test (compiling a minimal C file with `gcc -std=c99`).
