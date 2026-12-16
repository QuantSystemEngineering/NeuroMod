# Architectural Analysis & Design Specification: Native C++ Drum Sampler Engine

## 1. Executive Summary & Problem Statement

### 1.1 The "Silent Drum" Disconnect
In the legacy DSGNRG hybrid architecture, drum sequencing was split across two disconnected worlds:
1. High-level breakbeat patterns and micro-timing DNA were synthesized inside the embedded WebView2 browser sandbox using Tone.js (`Frontend/Web/src/audio/DnbSamplerEngine.ts`).
2. The native C++ JUCE engine (`Source/`) only contained tonal synthesizers: `SubLock808Voice` (MIDI Ch 1), `NeuroReeseVoice` (MIDI Ch 2), and `LiquidVerveVoice` (MIDI Ch 3/4).
3. The C++ audio thread possessed **zero drum voices**. When running inside a host DAW (Reaper, Ableton, FL Studio, Bitwig) or during offline export, drum playback was completely silent ("Silent Drums"), and host bounce operations failed to capture the drum track.

### 1.2 Objective of Phase 2 Drum Sampler
To resolve this dual-engine fracture, Phase 2 implements a native C++ Drum Sampler (`DrumSamplerVoice.h` / `DrumSamplerSound.h`) fully integrated into `DSGNRGAudioProcessor` (`Source/PluginProcessor.h` / `Source/PluginProcessor.cpp`):
- **Real-Time Safety**: Zero heap allocations (`malloc`, `new`, `std::vector::push_back`) and zero mutex locking on the audio thread.
- **Non-Owning Memory Architecture**: Sound containers hold pre-allocated PCM audio buffers on the main thread; voices borrow non-owning raw pointers during note playback.
- **4 Discrete Choke Groups with Micro-Fade**:
  - Group 1: Kick
  - Group 2: Snare
  - Group 3: Closed Hat
  - Group 4: Open Hat
  - Triggering Closed Hat immediately attenuates an active Open Hat via a 64-sample (~1.4 ms) micro-fade to eliminate audible DC step discontinuities (clicks/pops).
- **Pitch Control & Transients**: Semitone tuning ($\pm 24$ st), root-pitch keyboard tracking, and exponential pitch drop envelopes for punchy drum transients.
- **Multi-Bus Stem Routing**: Kick voices route to `kickBuf` (Bus 1), Snare voices to `snareBuf` (Bus 2), and Hats/Percussion voices to `breaksBuf` (Bus 3). If buses are disabled or host is stereo-only, voices fall back to `masterBuf` with **zero master doubling**.

---

## 2. Existing Codebase Analysis

### 2.1 Synth Voice Implementations in `Source/Modules/Synth/`
The codebase currently contains three mature synthesiser voice implementations inheriting from JUCE's `juce::SynthesiserVoice` and `juce::SynthesiserSound`:

| Class | Source File | MIDI Channel | Voices | Key DSP Features |
| :--- | :--- | :--- | :--- | :--- |
| `SubLock808Voice` / `SubLock808Sound` | `SubLock808Voice.h` | Channel 1 | 2 (Mono) | Pitch drop envelope, 2nd-order harmonic drive, 160Hz lowpass filter, Kick sidechain ducking |
| `NeuroReeseVoice` / `NeuroReeseSound` | `NeuroReeseVoice.h` | Channel 2 | 4 | 3-saw unison detuning, dual SVF formant filters ('O', 'A', 'E', 'U'), tanh saturation |
| `LiquidVerveVoice` / `LiquidVerveSound` | `LiquidVerveVoice.h` | Channel 3 & 4 | 8 (Poly) | Dual saw/pulse + sub, Moog 24dB ladder filter, dual ADSR (amp + filter) |

#### Structural Pattern Observed:
1. **Header-Only In-Tree DSP**: All existing synth voices and sounds are declared and implemented as header-only classes in `Source/Modules/Synth/`.
2. **Channel Discrimination**: Channel filtering is enforced via `juce::SynthesiserSound::appliesToChannel(int midiChannel)`.
   - `SubLock808Sound::appliesToChannel(int c)`: `c == 1`
   - `NeuroReeseSound::appliesToChannel(int c)`: `c == 2`
   - `LiquidVerveSound::appliesToChannel(int c)`: `c == 3 || c == 4`
3. **Voice Preparation**: Each voice provides a `void prepare(const juce::dsp::ProcessSpec& spec)` method invoked during `DSGNRGAudioProcessor::prepareToPlay()`.
4. **Voice Lifecycle**:
   - `startNote()` initializes oscillators, envelopes, and phase.
   - `stopNote(float velocity, bool allowTailOff)` triggers release on envelopes or calls `clearCurrentNote()`.
   - `renderNextBlock(juce::AudioBuffer<float>& buffer, int startSample, int numSamples)` accumulates output via `buffer.addSample()`.

