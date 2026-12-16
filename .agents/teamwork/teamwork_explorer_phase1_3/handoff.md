# Phase 1 Investigation Report: Discrete 8-Bus Multi-Output Routing & TelemetryFifo Design

## 1. Observation

### 1.1 Existing Bus Architecture in `Source/PluginProcessor.cpp` and `PluginProcessor.h`

1. **Bus Layout Construction (`Source/PluginProcessor.cpp:49-58`)**:
   ```cpp
   DSGNRGAudioProcessor::DSGNRGAudioProcessor()
       : AudioProcessor(BusesProperties()
           .withOutput("Master Out", juce::AudioChannelSet::stereo(), true)
           .withOutput("Kick Out", juce::AudioChannelSet::stereo(), false)
           .withOutput("Snare Out", juce::AudioChannelSet::stereo(), false)
           .withOutput("Breaks Out", juce::AudioChannelSet::stereo(), false)
           .withOutput("Sub Bass Out", juce::AudioChannelSet::stereo(), false)
           .withOutput("Reese Bass Out", juce::AudioChannelSet::stereo(), false)
           .withOutput("Pads Out", juce::AudioChannelSet::stereo(), false)
           .withOutput("Leads FX Out", juce::AudioChannelSet::stereo(), false)),
         moduleManager(DSGNRG::Core::ModuleManager::getInstance()),
         apvts(*this, nullptr, "Parameters", createParameterLayout())
   ```
   - 8 stereo output buses are declared.
   - Bus 0 ("Master Out") is activated by default (`true`).
   - Auxiliary buses 1 through 7 ("Kick Out" through "Leads FX Out") are deactivated by default (`false`).
   - Synth instrument defines 0 input buses.

2. **Permissive Bus Layout Support (`Source/PluginProcessor.cpp:158-165`)**:
   ```cpp
   bool DSGNRGAudioProcessor::isBusesLayoutSupported(const BusesLayout& layouts) const
   {
       if (layouts.getMainOutputChannelSet() != juce::AudioChannelSet::mono()
           && layouts.getMainOutputChannelSet() != juce::AudioChannelSet::stereo())
           return false;

       return true;
   }
   ```
   - Validates *only* `getMainOutputChannelSet()`.
   - Fails to validate `layouts.inputBuses` (returns `true` even if a host configures audio input channels on this instrument).
   - Fails to validate auxiliary output buses 1–7 (returns `true` if a host requests mono, quad, 5.1, or 7.1.4 configurations on stem buses).
   - Fails to restrict maximum output bus count.

3. **Audio Block Rendering Deficiencies (`Source/PluginProcessor.cpp:298-353`)**:
   ```cpp
   void DSGNRGAudioProcessor::processBlock(juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midiMessages)
   {
       juce::ScopedNoDenormals noDenormals;

       // 1. Audio pass-through / clear output buffer safely
       buffer.clear();
       ...
       // 4. Render Native C++ DSP Synthesizers
       // NeuroReese Mid-Bass
       synthReese.renderNextBlock(buffer, midiMessages, 0, numSamples);
       // SubLock 808 Sub-Bass
       synthSub.renderNextBlock(buffer, midiMessages, 0, numSamples);
       // LiquidVerve Polyphonic Pads & Leads
       synthPad.renderNextBlock(buffer, midiMessages, 0, numSamples);
   }
   ```
   - `buffer.clear()` clears all channels indiscriminately, violating JUCE's explicit rule: *"If your plug-in has more than one input or output buses then the buffer passed to the processBlock methods will contain a bundle of all channels of each bus... be VERY careful not to write anything to the last channels, as these might be mapped to memory that the host assumes is read-only!"* (`juce_AudioProcessor.h:168-173`).
   - All synths render directly into `buffer` (channels 0 and 1 only).
   - Auxiliary buses 1 through 7 are never extracted via `getBusBuffer()` and never populated with audio data.
   - Stems are silent when multi-out is configured in a host DAW (Reaper, Ableton, FL Studio, Bitwig).
   - No check for `isBusEnabled(false, busIndex)`.
   - No `masterSendEnabled` parameter or atomic flag exists in `DSGNRGAudioProcessor`.

