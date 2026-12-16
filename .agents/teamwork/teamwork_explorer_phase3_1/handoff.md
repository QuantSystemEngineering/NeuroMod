# Phase 3 Exploration Report: 64-Slot Dynamic Modulation Matrix & Voice Hooks Architecture

**Explorer**: `teamwork_explorer_phase3_1` (Explorer 1)  
**Parent Agent**: `4fa33f71-ab21-40a0-b191-669c12680c97` (Orchestrator Phase 3)  
**Date**: 2026-11-07  
**Artifact Path**: `G:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_phase3_1\handoff.md`

---

## 1. Observation

### 1.1 Existing Synth Voice Implementations & Parameter Targets
Direct inspection of the synthesis voice implementations in `Source/Modules/Synth/` revealed the following concrete structures, active parameters, and current disconnection from dynamic modulation:

1. **`Source/Modules/Synth/NeuroReeseVoice.h`**:
   - Lines 11–21: Defines `NeuroReeseParams`:
     ```cpp
     struct NeuroReeseParams {
         float detuneCents = 18.0f;       // Spread between saw oscillators (cents)
         float cutoffHz = 850.0f;         // Formant filter cutoff
         float resonance = 3.5f;          // Filter resonance / Q
         float drive = 2.4f;              // WaveShaper saturation amount (1.0 = clean, >2.0 = dirty)
         float subMix = 0.5f;             // Clean sub-oscillator mix (0.0 to 1.0)
         float lfoRateHz = 2.5f;          // Filter LFO modulation speed
         float lfoDepth = 400.0f;         // LFO modulation depth (Hz)
         char vowelFormant = 'O';         // 'A', 'E', 'O', 'U'
     };
     ```
   - Line 48: Oscillator detune ratios are calculated exclusively once per note inside `startNote()`:
     ```cpp
     const auto detuneRatio = std::pow(2.0f, (currentParams.detuneCents / 100.0f) / 12.0f);
     oscCenter.setFrequency(baseFreq);
     oscDetuneLeft.setFrequency(baseFreq / detuneRatio);
     oscDetuneRight.setFrequency(baseFreq * detuneRatio);
     ```
     Oscillators are not updated during block rendering if detune or pitch changes.
   - Lines 101–106: Volume ADSR envelope parameters are hardcoded inside `prepare()`:
     ```cpp
     envParams.attack = 0.008f;   // 8ms punch attack
     envParams.decay = 0.45f;
     envParams.sustain = 0.85f;
     envParams.release = 0.12f;
     adsr.setParameters(envParams);
     ```
   - Lines 109–112: `setParameters(const NeuroReeseParams& params)` is defined on the class but is **never invoked** from `DSGNRGAudioProcessor` or any module.
   - Lines 143–147: SVF formant filter cutoff is modulated solely by an internal un-syncable sine LFO:
     ```cpp
     const auto lfoMod = std::sin(lfoPhase) * currentParams.lfoDepth;
     const auto modCutoff = juce::jlimit(40.0f, 16000.0f, currentParams.cutoffHz + lfoMod);
     filterFormant1.setCutoffFrequency(modCutoff);
     filterFormant1.setResonance(currentParams.resonance);
     ```
   - Lines 157–158: **Critical Gap**: Waveshaper saturation ignores `currentParams.drive`:
     ```cpp
     sampleL = waveShaper.processSample(sampleL);
     sampleR = waveShaper.processSample(sampleR);
     ```
     `currentParams.drive` (default 2.4f) is dead code; the signal enters `std::tanh` at unity gain.

2. **`Source/Modules/Synth/SubLock808Voice.h`**:
   - Lines 11–19: Defines `SubLock808Params`:
     ```cpp
     struct SubLock808Params {
         float pitchDropCents = 24.0f;     // Initial transient drop (0 - 48 semitones / cents)
         float pitchDecaySec = 0.045f;     // Pitch drop duration (seconds)
         float harmonicDrive = 0.25f;      // 2nd/3rd harmonic saturation
         float duckDepth = 0.85f;          // Sidechain ducking depth
         float duckReleaseSec = 0.08f;     // Sidechain recovery time
         bool sidechainEnabled = true;     // Auto-duck on Channel 10
     };
     ```
   - Lines 80–85: Volume ADSR parameters are hardcoded inside `prepare()` (`attack = 0.003f`, `decay = 0.85f`, `sustain = 0.75f`, `release = 0.15f`).
   - Line 90: `setParameters(const SubLock808Params& params)` is defined but **never called**.
   - Lines 111–129: Transient pitch envelope runs on `pitchDecaySec`:
     ```cpp
     const auto pitchDecayRate = 1.0f / (currentParams.pitchDecaySec * sampleRate);
     ...
     const auto currentMultiplier = 1.0f + (pitchDropMultiplier - 1.0f) * pitchEnvPhase;
     oscSub.setFrequency(targetFreq * currentMultiplier);
     ```
     Sub bass base frequency is not modulatable mid-note (no glide/portamento or vibrato).
   - Lines 136–139: Second-order harmonic saturation uses `currentParams.harmonicDrive`.

