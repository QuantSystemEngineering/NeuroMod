#pragma once

#include <cstdint>
#include <cstddef>
#include <array>
#include <atomic>
#include <cmath>
#include <algorithm>
#ifdef _MSC_VER
#include <intrin.h>
#endif

namespace DSGNRG::DSP
{

/**
 * Modulation sources available in NeuroMod GDAW Engine (25 Sources, aligned with ModulationMatrixTypes.ts).
 */
enum class ModSource : uint8_t
{
    None = 0,
    LFO1, LFO2, LFO3, LFO4,           // LFO Oscillators (1..4)
    MSEG1, MSEG2,                     // Multi-Segment Envelope Generators (5..6)
    EnvFollower1, EnvFollower2,       // Audio / Stem Envelope Followers (7..8)
    Macro1, Macro2, Macro3, Macro4,   // DAW Automatable Macros (9..16)
    Macro5, Macro6, Macro7, Macro8,
    HarmonicTension,                  // 17: INNOV-006 Harmonic Tension
    ArrangementEnergy,                // 18: INNOV-006 Arrangement Energy
    AudioTrackEnv,                    // 19: INNOV-006 Audio Track Env Follower
    ChaosLorenz,                      // 20: GDAW-001 Lorenz Chaotic Attractor
    ChaosRossler,                     // 21: GDAW-001 Rössler Chaotic Attractor
    ChaosHenon,                       // 22: GDAW-001 Hénon Chaotic Map
    AudioRateSub,                     // 23: GDAW-001 Audio-Rate Sub Bus Tap
    AudioRateReese,                   // 24: GDAW-001 Audio-Rate Reese Bus Tap
    Count
};

/**
 * Modulation destinations across synth voices, filters, and global master bus (14 Destinations).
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
 * 8-byte natural-aligned modulation slot structure.
 * Trivially copyable and lock-free atomic transport capable.
 */
struct ModSlot
{
    ModSource source = ModSource::None;
    ModDestination destination = ModDestination::None;
    uint8_t enabled = 1;
    uint8_t reserved = 0;
    float amount = 0.0f; // Bipolar depth: -1.0f to +1.0f
};

static_assert(sizeof(ModSlot) == 8, "ModSlot must be exactly 8 bytes for atomic alignment");
static_assert(std::atomic<ModSlot>::is_always_lock_free, "ModSlot must be lock-free atomic");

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
        activeSlotMask.store(0, std::memory_order_release);

        for (auto& s : sourceValues)
            s.store(0.0f, std::memory_order_relaxed);