4. **Kick Sidechain Triggering in Voice Layer (`Source/Modules/Synth/SubLock808Voice.h:95-104`)**:
   ```cpp
   /**
    * @brief Instantly ducks sub volume on kick drum trigger (1-sample zero latency)
    */
   void triggerKickSidechain()
   {
       if (currentParams.sidechainEnabled)
       {
           sidechainGain = std::max(0.0f, 1.0f - currentParams.duckDepth);
       }
   }
   ```
   - `SubLock808Voice` implements 1-sample instantaneous ducking via `triggerKickSidechain()`, but `PluginProcessor::processBlock()` does not currently inspect MIDI messages for Channel 10 Note 36 (Kick) to invoke this method.

### 1.2 Telemetry Engine Analysis (`DAW_ARCHITECTURAL_AUDIT_AND_PROPOSAL.md:1341-1409`)

1. **Audit Specification for `TelemetryFifo.h`**:
   - Outlines an `alignas(16) TelemetryFrame` containing peak L/R, RMS L/R, stem peaks, playhead position, and spectrum bins.
   - Employs `juce::AbstractFifo` for single-producer single-consumer (SPSC) lock-free buffering.
   - Highlights buffer overflow pointer corruption when naive code calls `finishedWrite(1)`.

2. **Empirical Defect Reproduction in `build/test_telemetry_fifo.cpp`**:
   - `MockAbstractFifo` simulating `juce::AbstractFifo`:
     - Test run output:
       ```
       --- EMPIRICAL TEST: TelemetryFifo Buffer Overflow & Pointer Safety ---
       Buggy FIFO filled with 7 items. numReady = 7, freeSpace = 0
       Buggy FIFO pushed 8th item when full! numReady = 0, freeSpace = 7
       [CONFIRMED DEFECT] Buggy finishedWrite(1) collapsed numReady to 0! All 7 queued frames were lost!
       Refined FIFO filled with 7 items. numReady = 7, freeSpace = 0
       Refined FIFO pushed 8th item when full! numReady = 7, freeSpace = 0
       Refined FIFO popLatest successfully returned: 106, numReady after read = 0
       Test PASSED: finishedWrite(size1 + size2) prevents pointer corruption on overflow!
       ```
   - When the queue is full (`freeSpace == 0`), `prepareToWrite(1, ...)` outputs `size1 = 0, size2 = 0`.
   - Calling `finishedWrite(1)` advances `validWriteIndex` by 1. Because `validWriteIndex == validReadIndex`, `getNumReady()` calculation (`diff = vs - vr = 0`) collapses from 7 to 0, wiping all unread frames.
   - Calling `finishedWrite(size1 + size2)` passes `0` when full, preserving the write index, queue integrity, and all 7 existing frames.

3. **FFT Non-Allocating Invariant (`JUCE/modules/juce_dsp/frequency/juce_FFT.h:114`)**:
   - `void performFrequencyOnlyForwardTransform (float* inputOutputData, bool onlyCalculateNonNegativeFrequencies = false) const noexcept;`
   - Marked `const noexcept`. In-place computation on pre-allocated scratch buffers requires 0 heap allocations, 0 mutexes, and 0 syscalls.

### 1.3 Empirical Test Execution

- Executed `.\build\test_telemetry_fifo.exe`:
  - Result: Return code 0. Passed. Confirmed `finishedWrite(size1 + size2)` prevents pointer corruption.
- Executed `.\Tests\Verification\test_engine_refinements.exe`:
  - Section 3 (Multi-Bus Routing, Fallback, & MasterSend Guard Tests):
    - Subtest 3.1: Stereo-Only Host (aux buses disabled, returns 0 channels, fallback renders to Master, safe bus summing does not double). **PASS**.
    - Subtest 3.2: Multi-Bus Host with Master Send Enabled (discrete buses receive audio, discrete stems summed into master at target gains). **PASS**.
    - Subtest 3.3: Multi-Bus Host with Master Send Disabled (stems remain on discrete outputs, master buffer remains 0.0, zero +6 dB doubling). **PASS**.
  - Total section 3 tests: 11 assertions passed.

---

## 2. Logic Chain

### 2.1 Multi-Bus Layout and Host Compatibility