3. **`Source/Modules/Synth/LiquidVerveVoice.h`**:
   - Lines 11–21: Defines `LiquidVerveParams`:
     ```cpp
     struct LiquidVerveParams {
         float cutoffHz = 2200.0f;       // Ladder filter cutoff (Hz)
         float resonance = 2.0f;         // Moog 24dB ladder resonance (0.0 to 4.0)
         float drive = 1.2f;             // Ladder filter saturation drive
         float subMix = 0.35f;           // Sub-oscillator level
         float chorusRateHz = 0.8f;      // Stereo Chorus rate
         float chorusDepth = 0.45f;      // Stereo Chorus depth
         float delayFeedback = 0.35f;    // Delay feedback
         float delayTimeSec = 0.3448f;   // 174 BPM 1/8 note delay
     };
     ```
   - Lines 81–97: Amp and filter ADSR parameters are hardcoded in `prepare()`.
   - Line 100: `setParameters(const LiquidVerveParams& params)` is defined but **never called**.
   - Lines 122–126: Dual oscillators (`osc1` saw and `osc2` sine) have a fixed 50/50 mix:
     ```cpp
     auto monoSignal = (s1 * 0.5f + s2 * 0.5f + sub);
     ```
     No wavetable position, phase warp, or waveform morphing exists in the voice.
   - Lines 129–132: Moog ladder filter cutoff is modulated solely by internal filter ADSR:
     ```cpp
     const auto dynCutoff = juce::jlimit(20.0f, 18000.0f, currentParams.cutoffHz + filterEnv * 3000.0f);
     ladderFilter.setCutoffFrequencyHz(dynCutoff);
     ```

4. **`Source/Modules/Synth/DrumSamplerVoice.h`**:
   - Lines 17–28: Defines `DrumVoiceParams`:
     ```cpp
     struct DrumVoiceParams {
         int rootNote = 36;
         float pitchTuneSemi = 0.0f;     // Semitone tuning (-24.0f to +24.0f)
         float pitchEnvAmount = 0.0f;    // Semitones of transient drop
         float pitchEnvDecaySec = 0.045f;
         float attackSec = 0.001f;
         float decaySec = 0.35f;
         float volume = 0.85f;
         float pan = 0.0f;
         int chokeGroup = 0;
         int outputBusIndex = 1;
     };
     ```
   - Lines 128–133: `pitchRatio` is computed once on `startNote()` from `pitchTuneSemi` and root note.
   - Lines 304–306: In `renderNextBlock()`, playback position increments by `pitchRatio * pitchMod`:
     ```cpp
     const float pitchMod = 1.0f + (currentParams.pitchEnvAmount / 12.0f) * pitchEnvPhase;
     currentPosition += pitchRatio * pitchMod;
     ```
     No external modulation input is currently hooked up to modulate drum playback rate / pitch dynamically.

5. **`Source/PluginProcessor.cpp`**:
   - Lines 10–37: `createParameterLayout()` exposes only 6 legacy parameters (`tempo`, `complexity`, `genre`, `rootKey`, `swing`, `syncReaper`). None of the synth voices have automatable APVTS parameters exposed.
   - Lines 443–453: In `processBlock()`, voices are rendered with:
     ```cpp
     renderToBusOrMaster(synthSub, subBuf);     // Channel 1 -> Sub Bass Out
     renderToBusOrMaster(synthReese, reeseBuf); // Channel 2 -> Reese Out
     renderToBusOrMaster(synthPad, padsBuf);    // Channel 3/4 -> Pads Out
     ```
     Zero parameter updates and zero modulation values are passed to any voice prior to or during rendering.

---

## 2. Logic Chain

### 2.1 Necessity of the Modulation Matrix & Voice Hook Refinement
1. *Observation 1.1 (all voices)* shows that synth parameters are currently static and disconnected from the audio processor block loop. Even though struct definitions exist, values are never modified by automation or modulation.
2. *Observation 1.5 (PluginProcessor.cpp:443)* shows audio blocks are rendered in chunks of `numSamples` (typically 128, 256, or 512 samples) without sub-block parameter updates.
3. Therefore, to achieve high-energy Neurofunk reese bass movement, dynamic 808 pitch drops, morphing wavetables, and drum pitch effects without audible stepping artifacts (zipper noise), a dedicated sub-block modulation matrix (`Source/DSP/ModulationMatrix.h`) is required.
4. Evaluating modulation at a sub-block granularity of $K = 32$ samples (at $44.1\text{ kHz}$, $32 / 44100 \approx 0.725\text{ ms} = 1378\text{ Hz}$) brings parameter update frequency well above psychoacoustic step perception, eliminating zipper noise while requiring orders of magnitude less CPU than per-sample matrix recalculation ($64\text{ slots} \times 1378\text{ Hz} \approx 88,200\text{ slot evaluations/sec}$ vs. $2.82\text{ million/sec}$).

