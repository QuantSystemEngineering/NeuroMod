# JUCE 8 & Real-Time DSP Development Guidelines

These rules are permanent project guidelines for all AI agents working on this codebase.

---

## 1. Local JUCE Doxygen Header References
- **Never guess or rely on training memory for JUCE APIs.**
- Always read the Doxygen comments and class definitions directly from the local JUCE 8 repository located at:
  - Base Directory: `JUCE/modules/`
  - Audio Processors & Layouts: `JUCE/modules/juce_audio_processors/`
  - Audio DSP & Math: `JUCE/modules/juce_dsp/`
  - WebBrowserComponent & IPC: `JUCE/modules/juce_gui_extra/misc/juce_WebBrowserComponent.h`
  - Audio Basics & Buffers: `JUCE/modules/juce_audio_basics/`
  - Data Structures & ValueTrees: `JUCE/modules/juce_data_structures/`
- Check exact function signatures, argument types, and return values before generating code or refactoring.

---

## 2. Target Version & C++ Standard Pinning
- **JUCE Version**: **JUCE 8.0.10** (JUCE 8 WebView2 architecture with `withNativeFunction`, `juce::var`, `NativeFunctionCompletion`).
  - Do NOT suggest deprecated JUCE 6 or 7 patterns (e.g. legacy `WebBrowserComponent::pageAboutToLoad` loops or obsolete audio format writers).
- **C++ Standard**: **C++17** (`set(CMAKE_CXX_STANDARD 17)`).
  - Use valid C++17 constructs. Do not use C++20-only features unless the build configuration is explicitly upgraded.

---

## 3. Strict Real-Time Audio Thread Invariants
The real-time audio thread (`processBlock()`, synthesiser voices, audio callbacks, DSP processing blocks) must be isolated from the message and worker threads:

### Prohibited on Audio Thread:
1. **Zero Heap Allocations**:
   - Never call `new`, `delete`, `malloc`, `free`.
   - Never construct or copy objects that allocate dynamically (`std::string`, `std::vector::push_back`, `juce::String`, `juce::Array::add`, `juce::var`).
2. **Zero OS Blocking / Synchronization**:
   - Never lock a `std::mutex`, `juce::CriticalSection`, or call `wait()`/`sleep()`.
   - Never perform file I/O or console logging (`std::cout`, `printf`, `juce::File`, `DBG`).
3. **Zero Direct Interaction with UI / Browser**:
   - Never invoke WebView JavaScript evaluations or callbacks directly from `processBlock()`.

### Mandatory Patterns:
1. **Lock-Free Cross-Thread Communication**:
   - Use `DSGNRG::DSP::LockFreeMidiQueue`, `juce::AbstractFifo`, or single-producer single-consumer (SPSC) ring buffers.
   - Use `std::atomic<bool>` or `std::atomic<float>` with relaxed/acquire-release memory ordering for flags and real-time parameters.
2. **Pre-Allocation**:
   - All scratch buffers, delay lines, wavetables, and envelope states must be pre-allocated in `prepareToPlay()` or component initialization.

---

## 4. Division of Labor (AI vs. Manual Verification)
- **AI-Assisted Domains**:
  - UI layout, CSS/Tailwind styling, React state management, and SVG/Canvas visualizers.
  - IPC JSON serialization, bridge command dispatchers, preset data models.
  - CMake configurations, compilation targets, and automated test suites.
- **Hand-Reviewed / Rigorously Audited Domains**:
  - Inner sample loops in `processBlock()`.
  - Filter topologies, DSP differential equations, and voice lifecycle logic.
  - Concurrency boundaries between the UI message thread and audio callback.