```
[Observation 1.1.1] Constructor declares 8 output buses with Bus 0 enabled, Buses 1-7 disabled.
        │
        ▼
[Reasoning 2.1.1] In stereo-only hosts (e.g. Ableton default stereo track, FL Studio mixer insert),
auxiliary buses 1-7 remain disabled. In multi-out hosts (e.g. Reaper 16-channel routing),
buses 1-7 are enabled by the host mixer.
        │
        ▼
[Observation 1.1.2] Current isBusesLayoutSupported() returns true for ANY input bus and ANY aux channel set.
        │
        ▼
[Reasoning 2.1.2] If a host attempts to send audio inputs or set 5.1 surround on an aux stem,
the DSP voices (which process 2 channels) will access invalid pointers or assert.
        │
        ▼
[Conclusion 2.1.3] isBusesLayoutSupported() must reject all non-disabled input buses,
enforce stereo (or mono) on Bus 0, and enforce stereo (or disabled) on Buses 1-7.
```

### 2.2 Safe Bus Buffer Extraction & Stereo Fallback

```
[Observation 1.1.3] Current processBlock() renders directly to buffer channels 0-1.
Buses 1-7 are never retrieved or rendered.
        │
        ▼
[Reasoning 2.2.1] When aux buses are enabled, calling getBusBuffer(buffer, false, busIndex)
provides a sub-buffer pointing directly to that stem's channels in the master process buffer.
        │
        ▼
[Reasoning 2.2.2] If a bus is disabled by the host, getBusBuffer() returns a buffer with 0 channels.
Calling synth.renderNextBlock() or clear() on a 0-channel buffer causes an assertion failure.
        │
        ▼
[Conclusion 2.2.3] processBlock() must guard every bus with:
  getSafeBusBuffer(busIndex):
    if (isBusEnabled(false, busIndex) && busBuf.getNumChannels() > 0) return busBuf;
    return AudioBuffer<float>(); // 0 channels
        │
        ▼
[Conclusion 2.2.4] Audio voices must use automatic stereo fallback:
  renderToBusOrMaster(synth, busBuf, midi, start, len):
    if (busBuf.getNumChannels() >= 2) synth.renderNextBlock(busBuf, ...);
    else if (masterBuf.getNumChannels() >= 2) synth.renderNextBlock(masterBuf, ...);
This guarantees 100% audio continuity in both stereo-only and multi-output host configurations.
```

### 2.3 Prevention of +6 dB Master Doubling

```
[Reasoning 2.3.1] Scenario A: Host is stereo-only (Aux buses 1-7 disabled).
  - Voices fallback and render directly into masterBuf.
  - busBuf.getNumChannels() == 0 for all aux buses.
  - Summation step addBusIfActive(masterBuf, busBuf, gain) checks (src.getNumChannels() >= 2).
  - Disabled buses are skipped. Audio is rendered exactly ONCE. Zero doubling.
        │
        ▼
[Reasoning 2.3.2] Scenario B: Host is multi-out (Aux buses 1-7 enabled).
  - Voices render into discrete busBufs (e.g. Reese into Bus 5).
  - masterBuf is not touched during voice rendering.
  - If the DAW routes Bus 5 to an external track AND Master to a master track,
    summing Bus 5 into masterBuf in the plugin results in two copies arriving at the DAW summing bus (+6 dB doubling).
        │
        ▼
[Conclusion 2.3.3] Master accumulation must be conditionally controlled:
  std::atomic<bool> masterSendEnabled{true};
  if (masterSendEnabled.load(std::memory_order_relaxed)) {
      addBusIfActive(masterBuf, kickBuf, 1.0f);
      ...
  }
When the user or DAW enables Stem Isolation Mode (masterSendEnabled = false),
masterBuf remains clean/silent, and discrete stems route exclusively to their assigned buses.
```

### 2.4 TelemetryFifo SPSC Ring Buffer & Audio-Thread Safety

