---
name: dnb-daw-engine
description: Specialized workflows for building, debugging, extending DSP synths, and testing the DSGNRG Raiden Alien DNB DAW & VST3 plugin with JUCE and React.
---

# DSGNRG DNB DAW & VST3 Skill Handbook

## 🎯 Purpose
Guides development, compilation, DSP voice implementation, and testing across the hybrid C++ / React architecture.

---

## ⚡ Quick Build Commands (PowerShell / Windows)

### 1. Build Standalone Desktop Executable
```powershell
cmake --build build --target DSGNRGMidiComposer_Standalone --config Debug
# Output binary:
# build/DSGNRGMidiComposer_artefacts/Debug/Standalone/DSGNRG DNB Composer v2.0.exe
```

### 2. Build VST3 DAW Plugin
```powershell
cmake --build build --target DSGNRGMidiComposer_VST3 --config Debug
# Output bundle:
# build/DSGNRGMidiComposer_artefacts/Debug/VST3/DSGNRG DNB Composer v2.0.vst3
```

### 3. Frontend Web Client (Development & Build)
```powershell
# Development server with hot reload:
cd Frontend/Web
npm run dev

# Production asset generation (called automatically by CMake):
npm run build
```

---

## 🏛️ Architecture Invariants & Standards

1. **Target Standards & Framework Versions**:
   - **Framework**: **JUCE 8.0.10** (see `JUCE/CMakeLists.txt`).
   - **Language Standard**: **C++17** (`CMAKE_CXX_STANDARD 17`).
   - **Local Header References**: Always read Doxygen comments and API definitions directly from `JUCE/modules/` before writing or refactoring JUCE classes.

2. **Audio Thread Real-Time Safety (Zero Allocations & Zero Locks)**:
   - `DSGNRGAudioProcessor::processBlock()` and all synth voices must **never allocate heap memory** (`new`, `delete`, `malloc`, `free`, `std::vector::push_back`, `juce::Array::add`, `std::string`, `juce::var`).
   - Use lock-free buffers (`LockFreeMidiQueue`, `juce::AbstractFifo`) and atomic flags (`std::atomic<bool>`, `std::atomic<float>`) for cross-thread messaging.
   - Core DSP audio loops must be hand-reviewed and verified against lock-free invariants; AI is preferred for UI layouts, JSON serialization, and build automation.

3. **Web Browser Component Bridge (JUCE 8 API)**:
   - Registered under `juce::WebBrowserComponent::Options::withNativeFunction()`.
   - All callbacks must use JUCE 8 signature:
     ```cpp
     options = options.withNativeFunction("funcName", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion) {
         // handle
         completion(resultVar);
     });
     ```

4. **Module Base Hierarchy**:
   - `ModuleBase` must inherit `public virtual IModule` to avoid diamond inheritance ambiguity when classes implement `IUIModule` or `IMidiModule`.

---

## 🌐 Windows WebView2 & React Frontend Invariants

1. **WebView2 Requirements & Static Linking**:
   - `CMakeLists.txt` must specify `NEEDS_WEBVIEW2 TRUE` in `juce_add_plugin` / `juce_add_gui_app`.
   - Set `JUCE_WEBVIEW2_PACKAGE_LOCATION` pointing to NuGet package directory (`build/packages/Microsoft.Web.WebView2`).
   - Define `JUCE_WEB_BROWSER=1`, `JUCE_USE_WIN_WEBVIEW2=1`, and `JUCE_USE_WIN_WEBVIEW2_WITH_STATIC_LINKING=1`.
2. **React Router & Vite Config**:
   - `Frontend/Web/src/main.tsx` must use `HashRouter` (not `BrowserRouter`), because HTML5 history `pushState` fails under local `file:///` and embedded webview disk origins.
   - `Frontend/Web/vite.config.ts` must declare `base: './'` so generated HTML references relative `./assets/...` bundles.
3. **URL Navigation**:
   - Direct navigation to `http://localhost:3000` enables hot module replacement during development.
   - Avoid `juce::URL::toString(true)` on local disk paths due to drive colon percent-encoding (`file:///G%3A/...`) which Chromium treats as invalid.
4. **JUCE Standalone Lifecycle Safety**:
   - Standalone wrappers frequently re-instantiate plugin instances.
   - Always call `ModuleManager::getInstance().unregisterModule(...)` for all registered modules in `~DSGNRGAudioProcessor()` to prevent duplicate module registration assertions or deadlocks on restart.

