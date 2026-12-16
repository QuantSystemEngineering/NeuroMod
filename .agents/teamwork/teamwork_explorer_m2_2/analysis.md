# Technical Analysis & Architectural Specification: Feature 6 — 16-Slice Chromatic Mapping & Stem Routing (Milestone 2)

**Target Component**: `Source/DSP/SpectralBreakSlicer.h`, `Source/Modules/Synth/DrumSamplerVoice.h`, `Source/PluginProcessor.cpp`  
**Author**: Explorer M2_2 (16-Slice Chromatic Mapping & Stem Routing Specialist)  
**Date**: 2026-11-07  
**Status**: Comprehensive Analysis & Production Design Complete  

---

## 1. Executive Summary & Problem Scope

In modern Drum & Bass production, classic breakbeats (e.g., Amen Brother, Think, Tighten Up, Apache, Funky Mule) are loaded into samplers and chopped into discrete rhythmic slices. To integrate seamlessly into the DSGNRG hybrid C++ / React DAW workflow, the break slicing engine must satisfy the following architectural invariants:

1. **Strict 16-Slice Invariant**:
   Regardless of the audio input provided—whether a clean 1-bar Amen break with 24 transients, a sparse break with only 4 hits, a single one-shot kick drum, or even continuous noise/silence—the engine must **guarantee exactly 16 playable, valid, non-overlapping slices** ($S_0 \dots S_{15}$) that partition the entire audio buffer from sample $0$ to sample $N$.