```
[Observation 1.2.2] Naive abstractFifo.finishedWrite(1) on full buffer collapses numReady to 0.
        │
        ▼
[Reasoning 2.4.1] When the UI thread runs at 60 Hz or is backgrounded, the audio thread (pushing at ~375 Hz)
will fill the 128-frame ring buffer. Calling finishedWrite(size1 + size2) passes 0 when full,
leaving the valid write pointer intact and preserving unread frames.
        │
        ▼
[Reasoning 2.4.2] Audio-thread safety requirements:
  - Zero heap allocations: TelemetryFrame array fixed at compile-time (std::array<TelemetryFrame, 128>).
  - Zero mutexes: Lock-free SPSC synchronization via juce::AbstractFifo atomic indices with release/acquire semantics.
  - Zero syscalls: No file writes, no console logging, no OS wait/signal calls.
  - In-place peak/RMS: AudioBuffer::getMagnitude() and AudioBuffer::getRMSLevel().
  - In-place FFT: Pre-allocated juce::dsp::FFT(10) with pre-allocated 1024-float Hann window and 2048-float scratch buffer.
        │
        ▼
[Reasoning 2.4.3] UI consumer transient preservation:
  In popLatestFrame(), between 60 Hz UI timer ticks (~6 audio blocks),
  accumulate max peak across all ready frames so brief 1-sample transient peaks are not lost,
  while taking spectrumBins and playheadPos from the most recent frame.
```

---

## 3. Caveats

1. **Drum & Break Synth Voice Engines**: Currently, `Source/Modules/Synth/` contains `NeuroReeseVoice`, `SubLock808Voice`, and `LiquidVerveVoice`. Dedicated native drum sampler voices (`synthDrums`) and sliced break voices (`synthBreaks`) are simulated in `Tests/Verification/test_engine_refinements.cpp` but not yet instantiated as member variables in `PluginProcessor.h`. Until drum voices are added, `kickBuf`, `snareBuf`, and `breaksBuf` will be cleared safely and remain silent on those stem outputs.
2. **Compiler Environment on Windows**: While the full plugin targets (`DSGNRGMidiComposer_Standalone`, `DSGNRGMidiComposer_VST3`) require MSVC/Visual Studio 2022 due to JUCE's explicit `#error "MinGW is not supported"` guard, all DSP verification harnesses (`test_engine_refinements.exe`, `test_telemetry_fifo.exe`) compile and execute cleanly with `g++` (Rev8, MSYS2 15.2.0) on PATH.
3. **Master Send Default State**: `masterSendEnabled` should default to `true` (stereo rough-mix sent to Master Out) so that hosts opening multi-out plugins without track routing still hear full audio on outputs 1-2. When dedicated stem tracks are enabled in the host, toggling `masterSendEnabled` to `false` disables the internal stem summation into Master.

---

## 4. Conclusion

The architectural investigation confirms the exact implementation requirements for Phase 1:

### 4.1 Bus Architecture Specification (`PluginProcessor.h` / `PluginProcessor.cpp`)

1. **Bus Names & Indices**:
   | Bus Index | Bus Name | Default Active | Description |
   |---|---|---|---|
   | 0 | `Master Out` | `true` | Main stereo rough-mix / stereo fallback |
   | 1 | `Kick Out` | `false` | Discrete Kick stem |
   | 2 | `Snare Out` | `false` | Discrete Snare stem |
   | 3 | `Breaks Out` | `false` | Discrete Sliced Amen / Breaks stem |
   | 4 | `Sub Bass Out` | `false` | Discrete Sub-Bass (SubLock 808) |
   | 5 | `Reese Bass Out` | `false` | Discrete Neuro Reese Mid-Bass |
   | 6 | `Pads Out` | `false` | Discrete Liquid Pads |
   | 7 | `Leads FX Out` | `false` | Discrete Leads / FX |

2. **`isBusesLayoutSupported()` implementation**:
   ```cpp
   bool DSGNRGAudioProcessor::isBusesLayoutSupported(const BusesLayout& layouts) const
   {
       // 1. Synth instrument: reject any active input buses
       for (const auto& bus : layouts.inputBuses)
       {
           if (!bus.isDisabled())
               return false;
       }

       // 2. Main output (Bus 0) must be stereo or mono
       const auto& mainOut = layouts.getMainOutputChannelSet();
       if (mainOut != juce::AudioChannelSet::stereo() && mainOut != juce::AudioChannelSet::mono())
           return false;

       // 3. Auxiliary output buses (Buses 1 through 7): each must be stereo or disabled
       for (int i = 1; i < layouts.outputBuses.size(); ++i)
       {
           const auto& bus = layouts.outputBuses.getReference(i);
           if (!bus.isDisabled() && bus != juce::AudioChannelSet::stereo())
               return false;
       }

       return true;
   }
   ```