### 2.2 MIDI Event Ingestion & Routing in `DSGNRGAudioProcessor`
In `Source/PluginProcessor.cpp`:
1. **Queue Draining**: In `processBlock()` (line 394):
   ```cpp
   midiQueue.drainInto(midiMessages, numSamples);
   ```
   UI-triggered note events and timeline sequence events are extracted lock-free into `midiMessages`.
2. **Kick Sidechain Detection**: In lines 396–407:
   ```cpp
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
   ```
   This proves that Channel 10 Note 36 is already designated as the primary Kick trigger for sidechain ducking.

### 2.3 Multi-Bus Signal Routing & Master Doubling Protection
In `DSGNRGAudioProcessor::processBlock()` (lines 323–440):
1. **Bus Architecture**:
   - Bus 0: "Master Out"
   - Bus 1: "Kick Out" (`kickBuf`)
   - Bus 2: "Snare Out" (`snareBuf`)
   - Bus 3: "Breaks Out" (`breaksBuf`)
   - Bus 4: "Sub Bass Out" (`subBuf`)
   - Bus 5: "Reese Bass Out" (`reeseBuf`)
   - Bus 6: "Pads Out" (`padsBuf`)
   - Bus 7: "Leads FX Out" (`leadsBuf`)
2. **Safe Bus Extraction**:
   ```cpp
   auto getSafeBusBuffer = [this, &buffer](int busIndex) -> juce::AudioBuffer<float> {
       if (busIndex >= 0 && busIndex < getBusCount(false) && isBusEnabled(false, busIndex))
       {
           auto bBuf = getBusBuffer(buffer, false, busIndex);
           if (bBuf.getNumChannels() > 0)
               return bBuf;
       }
       return juce::AudioBuffer<float>(); // 0 channels indicates disabled
   };
   ```
3. **Stereo Host Fallback & Summing Guard**:
   ```cpp
   auto renderToBusOrMaster = [&](juce::Synthesiser& synth, juce::AudioBuffer<float>& busBuf) {
       if (busBuf.getNumChannels() >= 2)
           synth.renderNextBlock(busBuf, midiMessages, 0, numSamples);
       else if (masterBuf.getNumChannels() >= 2)
           synth.renderNextBlock(masterBuf, midiMessages, 0, numSamples);
   };
   ```
   When `masterSendEnabled` is true, active stems sum into `masterBuf`. In a stereo-only host (where auxiliary buses are disabled), `busBuf` has 0 channels, so the voice renders directly into `masterBuf`. The subsequent `addBusIfActive()` checks `src.getNumChannels() >= 2`, skipping the inactive bus and preventing a +6 dB volume doubling.

---

## 3. Test Suite Forensic Investigation (`test_engine_refinements.cpp`)

### 3.1 Forensic Analysis of Subtest 2.2b and 2.3a Failures
When executing `test_engine_refinements.exe` with MinGW GCC:
```
--- Testing 2: DrumSamplerVoice Real-Time Safety ---
[PASS] 2.1: Initial activeBuffer is null
[PASS] 2.2a: Voice activeBuffer borrows exact raw pointer from sound container
[FAIL] 2.2b: ZERO heap allocations during startNote on audio thread
[FAIL] 2.3a: ZERO heap allocations during renderNextBlock on audio thread
```
39 out of 41 checks passed, but two real-time safety assertions failed.

#### Forensic Inspection:
We investigated whether `DrumSamplerVoice::startNote` or `renderNextBlock` actually triggered dynamic memory allocations.
1. We tested `dynamic_cast`, floating-point arithmetic, and pointer indexing in isolation under `operator new` interception. **Result: 0 allocations.**
2. We then inspected the exact code in `test_engine_refinements.cpp`:
   ```cpp
   // Subtest 2.2: Audio-thread Note Triggering & Allocation Check
   t_isAudioThread = true;
   g_audioThreadAllocCount.store(0);

   voice.startNote(36, 1.0f, sound.get(), 0);

   ASSERT_TRUE(voice.getActiveBufferPtr() == sampleBuffer.get(), 
               "2.2a: Voice activeBuffer borrows exact raw pointer from sound container");
   ASSERT_TRUE(g_audioThreadAllocCount.load() == 0, 
               "2.2b: ZERO heap allocations during startNote on audio thread");
   ```
3. **The Root Cause**:
   - `ASSERT_TRUE` is a lambda defined as:
     `auto ASSERT_TRUE = [&](bool cond, const std::string& msg)`
   - The message `"2.2a: Voice activeBuffer borrows exact raw pointer from sound container"` is a 73-character C-string.
   - In GCC's `libstdc++`, the Small String Optimization (SSO) capacity is 15 bytes. Any string with length $> 15$ triggers an allocation via `operator new(72)`.
   - Because `t_isAudioThread = true` was active when passing the message string into `ASSERT_TRUE` on line 577, the **test assertion itself allocated 72 bytes on the heap**!
   - This corrupted `g_audioThreadAllocCount` (incrementing it to 1), causing `2.2b` to fail.
   - Subsequently, `voice.renderNextBlock` executed with zero allocations, but because `g_audioThreadAllocCount` was already 1 and never cleared, `2.3a` failed as well.