        currentModulation.fill(0.0f);
        targetModulation.fill(0.0f);
        previousModulation.fill(0.0f);
        modulationSlope.fill(0.0f);
        hadActiveModulation = false;
    }

    /**
     * Thread-safe UI reset: atomically clears modulation slot routing without
     * mutating audio-thread interpolation buffers.
     */
    void clearAllSlots() noexcept
    {
        for (auto& slot : slots)
            slot.store(ModSlot{}, std::memory_order_release);
        activeSlotMask.store(0, std::memory_order_release);
    }

    /**
     * Lock-free slot assignment from UI or automation thread.
     */
    void setSlot(size_t index, const ModSlot& slot) noexcept
    {
        if (index < kMaxSlots)
        {
            ModSlot s = slot;
            s.amount = std::max(-1.0f, std::min(1.0f, s.amount));
            slots[index].store(s, std::memory_order_release);
            rebuildActiveSlotMask();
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
            rebuildActiveSlotMask();
        }
    }

    void clearSlot(size_t index) noexcept
    {
        if (index < kMaxSlots)
        {
            slots[index].store(ModSlot{}, std::memory_order_release);
            rebuildActiveSlotMask();
        }
    }

    ModSlot getSlot(size_t index) const noexcept
    {
        if (index < kMaxSlots)
            return slots[index].load(std::memory_order_acquire);
        return ModSlot{};
    }

    size_t getNumActiveSlots() const noexcept
    {
        size_t count = 0;
        for (size_t i = 0; i < kMaxSlots; ++i)
        {
            const auto s = slots[i].load(std::memory_order_relaxed);
            if (s.enabled != 0 && s.source != ModSource::None && s.destination != ModDestination::None)
                ++count;
        }
        return count;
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
     * GDAW-001: Zero-alloc audio-rate bus tap. Captures signed peak-weighted signal
     * from an audio bus (e.g. Sub / Reese) into an audio-rate ModSource in [-1, +1].
     */
    void pushAudioRateTap(ModSource src, const float* samples, int numSamples) noexcept
    {
        if (samples == nullptr || numSamples <= 0)
            return;
        float maxAbs = 0.0f;
        float signedPeak = 0.0f;
        // Stride by 4 for low-cost peak capture while retaining waveform polarity
        for (int i = 0; i < numSamples; i += 4)
        {
            const float s = samples[i];
            const float a = std::abs(s);
            if (a > maxAbs)
            {
                maxAbs = a;
                signedPeak = s;
            }
        }
        if (!std::isfinite(signedPeak))
            signedPeak = 0.0f;
        setSourceValue(src, std::clamp(signedPeak, -1.0f, 1.0f));
    }

    /**
     * Executes sub-block accumulation and computes sub-block linear interpolation slopes.
     * Guaranteed real-time safe: zero allocations, zero mutexes, fixed O(N) complexity.
     */
    void processSubBlock(int numSamples) noexcept
    {
        uint64_t mask = activeSlotMask.load(std::memory_order_acquire);
        if (mask == 0)
        {
            if (hadActiveModulation)
            {
                previousModulation.fill(0.0f);
                targetModulation.fill(0.0f);
                currentModulation.fill(0.0f);
                modulationSlope.fill(0.0f);
                hadActiveModulation = false;
            }
            return;
        }
        hadActiveModulation = true;

        const int subSamples = std::max(1, numSamples);

        // 1. Snapshot previous outputs as the starting point for this sub-block
        previousModulation = targetModulation;

        // 2. Clear target accumulator
        std::array<float, kNumDestinations> rawAccumulator{};

        // Cache source values locally to avoid repeated atomic loads
        std::array<float, kNumSources> cachedSources{};
        for (size_t i = 1; i < kNumSources; ++i)
            cachedSources[i] = sourceValues[i].load(std::memory_order_relaxed);

        // 3. Accumulate active slot contributions via O(popcount) bit-scan
        while (mask != 0)
        {
#ifdef _MSC_VER
            unsigned long idx = 0;
            _BitScanForward64(&idx, mask);
            const size_t i = static_cast<size_t>(idx);
#else
            const size_t i = static_cast<size_t>(__builtin_ctzll(mask));
#endif
            mask &= (mask - 1);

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

    double getSampleRate() const noexcept { return currentSampleRate; }
    int getMaxBlockSize() const noexcept { return maximumBlockSize; }

private:
    void rebuildActiveSlotMask() noexcept
    {
        uint64_t mask = 0;
        for (size_t i = 0; i < kMaxSlots; ++i)
        {
            const auto s = slots[i].load(std::memory_order_relaxed);
            if (s.enabled != 0 && s.source != ModSource::None && s.destination != ModDestination::None)
                mask |= (uint64_t(1) << i);
        }
        activeSlotMask.store(mask, std::memory_order_release);
    }

    double currentSampleRate = 44100.0;
    int maximumBlockSize = 512;

    std::array<std::atomic<ModSlot>, kMaxSlots> slots;
    std::atomic<uint64_t> activeSlotMask{0};
    std::array<std::atomic<float>, kNumSources> sourceValues;

    std::array<float, kNumDestinations> previousModulation{};
    std::array<float, kNumDestinations> targetModulation{};
    std::array<float, kNumDestinations> currentModulation{};
    std::array<float, kNumDestinations> modulationSlope{};
    bool hadActiveModulation = false;
};

} // namespace DSGNRG::DSP