3. **`processBlock()` Multi-Bus Rendering Pipeline**:
   ```cpp
   void DSGNRGAudioProcessor::processBlock(juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midiMessages)
   {
       juce::ScopedNoDenormals noDenormals;
       const int numSamples = buffer.getNumSamples();

       // 1. Clear only enabled output buses safely
       for (int b = 0; b < getBusCount(false); ++b)
       {
           if (auto* bus = getBus(false, b))
           {
               if (bus->isEnabled())
               {
                   auto busBuf = bus->getBusBuffer(buffer);
                   if (busBuf.getNumChannels() > 0)
                       busBuf.clear();
               }
           }
       }

       // 2. Fetch Master Buffer (Bus 0)
       auto masterBuf = getBusBuffer(buffer, false, 0);

       // Safe bus buffer helper
       auto getSafeBusBuffer = [this, &buffer](int busIndex) -> juce::AudioBuffer<float> {
           if (busIndex >= 0 && busIndex < getBusCount(false) && isBusEnabled(false, busIndex))
           {
               auto bBuf = getBusBuffer(buffer, false, busIndex);
               if (bBuf.getNumChannels() > 0)
                   return bBuf;
           }
           return juce::AudioBuffer<float>(); // 0 channels indicates disabled
       };

       auto kickBuf   = getSafeBusBuffer(1);
       auto snareBuf  = getSafeBusBuffer(2);
       auto breaksBuf = getSafeBusBuffer(3);
       auto subBuf    = getSafeBusBuffer(4);
       auto reeseBuf  = getSafeBusBuffer(5);
       auto padsBuf   = getSafeBusBuffer(6);
       auto leadsBuf  = getSafeBusBuffer(7);

       // 3. Playhead & Transport Sync
       // ... existing playhead code ...

       // 4. MIDI extraction from LockFreeMidiQueue
       midiQueue.drainInto(midiMessages, numSamples);

       // 5. Inspect Channel 10 Note 36 (Kick) for instant sub ducking
       for (const auto metadata : midiMessages)
       {
           const auto msg = metadata.getMessage();
           if (msg.isNoteOn() && msg.getChannel() == 10 && msg.getNoteNumber() == 36)
           {
               for (int v = 0; v < synthSub.getNumVoices(); ++v)
               {
                   if (auto* voice = dynamic_cast<DSGNRG::Synth::SubLock808Voice*>(synthSub.getVoice(v)))
                       voice->triggerKickSidechain();
               }
           }
       }

       // 6. Voice Rendering with Automatic Stereo Fallback
       auto renderToBusOrMaster = [&](juce::Synthesiser& synth, juce::AudioBuffer<float>& busBuf) {
           if (busBuf.getNumChannels() >= 2)
               synth.renderNextBlock(busBuf, midiMessages, 0, numSamples);
           else if (masterBuf.getNumChannels() >= 2)
               synth.renderNextBlock(masterBuf, midiMessages, 0, numSamples);
       };

       renderToBusOrMaster(synthSub, subBuf);     // Channel 1 -> Sub Bass Out (or Master)
       renderToBusOrMaster(synthReese, reeseBuf); // Channel 2 -> Reese Out (or Master)
       renderToBusOrMaster(synthPad, padsBuf);    // Channel 3/4 -> Pads Out (or Master)

       // 7. Master Bus Accumulation & Stem Summing
       auto addBusIfActive = [&](juce::AudioBuffer<float>& dest, const juce::AudioBuffer<float>& src, float gain) {
           if (src.getNumChannels() >= 2 && dest.getNumChannels() >= 2)
           {
               dest.addFrom(0, 0, src, 0, 0, numSamples, gain);
               dest.addFrom(1, 0, src, 1, 0, numSamples, gain);
           }
       };

       if (masterSendEnabled.load(std::memory_order_relaxed))
       {
           addBusIfActive(masterBuf, kickBuf, 1.0f);
           addBusIfActive(masterBuf, snareBuf, 1.0f);
           addBusIfActive(masterBuf, breaksBuf, 0.9f);
           addBusIfActive(masterBuf, subBuf, 1.0f);
           addBusIfActive(masterBuf, reeseBuf, 0.85f);
           addBusIfActive(masterBuf, padsBuf, 0.75f);
           addBusIfActive(masterBuf, leadsBuf, 0.8f);
       }

       // 8. Stream Audio Telemetry Frame
       telemetryFifo.pushAudioBlock(masterBuf, kickBuf, subBuf, reeseBuf, 0, numSamples);
   }
   ```