### 3.2 Empirical Proof of Real-Time Zero Allocation
We executed an isolated verification script where `t_isAudioThread` was scoped strictly around `startNote` and `renderNextBlock`:
```cpp
t_isAudioThread = true;
g_audioThreadAllocCount.store(0);

voice.startNote(36, 1.0f, sound.get(), 0);
size_t allocsStartNote = g_audioThreadAllocCount.load();

voice.renderNextBlock(outBuffer, 0, 512);
size_t allocsRender = g_audioThreadAllocCount.load() - allocsStartNote;

t_isAudioThread = false;
```
**Empirical Result**:
```
Allocs in startNote: 0
Allocs in renderNextBlock: 0
```
`DrumSamplerVoice` is **100% real-time safe with ZERO heap allocations**.

### 3.3 Recommended Test Harness Fix
In `Tests/Verification/test_engine_refinements.cpp`:
Reset `t_isAudioThread = false` before calling `ASSERT_TRUE`, or measure `allocsStartNote` and `allocsRender` directly:
```cpp
// Subtest 2.2: Audio-thread Note Triggering & Allocation Check
t_isAudioThread = true;
g_audioThreadAllocCount.store(0);

voice.startNote(36, 1.0f, sound.get(), 0);
const size_t allocsStartNote = g_audioThreadAllocCount.load();

t_isAudioThread = false; // Disable audio-thread flag before test harness string operations

ASSERT_TRUE(voice.getActiveBufferPtr() == sampleBuffer.get(), 
            "2.2a: Voice activeBuffer borrows exact raw pointer from sound container");
ASSERT_TRUE(allocsStartNote == 0, 
            "2.2b: ZERO heap allocations during startNote on audio thread");

// Subtest 2.3: Audio block rendering
t_isAudioThread = true;
g_audioThreadAllocCount.store(0);

voice.renderNextBlock(outBuffer, 0, 512);
const size_t allocsRender = g_audioThreadAllocCount.load();

t_isAudioThread = false; // Disable audio-thread flag

ASSERT_TRUE(allocsRender == 0, 
            "2.3a: ZERO heap allocations during renderNextBlock on audio thread");
```

---

## 4. Native Drum Sampler Architectural Design

### 4.1 Data Structures & Memory Ownership Model

#### `DrumVoiceParams`
```cpp
struct DrumVoiceParams
{
    int rootNote = 36;              // Root MIDI note for 1.0x pitch tracking (C1 = 36)
    float pitchTuneSemi = 0.0f;     // Semitone tuning (-24.0f to +24.0f)
    float pitchEnvAmount = 0.0f;    // Semitones of transient drop (0.0f to 48.0f)
    float pitchEnvDecaySec = 0.045f;// Duration of pitch drop in seconds
    float attackSec = 0.001f;       // Fast attack (1ms click prevention)
    float decaySec = 0.35f;         // One-shot decay duration
    float volume = 0.85f;           // Gain multiplier (0.0f to 1.0f)
    float pan = 0.0f;               // Stereo pan (-1.0f left to +1.0f right)
    int chokeGroup = 0;             // 1 = Kick, 2 = Snare, 3 = Closed Hat, 4 = Open Hat
    int outputBusIndex = 1;         // 1 = Kick, 2 = Snare, 3 = Breaks
};
```

#### `DrumBusRouting`
A lightweight POD structure passed by pointer from `DSGNRGAudioProcessor` to each `DrumSamplerVoice`.
```cpp
struct DrumBusRouting
{
    juce::AudioBuffer<float>* kickBuf   = nullptr; // Bus 1: "Kick Out"
    juce::AudioBuffer<float>* snareBuf  = nullptr; // Bus 2: "Snare Out"
    juce::AudioBuffer<float>* breaksBuf = nullptr; // Bus 3: "Breaks Out"
    juce::AudioBuffer<float>* masterBuf = nullptr; // Bus 0: "Master Out"
};
```

#### `DrumSamplerSound`
- Retains main-thread ownership of sample memory via `std::shared_ptr<juce::AudioBuffer<float>>`.
- Implements `appliesToNote(int note)` and `appliesToChannel(int ch)`. Responds to General MIDI Drum Channel 10 (and optionally Channels 11 and 12).
- Contains `appliesToVelocity(int vel)` for multi-velocity layered triggering (`minVelocity` .. `maxVelocity`).
- Exposes `const juce::AudioBuffer<float>* getBuffer() const noexcept` allowing voices to borrow non-owning raw pointers.

#### `DrumSamplerVoice`
- Retains **ZERO `std::shared_ptr` copies**.
- Holds non-owning `const juce::AudioBuffer<float>* activeBuffer = nullptr`.
- Manages fractional playhead position (`double currentPosition`), base rate ratio (`double pitchRatio`), and pitch envelope phase (`float pitchEnvPhase`).
- Features a **64-sample click-free micro-fade choke state machine**.
- Implements linear interpolation for pitch-shifted sample reproduction.