### 2.2 Memory Safety and Audio Thread Invariants
1. Audio processor rules prohibit any dynamic heap allocations (`new`, `malloc`, `std::vector::resize`, `std::string`) or blocking primitives (`std::mutex`, `std::condition_variable`) on the audio thread.
2. The Modulation Matrix must store all 64 slots in contiguous, fixed-capacity memory (`std::array<ModSlot, 64>`).
3. For cross-thread slot updates from the GUI (React frontend via `WebPluginEditor`) or APVTS automation, atomic slot storage or double-buffering is required:
   - Since `ModSlot` can be packed into an 8-byte layout (1 byte `ModSource`, 1 byte `ModDestination`, 1 byte `flags/enabled`, 1 byte `padding`, 4 bytes `float amount`), `std::atomic<ModSlot>` is natively lock-free on x86-64 (`std::atomic<ModSlot>::is_always_lock_free == true`).
   - Alternatively, a double-buffered slot array with an atomic active index (`std::atomic<int> activeIndex`) guarantees atomic snapshot consistency when loading full presets or batch-updating multiple slots simultaneously without torn states.

### 2.3 Sub-Block Interpolation Algorithm Formulation
For each active slot $i \in [0, 63]$:
$$\text{If } \text{slot}[i].\text{enabled} \land \text{slot}[i].\text{dest} = D: \quad M_{\text{raw}}[D] += \text{slot}[i].\text{amount} \times S[\text{slot}[i].\text{source}]$$

Where $S[\text{source}] \in [-1.0, +1.0]$ represents the source value (LFO, MSEG, EnvFollower, Macro).

To guarantee $C^0$ and $C^1$ smoothness across sub-block boundaries:
1. At the beginning of each sub-block $k$:
   - Previous smoothed value is $M_{\text{prev}}[D]$.
   - Target modulation is $M_{\text{raw}}[D]$.
   - Linear slope per sample: $\Delta M[D] = \frac{M_{\text{raw}}[D] - M_{\text{prev}}[D]}{N_{\text{sub}}}$ where $N_{\text{sub}} \le 32$.
2. For voices operating on sub-blocks:
   - Voice parameter base value $P_{\text{base}}$ is modulated by $M_{\text{sub}}[D] = M_{\text{prev}}[D] + \frac{1}{2}(M_{\text{raw}}[D] - M_{\text{prev}}[D])$.
3. For voices or filters requiring per-sample resolution:
   - $M[D](n) = M_{\text{prev}}[D] + n \cdot \Delta M[D]$.
4. At sub-block completion: $M_{\text{prev}}[D] \leftarrow M_{\text{raw}}[D]$.
This ensures continuous linear interpolation across the entire audio buffer with zero discontinuities.

---

## 3. Concrete Design Specifications

### 3.1 `Source/DSP/ModulationMatrix.h` Specification
Below is the complete, lock-free, zero-allocation design ready for implementation:

```cpp
#pragma once

#include <cstdint>
#include <cstddef>
#include <array>
#include <atomic>
#include <cmath>
#include <algorithm>

namespace DSGNRG::DSP
{

/**
 * Modulation sources available in DSGNRG DNB Engine.
 */
enum class ModSource : uint8_t
{
    None = 0,
    LFO1, LFO2, LFO3, LFO4,           // LFO Oscillators (1..4)
    MSEG1, MSEG2,                     // Multi-Segment Envelope Generators (1..2)
    EnvFollower1, EnvFollower2,       // Audio / Stem Envelope Followers (1..2)
    Macro1, Macro2, Macro3, Macro4,   // DAW Automatable Macros (1..8)
    Macro5, Macro6, Macro7, Macro8,
    Count
};

/**
 * Modulation destinations across synth voices, filters, and global master bus.
 */
enum class ModDestination : uint8_t
{
    None = 0,
    // NeuroReese Targets
    ReeseCutoff,
    ReeseResonance,
    ReeseDetune,
    ReeseDrive,
    ReeseSubLevel,
    // SubLock808 Targets
    Sub808PitchDecay,
    Sub808Drive,
    Sub808Glide,
    // LiquidVerve Targets
    VerveWavetablePos,
    VerveFilterCutoff,
    // Drum Sampler Targets
    DrumPitch,
    // Global / Master Targets
    MasterFilterCutoff,
    MasterDistortion,
    Count
};

/**
 * 8-byte packed modulation slot structure.
 * Trivially copyable and lock-free atomic transport capable.
 */
#pragma pack(push, 1)
struct ModSlot
{
    ModSource source = ModSource::None;
    ModDestination destination = ModDestination::None;
    uint8_t enabled = 1;
    uint8_t reserved = 0;
    float amount = 0.0f; // Bipolar depth: -1.0f to +1.0f
};
#pragma pack(pop)

static_assert(sizeof(ModSlot) == 8, "ModSlot must be exactly 8 bytes for atomic alignment");

/**
 * Real-time safe 64-slot dynamic modulation matrix with sub-block interpolation.
 * Guarantees zero heap allocation, zero blocking locks, and anti-zipper smoothing.
 */
class ModulationMatrix
{
public:
    static constexpr size_t kMaxSlots = 64;
    static constexpr size_t kSubBlockSize = 32;
    static constexpr size_t kNumSources = static_cast<size_t>(ModSource::Count);
    static constexpr size_t kNumDestinations = static_cast<size_t>(ModDestination::Count);

    ModulationMatrix() noexcept
    {
        reset();
    }

    void prepare(double sampleRate, int maxBlockSize) noexcept
    {
        currentSampleRate = sampleRate > 0.0 ? sampleRate : 44100.0;
        maximumBlockSize = maxBlockSize > 0 ? maxBlockSize : 512;
        reset();
    }

    void reset() noexcept
    {
        for (auto& slot : slots)
            slot.store(ModSlot{}, std::memory_order_relaxed);

        for (auto& s : sourceValues)
            s.store(0.0f, std::memory_order_relaxed);

        currentModulation.fill(0.0f);
        targetModulation.fill(0.0f);
        previousModulation.fill(0.0f);
        modulationSlope.fill(0.0f);
    }

    /**
     * Lock-free slot assignment from UI or automation thread.
     */
    void setSlot(size_t index, const ModSlot& slot) noexcept
    {
        if (index < kMaxSlots)
        {
            slots[index].store(slot, std::memory_order_release);
        }
    }

    void setSlot(size_t index, ModSource src, ModDestination dest, float amount, bool enabled = true) noexcept
    {
        if (index < kMaxSlots)
        {
            ModSlot s;
            s.source = src;
            s.destination = dest;
            s.amount = std::max(-1.0f, std::min(1.0f, amount));
            s.enabled = enabled ? 1 : 0;
            s.reserved = 0;
            slots[index].store(s, std::memory_order_release);
        }
    }

    ModSlot getSlot(size_t index) const noexcept
    {
        if (index < kMaxSlots)
            return slots[index].load(std::memory_order_acquire);
        return ModSlot{};
    }

    /**
     * Sets instantaneous modulation source value (called from LFOs, MSEGs, Macros).
     */
    void setSourceValue(ModSource src, float value) noexcept
    {
        const auto idx = static_cast<size_t>(src);
        if (idx > 0 && idx < kNumSources)
        {
            sourceValues[idx].store(value, std::memory_order_relaxed);
        }
    }

    float getSourceValue(ModSource src) const noexcept
    {
        const auto idx = static_cast<size_t>(src);
        if (idx > 0 && idx < kNumSources)
            return sourceValues[idx].load(std::memory_order_relaxed);
        return 0.0f;
    }

    /**
     * Executes sub-block accumulation and computes sub-block linear interpolation slopes.
     * Guaranteed real-time safe: zero allocations, zero mutexes, fixed O(N) complexity.
     */
    void processSubBlock(int numSamples) noexcept
    {
        const int subSamples = std::max(1, numSamples);

        // 1. Snapshot previous outputs as the starting point for this sub-block
        previousModulation = targetModulation;

        // 2. Clear target accumulator
        std::array<float, kNumDestinations> rawAccumulator{};

        // Cache source values locally to avoid repeated atomic loads
        std::array<float, kNumSources> cachedSources{};
        for (size_t i = 1; i < kNumSources; ++i)
            cachedSources[i] = sourceValues[i].load(std::memory_order_relaxed);

        // 3. Accumulate active slot contributions
        for (size_t i = 0; i < kMaxSlots; ++i)
        {
            const auto slot = slots[i].load(std::memory_order_relaxed);
            if (slot.enabled != 0 && slot.source != ModSource::None && slot.destination != ModDestination::None)
            {
                const auto srcIdx = static_cast<size_t>(slot.source);
                const auto dstIdx = static_cast<size_t>(slot.destination);

                if (srcIdx < kNumSources && dstIdx < kNumDestinations)
                {
                    rawAccumulator[dstIdx] += slot.amount * cachedSources[srcIdx];
                }
            }
        }

        // 4. Update targets and compute linear step slopes per sample
        const float invSamples = 1.0f / static_cast<float>(subSamples);
        for (size_t d = 1; d < kNumDestinations; ++d)
        {
            targetModulation[d] = rawAccumulator[d];
            modulationSlope[d] = (targetModulation[d] - previousModulation[d]) * invSamples;
            // Mean value across the sub-block for block-level voice modulation
            currentModulation[d] = 0.5f * (previousModulation[d] + targetModulation[d]);
        }
    }

    /**
     * Returns mean interpolated modulation value for destination across current sub-block.
     */
    float getModulation(ModDestination dest) const noexcept
    {
        const auto idx = static_cast<size_t>(dest);
        if (idx > 0 && idx < kNumDestinations)
            return currentModulation[idx];
        return 0.0f;
    }

    /**
     * Returns sample-accurate linearly interpolated modulation value at sampleIndex within sub-block.
     */
    float getModulationSample(ModDestination dest, int sampleIndex) const noexcept
    {
        const auto idx = static_cast<size_t>(dest);
        if (idx > 0 && idx < kNumDestinations)
            return previousModulation[idx] + modulationSlope[idx] * static_cast<float>(sampleIndex);
        return 0.0f;
    }

    /**
     * Returns raw unsmoothed destination sum.
     */
    float getRawModulation(ModDestination dest) const noexcept
    {
        const auto idx = static_cast<size_t>(dest);
        if (idx > 0 && idx < kNumDestinations)
            return targetModulation[idx];
        return 0.0f;
    }

private:
    double currentSampleRate = 44100.0;
    int maximumBlockSize = 512;

    std::array<std::atomic<ModSlot>, kMaxSlots> slots;
    std::array<std::atomic<float>, kNumSources> sourceValues;

    std::array<float, kNumDestinations> previousModulation{};
    std::array<float, kNumDestinations> targetModulation{};
    std::array<float, kNumDestinations> currentModulation{};
    std::array<float, kNumDestinations> modulationSlope{};
};

} // namespace DSGNRG::DSP
```