4. **Member variables and accessors in `PluginProcessor.h`**:
   ```cpp
   // Master Send toggle to prevent +6 dB doubling in DAWs
   std::atomic<bool> masterSendEnabled{true};
   void setMasterSendEnabled(bool enabled) noexcept { masterSendEnabled.store(enabled, std::memory_order_relaxed); }
   bool isMasterSendEnabled() const noexcept { return masterSendEnabled.load(std::memory_order_relaxed); }

   // Audio Telemetry FIFO
   DSGNRG::Core::TelemetryFifo telemetryFifo;
   DSGNRG::Core::TelemetryFifo& getTelemetryFifo() noexcept { return telemetryFifo; }
   ```

### 4.2 `TelemetryFifo.h` Complete Implementation Specification

File: `Source/Core/TelemetryFifo.h` (or `Source/Audio/TelemetryFifo.h`):

```cpp
#pragma once
#include <JuceHeader.h>
#include <array>
#include <algorithm>
#include <cmath>

namespace DSGNRG::Core {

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

class TelemetryFifo
{
public:
    static constexpr int CAPACITY = 128;
    static constexpr int FFT_ORDER = 10;           // 2^10 = 1024 points
    static constexpr int FFT_SIZE = 1 << FFT_ORDER; // 1024 points
    static constexpr int NUM_BINS = FFT_SIZE / 2;  // 512 bins

    TelemetryFifo()
        : abstractFifo(CAPACITY),
          forwardFFT(FFT_ORDER)
    {
        // Pre-compute Hann window table (zero audio-thread calculation)
        for (int i = 0; i < FFT_SIZE; ++i)
        {
            hannWindow[i] = 0.5f * (1.0f - std::cos(2.0f * juce::MathConstants<float>::pi * (float)i / (float)(FFT_SIZE - 1)));
        }
        fftInputBuffer.fill(0.0f);
        fftWorkBuffer.fill(0.0f);
    }

    void reset() noexcept
    {
        abstractFifo.reset();
        fftInputPos = 0;
        fftInputBuffer.fill(0.0f);
        fftWorkBuffer.fill(0.0f);
    }

    /**
     * @brief Pushes real-time audio block statistics to the lock-free FIFO.
     * Real-time invariant: 0 allocations, 0 mutexes, 0 syscalls.
     */
    void pushAudioBlock(const juce::AudioBuffer<float>& masterBuf,
                        const juce::AudioBuffer<float>& kickBuf,
                        const juce::AudioBuffer<float>& subBuf,
                        const juce::AudioBuffer<float>& reeseBuf,
                        int startSample, int numSamples,
                        float playhead = 0.0f) noexcept
    {
        if (numSamples <= 0 || masterBuf.getNumChannels() <= 0)
            return;

        TelemetryFrame frame;
        frame.playheadPos = playhead;

        // 1. Master True-Peak & RMS
        frame.peakMasterL = masterBuf.getMagnitude(0, startSample, numSamples);
        frame.peakMasterR = (masterBuf.getNumChannels() > 1) ? masterBuf.getMagnitude(1, startSample, numSamples) : frame.peakMasterL;
        frame.rmsMasterL  = masterBuf.getRMSLevel(0, startSample, numSamples);
        frame.rmsMasterR  = (masterBuf.getNumChannels() > 1) ? masterBuf.getRMSLevel(1, startSample, numSamples) : frame.rmsMasterL;

        // 2. Stem Peaks (if active)
        if (kickBuf.getNumChannels() > 0)
            frame.peakKick = kickBuf.getMagnitude(0, startSample, numSamples);
        if (subBuf.getNumChannels() > 0)
            frame.peakSub = subBuf.getMagnitude(0, startSample, numSamples);
        if (reeseBuf.getNumChannels() > 0)
            frame.peakReese = reeseBuf.getMagnitude(0, startSample, numSamples);

        // 3. Sliding window FFT calculation
        const float* masterL = masterBuf.getReadPointer(0, startSample);
        const float* masterR = (masterBuf.getNumChannels() > 1) ? masterBuf.getReadPointer(1, startSample) : masterL;

        for (int i = 0; i < numSamples; ++i)
        {
            fftInputBuffer[fftInputPos] = 0.5f * (masterL[i] + masterR[i]);
            if (++fftInputPos >= FFT_SIZE)
                fftInputPos = 0;
        }

        // Apply Hann window and copy into 2x FFT work buffer
        int readPos = fftInputPos;
        for (int i = 0; i < FFT_SIZE; ++i)
        {
            fftWorkBuffer[i] = fftInputBuffer[readPos] * hannWindow[i];
            if (++readPos >= FFT_SIZE)
                readPos = 0;
        }
        std::fill(fftWorkBuffer.begin() + FFT_SIZE, fftWorkBuffer.end(), 0.0f);

        // Compute 512 magnitude bins (const noexcept, zero allocations)
        forwardFFT.performFrequencyOnlyForwardTransform(fftWorkBuffer.data(), true);

        for (int i = 0; i < NUM_BINS; ++i)
        {
            // Normalize magnitude
            frame.spectrumBins[i] = fftWorkBuffer[i] / (float)NUM_BINS;
        }

        // 4. Atomic SPSC Write with Overflow Protection
        int start1, size1, start2, size2;
        abstractFifo.prepareToWrite(1, start1, size1, start2, size2);

        if (size1 > 0)
            ringBuffer[start1] = frame;
        else if (size2 > 0)
            ringBuffer[start2] = frame;

        // CRITICAL INVARIANT: finishedWrite(size1 + size2) guarantees that when the buffer
        // is full (size1 + size2 == 0), finishedWrite(0) is called, preventing write index
        // advancement and avoiding pointer corruption / frame wipeout.
        abstractFifo.finishedWrite(size1 + size2);
    }

    /**
     * @brief Consumes latest telemetry frame for UI rendering (e.g. at 60 Hz).
     * Aggregates true peak across intermediate frames so brief transients are never lost.
     */
    bool popLatestFrame(TelemetryFrame& outFrame) noexcept
    {
        const int numReady = abstractFifo.getNumReady();
        if (numReady <= 0)
            return false;

        int start1, size1, start2, size2;
        abstractFifo.prepareToRead(numReady, start1, size1, start2, size2);

        // Start with the latest frame for spectrumBins and playheadPos
        const int lastIndex = (size2 > 0) ? (start2 + size2 - 1) : (start1 + size1 - 1);
        outFrame = ringBuffer[lastIndex];

        // Transient preservation: compute max peak across all ready frames
        float maxPeakL = outFrame.peakMasterL;
        float maxPeakR = outFrame.peakMasterR;
        float maxKick  = outFrame.peakKick;
        float maxSub   = outFrame.peakSub;
        float maxReese = outFrame.peakReese;

        for (int i = 0; i < size1; ++i)
        {
            const auto& f = ringBuffer[start1 + i];
            maxPeakL = std::max(maxPeakL, f.peakMasterL);
            maxPeakR = std::max(maxPeakR, f.peakMasterR);
            maxKick  = std::max(maxKick,  f.peakKick);
            maxSub   = std::max(maxSub,   f.peakSub);
            maxReese = std::max(maxReese, f.peakReese);
        }
        for (int i = 0; i < size2; ++i)
        {
            const auto& f = ringBuffer[start2 + i];
            maxPeakL = std::max(maxPeakL, f.peakMasterL);
            maxPeakR = std::max(maxPeakR, f.peakMasterR);
            maxKick  = std::max(maxKick,  f.peakKick);
            maxSub   = std::max(maxSub,   f.peakSub);
            maxReese = std::max(maxReese, f.peakReese);
        }

        outFrame.peakMasterL = maxPeakL;
        outFrame.peakMasterR = maxPeakR;
        outFrame.peakKick    = maxKick;
        outFrame.peakSub     = maxSub;
        outFrame.peakReese   = maxReese;

        abstractFifo.finishedRead(numReady);
        return true;
    }

private:
    juce::AbstractFifo abstractFifo;
    std::array<TelemetryFrame, CAPACITY> ringBuffer{};

    juce::dsp::FFT forwardFFT;
    std::array<float, FFT_SIZE> hannWindow{};
    std::array<float, FFT_SIZE> fftInputBuffer{};
    std::array<float, FFT_SIZE * 2> fftWorkBuffer{};
    int fftInputPos{0};
};

} // namespace DSGNRG::Core
```

