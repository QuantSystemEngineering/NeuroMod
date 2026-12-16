---
name: juce-dsp-engineering
description: Expert guidelines for authoring real-time, lock-free, zero-allocation DSP algorithms, synthesiser voices, and audio effects in JUCE 8 and C++17.
---

# JUCE 8 DSP & Real-Time Audio Engineering Skill

## 🎯 Purpose
Provides blueprints, code patterns, and validation checklists for implementing high-performance audio DSP, synthesis models, and thread-safe parameter routing in JUCE 8 and modern C++17.

---

## 🏛️ Invariants & Rules

1. **Target Environment**:
   - **Framework**: JUCE 8.0.10 (located locally at `JUCE/modules/`).
   - **Language Standard**: C++17 (`CMAKE_CXX_STANDARD 17`).
   - **Header Reference First**: Inspect class declarations and Doxygen comments directly in `JUCE/modules/juce_dsp/`, `JUCE/modules/juce_audio_basics/`, and `JUCE/modules/juce_audio_processors/` before writing or modifying code.

2. **Audio Thread Rules (Real-Time Safety)**:
   - **ZERO Heap Allocations**: No `new`, `delete`, `malloc`, `free`, `std::vector::push_back`, `juce::Array::add`, `std::string`, or `juce::var` in `processBlock()` or voice render loops.
   - **ZERO Blocking**: No `std::mutex`, `juce::CriticalSection`, `std::this_thread::sleep_for`, or file I/O.
   - **ZERO Dynamic Type Inspection**: Avoid `dynamic_cast` in per-sample or per-block loops. Use static polymorphism, interface capabilities flags, or pre-cached typed voice arrays.

3. **Cross-Thread Synchronization**:
   - UI / Message Thread -> Audio Thread: Use lock-free single-producer single-consumer queues (`DSGNRG::DSP::LockFreeMidiQueue`, `juce::AbstractFifo`) or `std::atomic<float>` / `std::atomic<bool>` with relaxed or acquire-release memory order.

---

## 🛠️ Common DSP Implementation Recipes

### 1. Pre-Allocated Scratch Buffers in `prepareToPlay`
```cpp
void MyDspProcessor::prepareToPlay(double sampleRate, int samplesPerBlock)
{
    juce::dsp::ProcessSpec spec;
    spec.sampleRate = sampleRate;
    spec.maximumBlockSize = static_cast<juce::uint32>(samplesPerBlock);
    spec.numChannels = 2;

    filter.prepare(spec);
    scratchBuffer.setSize(2, samplesPerBlock, false, false, true);
}
```

### 2. Lock-Free Parameter Smoothing
```cpp
// In header
juce::SmoothedValue<float, juce::ValueSmoothingTypes::Linear> smoothedCutoff;

// In prepareToPlay
smoothedCutoff.reset(sampleRate, 0.02); // 20ms ramp

// In processBlock
smoothedCutoff.setTargetValue(targetCutoff.load(std::memory_order_relaxed));
for (int i = 0; i < numSamples; ++i)
{
    float currentCutoff = smoothedCutoff.getNextValue();
    // process sample
}
```

---

## 🔍 Pre-Commit DSP Checklist
- [ ] No `new`, `malloc`, or dynamic containers resized in `processBlock`.
- [ ] All DSP filters and delay lines initialized in `prepareToPlay`.
- [ ] No mutex locks taken on the audio thread.
- [ ] All voice rendering methods bounded by block size.