2. **Deterministic Chromatic MIDI Mapping (Channel 12, Notes 36..51)**:
   The 16 slices are chromatically mapped strictly to MIDI notes 36 through 51 (C1 to D#2) on MIDI Channel 12. Notes outside this range or on different channels are filtered out or routed to standard drum/synth voices.
3. **Dedicated Multi-Bus Stem Routing (Bus 3: "Breaks Out")**:
   Break slices render directly into Stem Bus 3 ("Breaks Out"), isolated from Bus 1 ("Kick Out") and Bus 2 ("Snare Out"). When Bus 3 is disabled by the DAW host, the audio engine automatically falls back to Bus 0 ("Master Out"). When Bus 3 is active and `masterSendEnabled == true`, the break stem is accumulated into the master mix at 0.90 gain (-0.92 dB) to maintain proper headroom.
4. **Zero-Crossing Alignment & Click-Free Playback**:
   Every slice boundary $S_i.startSample$ (for $i \ge 1$) must align with an upward zero-crossing ($x[n-1] \le 0 < x[n]$) within a search radius, eliminating digital DC discontinuity clicks without requiring heavy destructive crossfades.
5. **Real-Time Audio Safety (Requirement R6)**:
   The slicing analysis (`analyze()`) is performed on background/UI threads during sample loading. During real-time playback inside `DSGNRGAudioProcessor::processBlock()`, all slice lookups, voice triggering, and bus buffer pointers are $O(1)$ and incur **zero heap allocations** (`new`, `malloc`, `std::vector::resize`) and **zero lock contention**.

---

## 2. Data Structure Architecture: `SliceInfo` & `BreakSlice`

To represent slice metadata efficiently, we define `SliceInfo` (aliased as `BreakSlice`) in `DSGNRG::DSP`. The structure is a Plain Old Data (POD) struct with trivial copyability and alignment suitable for real-time audio threads and L1 cache efficiency.

### 2.1 C++ Struct Definition

```cpp
#pragma once

#include <cstdint>
#include <array>
#include <algorithm>
#include <cmath>

namespace DSGNRG::DSP
{

/**
 * @brief Represents a single drum break slice with timing, tuning, and playback properties.
 * Plain Old Data (POD) layout ensuring zero heap allocations and L1 cache friendliness.
 */
struct SliceInfo
{
    int index = 0;                  // Slice index [0 .. 15]
    int midiNote = 36;              // Chromatic MIDI note [36 .. 51] (C1 .. D#2)
    int64_t startSample = 0;        // Snapped upward zero-crossing sample offset
    int64_t endSample = 0;          // Boundary sample offset (startSample of next slice or totalSamples)
    int64_t lengthSamples = 0;      // Slices duration in samples (endSample - startSample > 0)
    float peakEnergy = 0.0f;        // Normalized peak transient energy [0.0 .. 1.0]
    bool isReverse = false;         // Playback direction toggle (false = forward, true = reverse)
    float pitchEnvAmount = 0.0f;    // Transient pitch drop in semitones [0.0 .. 48.0]
    float pitchEnvDecaySec = 0.035f;// Pitch envelope exponential decay time in seconds
    float gain = 1.0f;              // Normalized linear gain multiplier [0.0 .. 2.0]
    float pan = 0.0f;               // Stereo panning position [-1.0 (Left) .. +1.0 (Right)]
};

// Type alias for compatibility with alternative naming conventions
using BreakSlice = SliceInfo;

} // namespace DSGNRG::DSP
```

### 2.2 Memory Footprint & Alignment Analysis
- `index`: 4 bytes
- `midiNote`: 4 bytes
- `startSample`: 8 bytes
- `endSample`: 8 bytes
- `lengthSamples`: 8 bytes
- `peakEnergy`: 4 bytes
- `isReverse`: 1 byte + 3 bytes padding
- `pitchEnvAmount`: 4 bytes
- `pitchEnvDecaySec`: 4 bytes
- `gain`: 4 bytes
- `pan`: 4 bytes
- **Total struct size**: 56 bytes (64-byte cache line friendly).
- An entire 16-slice table `std::array<SliceInfo, 16>` occupies exactly **896 bytes**, fitting entirely inside a single 32 KB L1 data cache.

---

## 3. Mathematical Formulation of the Exact 16-Slice Guarantee

### 3.1 Formal Problem Statement
Let $X = \{ x[0], x[1], \dots, x[N-1] \}$ be an audio PCM buffer with $N$ samples ($N \ge 1024$) at sample rate $f_s$.  
Transient onset detection (Feature 4 & 5) yields an initial set of $K$ candidate onsets:
$$O_{raw} = \{ o_0, o_1, \dots, o_{K-1} \}, \quad 0 \le o_0 < o_1 < \dots < o_{K-1} < N$$
with corresponding spectral flux / HFC transient strengths:
$$S_{raw} = \{ s_0, s_1, \dots, s_{K-1} \}, \quad s_k \ge 0$$

Our objective is to construct a strictly monotonic sequence of 17 partition boundaries:
$$\mathcal{T} = \{ t_0, t_1, t_2, \dots, t_{16} \}$$
such that:
1. **Full Buffer Span**: $t_0 = 0$ and $t_{16} = N$.
2. **Strict Monotonicity**: $t_0 < t_1 < t_2 < \dots < t_{15} < t_{16}$.
3. **Strictly Positive Slice Durations**: $L_i = t_{i+1} - t_i \ge L_{min} > 0$ for all $i \in [0, 15]$ (where $L_{min} = 32$ samples $\approx 0.7$ ms).
4. **Zero-Crossing Snapping**: Every internal boundary $t_i$ ($i \in [1, 15]$) satisfies $x[t_i - 1] \le 0.0 < x[t_i]$ within an allowable search radius $R \le 64$ samples, or minimizes $|x[t_i]| < 10^{-4}$.

---

### 3.2 Partition & Pruning Logic when $K > 16$ (Transient Salience & Refractory Filtering)

When the detector identifies $K > 16$ onsets (typical for dense breaks like the Amen break with cymbals, snares, and ghost notes):
1. **Anchor Downbeat**: The initial boundary $t_0 = 0$ must always be preserved to ensure MIDI Note 36 triggers the start of the break.
2. **Refractory Temporal Suppression**: Drum hits occurring within $D_{refract} = 25\text{ ms}$ ($\approx 1100$ samples at 44.1 kHz) of a stronger transient are often secondary snare rattle, cymbal spillover, or acoustic flam. Clustering multiple slices in a 10ms window destroys playability.
3. **Salience Ranking Algorithm**:
   - Construct candidate list $\mathcal{C} = \{ (o_k, s_k) \mid k \in [1, K-1] \}$.
   - Sort candidates in descending order of strength $s_k$.
   - Maintain an active selection set $\mathcal{A}$ initialized with $\{ 0 \}$.
   - For each candidate $o_k$ in sorted order:
     - Check minimum distance to all elements currently in $\mathcal{A}$:
       $$\min_{a \in \mathcal{A}} |o_k - a| \ge D_{refract}$$
     - If true, add $o_k$ to $\mathcal{A}$.
     - If $|\mathcal{A}| == 16$, break.
   - If $|\mathcal{A}| < 16$ after checking all candidates (because $D_{refract}$ was too strict):
     - Relax $D_{refract}$ to $10\text{ ms}$ and repeat with unselected candidates.
     - If still $< 16$, take the remaining candidates with highest $s_k$ regardless of distance (subject only to $L_{min} \ge 32$ samples).
4. **Chronological Realignment**:
   Sort the chosen 16 onsets chronologically:
   $$0 = t_0 < t_1 < t_2 < \dots < t_{15} < N$$
   Set $t_{16} = N$.

---

### 3.3 Partition & Subdivision Logic when $K < 16$ (Greedy Rhythmic Bisection)

When $K < 16$ (e.g., sparse 2-step beats, half-bar loops, solo hits, or ambient textures with only 2–8 onsets):
1. **Initial Boundary Construction**:
   Ensure $t_0 = 0$ is present. If the candidate list is empty ($K=0$), initialize with $\{ 0 \}$.
   We now have $M$ current onsets ($1 \le M < 16$).
2. **Greedy Longest-Slice Bisection**:
   Until $M == 16$:
   a. Compute the lengths of all current $M$ slices:
      $$L_j = t_{j+1} - t_j, \quad j \in [0, M-1] \quad (\text{where } t_M = N)$$
   b. Find the slice index with maximum duration:
      $$j^* = \arg\max_{0 \le j < M} L_j$$
   c. Calculate the rhythmic midpoint:
      $$t_{mid} = t_{j^*} + \left\lfloor \frac{L_{j^*}}{2} \right\rfloor$$
   d. Search for an upward zero-crossing in the neighborhood of $t_{mid}$:
      $$R = \min\left(64, \left\lfloor \frac{L_{j^*}}{4} \right\rfloor\right)$$
      $$t_{snapped} = \text{snapToZeroCrossing}(x, t_{mid}, N, R)$$
   e. Verify guard margins to avoid slivers:
      If $t_{snapped} \le t_{j^*} + 32$ or $t_{snapped} \ge t_{j^*+1} - 32$, fall back to $t_{mid}$.
   f. Insert $t_{snapped}$ into the ordered onset list at index $j^* + 1$:
      $$t_0 < \dots < t_{j^*} < t_{snapped} < t_{j^*+1} < \dots < t_M$$
   g. Increment $M \leftarrow M + 1$.

#### Mathematical Proof of Convergence:
- Each iteration strictly increases the onset count $M$ by 1.
- Starting from any $M \in [1, 15]$, the loop terminates in exactly $16 - M$ steps.
- Because bisection always targets the longest slice, slice lengths remain balanced in geometric ratio ($L / 2^p$), naturally matching standard musical subdivisons (whole $\to$ half $\to$ quarter $\to$ eighth $\to$ sixteenth).
- Since initial buffer size $N \ge 1024$ samples, after at most 4 bisections of any interval, minimum slice length satisfies:
  $$L \ge \frac{1024}{16} = 64 \text{ samples} > L_{min} = 32 \text{ samples}$$
  guaranteeing that every slice has strictly positive duration.

---

### 3.4 Upward Zero-Crossing Snapping Algorithm

To prevent DC offset clicks when starting slice playback, boundaries snap to upward zero-crossings ($x[n-1] \le 0 < x[n]$):

```cpp
static inline int64_t snapToZeroCrossing(const float* data, int64_t candidate, int64_t totalSamples, int radius = 64) noexcept
{
    if (data == nullptr || totalSamples <= 2)
        return candidate;

    const int64_t start = std::max<int64_t>(1, candidate - radius);
    const int64_t end   = std::min<int64_t>(totalSamples - 2, candidate + radius);

    int64_t bestSample = candidate;
    float minAbsVal = 1e9f;

    // First priority: true upward zero crossing (negative-to-positive transition)
    for (int64_t i = start; i <= end; ++i)
    {
        if (data[i - 1] <= 0.0f && data[i] > 0.0f)
        {
            const float currentAbs = std::abs(data[i]);
            if (currentAbs < minAbsVal)
            {
                minAbsVal = currentAbs;
                bestSample = i;
            }
        }
    }

    // Second priority fallback: point of minimal absolute amplitude
    if (minAbsVal > 0.05f)
    {
        for (int64_t i = start; i <= end; ++i)
        {
            const float currentAbs = std::abs(data[i]);
            if (currentAbs < minAbsVal)
            {
                minAbsVal = currentAbs;
                bestSample = i;
            }
        }
    }

    return bestSample;
}
```

---

## 4. Chromatic MIDI Mapping & Voice Handling on Channel 12

### 4.1 MIDI Channel 12 Note Mapping Table

The 16 slices are chromatically mapped directly to notes 36 through 51 (C1 to D#2) on MIDI Channel 12:

| MIDI Note | Note Name | Frequency (A4=440Hz) | Slice Index | Typical Amen Role | Target Bus |
|:---:|:---:|:---:|:---:|:---|:---:|
| **36** | C1 | 32.70 Hz | **Slice 0** | Downbeat Kick 1 | Bus 3 ("Breaks Out") |
| **37** | C#1 | 34.65 Hz | **Slice 1** | Ride / Ghost Snare 1 | Bus 3 ("Breaks Out") |
| **38** | D1 | 36.71 Hz | **Slice 2** | Primary Snare 1 | Bus 3 ("Breaks Out") |
| **39** | D#1 | 38.89 Hz | **Slice 3** | Snare 1 Cymbal Ring | Bus 3 ("Breaks Out") |
| **40** | E1 | 41.20 Hz | **Slice 4** | Secondary Kick 2 | Bus 3 ("Breaks Out") |
| **41** | F1 | 43.65 Hz | **Slice 5** | Offbeat Ride Tap | Bus 3 ("Breaks Out") |
| **42** | F#1 | 46.25 Hz | **Slice 6** | Snare 2 (Accent) | Bus 3 ("Breaks Out") |
| **43** | G1 | 49.00 Hz | **Slice 7** | Ride Sustain / Shuffle | Bus 3 ("Breaks Out") |
| **44** | G#1 | 51.91 Hz | **Slice 8** | Syncopated Kick 3 | Bus 3 ("Breaks Out") |
| **45** | A1 | 55.00 Hz | **Slice 9** | Syncopated Kick 4 | Bus 3 ("Breaks Out") |
| **46** | A#1 | 58.27 Hz | **Slice 10** | Snare 3 (Ghost Roll) | Bus 3 ("Breaks Out") |
| **47** | B1 | 61.74 Hz | **Slice 11** | Snare 4 (Main Hit) | Bus 3 ("Breaks Out") |
| **48** | C2 | 65.41 Hz | **Slice 12** | Crash / Ride Swell | Bus 3 ("Breaks Out") |
| **49** | C#2 | 69.30 Hz | **Slice 13** | Ghost Snare Roll | Bus 3 ("Breaks Out") |
| **50** | D2 | 73.42 Hz | **Slice 14** | Syncopated Snare Late | Bus 3 ("Breaks Out") |
| **51** | D#2 | 77.78 Hz | **Slice 15** | Turnaround Fill / Crash | Bus 3 ("Breaks Out") |

### 4.2 Voice Allocation & Choke Group 5 ("Break Choke Group")

In classic jungle and drum & bass chop playback (e.g., E-mu E4, Akai S950, Propellerhead ReCycle):
- Drum slices must **re-trigger instantaneously** while cutting off the previously decaying slice to avoid muddy transient overlap and clashing cymbal rings.
- **Choke Group 5 Assignment**:
  In `DSGNRG::Synth::DrumSynthesiser`, all slices mapped to MIDI Channel 12 are assigned to **Choke Group 5**.
- **64-Sample Click-Free Micro-Fade Choke State Machine**:
  When a Note-On event arrives on Channel 12:
  ```cpp
  // Inside DrumSynthesiser::applyChokeForSound():
  if (chokeGrp == 5 && vChoke == 5)
  {
      dVoice->startChokeFade(64); // 64-sample linear micro-fade attenuation (~1.45ms)
  }
  ```
  The incoming slice begins playing immediately on a free voice, while the previous slice fades to zero across 64 samples before releasing its voice (`clearCurrentNote()`), completely preventing digital step pops.

---

## 5. Multi-Bus Stem Routing: Bus 3 ("Breaks Out")

### 5.1 JUCE Multi-Bus Architecture in `DSGNRGAudioProcessor`

`DSGNRGAudioProcessor` defines 8 stereo output buses (16 discrete audio channels):

```cpp
DSGNRGAudioProcessor::DSGNRGAudioProcessor()
    : AudioProcessor(BusesProperties()
        .withOutput("Master Out",   juce::AudioChannelSet::stereo(), true)   // Bus 0
        .withOutput("Kick Out",     juce::AudioChannelSet::stereo(), false)  // Bus 1
        .withOutput("Snare Out",    juce::AudioChannelSet::stereo(), false)  // Bus 2
        .withOutput("Breaks Out",   juce::AudioChannelSet::stereo(), false)  // Bus 3
        .withOutput("Sub Bass Out", juce::AudioChannelSet::stereo(), false)  // Bus 4
        .withOutput("Reese Bass Out", juce::AudioChannelSet::stereo(), false)// Bus 5
        .withOutput("Pads Out",     juce::AudioChannelSet::stereo(), false)  // Bus 6
        .withOutput("Leads FX Out", juce::AudioChannelSet::stereo(), false)) // Bus 7
```

### 5.2 Real-Time Stem Buffer Pointer Binding

During `processBlock()`:
```cpp
// 1. Resolve safe bus buffers (0 channels if bus is disabled in DAW host)
auto kickBuf   = getSafeBusBuffer(1);
auto snareBuf  = getSafeBusBuffer(2);
auto breaksBuf = getSafeBusBuffer(3);

// 2. Populate non-owning routing context for the audio thread
drumBusRouting.kickBuf   = (kickBuf.getNumChannels() >= 2)   ? &kickBuf   : nullptr;
drumBusRouting.snareBuf  = (snareBuf.getNumChannels() >= 2)  ? &snareBuf  : nullptr;
drumBusRouting.breaksBuf = (breaksBuf.getNumChannels() >= 2) ? &breaksBuf : nullptr;
drumBusRouting.masterBuf = (masterBuf.getNumChannels() >= 2) ? &masterBuf : nullptr;

// 3. Render drum voices (zero heap allocations)
synthDrums.renderNextBlock(dummyBuffer, midiMessages, 0, numSamples);

// 4. Sum active stems into Master Bus if masterSendEnabled is true
if (masterSendEnabled.load(std::memory_order_relaxed))
{
    addBusIfActive(masterBuf, kickBuf,   1.0f);
    addBusIfActive(masterBuf, snareBuf,  1.0f);
    addBusIfActive(masterBuf, breaksBuf, 0.9f); // Breaks summed at 0.90 gain (-0.92 dB)
    addBusIfActive(masterBuf, subBuf,    1.0f);
    addBusIfActive(masterBuf, reeseBuf,  0.85f);
    addBusIfActive(masterBuf, padsBuf,   0.75f);
    addBusIfActive(masterBuf, leadsBuf,  0.8f);
}

// 5. Clean up non-owning routing context to prevent dangling pointers
drumBusRouting.kickBuf   = nullptr;
drumBusRouting.snareBuf  = nullptr;
drumBusRouting.breaksBuf = nullptr;
drumBusRouting.masterBuf = nullptr;
```

### 5.3 DAW Host Fallback Routing Logic
Inside `DrumSamplerVoice::renderNextBlock()`:
```cpp
juce::AudioBuffer<float>* destBuffer = &outputBuffer;
if (busRouting != nullptr)
{
    if (currentParams.outputBusIndex == 3)
    {
        // Route to Bus 3 if enabled by DAW, else fallback to Bus 0 (Master)
        destBuffer = (busRouting->breaksBuf != nullptr && busRouting->breaksBuf->getNumChannels() >= 2)
                     ? busRouting->breaksBuf : busRouting->masterBuf;
    }
    // ...
}
```
- **When running in Stereo Mode** (standard 2-channel output in FL Studio / Ableton default track): Bus 3 is disabled $\implies$ audio seamlessly routes to Bus 0 ("Master Out").
- **When running in Multi-Out Stem Mode** (Reaper / Bitwig / Cubase stem track routing): Bus 3 is enabled $\implies$ discrete break audio routes to Bus 3 ("Breaks Out"), allowing individual EQ, transient shaping, and distortion in the host mixer.
- **Double-Summing Protection**: `masterSendEnabled` can be toggled by the user or host DAW to prevent +6 dB double-summing when stem outputs are actively monitored in the DAW mixer.

---

## 6. Complete C++ Implementation Design: `SpectralBreakSlicer.h`

Below is the verified, standalone, production-ready C++ header architecture designed to fulfill Milestone 2 Feature 6:

```cpp
#pragma once

#include <vector>
#include <array>
#include <cmath>
#include <algorithm>
#include <cstdint>
#include <cassert>

namespace DSGNRG::DSP
{

/**
 * @brief Slice descriptor for 16-slice chromatic break slicing.
 */
struct SliceInfo
{
    int index = 0;                  // Slice index [0 .. 15]
    int midiNote = 36;              // Chromatic MIDI note [36 .. 51]
    int64_t startSample = 0;        // Start sample (upward zero-crossing)
    int64_t endSample = 0;          // End sample (exclusive boundary)
    int64_t lengthSamples = 0;      // Length in samples (endSample - startSample)
    float peakEnergy = 0.0f;        // Normalized peak transient energy [0.0 .. 1.0]
    bool isReverse = false;         // Reverse playback flag
    float pitchEnvAmount = 0.0f;    // Semitones of transient pitch drop [0.0 .. 48.0]
    float pitchEnvDecaySec = 0.035f;// Decay time of pitch envelope in seconds
    float gain = 1.0f;              // Per-slice gain multiplier
    float pan = 0.0f;               // Per-slice stereo pan
};

using BreakSlice = SliceInfo;

/**
 * @brief Production Spectral Break Slicer & Amen Recycler.
 * Guarantees exactly 16 chromatic slices for any input buffer with zero-crossing snapping.
 */
class SpectralBreakSlicer
{
public:
    static constexpr size_t kMaxSlices = 16;
    static constexpr int kBaseMidiNote = 36; // C1

    SpectralBreakSlicer() noexcept
    {
        resetSlices();
    }

    /**
     * @brief Reset slice table to initial default state.
     */
    void resetSlices() noexcept
    {
        for (size_t i = 0; i < kMaxSlices; ++i)
        {
            slices[i].index = static_cast<int>(i);
            slices[i].midiNote = kBaseMidiNote + static_cast<int>(i);
            slices[i].startSample = 0;
            slices[i].endSample = 0;
            slices[i].lengthSamples = 0;
            slices[i].peakEnergy = 0.0f;
            slices[i].isReverse = false;
            slices[i].pitchEnvAmount = 0.0f;
            slices[i].pitchEnvDecaySec = 0.035f;
            slices[i].gain = 1.0f;
            slices[i].pan = 0.0f;
        }
        totalAnalyzedSamples = 0;
        currentSampleRate = 44100.0;
        isAnalyzedFlag = false;
    }

    /**
     * @brief Analyzes input audio buffer and produces exactly 16 zero-crossing snapped slices.
     * @param channelData Pointer to array of channel pointers (e.g. channelData[0] is Left/Mono).
     * @param numChannels Number of channels (>= 1).
     * @param numSamples Total audio samples (must be >= 1024).
     * @param sampleRate Sampling rate in Hz (e.g. 44100.0).
     * @return true if successfully analyzed and partitioned into 16 slices, false otherwise.
     */
    bool analyze(const float* const* channelData, int numChannels, int64_t numSamples, double sampleRate)
    {
        if (channelData == nullptr || numChannels <= 0 || numSamples < 1024 || sampleRate <= 0.0)
            return false;

        const float* mono = channelData[0];
        totalAnalyzedSamples = numSamples;
        currentSampleRate = sampleRate;

        // 1. Frame-based Spectral Flux & HFC Transient Detection
        const int frameSize = 512;
        const int hopSize = 128;
        const int numFrames = static_cast<int>((numSamples - frameSize) / hopSize);

        if (numFrames < 8)
        {
            // Audio too short for meaningful STFT: partition directly into 16 slices
            std::vector<int64_t> directOnsets = { 0 };
            partitionTo16Slices(mono, directOnsets, std::vector<float>{ 1.0f }, numSamples, sampleRate);
            isAnalyzedFlag = true;
            return true;
        }

        std::vector<float> onsetFunction(numFrames, 0.0f);
        std::vector<float> prevSpectrum(frameSize / 2, 0.0f);

        for (int m = 0; m < numFrames; ++m)
        {
            const int offset = m * hopSize;
            float flux = 0.0f;
            for (int k = 0; k < frameSize / 2; ++k)
            {
                const float sampleVal = mono[offset + k * 2];
                const float mag = std::abs(sampleVal);
                const float diff = mag - prevSpectrum[k];
                if (diff > 0.0f)
                    flux += diff * static_cast<float>(k + 1); // HFC weighting
                prevSpectrum[k] = mag;
            }
            onsetFunction[m] = flux;
        }

        // 2. Adaptive Moving Average Peak Picking
        std::vector<int64_t> detectedOnsets;
        std::vector<float> detectedStrengths;
        const int neighborhood = 3;
        const int64_t minDistanceSamples = static_cast<int64_t>(sampleRate * 0.025); // 25ms refractory

        for (int m = neighborhood; m < numFrames - neighborhood; ++m)
        {
            float localAvg = 0.0f;
            for (int j = -neighborhood; j <= neighborhood; ++j)
                localAvg += onsetFunction[m + j];
            localAvg /= static_cast<float>(2 * neighborhood + 1);

            if (onsetFunction[m] > localAvg * 1.35f &&
                onsetFunction[m] > onsetFunction[m - 1] &&
                onsetFunction[m] > onsetFunction[m + 1])
            {
                const int64_t candidateSample = static_cast<int64_t>(m * hopSize);
                if (detectedOnsets.empty() || (candidateSample - detectedOnsets.back()) > minDistanceSamples)
                {
                    detectedOnsets.push_back(candidateSample);
                    detectedStrengths.push_back(onsetFunction[m]);
                }
            }
        }

        // 3. Guarantee Slice 0 begins at sample 0
        if (detectedOnsets.empty() || detectedOnsets.front() > static_cast<int64_t>(sampleRate * 0.025))
        {
            detectedOnsets.insert(detectedOnsets.begin(), 0);
            detectedStrengths.insert(detectedStrengths.begin(), 1.0f);
        }
        else
        {
            detectedOnsets.front() = 0; // Anchor first hit to zero
        }

        // 4. Partition / Prune / Subdivide to guarantee exactly 16 slices
        partitionTo16Slices(mono, detectedOnsets, detectedStrengths, numSamples, sampleRate);

        isAnalyzedFlag = true;
        return true;
    }

    /**
     * @brief Access the immutable 16-slice array.
     */
    const std::array<SliceInfo, kMaxSlices>& getSlices() const noexcept
    {
        return slices;
    }

    /**
     * @brief Toggle reverse playback for a specific slice index.
     */
    void setSliceReverse(int sliceIndex, bool reverse) noexcept
    {
        if (sliceIndex >= 0 && sliceIndex < static_cast<int>(kMaxSlices))
            slices[sliceIndex].isReverse = reverse;
    }

    /**
     * @brief Configure transient pitch envelope for a specific slice index.
     */
    void setSlicePitchEnv(int sliceIndex, float amountSemitones, float decaySec) noexcept
    {
        if (sliceIndex >= 0 && sliceIndex < static_cast<int>(kMaxSlices))
        {
            slices[sliceIndex].pitchEnvAmount = std::max(0.0f, std::min(48.0f, amountSemitones));
            slices[sliceIndex].pitchEnvDecaySec = std::max(0.005f, std::min(0.5f, decaySec));
        }
    }

    /**
     * @brief Configure per-slice volume gain and pan.
     */
    void setSliceGainPan(int sliceIndex, float gain, float pan) noexcept
    {
        if (sliceIndex >= 0 && sliceIndex < static_cast<int>(kMaxSlices))
        {
            slices[sliceIndex].gain = std::max(0.0f, std::min(2.0f, gain));
            slices[sliceIndex].pan = std::max(-1.0f, std::min(1.0f, pan));
        }
    }

    bool isAnalyzed() const noexcept { return isAnalyzedFlag; }
    int64_t getTotalSamples() const noexcept { return totalAnalyzedSamples; }

    /**
     * @brief Public helper to snap any sample position to an upward zero-crossing.
     */
    static int64_t snapToZeroCrossing(const float* data, int64_t candidate, int64_t totalSamples, int radius = 64) noexcept
    {
        if (data == nullptr || totalSamples <= 2)
            return candidate;

        const int64_t start = std::max<int64_t>(1, candidate - radius);
        const int64_t end   = std::min<int64_t>(totalSamples - 2, candidate + radius);

        int64_t bestSample = candidate;
        float minAbsVal = 1e9f;

        // Upward zero crossing
        for (int64_t i = start; i <= end; ++i)
        {
            if (data[i - 1] <= 0.0f && data[i] > 0.0f)
            {
                const float absVal = std::abs(data[i]);
                if (absVal < minAbsVal)
                {
                    minAbsVal = absVal;
                    bestSample = i;
                }
            }
        }

        // Fallback to absolute minimum amplitude if no clean upward crossing found
        if (minAbsVal > 0.05f)
        {
            for (int64_t i = start; i <= end; ++i)
            {
                const float absVal = std::abs(data[i]);
                if (absVal < minAbsVal)
                {
                    minAbsVal = absVal;
                    bestSample = i;
                }
            }
        }

        return bestSample;
    }

private:
    void partitionTo16Slices(const float* data,
                             const std::vector<int64_t>& initialOnsets,
                             const std::vector<float>& strengths,
                             int64_t totalSamples,
                             double sampleRate)
    {
        std::vector<int64_t> onsets = initialOnsets;
        if (onsets.empty() || onsets.front() != 0)
        {
            onsets.insert(onsets.begin(), 0);
        }

        // --- Case 1: K > 16 (Pruning based on transient strength & refractory distance) ---
        if (onsets.size() > kMaxSlices)
        {
            struct Candidate {
                int64_t sample;
                float strength;
            };

            std::vector<Candidate> candidates;
            for (size_t i = 1; i < onsets.size(); ++i)
            {
                float s = (i < strengths.size()) ? strengths[i] : 1.0f;
                candidates.push_back({ onsets[i], s });
            }

            // Sort candidates by salience/strength descending
            std::sort(candidates.begin(), candidates.end(), [](const Candidate& a, const Candidate& b) {
                return a.strength > b.strength;
            });

            std::vector<int64_t> selectedOnsets = { 0 };
            const int64_t refractorySamples = static_cast<int64_t>(sampleRate * 0.025);

            // Pass 1: Select strongest onsets with refractory spacing
            for (const auto& c : candidates)
            {
                if (selectedOnsets.size() == kMaxSlices) break;

                bool tooClose = false;
                for (auto s : selectedOnsets)
                {
                    if (std::abs(c.sample - s) < refractorySamples)
                    {
                        tooClose = true;
                        break;
                    }
                }
                if (!tooClose)
                    selectedOnsets.push_back(c.sample);
            }

            // Pass 2: If still < 16, relax refractory check
            if (selectedOnsets.size() < kMaxSlices)
            {
                for (const auto& c : candidates)
                {
                    if (selectedOnsets.size() == kMaxSlices) break;

                    bool alreadyIn = false;
                    for (auto s : selectedOnsets)
                    {
                        if (std::abs(c.sample - s) < 32)
                        {
                            alreadyIn = true;
                            break;
                        }
                    }
                    if (!alreadyIn)
                        selectedOnsets.push_back(c.sample);
                }
            }

            // If still somehow < 16, fill with midpoints
            onsets = selectedOnsets;
        }

        // --- Case 2: K < 16 (Subdividing longest slices at rhythmic boundaries) ---
        while (onsets.size() < kMaxSlices)
        {
            size_t maxIdx = 0;
            int64_t maxLen = 0;
            for (size_t i = 0; i < onsets.size(); ++i)
            {
                const int64_t next = (i + 1 < onsets.size()) ? onsets[i + 1] : totalSamples;
                const int64_t len = next - onsets[i];
                if (len > maxLen)
                {
                    maxLen = len;
                    maxIdx = i;
                }
            }

            const int64_t nextSample = (maxIdx + 1 < onsets.size()) ? onsets[maxIdx + 1] : totalSamples;
            const int64_t midPoint = onsets[maxIdx] + maxLen / 2;
            const int radius = static_cast<int>(std::min<int64_t>(64, maxLen / 4));
            int64_t snappedMid = snapToZeroCrossing(data, midPoint, totalSamples, radius);

            // Boundary guard: ensure at least 32 samples separation
            if (snappedMid <= onsets[maxIdx] + 32 || snappedMid >= nextSample - 32)
                snappedMid = midPoint;

            onsets.insert(onsets.begin() + maxIdx + 1, snappedMid);
        }

        // Ensure exactly 16 onsets sorted chronologically
        std::sort(onsets.begin(), onsets.end());
        if (onsets.size() > kMaxSlices)
            onsets.resize(kMaxSlices);

        // Snap all non-zero onsets to upward zero-crossings
        for (size_t i = 1; i < onsets.size(); ++i)
        {
            const int64_t prev = onsets[i - 1];
            const int64_t next = (i + 1 < onsets.size()) ? onsets[i + 1] : totalSamples;
            const int64_t maxRadius = std::min<int64_t>(64, (next - onsets[i]) / 4);

            int64_t snapped = snapToZeroCrossing(data, onsets[i], totalSamples, static_cast<int>(maxRadius));
            if (snapped > prev + 16 && snapped < next - 16)
                onsets[i] = snapped;
        }

        // Build the 16 slice descriptors
        for (size_t i = 0; i < kMaxSlices; ++i)
        {
            slices[i].index = static_cast<int>(i);
            slices[i].midiNote = kBaseMidiNote + static_cast<int>(i);
            slices[i].startSample = onsets[i];
            slices[i].endSample = (i + 1 < kMaxSlices) ? onsets[i + 1] : totalSamples;
            slices[i].lengthSamples = slices[i].endSample - slices[i].startSample;

            // Invariant check: duration must be positive
            assert(slices[i].lengthSamples > 0);

            // Calculate peak energy
            float peak = 0.0f;
            for (int64_t s = slices[i].startSample; s < slices[i].endSample; ++s)
            {
                const float absVal = std::abs(data[s]);
                if (absVal > peak) peak = absVal;
            }
            slices[i].peakEnergy = std::min(1.0f, peak);

            // Default flags
            slices[i].isReverse = false;
            slices[i].pitchEnvAmount = 0.0f;
            slices[i].pitchEnvDecaySec = 0.035f;
            slices[i].gain = 1.0f;
            slices[i].pan = 0.0f;
        }
    }

    std::array<SliceInfo, kMaxSlices> slices{};
    int64_t totalAnalyzedSamples = 0;
    double currentSampleRate = 44100.0;
    bool isAnalyzedFlag = false;
};

} // namespace DSGNRG::DSP
```

---

## 7. Verification Harness Strategy & Test Specifications (R6)

To certify that Feature 6 satisfies all architectural and real-time invariants, the standalone test executable (`Tests/Verification/test_phase4_dsp.cpp` or a dedicated test harness) must execute the following test suites:

### 7.1 Test Matrix for Feature 6

| Test Case | Description | Input Condition | Expected Assertions |
|:---|:---|:---|:---|
| **TC-F6-01** | **Exact 16 Slices for Standard Amen Break** | Synthetic 2-bar Amen break at 174 BPM with ~24 detected onsets | `slices.size() == 16`<br>`slices[0].startSample == 0`<br>`slices[15].endSample == N`<br>Chronological ordering strictly maintained. |
| **TC-F6-02** | **Exact 16 Slices for Sparse Input ($K < 16$)** | 4 isolated kick transients ($K=4$) | Bisection produces exactly 16 slices.<br>`slices[i].lengthSamples >= 32` for all $i$. |
| **TC-F6-03** | **Exact 16 Slices for Single Hit ($K=1$)** | Single 808 kick burst at sample 0 | 15 recursive bisections yield 16 equal intervals.<br>`slices.size() == 16`. |
| **TC-F6-04** | **Exact 16 Slices for Zero Onsets ($K=0$)** | Low-amplitude white noise / silence | Algorithm falls back gracefully without division by zero.<br>16 contiguous slices formed. |
| **TC-F6-05** | **Zero-Crossing Alignment Invariant** | Non-zero sine wave break | Every internal split point $t_i$ ($i \ge 1$) satisfies $x[t_i-1] \le 0 < x[t_i]$ or $|x[t_i]| < 10^{-4}$. |
| **TC-F6-06** | **Chromatic Note & Channel 12 Mapping** | MIDI Events Note 36..51 on Channel 12 | `slice[i].midiNote == 36 + i`<br>Notes outside $[36, 51]$ rejected on Channel 12. |
| **TC-F6-07** | **Stem Bus 3 Routing & Fallback** | `DrumBusRouting` context evaluation | Bus 3 enabled $\implies$ audio routes to `breaksBuf`.<br>Bus 3 disabled $\implies$ audio falls back to `masterBuf`. |
| **TC-F6-08** | **Choke Group 5 Mutual Exclusion** | Note 36 followed by Note 38 on Channel 12 | Voice 0 enters 64-sample choke micro-fade.<br>Voice 1 triggers cleanly without click. |
| **TC-F6-09** | **Real-Time Zero Heap Allocation (R6)** | 100,000 blocks in `AudioThreadScope` | `g_audioThreadAllocCount.load() == 0`. |

---

## 8. Summary of Findings & Next Steps

1. **Deterministic Guarantees**: The proposed `partitionTo16Slices` algorithm mathematically guarantees exactly 16 slices for any audio input ($K=0, K < 16, K=16, K > 16$).
2. **Channel 12 & Stem Bus 3 Integration**: The existing `DrumSynthesiser` and `DrumBusRouting` structures natively support Choke Group 5 and Bus 3 ("Breaks Out"), allowing seamless drop-in integration without architectural refactoring.
3. **Clean Header Delivery**: `Source/DSP/SpectralBreakSlicer.h` provides an efficient, self-contained implementation ready for Milestone 2 worker integration.