---

## 5. Verification Method

### 5.1 Verification Test Commands

1. **Verify SPSC Telemetry FIFO Pointer Safety & Overflow Protection**:
   ```powershell
   # Run the empirical FIFO overflow test harness:
   .\build\test_telemetry_fifo.exe
   ```
   - **Expected Output**:
     ```
     --- EMPIRICAL TEST: TelemetryFifo Buffer Overflow & Pointer Safety ---
     Buggy FIFO filled with 7 items. numReady = 7, freeSpace = 0
     Buggy FIFO pushed 8th item when full! numReady = 0, freeSpace = 7
     [CONFIRMED DEFECT] Buggy finishedWrite(1) collapsed numReady to 0! All 7 queued frames were lost!
     Refined FIFO filled with 7 items. numReady = 7, freeSpace = 0
     Refined FIFO pushed 8th item when full! numReady = 7, freeSpace = 0
     Refined FIFO popLatest successfully returned: 106, numReady after read = 0
     Test PASSED: finishedWrite(size1 + size2) prevents pointer corruption on overflow!
     ```

2. **Verify Discrete Multi-Bus Routing, Stereo Fallback, & Master Doubling**:
   ```powershell
   # Run the empirical multi-bus routing harness:
   .\Tests\Verification\test_engine_refinements.exe
   ```
   - **Expected Output (Section 3)**:
     ```
     --- Testing 3: Multi-Bus Routing & Stereo Fallback ---
     [PASS] 3.1a: Disabled kick bus returns 0 channels
     [PASS] 3.1b: Disabled snare bus returns 0 channels
     [PASS] 3.1c: Disabled breaks bus returns 0 channels
     [PASS] 3.1d: In stereo host, fallback routes voices directly to masterBuf (0.5 + 0.3 = 0.8)
     [PASS] 3.1e: Disabled buses skipped during master accumulation; ZERO doubling (value remains 0.8)
     [PASS] 3.2a: Kick rendered into discrete kick bus
     [PASS] 3.2b: Breaks rendered into discrete breaks bus
     [PASS] 3.2c: Master buffer untouched prior to accumulation
     [PASS] 3.2d: Discrete stems summed into master at specified gains (0.86)
     [PASS] 3.3a: Master buffer is 0.0 when masterSendEnabled=false (prevents +6dB DAW doubling!)
     [PASS] 3.3b: Kick stem output remains intact for external DAW routing
     ```

3. **Verify Audio Thread Allocation Invariant**:
   - Compile and execute real-time allocation assertion harness ensuring `g_audioThreadAllocCount == 0` during continuous `pushAudioBlock()` and `popLatestFrame()` cycles.

### 5.2 Files to Inspect

- `Source/PluginProcessor.h`
- `Source/PluginProcessor.cpp`
- `Source/Core/TelemetryFifo.h`
- `Source/Modules/Synth/SubLock808Voice.h`
- `Tests/Verification/test_engine_refinements.cpp`
- `build/test_telemetry_fifo.cpp`

### 5.3 Invalidation Conditions

The conclusions in this report are invalidated if:
1. JUCE's `AbstractFifo` changes its contract such that `finishedWrite(0)` mutates internal indices (it does not; it adds 0 to the index).
2. A DAW host passes a non-contiguous buffer where channel indices do not align with `getChannelIndexInProcessBlockBuffer` (JUCE's VST3/AU wrappers guarantee contiguous mapping).
3. `juce::dsp::FFT::performFrequencyOnlyForwardTransform` allocates dynamic memory in future JUCE versions (it is guaranteed `noexcept` and operates strictly on the caller's buffer).