---

### 3.2 Voice Hook Enhancements & Modulation Integration
To hook up `ModulationMatrix` to each voice cleanly, the following modifications are proposed:

#### 1. `NeuroReeseVoice.h` Hooks
- **Drive Saturation Gap Fix**: Change line 157 to apply drive:
  ```cpp
  // Before:
  sampleL = waveShaper.processSample(sampleL);
  sampleR = waveShaper.processSample(sampleR);

  // After:
  const float effDrive = std::max(0.1f, currentParams.drive + modDrive * 2.0f);
  sampleL = waveShaper.processSample(sampleL * effDrive);
  sampleR = waveShaper.processSample(sampleR * effDrive);
  ```
- **Formant Cutoff Modulation**:
  ```cpp
  // Exponential octave pitch/cutoff modulation
  const float octMod = modCutoff * 3.5f; // +/- 3.5 octaves range
  const float modulatedCutoff = juce::jlimit(40.0f, 16000.0f, currentParams.cutoffHz * std::pow(2.0f, octMod) + lfoMod);
  filterFormant1.setCutoffFrequency(modulatedCutoff);
  filterFormant2.setCutoffFrequency(juce::jlimit(40.0f, 18000.0f, modulatedCutoff * 1.8f));
  ```
- **Dynamic Detune Modulation**:
  Store `baseFreq` as member variable; in sub-block update:
  ```cpp
  const float effDetune = juce::jlimit(0.0f, 50.0f, currentParams.detuneCents + modDetune * 25.0f);
  const auto detuneRatio = std::pow(2.0f, (effDetune / 100.0f) / 12.0f);
  oscDetuneLeft.setFrequency(baseFreq / detuneRatio);
  oscDetuneRight.setFrequency(baseFreq * detuneRatio);
  ```
- **Dynamic Sub-Mix Modulation**:
  ```cpp
  const float effSubMix = juce::jlimit(0.0f, 1.0f, currentParams.subMix + modSubLevel);
  const auto sSub = oscSub.processSample(0.0f) * effSubMix;
  ```

#### 2. `SubLock808Voice.h` Hooks
- **Pitch Decay Duration Modulation**:
  ```cpp
  const float effPitchDecay = juce::jlimit(0.005f, 0.35f, currentParams.pitchDecaySec * std::pow(2.0f, modPitchDecay * 2.0f));
  const auto pitchDecayRate = 1.0f / (effPitchDecay * sampleRate);
  ```
- **Harmonic Saturation Modulation**:
  ```cpp
  const float effDrive = juce::jlimit(0.0f, 1.0f, currentParams.harmonicDrive + modDrive * 0.5f);
  if (effDrive > 0.01f)
      rawSample = rawSample + effDrive * (rawSample * rawSample * 0.4f);
  ```
- **Pitch Glide Modulation**:
  ```cpp
  const float pitchModMultiplier = std::pow(2.0f, (modGlide * 12.0f) / 12.0f);
  oscSub.setFrequency(targetFreq * currentMultiplier * pitchModMultiplier);
  ```

#### 3. `LiquidVerveVoice.h` Hooks
- **Wavetable / Waveform Morphing**:
  ```cpp
  // Dynamic wavetable morph between saw (osc1) and sine/pulse (osc2)
  const float wtPos = juce::jlimit(0.0f, 1.0f, currentParams.wtPos + modWtPos);
  auto monoSignal = ((1.0f - wtPos) * s1 + wtPos * s2) + sub;
  ```
- **Ladder Filter Cutoff Modulation**:
  ```cpp
  const float effCutoff = juce::jlimit(20.0f, 18000.0f, currentParams.cutoffHz * std::pow(2.0f, modCutoff * 4.0f) + filterEnv * 3000.0f);
  ladderFilter.setCutoffFrequencyHz(effCutoff);
  ```

#### 4. `DrumSamplerVoice.h` Hooks
- **Dynamic Drum Pitch Modulation**:
  ```cpp
  const float matrixPitchScale = std::pow(2.0f, (modDrumPitch * 24.0f) / 12.0f); // +/- 24 semitones
  currentPosition += pitchRatio * pitchMod * matrixPitchScale;
  ```

---

### 3.3 32-Parameter APVTS Layout & XML State Persistence

The 32 APVTS parameters are mapped into `DSGNRGAudioProcessor::createParameterLayout()` as follows:

| Group | Parameter ID | Name | Range | Default | Unit |
|---|---|---|---|---|---|
| **Reese** (12) | `reese_cutoff` | Reese Cutoff | 40.0 .. 16000.0 (skew 0.3) | 850.0 | Hz |
| | `reese_res` | Reese Resonance | 0.1 .. 10.0 | 3.5 | Q |
| | `reese_detune` | Reese Detune | 0.0 .. 50.0 | 18.0 | cents |
| | `reese_spread` | Reese Stereo Spread | 0.0 .. 1.0 | 0.6 | % |
| | `reese_sub_level` | Reese Sub Level | 0.0 .. 1.0 | 0.5 | % |
| | `reese_drive` | Reese Saturation Drive | 1.0 .. 10.0 | 2.4 | x |
| | `reese_morph` | Reese Formant Morph | 0.0 .. 1.0 | 0.0 | % |
| | `reese_octave` | Reese Octave | -2 .. +2 | 0 | oct |
| | `reese_attack` | Reese Attack | 0.001 .. 0.5 | 0.008 | s |
| | `reese_decay` | Reese Decay | 0.01 .. 2.0 | 0.45 | s |
| | `reese_sustain` | Reese Sustain | 0.0 .. 1.0 | 0.85 | % |
| | `reese_release` | Reese Release | 0.01 .. 1.5 | 0.12 | s |
| **808 Sub** (8) | `sub808_decay` | 808 Amp Decay | 0.05 .. 3.0 | 0.85 | s |
| | `sub808_pitch_decay`| 808 Pitch Drop Decay | 0.005 .. 0.2 | 0.045 | s |
| | `sub808_drive` | 808 Harmonic Drive | 0.0 .. 1.0 | 0.25 | % |
| | `sub808_glide` | 808 Portamento Glide | 0.0 .. 0.5 | 0.0 | s |
| | `sub808_snap` | 808 Transient Drop | 0.0 .. 48.0 | 24.0 | semi |
| | `sub808_punch` | 808 Transient Punch | 0.0 .. 1.0 | 0.5 | % |
| | `sub808_sub_level` | 808 Level | 0.0 .. 1.0 | 0.85 | % |
| | `sub808_tune` | 808 Pitch Tune | -12.0 .. +12.0 | 0.0 | semi |
| **Verve** (8) | `verve_wt_pos` | Verve Wavetable Pos | 0.0 .. 1.0 | 0.0 | % |
| | `verve_cutoff` | Verve Ladder Cutoff | 50.0 .. 18000.0 (skew 0.3)| 2200.0 | Hz |
| | `verve_resonance` | Verve Ladder Res | 0.0 .. 4.0 | 2.0 | Q |
| | `verve_warp` | Verve Phase Warp | 0.0 .. 1.0 | 0.0 | % |
| | `verve_lfo_rate` | Verve LFO Rate | 0.1 .. 20.0 | 0.8 | Hz |
| | `verve_lfo_depth` | Verve LFO Depth | 0.0 .. 1.0 | 0.45 | % |
| | `verve_attack` | Verve Amp Attack | 0.005 .. 2.0 | 0.08 | s |
| | `verve_release` | Verve Amp Release | 0.01 .. 3.0 | 0.35 | s |
| **Global** (4) | `master_cutoff` | Master Filter Cutoff | 20.0 .. 20000.0 | 20000.0 | Hz |
| | `master_resonance` | Master Filter Res | 0.1 .. 10.0 | 0.707 | Q |
| | `macro_1` | Macro 1 (Bass Wobble) | 0.0 .. 1.0 | 0.0 | % |
| | `macro_2` | Macro 2 (Build-Up Mod)| 0.0 .. 1.0 | 0.0 | % |

**XML State Persistence**:
In `PluginProcessor.cpp`, APVTS handles XML state serialization via:
- `getStateInformation(juce::MemoryBlock& destData)`: exports `apvts.copyState()` into an XML block via `copyXmlToBinary`.
- `setStateInformation(const void* data, int sizeInBytes)`: parses XML via `getXmlFromBinary` and restores state via `apvts.replaceState()`.
- Additionally, modulation matrix slot configurations can be persisted either as an XML child node `<ModMatrix>` within APVTS ValueTree or as discrete serialized parameters.

---

### 3.4 Lock-Free Inter-Module Event Bus (`Source/Core/LockFreeEventBus.h`)
Below is the pure C++17 SPSC ring buffer template design for inter-module CV and modulation events:

```cpp
#pragma once

#include <array>
#include <atomic>
#include <cstddef>
#include <cstdint>
#include <type_traits>

namespace DSGNRG::Core
{

/**
 * High-performance Single-Producer Single-Consumer (SPSC) Lock-Free Event Bus.
 * Pure C++17, zero heap allocations, zero dependencies.
 */
template <typename T, size_t Capacity = 1024>
class LockFreeEventBus
{
    static_assert((Capacity & (Capacity - 1)) == 0, "Capacity must be a power of two");
    static_assert(std::is_trivially_copyable<T>::value, "T must be trivially copyable for real-time safety");

public:
    LockFreeEventBus() noexcept
        : writeHead(0), readHead(0)
    {
    }

    /**
     * Pushes an item into the bus. Thread-safe for single producer.
     * Returns false if bus is full.
     */
    bool push(const T& item) noexcept
    {
        const size_t currentWrite = writeHead.load(std::memory_order_relaxed);
        const size_t currentRead = readHead.load(std::memory_order_acquire);

        if ((currentWrite - currentRead) >= Capacity)
            return false; // Buffer full

        buffer[currentWrite & kMask] = item;
        writeHead.store(currentWrite + 1, std::memory_order_release);
        return true;
    }

    /**
     * Pops an item from the bus. Thread-safe for single consumer.
     * Returns false if bus is empty.
     */
    bool pop(T& item) noexcept
    {
        const size_t currentRead = readHead.load(std::memory_order_relaxed);
        const size_t currentWrite = writeHead.load(std::memory_order_acquire);

        if (currentRead == currentWrite)
            return false; // Buffer empty

        item = buffer[currentRead & kMask];
        readHead.store(currentRead + 1, std::memory_order_release);
        return true;
    }

    bool isEmpty() const noexcept
    {
        return readHead.load(std::memory_order_relaxed) == writeHead.load(std::memory_order_relaxed);
    }

    size_t size() const noexcept
    {
        const size_t w = writeHead.load(std::memory_order_relaxed);
        const size_t r = readHead.load(std::memory_order_relaxed);
        return (w >= r) ? (w - r) : 0;
    }

    void reset() noexcept
    {
        writeHead.store(0, std::memory_order_relaxed);
        readHead.store(0, std::memory_order_relaxed);
    }

private:
    static constexpr size_t kMask = Capacity - 1;

    // Cache-line aligned pointers to eliminate false sharing
    alignas(64) std::atomic<size_t> writeHead;
    alignas(64) std::atomic<size_t> readHead;
    alignas(64) std::array<T, Capacity> buffer;
};

} // namespace DSGNRG::Core
```

---

## 4. Test Strategy and Verification Harness

### 4.1 Verification Harness Architecture (`Tests/Verification/test_phase3_modmatrix.cpp`)
The test suite will execute standalone with MinGW `g++.exe -std=c++17 -O2` with zero external dependencies, leveraging the existing `mock_juce` and memory allocation hook pattern.

### 4.2 Test Battery Matrix
The verification suite will cover 6 rigorous test suites:

1. **Suite 1: Allocation Tracking & Audio Thread Real-Time Safety**
   - Hook global `operator new` with `t_isAudioThread` thread-local tracker.
   - Enter `AudioThreadScope`.
   - Call `prepare(44100, 512)`, `setSlot(...)`, `setSourceValue(...)`, `processSubBlock(32)`, `getModulation(...)`, and `getModulationSample(...)` across 50,000 continuous iterations.
   - Assert `g_audioThreadAllocCount == 0` strictly.

2. **Suite 2: Routing Accuracy & Multi-Slot Summation**
   - Single slot: Source $S \to$ Dest $D$ at amount $A$. Assert $M[D] = S \times A$ with error $< 10^{-6}$.
   - Multi-slot superposition:
     - Slot 0: `LFO1` $\to$ `ReeseCutoff`, amount $= +0.5$, source value $= 0.8$
     - Slot 1: `Macro1` $\to$ `ReeseCutoff`, amount $= -0.25$, source value $= 1.0$
     - Slot 2: `MSEG1` $\to$ `ReeseCutoff`, amount $= +0.75$, source value $= 0.4$
     - Expected target: $0.5 \times 0.8 + (-0.25) \times 1.0 + 0.75 \times 0.4 = 0.40 - 0.25 + 0.30 = 0.45$.
     - Assert `getRawModulation(ModDestination::ReeseCutoff) == 0.45f`.
   - Bipolar depth verification: Test all quadrants ($+S \times +A$, $+S \times -A$, $-S \times +A$, $-S \times -A$).
   - Bypass toggle verification: Toggle `slot.enabled = 0`. Assert contribution drops immediately to zero.

3. **Suite 3: Sub-Block Interpolation Smoothness & Anti-Zipper Verification**
   - Step input test: Set Macro 1 from $0.0$ to $1.0$ instantaneously.
   - Render across $M$ sub-blocks of 32 samples.
   - Measure sample-to-sample delta $|\Delta M(n)| = |M(n) - M(n-1)|$.
   - Assert $|\Delta M(n)| \le \frac{1.0}{32} + 10^{-6}$, proving strictly monotonic ramp with zero step discontinuities (zipper-noise free).
   - Arbitrary sub-block sizes: Test with $N \in \{8, 16, 24, 32, 48, 64\}$. Verify sample conservation and continuity across varying block splits.

4. **Suite 4: Thread Concurrency & Contention Stress**
   - Thread 1 (Audio Thread): Continuously runs `processSubBlock(32)` and queries all destinations at 1400 blocks/sec for 100,000 blocks.
   - Thread 2 (UI / Automation Thread): Randomly updates slot routing, enabled states, and depths across all 64 slots.
   - Thread 3 (LFO Engine Thread): Updates source values (`setSourceValue`) at 1000 Hz.
   - Assert zero data races, zero deadlocks, zero NaN/Inf outputs, and 100% memory stability.

