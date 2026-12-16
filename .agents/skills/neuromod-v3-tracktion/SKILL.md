---
name: neuromod-v3-tracktion
description: Architecture, build, RT-safety, plugin-wrapping, and verification workflows for NeuroMod v3 (Tracktion Engine + React/WebView2 DAW).
---

# NeuroMod v3 (Tracktion Engine) Engineering Skill

Use this skill whenever building, auditing, extending, or debugging **NeuroMod v3** (`Source/TracktionV3/`, `Source/DSP/LiveLooperEngine.h`, `Source/DSP/ChannelStripEq.h`, and `Frontend/Web/src/components/TracktionEngineDeck.tsx`).

## 1. Architecture Overview
- **Single Source of Truth**: `te::Edit` (`juce::ValueTree`) in `Source/TracktionV3/NeuroModV3Main.cpp`.
- **UI Bridge**: JUCE 8 WebView2 (`withNativeFunction(...)` + debounced `emitEventIfBrowserIsVisible("tracktionEditChanged", ...)`).
- **Custom Native Tracktion Plugins** (`Source/TracktionV3/Plugins/NeuroModSynthPlugins.h`):
  - `SubLock808TracktionPlugin` (`neuromod_sublock808`)
  - `NeuroReeseTracktionPlugin` (`neuromod_neuroreese`)
  - `LiquidVerveTracktionPlugin` (`neuromod_liquidverve`)
  - `DrumSamplerTracktionPlugin` (`neuromod_drumsampler`)
  - `LiveLooperTracktionPlugin` (`neuromod_livelooper`) — inserted on `edit->getMasterPluginList()`
- **Build Tree**: `Source/TracktionV3/CMakeLists.txt` compiles against `third_party/tracktion_engine` (C++20) into `build_v3/NeuroModV3_Tracktion_artefacts/Debug/NeuroMod v3.exe`.

## 2. Fast Commands
- **Verify V3 (fast, no C++ rebuild)**: `.\harness.bat v3`
- **Full V3 rebuild + Frontend dist sync**: `.\harness.bat v3-build`
- **Direct CMake build**: `cmake --build build_v3 --target NeuroModV3_Tracktion --config Debug -- /m`

## 3. Mandatory V3 Engineering Standards
1. **Zero RT Allocations in `te::Plugin::applyToBuffer()`**:
   - Never construct a local `juce::MidiBuffer` inside `applyToBuffer()`. Keep a member `juce::MidiBuffer scratchMidi`, call `scratchMidi.ensureSize(4096)` in `initialise()`, and call `scratchMidi.clear()` each block.
2. **Always Wire `te::AutomatableParameter` to DSP Voices**:
   - Exposing `addParam()` + `juce::CachedValue<float>` is not enough; read the cached/parameter values in `applyToBuffer()` and push them to the underlying synth voices every block.
3. **Lock-Free Ownership in `LiveLooperEngine`**:
   - Audio thread must exclusively own `playPos` and `recPos`; message thread communicates resets/actions via atomics/flags.
   - Use linear/cubic interpolation for non-1.0x playback rates (`0.5x`, `2.0x`) and 64-sample anti-click ramps on state transitions (`play`/`stop`/`mute`/`reverse`).
4. **Anti-Zipper Biquads in `ChannelStripEq`**:
   - Smooth frequency/gain/Q or crossfade coefficients over 32–64 samples when `coeffsDirty` triggers.
5. **Non-Blocking VST3 Scanning & Real Session I/O**:
   - Never run `juce::PluginDirectoryScanner::scanNextFile()` synchronously on the message thread.
   - Always support both `saveTracktionEdit` and `loadTracktionEdit` with `juce::FileChooser`.
6. **Live Transport & Metering Push**:
   - While `transport.isPlaying()` is true, push lightweight playhead + peak/RMS meter updates at 15–30 Hz without rebuilding the full clip/plugin JSON tree.