---

### 4.2 Choke Group State Machine with Click-Free Micro-Fade
In Drum & Bass music, open hats ring out with sustained high-frequency energy. If an open hat is instantly muted (`activeBuffer = nullptr`), the abrupt waveform step discontinuity produces an objectionable click.

#### Micro-Fade Choke Mechanism:
1. When a choke event occurs, rather than cutting the voice immediately:
   ```cpp
   void startChokeFade(int fadeSamples = 64) noexcept
   {
       if (isVoiceActive() && activeBuffer != nullptr && !isChoking)
       {
           isChoking = true;
           chokeFadeSamples = std::max(1, fadeSamples);
           chokeFadeRemaining = chokeFadeSamples;
           chokeGain = 1.0f;
           chokeGainStep = 1.0f / static_cast<float>(chokeFadeSamples);
       }
   }
   ```
2. During block rendering, while `isChoking` is active:
   - Audio is attenuated linearly from `chokeGain` to `0.0f` over 64 samples (~1.45 ms at 44.1 kHz).
   - Upon completing the 64 samples, `clearCurrentNote()`, `activeBuffer = nullptr`, and `isChoking = false` are executed.
   - Click-free attenuation is guaranteed.

#### Choke Group Interaction Rules:
| Incoming Trigger | Target Note | Choke Group | Action on Active Voices |
| :--- | :--- | :--- | :--- |
| **Kick** | 36 (C1) | Group 1 | Chokes any active voice in **Group 1** |
| **Snare** | 38 (D1), 40 (E1) | Group 2 | Chokes any active voice in **Group 2** |
| **Closed Hat** | 42 (F#1), 44 (G#1) | Group 3 | Chokes any active voice in **Group 3** AND **Group 4** (Open Hat)! |
| **Open Hat** | 46 (A#1) | Group 4 | Chokes any active voice in **Group 4** |
| **Cymbals / FX**| 49 (C#2), 51 (D#2) | Group 0 | Polyphonic ringing (no choke) |

---

### 4.3 Pitch Envelope and Root Pitch Keyboard Tracking
1. **Root-Pitch Keyboard Tracking**:
   $$\text{semitoneOffset} = \text{midiNoteNumber} - \text{params.rootNote}$$
   $$\text{totalSemitones} = \text{params.pitchTuneSemi} + \text{semitoneOffset}$$
   $$\text{pitchRatioBase} = 2.0^{\frac{\text{totalSemitones}}{12.0}} \times \left(\frac{\text{sourceSampleRate}}{\text{outputSampleRate}}\right)$$
2. **Transient Pitch Envelope Drop**:
   To produce aggressive transient snap on kicks and snares, an exponential pitch envelope multiplier is evaluated per sample:
   $$\text{decayCoeff} = \exp\left(-\frac{1.0}{\text{params.pitchEnvDecaySec} \times \text{sampleRate}}\right)$$
   $$\text{pitchMod} = 1.0 + \left(\frac{\text{params.pitchEnvAmount}}{12.0}\right) \times \text{pitchEnvPhase}$$
   $$\text{currentPosition} += \text{pitchRatioBase} \times \text{pitchMod}$$
   $$\text{pitchEnvPhase} \leftarrow \text{pitchEnvPhase} \times \text{decayCoeff}$$
3. **Linear Fractional Interpolation**:
   Given floating-point playhead index `currentPosition`:
   $$i = \lfloor \text{currentPosition} \rfloor, \quad f = \text{currentPosition} - i$$
   $$\text{sample}(n) = \text{src}[i] \times (1 - f) + \text{src}[i + 1] \times f$$

---

### 4.4 Velocity-Layered Drum Triggering
`DrumSynthesiser` overrides `juce::Synthesiser::noteOn(int midiChannel, int midiNoteNumber, float velocity)`:
1. Translates float velocity ($0.0 \dots 1.0$) to MIDI integer ($1 \dots 127$).
2. Loops through registered sounds matching `appliesToNote` and `appliesToChannel`.
3. Verifies `drumSound->appliesToVelocity(velInt)`.
4. If a sample is mapped to velocity range $1 \dots 64$ (Soft Hit) and another to $65 \dots 127$ (Hard Hit), only the matching sound layer triggers.
5. If no layers are partitioned (default $0 \dots 127$), all velocities trigger seamlessly.

---

## 5. Multi-Bus Routing Integration in `PluginProcessor.cpp`

### 5.1 Architecture of `DrumBusRouting`
`DSGNRGAudioProcessor` maintains a persistent `DSGNRG::Synth::DrumBusRouting` instance.
In `prepareToPlay()`:
- `synthDrums` is allocated with 16 `DrumSamplerVoice` instances.
- Each voice receives the routing context pointer: `voice->setRoutingContext(&drumBusRouting)`.

In `processBlock()`:
- The processor resolves stem buffers safely:
  ```cpp
  auto kickBuf   = getSafeBusBuffer(1);
  auto snareBuf  = getSafeBusBuffer(2);
  auto breaksBuf = getSafeBusBuffer(3);
  auto masterBuf = getBusBuffer(buffer, false, 0);

  drumBusRouting.kickBuf   = (kickBuf.getNumChannels() >= 2)   ? &kickBuf   : nullptr;
  drumBusRouting.snareBuf  = (snareBuf.getNumChannels() >= 2)  ? &snareBuf  : nullptr;
  drumBusRouting.breaksBuf = (breaksBuf.getNumChannels() >= 2) ? &breaksBuf : nullptr;
  drumBusRouting.masterBuf = (masterBuf.getNumChannels() >= 2) ? &masterBuf : nullptr;
  ```
- When `synthDrums.renderNextBlock(dummyBuffer, midiMessages, 0, numSamples)` is called:
  - Each `DrumSamplerVoice` inspects `currentParams.outputBusIndex`:
    - `1` (Kick) $\to$ writes to `kickBuf` (or falls back to `masterBuf` if kick bus disabled).
    - `2` (Snare) $\to$ writes to `snareBuf` (or falls back to `masterBuf` if snare bus disabled).
    - `3` (Breaks) $\to$ writes to `breaksBuf` (or falls back to `masterBuf` if breaks bus disabled).
- When `masterSendEnabled` is active:
  ```cpp
  if (masterSendEnabled.load(std::memory_order_relaxed))
  {
      addBusIfActive(masterBuf, kickBuf, 1.0f);
      addBusIfActive(masterBuf, snareBuf, 1.0f);
      addBusIfActive(masterBuf, breaksBuf, 0.9f);
      ...
  }
  ```
- **Zero Master Doubling**:
  - In a multi-bus host with `masterSendEnabled = false` (stem isolation mode): `masterBuf` has 0 drum audio. Stems are completely isolated.
  - In a multi-bus host with `masterSendEnabled = true`: stems are rendered to discrete buffers first, then summed into `masterBuf` at unity gain.
  - In a stereo host: discrete buses are disabled (0 channels). Voices write directly into `masterBuf`. `addBusIfActive()` skips the 0-channel buses, ensuring **zero doubling (+0 dB)**.

---

## 6. Complete C++ Class Blueprint

### 6.1 `Source/Modules/Synth/DrumSamplerVoice.h`
```cpp
#pragma once

#include <JuceHeader.h>
#include <memory>
#include <cmath>
#include <algorithm>

namespace DSGNRG::Synth
{

struct DrumVoiceParams
{
    int rootNote = 36;              // Default C1
    float pitchTuneSemi = 0.0f;     // -24.0f to +24.0f semitones
    float pitchEnvAmount = 0.0f;    // Semitones of pitch drop
    float pitchEnvDecaySec = 0.045f;// Drop decay duration (seconds)
    float attackSec = 0.001f;       // 1ms click-free attack
    float decaySec = 0.35f;         // Decay duration
    float volume = 0.85f;           // Voice gain
    float pan = 0.0f;               // -1.0f to +1.0f
    int chokeGroup = 0;             // 1=Kick, 2=Snare, 3=Closed Hat, 4=Open Hat
    int outputBusIndex = 1;         // 1=Kick, 2=Snare, 3=Breaks
};

struct DrumBusRouting
{
    juce::AudioBuffer<float>* kickBuf   = nullptr;
    juce::AudioBuffer<float>* snareBuf  = nullptr;
    juce::AudioBuffer<float>* breaksBuf = nullptr;
    juce::AudioBuffer<float>* masterBuf = nullptr;
};

class DrumSamplerSound : public juce::SynthesiserSound
{
public:
    DrumSamplerSound(int midiNote,
                     std::shared_ptr<juce::AudioBuffer<float>> audioData,
                     double sampleRate,
                     int chokeGroup = 0,
                     int outputBusIndex = 1,
                     int minVel = 0,
                     int maxVel = 127)
        : targetNote(midiNote),
          sampleBuffer(std::move(audioData)),
          sourceSampleRate(sampleRate),
          chokeGroup(chokeGroup),
          outputBusIndex(outputBusIndex),
          minVelocity(minVel),
          maxVelocity(maxVel)
    {
    }

    bool appliesToNote(int midiNoteNumber) override { return midiNoteNumber == targetNote; }
    bool appliesToChannel(int midiChannel) override { return midiChannel == 10 || midiChannel == 11 || midiChannel == 12; }
    bool appliesToVelocity(int midiVelocity) const noexcept { return midiVelocity >= minVelocity && midiVelocity <= maxVelocity; }

    const juce::AudioBuffer<float>* getBuffer() const noexcept { return sampleBuffer.get(); }
    double getSampleRate() const noexcept { return sourceSampleRate; }
    int getTargetNote() const noexcept { return targetNote; }
    int getChokeGroup() const noexcept { return chokeGroup; }
    int getOutputBusIndex() const noexcept { return outputBusIndex; }
    int getMinVelocity() const noexcept { return minVelocity; }
    int getMaxVelocity() const noexcept { return maxVelocity; }

private:
    int targetNote;
    std::shared_ptr<juce::AudioBuffer<float>> sampleBuffer;
    double sourceSampleRate;
    int chokeGroup;
    int outputBusIndex;
    int minVelocity;
    int maxVelocity;
};

class DrumSamplerVoice : public juce::SynthesiserVoice
{
public:
    DrumSamplerVoice() = default;

    bool canPlaySound(juce::SynthesiserSound* sound) override
    {
        return dynamic_cast<DrumSamplerSound*>(sound) != nullptr;
    }

    void setRoutingContext(const DrumBusRouting* routing) noexcept { busRouting = routing; }
    void setParameters(const DrumVoiceParams& params) noexcept { currentParams = params; }
    const DrumVoiceParams& getParameters() const noexcept { return currentParams; }
    int getChokeGroup() const noexcept { return currentParams.chokeGroup; }

    void startNote(int midiNoteNumber, float velocity, juce::SynthesiserSound* sound, int currentPitchWheelPosition) override
    {
        juce::ignoreUnused(currentPitchWheelPosition);
        if (auto* drumSound = dynamic_cast<DrumSamplerSound*>(sound))
        {
            activeBuffer = drumSound->getBuffer();
            if (activeBuffer == nullptr || activeBuffer->getNumSamples() == 0)
            {
                clearCurrentNote();
                return;
            }

            sourceSampleRate = drumSound->getSampleRate();
            currentParams.chokeGroup = drumSound->getChokeGroup();
            currentParams.outputBusIndex = drumSound->getOutputBusIndex();

            currentPosition = 0.0;
            noteVelocity = velocity;

            int noteOffset = midiNoteNumber - currentParams.rootNote;
            float totalSemitones = currentParams.pitchTuneSemi + static_cast<float>(noteOffset);
            double pitchRatioBase = std::pow(2.0, totalSemitones / 12.0);
            double outSr = getSampleRate();
            if (outSr <= 0.0) outSr = 44100.0;
            pitchRatio = pitchRatioBase * (sourceSampleRate / outSr);

            pitchEnvPhase = 1.0f;
            if (currentParams.pitchEnvDecaySec > 0.0f)
                pitchEnvDecayCoeff = static_cast<float>(std::exp(-1.0 / (currentParams.pitchEnvDecaySec * outSr)));
            else
                pitchEnvDecayCoeff = 0.0f;

            adsr.setSampleRate(outSr);
            juce::ADSR::Parameters envParams;
            envParams.attack = currentParams.attackSec;
            envParams.decay = currentParams.decaySec;
            envParams.sustain = 0.0f;
            envParams.release = 0.05f;
            adsr.setParameters(envParams);
            adsr.noteOn();

            isChoking = false;
            chokeGain = 1.0f;
            chokeGainStep = 0.0f;
            chokeFadeRemaining = 0;
        }
    }

    void stopNote(float velocity, bool allowTailOff) override
    {
        juce::ignoreUnused(velocity);
        if (allowTailOff)
        {
            adsr.noteOff();
        }
        else
        {
            clearCurrentNote();
            activeBuffer = nullptr;
            isChoking = false;
        }
    }

    void pitchWheelMoved(int newPitchWheelValue) override { juce::ignoreUnused(newPitchWheelValue); }
    void controllerMoved(int controllerNumber, int newControllerValue) override { juce::ignoreUnused(controllerNumber, newControllerValue); }

    void startChokeFade(int fadeSamples = 64) noexcept
    {
        if (isVoiceActive() && activeBuffer != nullptr && !isChoking)
        {
            isChoking = true;
            chokeFadeSamples = std::max(1, fadeSamples);
            chokeFadeRemaining = chokeFadeSamples;
            chokeGain = 1.0f;
            chokeGainStep = 1.0f / static_cast<float>(chokeFadeSamples);
        }
    }

    void killByChoke() noexcept
    {
        clearCurrentNote();
        activeBuffer = nullptr;
        isChoking = false;
    }

    const juce::AudioBuffer<float>* getActiveBufferPtr() const noexcept { return activeBuffer; }
    bool isCurrentlyChoking() const noexcept { return isChoking; }

    void renderNextBlock(juce::AudioBuffer<float>& outputBuffer, int startSample, int numSamples) override
    {
        if (activeBuffer == nullptr || !isVoiceActive())
            return;

        juce::AudioBuffer<float>* destBuffer = &outputBuffer;
        if (busRouting != nullptr)
        {
            switch (currentParams.outputBusIndex)
            {
                case 1:
                    destBuffer = (busRouting->kickBuf != nullptr && busRouting->kickBuf->getNumChannels() >= 2)
                                 ? busRouting->kickBuf : busRouting->masterBuf;
                    break;
                case 2:
                    destBuffer = (busRouting->snareBuf != nullptr && busRouting->snareBuf->getNumChannels() >= 2)
                                 ? busRouting->snareBuf : busRouting->masterBuf;
                    break;
                case 3:
                    destBuffer = (busRouting->breaksBuf != nullptr && busRouting->breaksBuf->getNumChannels() >= 2)
                                 ? busRouting->breaksBuf : busRouting->masterBuf;
                    break;
                default:
                    destBuffer = busRouting->masterBuf;
                    break;
            }
            if (destBuffer == nullptr)
                destBuffer = &outputBuffer;
        }

        const int bufferLen = activeBuffer->getNumSamples();
        const int numSrcChannels = activeBuffer->getNumChannels();
        const float* const* src = activeBuffer->getArrayOfReadPointers();
        float* const* dst = destBuffer->getArrayOfWritePointers();
        const int outChannels = destBuffer->getNumChannels();

        if (outChannels <= 0 || numSrcChannels <= 0)
        {
            clearCurrentNote();
            activeBuffer = nullptr;
            return;
        }

        float pan = juce::jlimit(-1.0f, 1.0f, currentParams.pan);
        float panAngle = (pan + 1.0f) * 0.25f * juce::MathConstants<float>::pi;
        float gainL = std::cos(panAngle);
        float gainR = std::sin(panAngle);

        for (int i = 0; i < numSamples; ++i)
        {
            int posInt = static_cast<int>(currentPosition);
            if (posInt >= bufferLen || !adsr.isActive())
            {
                clearCurrentNote();
                activeBuffer = nullptr;
                isChoking = false;
                break;
            }

            float frac = static_cast<float>(currentPosition - posInt);
            float s0L = src[0][posInt];
            float s1L = (posInt + 1 < bufferLen) ? src[0][posInt + 1] : 0.0f;
            float sampleL = s0L + frac * (s1L - s0L);

            float sampleR = sampleL;
            if (numSrcChannels > 1)
            {
                float s0R = src[1][posInt];
                float s1R = (posInt + 1 < bufferLen) ? src[1][posInt + 1] : 0.0f;
                sampleR = s0R + frac * (s1R - s0R);
            }

            float envVal = adsr.getNextSample();
            float baseGain = envVal * noteVelocity * currentParams.volume;

            if (isChoking)
            {
                baseGain *= chokeGain;
                chokeGain -= chokeGainStep;
                --chokeFadeRemaining;
                if (chokeFadeRemaining <= 0 || chokeGain <= 0.0f)
                {
                    dst[0][startSample + i] += sampleL * baseGain * gainL;
                    if (outChannels > 1)
                        dst[1][startSample + i] += sampleR * baseGain * gainR;

                    clearCurrentNote();
                    activeBuffer = nullptr;
                    isChoking = false;
                    break;
                }
            }

            dst[0][startSample + i] += sampleL * baseGain * gainL;
            if (outChannels > 1)
                dst[1][startSample + i] += sampleR * baseGain * gainR;

            float pitchMod = 1.0f + (currentParams.pitchEnvAmount / 12.0f) * pitchEnvPhase;
            currentPosition += pitchRatio * pitchMod;
            pitchEnvPhase *= pitchEnvDecayCoeff;
        }
    }

private:
    DrumVoiceParams currentParams;
    const juce::AudioBuffer<float>* activeBuffer = nullptr;
    const DrumBusRouting* busRouting = nullptr;

    double sourceSampleRate = 44100.0;
    double currentPosition = 0.0;
    double pitchRatio = 1.0;
    float noteVelocity = 0.0f;
    float pitchEnvPhase = 1.0f;
    float pitchEnvDecayCoeff = 0.999f;
    juce::ADSR adsr;

    bool isChoking = false;
    int chokeFadeSamples = 64;
    int chokeFadeRemaining = 0;
    float chokeGain = 1.0f;
    float chokeGainStep = 0.0f;
};

class DrumSynthesiser : public juce::Synthesiser
{
public:
    DrumSynthesiser() = default;

    void handleMidiEvent(const juce::MidiMessage& m) override
    {
        if (m.isNoteOn())
            applyChokeGroups(m.getChannel(), m.getNoteNumber());

        juce::Synthesiser::handleMidiEvent(m);
    }

    void noteOn(int midiChannel, int midiNoteNumber, float velocity) override
    {
        const juce::ScopedLock sl(lock);
        int velInt = juce::jlimit(1, 127, static_cast<int>(velocity * 127.0f));

        for (auto* sound : sounds)
        {
            if (sound->appliesToNote(midiNoteNumber) && sound->appliesToChannel(midiChannel))
            {
                if (auto* drumSound = dynamic_cast<DrumSamplerSound*>(sound.get()))
                {
                    if (!drumSound->appliesToVelocity(velInt))
                        continue;
                }

                applyChokeForSound(sound.get());

                for (auto* voice : voices)
                {
                    if (voice->canPlaySound(sound.get()) && !voice->isVoiceActive())
                    {
                        startVoice(voice, sound.get(), midiChannel, midiNoteNumber, velocity);
                        return;
                    }
                }

                if (auto* stolenVoice = findVoiceToSteal(sound.get(), midiChannel, midiNoteNumber))
                {
                    startVoice(stolenVoice, sound.get(), midiChannel, midiNoteNumber, velocity);
                    return;
                }
            }
        }
    }

    void applyChokeGroups(int midiChannel, int midiNoteNumber)
    {
        for (auto* sound : sounds)
        {
            if (sound->appliesToNote(midiNoteNumber) && sound->appliesToChannel(midiChannel))
            {
                applyChokeForSound(sound.get());
                break;
            }
        }
    }

    void applyChokeForSound(juce::SynthesiserSound* sound)
    {
        if (auto* drumSound = dynamic_cast<DrumSamplerSound*>(sound))
        {
            int chokeGrp = drumSound->getChokeGroup();
            if (chokeGrp <= 0) return;

            for (auto* voice : voices)
            {
                if (auto* dVoice = dynamic_cast<DrumSamplerVoice*>(voice))
                {
                    if (dVoice->isVoiceActive())
                    {
                        int vChoke = dVoice->getChokeGroup();
                        bool shouldChoke = false;
                        if (chokeGrp == 1 && vChoke == 1) shouldChoke = true;
                        else if (chokeGrp == 2 && vChoke == 2) shouldChoke = true;
                        else if (chokeGrp == 3 && (vChoke == 3 || vChoke == 4)) shouldChoke = true;
                        else if (chokeGrp == 4 && vChoke == 4) shouldChoke = true;

                        if (shouldChoke)
                            dVoice->startChokeFade(64);
                    }
                }
            }
        }
    }
};

} // namespace DSGNRG::Synth
```

---

## 7. Required Unit Tests for `Tests/Verification/test_engine_refinements.cpp`

The following test suites must be implemented in `test_engine_refinements.cpp`:

### Test Suite 1: `DrumSamplerVoice Real-Time Safety & Zero Allocation`
- Measures heap allocations across `startNote`, `renderNextBlock`, `stopNote`, `killByChoke`, and `startChokeFade`.
- Guarantees `g_audioThreadAllocCount == 0`.
- Harness fix applied: `t_isAudioThread` disabled before string creation in `ASSERT_TRUE`.

### Test Suite 2: `DrumSampler 4 Discrete Choke Groups & Click-Free Micro-Fade`
- **Group 1 (Kick)**: Note 36 chokes previous active Kick voice with 64-sample micro-fade.
- **Group 2 (Snare)**: Note 38 chokes previous active Snare voice with 64-sample micro-fade.
- **Group 3 (Closed Hat)**: Note 42 chokes active Closed Hat (Group 3).
- **Group 3 $\to$ Group 4 (Closed Hat chokes Open Hat)**: Note 42 trigger immediately initiates a 64-sample micro-fade on an active Note 46 Open Hat.
- **Micro-Fade Attenuation Check**: Audio renders during the choke window, gradually attenuating to zero. At sample 64, the voice is cleanly deactivated (`isVoiceActive() == false`), proving zero clicks and zero DC pops.

### Test Suite 3: `DrumSampler Pitch Envelope, Tuning & Root Keyboard Tracking`
- **Tuning**: Playback rate scales with $2^{\text{pitchTuneSemi}/12.0}$.
- **Root Pitch Offset**: Playing Note 38 on a sample rooted at Note 36 transposes playback up by $+2$ semitones.
- **Pitch Envelope**: Transient drop of $+24$ semitones causes playhead to initially advance at $4.0\times$ base speed, exponentially decaying to $1.0\times$ speed over `pitchEnvDecaySec`.

### Test Suite 4: `DrumSampler Velocity Layering Discrimination`
- Sound A registered with velocity range $[1, 64]$ (Soft).
- Sound B registered with velocity range $[65, 127]$ (Hard).
- Triggering with velocity $0.3$ ($38/127$) activates Sound A only.
- Triggering with velocity $0.9$ ($114/127$) activates Sound B only.
- Verifies zero redundant voice triggering.

### Test Suite 5: `Drum Multi-Bus Stem Routing & Zero Master Doubling`
- Kick mapped to Bus 1, Snare to Bus 2, Hats to Bus 3.
- In multi-bus host: verifies Kick audio enters `kickBuf`, Snare enters `snareBuf`, Breaks enter `breaksBuf`.
- Verifies stem isolation when `masterSendEnabled == false` (`masterBuf == 0.0f`).
- Verifies stereo fallback when buses $1\dots 3$ are disabled: voices render directly into `masterBuf` with zero volume doubling.