5. **Suite 5: Synth Voice Parameter Clamping & Stability**
   - Exercise extreme modulation values ($+10.0$ or $-10.0$ adversarial inputs).
   - Verify that voice frequencies remain bounded in $[20\text{ Hz}, 20000\text{ Hz}]$.
   - Verify that Q / resonance remains bounded in $[0.1, 10.0]$ without filter explosion.
   - Verify that drum playback pitch scale stays strictly positive ($> 0.001$).

6. **Suite 6: `LockFreeEventBus` SPSC Ring Buffer Verification**
   - Push/pop FIFO ordering: Push 10,000 sequence-tagged events; verify identical pop order.
   - Full buffer detection: Attempt pushing past capacity; assert rejection without memory corruption.
   - 2-thread SPSC producer/consumer stress test: Producer pushes 500,000 events, consumer pops and verifies checksum.

---

## 5. Caveats

1. **Voice Internal LFO Coexistence**: `NeuroReeseVoice` currently contains an internal hardcoded sine LFO (`lfoPhase += currentParams.lfoRateHz / sampleRate`). When external `ModulationMatrix` modulation is hooked up, the internal LFO should either be bypassed when matrix slots target `ReeseCutoff`, or combined additively to avoid double-wobble unless desired by the preset.
2. **Double-Buffering vs. Atomic Slots**: Single 8-byte atomic slots allow lock-free single-slot edits. However, if the UI loads a complete preset altering all 64 slots simultaneously, an audio sub-block could theoretically be rendered midway through the 64-slot update. If full atomic preset swapping is required, a double-buffered slot array with an atomic active index (`slotBuffers[2]`) provides absolute snapshot atomicity across all 64 slots.
3. **APVTS Skew Factors**: Logarithmic/exponential frequency parameters (e.g. `reese_cutoff` 40 Hz to 16 kHz) require a skew factor (e.g. 0.3) in JUCE `NormalisableRange` so that the UI slider and DAW automation provide musical resolution in the low and mid bands.

---

## 6. Conclusion

1. The current codebase has four functional DSP voices (`NeuroReeseVoice`, `SubLock808Voice`, `LiquidVerveVoice`, `DrumSamplerVoice`), but they currently operate with static, hardcoded parameters because APVTS parameter mapping and modulation hooks were not connected in Phase 1 and 2.
2. The concrete design for `Source/DSP/ModulationMatrix.h` formulated herein provides:
   - 64 independent lock-free slots.
   - 17 sources (LFO 1..4, MSEG 1..2, EnvFollowers 1..2, Macros 1..8).
   - 14 destinations (Reese Cutoff, Res, Detune, Drive, SubLevel; 808 PitchDecay, Drive, Glide; Verve WtPos, Cutoff; Drum Pitch; Master Cutoff, Distortion).
   - Sub-block linear interpolation (32 samples) eliminating zipper noise with near-zero CPU overhead.
   - 100% real-time safety with zero audio-thread heap allocations.
3. Hooking the matrix to the voices requires straightforward, non-breaking modifications in each voice's `renderNextBlock()` / parameter accessors and fixes an existing dead-code gap in `NeuroReeseVoice`'s waveshaper drive.
4. Expanding APVTS to 32 parameters in `PluginProcessor` establishes full DAW automation and XML preset serialization, which seamlessly binds to both the Modulation Matrix and the React Webview UI.
5. `LockFreeEventBus.h` provides a dependency-free, cache-aligned SPSC ring buffer for inter-module event propagation.
6. A standalone verification harness (`test_phase3_modmatrix.cpp`) has been fully outlined to empirically validate all real-time safety, smoothness, and routing invariants.

---

## 7. Verification Method

To independently verify the architecture and findings:

1. **Inspect Voice Source Files**:
   - Verify `NeuroReeseParams` and drive dead code:
     `Get-Content Source/Modules/Synth/NeuroReeseVoice.h | Select-String "drive", "waveShaper"`
   - Verify unused `setParameters` across all voices:
     `Select-String -Path "Source/PluginProcessor.cpp" -Pattern "setParameters"`
   - Verify APVTS parameter layout currently having only 6 parameters:
     `Get-Content Source/PluginProcessor.cpp -TotalCount 40`

2. **Verify Memory Layout of ModSlot**:
   - `sizeof(ModSlot) == 8` and `std::is_trivially_copyable<ModSlot>::value == true`.

3. **Compile & Run Test Harness Once Implemented**:
   ```powershell
   g++ -std=c++17 -O2 -I Source -I Tests/Verification Tests/Verification/test_phase3_modmatrix.cpp -o Tests/Verification/test_phase3_modmatrix.exe
   .\Tests\Verification\test_phase3_modmatrix.exe
   ```
   **Expected Invariant**: All test suites pass with `[PASS]` tags, 0 allocations detected in `AudioThreadScope`, and 0 zipper step discontinuities.

4. **Invalidation Conditions**:
   - If `processSubBlock()` invokes any dynamic memory allocation (`g_audioThreadAllocCount > 0`), the implementation is invalidated.
   - If maximum step delta $|\Delta M| > \text{threshold}$ during macro sweeps, anti-zipper interpolation is invalidated.
   - If audio thread blocks on mutex acquisition or experiences thread contention, real-time safety is invalidated.
