#pragma once

#include <vector>
#include <array>
#include <atomic>
#include <cmath>
#include <mutex>
#include <algorithm>
#include <cstdint>
#include <cassert>
#include "VintageHardwareColoration.h"

namespace DSGNRG::DSP
{

// ==============================================================================
// SliceInfo: POD Slice Descriptor (56 bytes, cache-line friendly)
// ==============================================================================
struct SliceInfo
{
    int index = 0;                  // Slice index [0 .. 15]
    int midiNote = 36;              // Chromatic MIDI note [36 .. 51] (C1 .. D#2)
    int64_t startSample = 0;        // Snapped upward zero-crossing sample offset
    int64_t endSample = 0;          // Boundary sample offset
    int64_t lengthSamples = 0;      // Slice duration in samples (endSample - startSample > 0)
    float peakEnergy = 0.0f;        // Normalized peak transient energy [0.0 .. 1.0]
    bool isReverse = false;         // Playback direction toggle (false = forward, true = reverse)
    float pitchEnvAmount = 0.0f;    // Transient pitch drop in semitones [0.0 .. 48.0]
    float pitchEnvDecaySec = 0.035f;// Pitch envelope exponential decay time in seconds
    float gain = 1.0f;              // Normalized linear gain multiplier [0.0 .. 2.0]
    float pan = 0.0f;               // Stereo panning position [-1.0 (Left) .. +1.0 (Right)]
    // GDAW-003: Source Direct Breakbeat Micro-Editor per-slice parameters
    int64_t startOffsetSamples = 0; // Fine start-point trim offset within slice (>= 0)
    float ampDecaySec = 0.0f;       // Tight exponential amplitude decay (0.0 = full slice, >0 = decay sec)
    float tuneSemitones = 0.0f;     // Per-slice micro-pitch shift [-24.0 .. +24.0]
};

using BreakSlice = SliceInfo;

// ==============================================================================
// 32-Sample Raised-Cosine Micro-Fade Table (Constant-Sum Crossfade C^1 Smooth)
// ==============================================================================
static constexpr int kMicroFadeSamples = 32;

class MicroFadeLookup
{
public:
    static inline float getGain(int n) noexcept
    {
        if (n >= kMicroFadeSamples) return 1.0f;
        if (n <= 0) return 0.0f;
        return table[static_cast<size_t>(n)];
    }

private:
    static inline const std::array<float, 33> table = []() {
        std::array<float, 33> t{};
        constexpr double pi = 3.14159265358979323846;
        for (size_t i = 0; i <= 32; ++i)
        {
            t[i] = static_cast<float>(0.5 * (1.0 - std::cos(pi * static_cast<double>(i) / 32.0)));
        }
        return t;
    }();
};

// ==============================================================================
// Transient Pitch Envelope: P(t) = 2^((Tune + Punch * e^(-t/tau)) / 12)
// Evaluated via single-multiply discrete recurrence relation
// ==============================================================================
class TransientPitchEnvelope
{
public:
    TransientPitchEnvelope() noexcept = default;

    void prepare(double sampleRate) noexcept
    {
        sr = sampleRate > 0.0 ? sampleRate : 44100.0;
        reset();
    }

    void reset() noexcept
    {
        pitchEnvPhase = 0.0f;
        decayCoeff = 0.0f;
        baseRatio = 1.0f;
        punchSemitones = 0.0f;
    }

    void trigger(float tuneSemi, float punchSemi, float decaySeconds, double sourceSr = 44100.0) noexcept
    {
        punchSemitones = punchSemi;
        const double pitchRatioBase = std::pow(2.0, static_cast<double>(tuneSemi) / 12.0);
        baseRatio = static_cast<float>(pitchRatioBase * (sourceSr / sr));

        pitchEnvPhase = 1.0f;
        controlCounter = 0;
        if (decaySeconds > 0.0001f && punchSemi > 0.001f)
        {
            decayCoeff = static_cast<float>(std::exp(-1.0 / (static_cast<double>(decaySeconds) * sr)));
            currentMult = baseRatio * std::exp2f(punchSemitones / 12.0f);
        }
        else
        {
            decayCoeff = 0.0f;
            currentMult = baseRatio;
        }
    }

    /**
     * Sub-block (every 8 samples) pitch update avoiding per-sample std::exp2f calls.
     */
    inline float getNextPitchMultiplier() noexcept
    {
        if (punchSemitones == 0.0f || pitchEnvPhase <= 1e-6f)
        {
            pitchEnvPhase = 0.0f;
            return baseRatio;
        }

        if ((controlCounter & 7) == 0)
        {
            currentMult = baseRatio * std::exp2f((punchSemitones * pitchEnvPhase) / 12.0f);
        }
        ++controlCounter;
        pitchEnvPhase *= decayCoeff;
        return currentMult;
    }

    float getCurrentPhase() const noexcept { return pitchEnvPhase; }
    float getDecayCoeff() const noexcept { return decayCoeff; }
    float getBaseRatio() const noexcept { return baseRatio; }

private:
    double sr = 44100.0;
    float baseRatio = 1.0f;
    float currentMult = 1.0f;
    float punchSemitones = 0.0f;
    float pitchEnvPhase = 0.0f;
    float decayCoeff = 0.0f;
    uint32_t controlCounter = 0;
};

// ==============================================================================
// Sub-Sample Interpolation Helpers
// ==============================================================================
enum class InterpolationMode : uint8_t
{
    Linear = 0,
    Hermite = 1
};

inline float interpolateLinear(const float* data, int64_t bufferLen, double pos) noexcept
{
    const int64_t i0 = static_cast<int64_t>(pos);
    const float frac = static_cast<float>(pos - static_cast<double>(i0));
    const int64_t i1 = (i0 + 1 < bufferLen) ? i0 + 1 : i0;
    return data[i0] + frac * (data[i1] - data[i0]);
}

inline float interpolateHermite(const float* data, int64_t bufferLen, double pos) noexcept
{
    const int64_t i = static_cast<int64_t>(pos);
    const float f = static_cast<float>(pos - static_cast<double>(i));

    const int64_t idx0 = (i > 0) ? i - 1 : 0;
    const int64_t idx1 = i;
    const int64_t idx2 = (i + 1 < bufferLen) ? i + 1 : i;
    const int64_t idx3 = (i + 2 < bufferLen) ? i + 2 : idx2;

    const float x0 = data[idx0];
    const float x1 = data[idx1];
    const float x2 = data[idx2];
    const float x3 = data[idx3];

    const float c0 = x1;
    const float c1 = 0.5f * (x2 - x0);
    const float c2 = x0 - 2.5f * x1 + 2.0f * x2 - 0.5f * x3;
    const float c3 = 0.5f * (x3 - x0) + 1.5f * (x1 - x2);

    return ((c3 * f + c2) * f + c1) * f + c0;
}

// ==============================================================================
// BreakSliceVoice: Real-Time Safe Slice Playback Engine (Zero Heap Allocations)
// ==============================================================================
enum class SliceVoiceState : uint8_t
{
    Idle = 0,
    Playing,
    Choking
};

class BreakSliceVoice
{
public:
    BreakSliceVoice() noexcept = default;

    void prepare(double sampleRate) noexcept
    {
        sr = sampleRate > 0.0 ? sampleRate : 44100.0;
        pitchEnv.prepare(sr);
        reset();
    }

    void reset() noexcept
    {
        state = SliceVoiceState::Idle;
        pitchEnv.reset();
        activeBuffer = nullptr;
        totalBufferSamples = 0;
        channels = 1;
        startSample = 0;
        endSample = 0;
        sliceLength = 0;
        currentOffset = 0.0;
        renderedSamples = 0;
        chokeFadeRemaining = 0;
        isReverse = false;
        velocity = 1.0f;
        gain = 1.0f;
        pan = 0.0f;
        ampEnv = 1.0f;
        ampDecayCoeff = 1.0f;
        activeMidiNote = -1;
    }

    void stop() noexcept
    {
        state = SliceVoiceState::Idle;
        activeMidiNote = -1;
    }

    void startSlice(const float* const* channelData, int numChannels, int64_t bufferTotalSamples,
                    int64_t sliceStart, int64_t sliceEnd, bool reverse,
                    float tuneSemi, float punchSemi, float decaySec,
                    float noteVel, float sliceGain = 1.0f, float slicePan = 0.0f,
                    int midiNote = -1, double sourceSr = 44100.0,
                    int64_t startOffsetTrim = 0, float ampDecaySec = 0.0f) noexcept
    {
        if (channelData == nullptr || numChannels <= 0 || sliceStart < 0 || sliceEnd <= sliceStart || sliceEnd > bufferTotalSamples)
        {
            reset();
            return;
        }

        const int64_t maxTrim = std::max<int64_t>(0, (sliceEnd - sliceStart) - 32);
        const int64_t clampedTrim = std::clamp<int64_t>(startOffsetTrim, 0, maxTrim);
        const int64_t effectiveStart = sliceStart + clampedTrim;

        activeBuffer = channelData;
        totalBufferSamples = bufferTotalSamples;
        channels = numChannels;
        startSample = effectiveStart;
        endSample = sliceEnd;
        sliceLength = sliceEnd - effectiveStart;
        isReverse = reverse;
        velocity = noteVel;
        gain = sliceGain;
        pan = slicePan;
        ampEnv = 1.0f;
        if (ampDecaySec > 0.002f)
            ampDecayCoeff = static_cast<float>(std::exp(-4.605170186 / (static_cast<double>(ampDecaySec) * sr)));
        else
            ampDecayCoeff = 1.0f;
        const float clampedPan = std::max(-1.0f, std::min(1.0f, pan));
        constexpr float pi = 3.14159265358979323846f;
        const float panAngle = (clampedPan + 1.0f) * 0.25f * pi;
        cachedGainL = velocity * gain * std::cos(panAngle);
        cachedGainR = velocity * gain * std::sin(panAngle);
        activeMidiNote = midiNote;
        currentOffset = 0.0;
        renderedSamples = 0;
        chokeFadeRemaining = 0;
        state = SliceVoiceState::Playing;

        pitchEnv.trigger(tuneSemi, punchSemi, decaySec, sourceSr);
    }

    void startChoke(int fadeSamples = 32) noexcept
    {
        if (state == SliceVoiceState::Playing)
        {
            state = SliceVoiceState::Choking;
            chokeFadeSamples = std::max(1, std::min(fadeSamples, 32));
            chokeFadeRemaining = chokeFadeSamples;
        }
    }

    bool isActive() const noexcept { return state != SliceVoiceState::Idle; }
    SliceVoiceState getState() const noexcept { return state; }
    int64_t getRenderedSamples() const noexcept { return renderedSamples; }
    double getCurrentOffset() const noexcept { return currentOffset; }
    int getActiveMidiNote() const noexcept { return activeMidiNote; }

    inline void renderSample(float& outL, float& outR, InterpolationMode interp = InterpolationMode::Linear) noexcept
    {
        if (state == SliceVoiceState::Idle || activeBuffer == nullptr)
            return;

        // Check if slice offset reached end
        if (currentOffset >= static_cast<double>(sliceLength))
        {
            stop();
            return;
        }

        // Compute physical read position
        double readPos = 0.0;
        if (!isReverse)
        {
            readPos = static_cast<double>(startSample) + currentOffset;
        }
        else
        {
            readPos = static_cast<double>(endSample - 1) - currentOffset;
        }

        // Clamp readPos defensively within [startSample, endSample - 1]
        readPos = std::max(static_cast<double>(startSample),
                           std::min(readPos, static_cast<double>(endSample - 1)));

        // Sub-sample interpolation
        float sL = 0.0f;
        float sR = 0.0f;

        if (interp == InterpolationMode::Linear)
        {
            sL = interpolateLinear(activeBuffer[0], totalBufferSamples, readPos);
            sR = (channels > 1) ? interpolateLinear(activeBuffer[1], totalBufferSamples, readPos) : sL;
        }
        else
        {
            sL = interpolateHermite(activeBuffer[0], totalBufferSamples, readPos);
            sR = (channels > 1) ? interpolateHermite(activeBuffer[1], totalBufferSamples, readPos) : sL;
        }

        // 32-sample micro-fade gain
        float fadeGain = 1.0f;

        // 1. Onset micro-fade (first 32 rendered output samples)
        if (renderedSamples < kMicroFadeSamples)
        {
            fadeGain *= MicroFadeLookup::getGain(static_cast<int>(renderedSamples));
        }

        // 2. Choke fade-out (32 samples)
        if (state == SliceVoiceState::Choking)
        {
            fadeGain *= MicroFadeLookup::getGain(chokeFadeRemaining);
            --chokeFadeRemaining;
            if (chokeFadeRemaining <= 0)
            {
                stop();
            }
        }

        // 3. Slice boundary termination fade-out (last 32 source samples)
        const int64_t remainingSrcSamples = sliceLength - static_cast<int64_t>(currentOffset);
        if (remainingSrcSamples < static_cast<int64_t>(kMicroFadeSamples))
        {
            fadeGain *= MicroFadeLookup::getGain(static_cast<int>(remainingSrcSamples));
            if (remainingSrcSamples <= 1)
            {
                stop();
            }
        }

        // GDAW-003: Per-slice tight exponential amplitude decay envelope
        if (ampDecayCoeff < 1.0f)
        {
            fadeGain *= ampEnv;
            ampEnv *= ampDecayCoeff;
            if (ampEnv < 1.0e-4f)
                stop();
        }

        outL += sL * fadeGain * cachedGainL;
        outR += sR * fadeGain * cachedGainR;

        // Advance read pointer with transient pitch envelope
        const float pitchMult = pitchEnv.getNextPitchMultiplier();
        currentOffset += static_cast<double>(pitchMult);
        ++renderedSamples;
    }

private:
    double sr = 44100.0;
    SliceVoiceState state = SliceVoiceState::Idle;
    TransientPitchEnvelope pitchEnv;

    const float* const* activeBuffer = nullptr;
    int64_t totalBufferSamples = 0;
    int channels = 1;

    int64_t startSample = 0;
    int64_t endSample = 0;
    int64_t sliceLength = 0;
    double currentOffset = 0.0;
    int64_t renderedSamples = 0;

    int chokeFadeSamples = 32;
    int chokeFadeRemaining = 0;
    bool isReverse = false;
    float velocity = 1.0f;
    float gain = 1.0f;
    float pan = 0.0f;
    float cachedGainL = 0.70710678f;
    float cachedGainR = 0.70710678f;
    float ampEnv = 1.0f;
    float ampDecayCoeff = 1.0f;
    int activeMidiNote = -1;
};

// ==============================================================================
// SpectralBreakSlicer: Production Break Slicer & Amen Recycler
// ==============================================================================
class SpectralBreakSlicer
{
public:
    static constexpr size_t kMaxSlices = 16;
    static constexpr int kBaseMidiNote = 36; // C1
    static constexpr int kFftSize = 512;
    static constexpr int kHopSize = 128;
    static constexpr size_t kMaxVoices = 16;

    SpectralBreakSlicer() noexcept
    {
        resetSlices();
    }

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
            atomicSliceParams[i].isReverse.store(false, std::memory_order_relaxed);
            atomicSliceParams[i].pitchEnvAmount.store(0.0f, std::memory_order_relaxed);
            atomicSliceParams[i].pitchEnvDecaySec.store(0.035f, std::memory_order_relaxed);
            atomicSliceParams[i].gain.store(1.0f, std::memory_order_relaxed);
            atomicSliceParams[i].pan.store(0.0f, std::memory_order_relaxed);
        }
        totalAnalyzedSamples = 0;
        currentSampleRate = 44100.0;
        isAnalyzedFlag.store(false, std::memory_order_release);
    }

    void prepare(double sampleRate) noexcept
    {
        currentSampleRate = sampleRate > 0.0 ? sampleRate : 44100.0;
        for (auto& v : voices)
        {
            v.prepare(currentSampleRate);
        }
    }

    void reset() noexcept
    {
        for (auto& v : voices)
        {
            v.reset();
        }
    }

    /**
     * @brief In-place Cooley-Tukey Radix-2 Real FFT (512-point).
     * Operates purely on stack arrays with zero external dependencies and zero heap allocations.
     */
    static void computeFFT512(std::array<float, 512>& real, std::array<float, 512>& imag) noexcept
    {
        // 1. Bit reversal permutation
        int j = 0;
        for (int i = 0; i < 512 - 1; ++i)
        {
            if (i < j)
            {
                std::swap(real[i], real[j]);
                std::swap(imag[i], imag[j]);
            }
            int k = 256;
            while (k <= j)
            {
                j -= k;
                k >>= 1;
            }
            j += k;
        }

        // 2. Cooley-Tukey butterfly stages (9 stages for 2^9 = 512)
        for (int len = 2; len <= 512; len <<= 1)
        {
            const float angle = -2.0f * 3.14159265358979323846f / static_cast<float>(len);
            const float wlen_re = std::cos(angle);
            const float wlen_im = std::sin(angle);
            const int half = len >> 1;
            for (int i = 0; i < 512; i += len)
            {
                float w_re = 1.0f;
                float w_im = 0.0f;
                for (int k = 0; k < half; ++k)
                {
                    const float u_re = real[i + k];
                    const float u_im = imag[i + k];
                    const float v_re = real[i + k + half] * w_re - imag[i + k + half] * w_im;
                    const float v_im = real[i + k + half] * w_im + imag[i + k + half] * w_re;
                    real[i + k] = u_re + v_re;
                    imag[i + k] = u_im + v_im;
                    real[i + k + half] = u_re - v_re;
                    imag[i + k + half] = u_im - v_im;
                    const float next_w_re = w_re * wlen_re - w_im * wlen_im;
                    w_im = w_re * wlen_im + w_im * wlen_re;
                    w_re = next_w_re;
                }
            }
        }
    }

    /**
     * @brief Progressive multi-tier upward zero-crossing snapping (x[n-1] <= 0 < x[n]).
     * Searches progressively across radii 64 -> 128 -> 256 samples with cost-function optimization.
     */
    static int64_t snapToZeroCrossing(const float* channelData, int64_t candidateSample, int64_t totalSamples, int searchRadius = 64) noexcept
    {
        if (channelData == nullptr || totalSamples <= 2)
            return candidateSample;

        // Buffer start (Slice 0) already at or near zero
        if (candidateSample <= 0 && std::abs(channelData[0]) < 1e-4f)
            return 0;

        // Progressive multi-tier expansion: 64 -> 128 -> 256 samples
        const int radii[] = { searchRadius, searchRadius * 2, searchRadius * 4 };

        for (int radius : radii)
        {
            const int64_t start = std::max<int64_t>(1, candidateSample - radius);
            const int64_t end   = std::min<int64_t>(totalSamples - 2, candidateSample + radius);

            int64_t bestSample = -1;
            float bestMetric = 1e9f;

            for (int64_t i = start; i <= end; ++i)
            {
                // Upward zero crossing: x[i-1] <= 0 and x[i] > 0
                if (channelData[i - 1] <= 0.0f && channelData[i] > 0.0f)
                {
                    const float distNorm = static_cast<float>(std::abs(i - candidateSample)) / static_cast<float>(radius);
                    const float metric = std::abs(channelData[i]) + 0.02f * distNorm;
                    if (metric < bestMetric)
                    {
                        bestMetric = metric;
                        bestSample = i;
                    }
                }
            }

            if (bestSample != -1)
                return bestSample;
        }

        // Fallback: nearest absolute minimum value
        const int64_t start = std::max<int64_t>(1, candidateSample - searchRadius);
        const int64_t end   = std::min<int64_t>(totalSamples - 2, candidateSample + searchRadius);
        int64_t fallbackSample = candidateSample;
        float minAbs = 1e9f;

        for (int64_t i = start; i <= end; ++i)
        {
            if (std::abs(channelData[i]) < minAbs)
            {
                minAbs = std::abs(channelData[i]);
                fallbackSample = i;
            }
        }

        return fallbackSample;
    }

    /**
     * @brief Analyzes input PCM buffer and creates exactly 16 zero-crossing snapped slices.
     * Called on worker/sample-load thread.
     */
    bool analyze(const float* const* channelData, int numChannels, int64_t numSamples, double sampleRate)
    {
        if (channelData == nullptr || numChannels <= 0 || numSamples < 1024 || sampleRate <= 0.0)
            return false;

        std::lock_guard<std::mutex> analyzeLock(analyzeMutex);

        BreakAsset& draft = assetBuffers[writerAssetSlot];
        draft.valid = false;
        draft.totalSamples = numSamples;
        draft.sampleRate = sampleRate;
        draft.sampleData.resize(static_cast<size_t>(numChannels));
        draft.channelPointers.resize(static_cast<size_t>(numChannels));
        for (int c = 0; c < numChannels; ++c)
        {
            draft.sampleData[static_cast<size_t>(c)].assign(channelData[c], channelData[c] + numSamples);
            draft.channelPointers[static_cast<size_t>(c)] = draft.sampleData[static_cast<size_t>(c)].data();
        }

        totalAnalyzedSamples = numSamples;
        currentSampleRate = sampleRate;

        // 1. Build mono channel representation
        std::vector<float> mono(static_cast<size_t>(numSamples));
        if (numChannels == 1)
        {
            std::copy(channelData[0], channelData[0] + numSamples, mono.begin());
        }
        else
        {
            for (int64_t i = 0; i < numSamples; ++i)
                mono[static_cast<size_t>(i)] = 0.5f * (channelData[0][i] + channelData[1][i]);
        }

        // 2. Compute HFC Spectral Flux
        const int numFrames = static_cast<int>((numSamples - kFftSize) / kHopSize);
        if (numFrames < 4)
        {
            std::vector<int64_t> directOnsets = { 0 };
            partitionTo16Slices(directOnsets, std::vector<float>{ 1.0f }, mono.data(), numSamples, sampleRate, draft);
        }
        else
        {
            std::array<float, kFftSize> hann{};
            for (int i = 0; i < kFftSize; ++i)
                hann[static_cast<size_t>(i)] = 0.5f * (1.0f - std::cos(2.0f * 3.14159265358979323846f * i / (kFftSize - 1)));

            std::vector<float> onsetFunction(static_cast<size_t>(numFrames), 0.0f);
            std::vector<float> prevSpectrum(kFftSize / 2, 0.0f);
            std::array<float, kFftSize> fftReal{};
            std::array<float, kFftSize> fftImag{};

            float maxFlux = 0.0f;
            for (int m = 0; m < numFrames; ++m)
            {
                const int64_t offset = static_cast<int64_t>(m) * kHopSize;
                for (int i = 0; i < kFftSize; ++i)
                {
                    fftReal[static_cast<size_t>(i)] = mono[static_cast<size_t>(offset + i)] * hann[static_cast<size_t>(i)];
                    fftImag[static_cast<size_t>(i)] = 0.0f;
                }

                computeFFT512(fftReal, fftImag);

                float flux = 0.0f;
                for (int k = 1; k < kFftSize / 2; ++k)
                {
                    const float mag = std::sqrt(fftReal[static_cast<size_t>(k)] * fftReal[static_cast<size_t>(k)] +
                                                fftImag[static_cast<size_t>(k)] * fftImag[static_cast<size_t>(k)]);
                    const float diff = mag - prevSpectrum[static_cast<size_t>(k)];
                    if (diff > 0.0f)
                        flux += diff * static_cast<float>(k);
                    prevSpectrum[static_cast<size_t>(k)] = mag;
                }
                onsetFunction[static_cast<size_t>(m)] = flux;
                if (flux > maxFlux) maxFlux = flux;
            }

            // 3. Adaptive thresholding & peak picking
            const int W = 4;
            const int minRefractoryFrames = std::max(4, static_cast<int>(0.020 * sampleRate / kHopSize));
            std::vector<int64_t> detectedOnsets;
            std::vector<float> detectedStrengths;
            int lastOnsetFrame = -100;

            for (int m = W; m < numFrames - W; ++m)
            {
                float localSum = 0.0f;
                for (int j = -W; j <= W; ++j)
                    localSum += onsetFunction[static_cast<size_t>(m + j)];
                const float localAvg = localSum / (2 * W + 1);
                const float threshold = localAvg * 1.30f + 0.02f * maxFlux;

                if (onsetFunction[static_cast<size_t>(m)] > threshold &&
                    onsetFunction[static_cast<size_t>(m)] > onsetFunction[static_cast<size_t>(m - 1)] &&
                    onsetFunction[static_cast<size_t>(m)] >= onsetFunction[static_cast<size_t>(m + 1)])
                {
                    if (m - lastOnsetFrame >= minRefractoryFrames)
                    {
                        detectedOnsets.push_back(static_cast<int64_t>(m) * kHopSize);
                        detectedStrengths.push_back(onsetFunction[static_cast<size_t>(m)]);
                        lastOnsetFrame = m;
                    }
                    else if (!detectedOnsets.empty() && onsetFunction[static_cast<size_t>(m)] > onsetFunction[static_cast<size_t>(lastOnsetFrame)])
                    {
                        detectedOnsets.back() = static_cast<int64_t>(m) * kHopSize;
                        detectedStrengths.back() = onsetFunction[static_cast<size_t>(m)];
                        lastOnsetFrame = m;
                    }
                }
            }

            // 4. Ensure Slice 0 begins at sample 0
            if (detectedOnsets.empty() || detectedOnsets.front() > static_cast<int64_t>(sampleRate * 0.025))
            {
                detectedOnsets.insert(detectedOnsets.begin(), 0);
                detectedStrengths.insert(detectedStrengths.begin(), maxFlux > 0.0f ? maxFlux : 1.0f);
            }
            else
            {
                detectedOnsets.front() = 0;
            }

            // 5. Partition / Subdivide to guarantee exactly 16 slices
            partitionTo16Slices(detectedOnsets, detectedStrengths, mono.data(), numSamples, sampleRate, draft);
        }

        draft.valid = true;
        writerAssetSlot = assetMiddleAndDirty.exchange(static_cast<uint8_t>(writerAssetSlot | 0x80), std::memory_order_acq_rel) & 0x7F;
        isAnalyzedFlag.store(true, std::memory_order_release);
        return true;
    }

    const std::array<SliceInfo, kMaxSlices>& getSlices() const noexcept { return slices; }
    std::array<SliceInfo, kMaxSlices>& getSlices() noexcept { return slices; }

    void setSliceReverse(int sliceIndex, bool reverse) noexcept
    {
        if (sliceIndex >= 0 && sliceIndex < static_cast<int>(kMaxSlices))
        {
            slices[static_cast<size_t>(sliceIndex)].isReverse = reverse;
            atomicSliceParams[static_cast<size_t>(sliceIndex)].isReverse.store(reverse, std::memory_order_relaxed);
        }
    }

    void setSlicePitchEnv(int sliceIndex, float amountSemitones, float decaySec) noexcept
    {
        if (sliceIndex >= 0 && sliceIndex < static_cast<int>(kMaxSlices))
        {
            const float amt = std::max(0.0f, std::min(48.0f, amountSemitones));
            const float dec = std::max(0.001f, std::min(1.0f, decaySec));
            slices[static_cast<size_t>(sliceIndex)].pitchEnvAmount = amt;
            slices[static_cast<size_t>(sliceIndex)].pitchEnvDecaySec = dec;
            atomicSliceParams[static_cast<size_t>(sliceIndex)].pitchEnvAmount.store(amt, std::memory_order_relaxed);
            atomicSliceParams[static_cast<size_t>(sliceIndex)].pitchEnvDecaySec.store(dec, std::memory_order_relaxed);
        }
    }

    void setSliceGainPan(int sliceIndex, float gain, float pan) noexcept
    {
        if (sliceIndex >= 0 && sliceIndex < static_cast<int>(kMaxSlices))
        {
            const float g = std::max(0.0f, std::min(2.0f, gain));
            const float p = std::max(-1.0f, std::min(1.0f, pan));
            slices[static_cast<size_t>(sliceIndex)].gain = g;
            slices[static_cast<size_t>(sliceIndex)].pan = p;
            atomicSliceParams[static_cast<size_t>(sliceIndex)].gain.store(g, std::memory_order_relaxed);
            atomicSliceParams[static_cast<size_t>(sliceIndex)].pan.store(p, std::memory_order_relaxed);
        }
    }

    /**
     * GDAW-003: Source Direct per-slice micro-editor parameters (start trim, tight amp decay, micro-pitch).
     */
    void setSliceMicroEdit(int sliceIndex, int64_t startOffsetSamples, float ampDecaySec, float tuneSemitones) noexcept
    {
        if (sliceIndex >= 0 && sliceIndex < static_cast<int>(kMaxSlices))
        {
            const int64_t trim = std::max<int64_t>(0, startOffsetSamples);
            const float dec = std::clamp(ampDecaySec, 0.0f, 4.0f);
            const float tune = std::clamp(tuneSemitones, -24.0f, 24.0f);
            auto& s = slices[static_cast<size_t>(sliceIndex)];
            auto& a = atomicSliceParams[static_cast<size_t>(sliceIndex)];
            s.startOffsetSamples = trim;
            s.ampDecaySec = dec;
            s.tuneSemitones = tune;
            a.startOffsetSamples.store(trim, std::memory_order_relaxed);
            a.ampDecaySec.store(dec, std::memory_order_relaxed);
            a.tuneSemitones.store(tune, std::memory_order_relaxed);
        }
    }

    /**
     * GDAW-003: Phase Camouflage bus sculpting (HPF to clear Kick/Sub mud + mono fold for punch).
     */
    void setPhaseCamouflage(float hpfHzVal, float monoFoldVal) noexcept
    {
        camouflageHpfHz.store(std::clamp(hpfHzVal, 0.0f, 450.0f), std::memory_order_relaxed);
        camouflageMonoFold.store(std::clamp(monoFoldVal, 0.0f, 1.0f), std::memory_order_relaxed);
    }

    /**
     * GDAW-004: Vintage Akai S950 / S3000XL sampler coloration output stage.
     */
    void setVintageSamplerMode(VintageSamplerMode mode, float rateHz = 22050.0f, float cutoffHz = 9800.0f, float resonance = 0.35f) noexcept
    {
        vintageSampler.setMode(mode);
        vintageSampler.setCustomParams(rateHz, cutoffHz, resonance);
    }

    VintageSamplerMode getVintageSamplerMode() const noexcept { return vintageSampler.getMode(); }

    bool isAnalyzed() const noexcept { return isAnalyzedFlag.load(std::memory_order_acquire); }
    int64_t getTotalSamples() const noexcept { return totalAnalyzedSamples; }

    void noteOn(int midiChannel, int midiNoteNumber, float velocity) noexcept
    {
        if (midiChannel != 12)
            return;

        if (midiNoteNumber < kBaseMidiNote || midiNoteNumber >= kBaseMidiNote + static_cast<int>(kMaxSlices))
            return;

        syncAudioAssetOnAudioThread();
        const BreakAsset& asset = assetBuffers[readerAssetSlot];
        if (!asset.valid || asset.channelPointers.empty() || asset.channelPointers[0] == nullptr)
            return;

        const size_t sliceIdx = static_cast<size_t>(midiNoteNumber - kBaseMidiNote);
        const auto& bounds = asset.sliceBounds[sliceIdx];
        const auto& dyn = atomicSliceParams[sliceIdx];

        for (auto& v : voices)
        {
            if (v.isActive())
                v.startChoke(kMicroFadeSamples);
        }

        BreakSliceVoice* targetVoice = nullptr;
        for (auto& v : voices)
        {
            if (!v.isActive())
            {
                targetVoice = &v;
                break;
            }
        }

        if (targetVoice == nullptr)
        {
            for (auto& v : voices)
            {
                if (v.getState() == SliceVoiceState::Choking)
                {
                    targetVoice = &v;
                    break;
                }
            }
            if (targetVoice == nullptr)
                targetVoice = &voices[0];
        }

        targetVoice->startSlice(asset.channelPointers.data(),
                                static_cast<int>(asset.channelPointers.size()),
                                asset.totalSamples,
                                bounds.startSample,
                                bounds.endSample,
                                dyn.isReverse.load(std::memory_order_relaxed),
                                dyn.tuneSemitones.load(std::memory_order_relaxed),
                                dyn.pitchEnvAmount.load(std::memory_order_relaxed),
                                dyn.pitchEnvDecaySec.load(std::memory_order_relaxed),
                                velocity,
                                dyn.gain.load(std::memory_order_relaxed),
                                dyn.pan.load(std::memory_order_relaxed),
                                midiNoteNumber,
                                asset.sampleRate,
                                dyn.startOffsetSamples.load(std::memory_order_relaxed),
                                dyn.ampDecaySec.load(std::memory_order_relaxed));
    }

    void noteOff(int midiChannel, int midiNoteNumber) noexcept
    {
        juce_ignoreUnused(midiChannel, midiNoteNumber);
    }

    void allNotesOff() noexcept
    {
        for (auto& v : voices)
            v.stop();
    }

    /**
     * Inverted voice-outer loop order with hoisted L/R write pointers.
     * Skips all idle voices in 16 branches instead of numSamples * 16 branches.
     */
    void renderNextBlock(float* const* outChannels, int numChannels, int startSample, int numSamples,
                         InterpolationMode interp = InterpolationMode::Linear) noexcept
    {
        if (outChannels == nullptr || numChannels <= 0 || numSamples <= 0)
            return;

        syncAudioAssetOnAudioThread();

        float* outL = outChannels[0] + startSample;
        float* outR = (numChannels > 1) ? (outChannels[1] + startSample) : nullptr;

        for (auto& v : voices)
        {
            if (!v.isActive())
                continue;

            if (outR != nullptr)
            {
                for (int i = 0; i < numSamples; ++i)
                {
                    float sL = 0.0f;
                    float sR = 0.0f;
                    v.renderSample(sL, sR, interp);
                    outL[i] += sL;
                    outR[i] += sR;
                }
            }
            else
            {
                for (int i = 0; i < numSamples; ++i)
                {
                    float sL = 0.0f;
                    float sR = 0.0f;
                    v.renderSample(sL, sR, interp);
                    outL[i] += sL;
                }
            }
        }

        // GDAW-003 & GDAW-004: Post-voice Phase Camouflage (HPF + Mono Fold) & Akai Vintage Sampler Stage
        const float hpfHz = camouflageHpfHz.load(std::memory_order_relaxed);
        const float monoFold = camouflageMonoFold.load(std::memory_order_relaxed);
        const bool useHpf = hpfHz > 15.0f;
        const bool useMono = monoFold > 1.0e-4f && outR != nullptr;
        const bool useVintage = vintageSampler.getMode() != VintageSamplerMode::Bypass;

        if (useHpf || useMono || useVintage)
        {
            const float hpfAlpha = useHpf
                ? std::clamp(static_cast<float>(1.0 - std::exp(-6.283185307179586 * static_cast<double>(hpfHz) / std::max(8000.0, currentSampleRate))), 0.001f, 0.99f)
                : 0.0f;

            for (int i = 0; i < numSamples; ++i)
            {
                float sL = outL[i];
                float sR = (outR != nullptr) ? outR[i] : sL;

                if (useHpf)
                {
                    camoLpL += hpfAlpha * (sL - camoLpL);
                    camoLpR += hpfAlpha * (sR - camoLpR);
                    sL -= camoLpL;
                    sR -= camoLpR;
                }

                if (useMono)
                {
                    const float mid = 0.5f * (sL + sR);
                    sL = sL + monoFold * (mid - sL);
                    sR = sR + monoFold * (mid - sR);
                }

                if (useVintage)
                {
                    vintageSampler.processStereo(sL, sR);
                }

                outL[i] = std::isfinite(sL) ? sL : 0.0f;
                if (outR != nullptr)
                    outR[i] = std::isfinite(sR) ? sR : 0.0f;
            }
        }
    }

    template <typename AudioBufferType>
    void renderNextBlock(AudioBufferType& buffer, int startSample, int numSamples,
                         InterpolationMode interp = InterpolationMode::Linear) noexcept
    {
        if (buffer.getNumChannels() <= 0 || numSamples <= 0)
            return;

        renderNextBlock(buffer.getArrayOfWritePointers(), buffer.getNumChannels(), startSample, numSamples, interp);
    }

    size_t getActiveVoiceCount() const noexcept
    {
        size_t count = 0;
        for (const auto& v : voices)
        {
            if (v.isActive()) ++count;
        }
        return count;
    }

private:
    struct BreakAsset
    {
        struct SliceBounds
        {
            int64_t startSample = 0;
            int64_t endSample = 0;
            int64_t lengthSamples = 0;
            float peakEnergy = 0.0f;
        };

        std::vector<std::vector<float>> sampleData;
        std::vector<const float*> channelPointers;
        std::array<SliceBounds, kMaxSlices> sliceBounds{};
        int64_t totalSamples = 0;
        double sampleRate = 44100.0;
        bool valid = false;
    };

    struct AtomicSliceParams
    {
        std::atomic<bool> isReverse{false};
        std::atomic<float> pitchEnvAmount{0.0f};
        std::atomic<float> pitchEnvDecaySec{0.035f};
        std::atomic<float> gain{1.0f};
        std::atomic<float> pan{0.0f};
        std::atomic<int64_t> startOffsetSamples{0};
        std::atomic<float> ampDecaySec{0.0f};
        std::atomic<float> tuneSemitones{0.0f};
    };

    void syncAudioAssetOnAudioThread() noexcept
    {
        if (assetMiddleAndDirty.load(std::memory_order_acquire) & 0x80)
        {
            // Stop voices BEFORE swapping slot so no voice retains raw pointers to reclaimed PCM buffers
            for (auto& v : voices)
                v.stop();
            readerAssetSlot = assetMiddleAndDirty.exchange(readerAssetSlot, std::memory_order_acq_rel) & 0x7F;
        }
    }

    static void juce_ignoreUnused(...) noexcept {}

    void partitionTo16Slices(const std::vector<int64_t>& initialOnsets,
                             const std::vector<float>& strengths,
                             const float* monoData,
                             int64_t totalSamples,
                             double sampleRate,
                             BreakAsset& outAsset)
    {
        std::vector<int64_t> onsets = initialOnsets;
        if (onsets.empty() || onsets.front() != 0)
        {
            onsets.insert(onsets.begin(), 0);
        }

        // --- Case 1: K > 16 (Salience & Refractory Pruning) ---
        if (onsets.size() > kMaxSlices)
        {
            struct Candidate {
                int64_t sample;
                float strength;
            };

            std::vector<Candidate> candidates;
            for (size_t i = 1; i < onsets.size(); ++i)
            {
                const float s = (i < strengths.size()) ? strengths[i] : 1.0f;
                candidates.push_back({ onsets[i], s });
            }

            std::sort(candidates.begin(), candidates.end(), [](const Candidate& a, const Candidate& b) {
                return a.strength > b.strength;
            });

            std::vector<int64_t> selectedOnsets = { 0 };
            const int64_t refractorySamples = static_cast<int64_t>(sampleRate * 0.025);

            // Pass 1: Strict refractory spacing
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

            // Pass 2: Relaxed refractory spacing (10ms)
            if (selectedOnsets.size() < kMaxSlices)
            {
                const int64_t relaxedSamples = static_cast<int64_t>(sampleRate * 0.010);
                for (const auto& c : candidates)
                {
                    if (selectedOnsets.size() == kMaxSlices) break;

                    bool tooClose = false;
                    for (auto s : selectedOnsets)
                    {
                        if (std::abs(c.sample - s) < relaxedSamples)
                        {
                            tooClose = true;
                            break;
                        }
                    }
                    if (!tooClose)
                        selectedOnsets.push_back(c.sample);
                }
            }

            // Pass 3: Minimum slice length (32 samples)
            if (selectedOnsets.size() < kMaxSlices)
            {
                for (const auto& c : candidates)
                {
                    if (selectedOnsets.size() == kMaxSlices) break;

                    bool tooClose = false;
                    for (auto s : selectedOnsets)
                    {
                        if (std::abs(c.sample - s) < 32)
                        {
                            tooClose = true;
                            break;
                        }
                    }
                    if (!tooClose)
                        selectedOnsets.push_back(c.sample);
                }
            }

            onsets = selectedOnsets;
        }

        // --- Case 2: K < 16 (Greedy Longest-Slice Bisection) ---
        while (onsets.size() < kMaxSlices)
        {
            std::sort(onsets.begin(), onsets.end());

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
            int64_t snappedMid = snapToZeroCrossing(monoData, midPoint, totalSamples, radius);

            // Boundary guard: ensure at least 32 samples separation
            if (snappedMid <= onsets[maxIdx] + 32 || snappedMid >= nextSample - 32)
                snappedMid = midPoint;

            onsets.insert(onsets.begin() + maxIdx + 1, snappedMid);
        }

        // Sort chronologically and clamp size to exactly 16
        std::sort(onsets.begin(), onsets.end());
        if (onsets.size() > kMaxSlices)
            onsets.resize(kMaxSlices);

        // Snap all non-zero onsets to upward zero crossings
        for (size_t i = 1; i < onsets.size(); ++i)
        {
            const int64_t prev = onsets[i - 1];
            const int64_t next = (i + 1 < onsets.size()) ? onsets[i + 1] : totalSamples;
            const int64_t maxRadius = std::min<int64_t>(64, (next - onsets[i]) / 4);

            const int64_t snapped = snapToZeroCrossing(monoData, onsets[i], totalSamples, static_cast<int>(maxRadius));
            if (snapped > prev + 16 && snapped < next - 16)
                onsets[i] = snapped;
        }

        // Build 16 slice descriptors + immutable audio-thread slice bounds
        for (size_t i = 0; i < kMaxSlices; ++i)
        {
            slices[i].index = static_cast<int>(i);
            slices[i].midiNote = kBaseMidiNote + static_cast<int>(i);
            slices[i].startSample = onsets[i];
            slices[i].endSample = (i + 1 < kMaxSlices) ? onsets[i + 1] : totalSamples;
            slices[i].lengthSamples = slices[i].endSample - slices[i].startSample;

            assert(slices[i].lengthSamples > 0);

            float peak = 0.0f;
            for (int64_t s = slices[i].startSample; s < slices[i].endSample; ++s)
            {
                const float absVal = std::abs(monoData[s]);
                if (absVal > peak) peak = absVal;
            }
            slices[i].peakEnergy = std::min(1.0f, peak);

            slices[i].isReverse = false;
            slices[i].pitchEnvAmount = 0.0f;
            slices[i].pitchEnvDecaySec = 0.035f;
            slices[i].gain = 1.0f;
            slices[i].pan = 0.0f;

            atomicSliceParams[i].isReverse.store(false, std::memory_order_relaxed);
            atomicSliceParams[i].pitchEnvAmount.store(0.0f, std::memory_order_relaxed);
            atomicSliceParams[i].pitchEnvDecaySec.store(0.035f, std::memory_order_relaxed);
            atomicSliceParams[i].gain.store(1.0f, std::memory_order_relaxed);
            atomicSliceParams[i].pan.store(0.0f, std::memory_order_relaxed);

            outAsset.sliceBounds[i].startSample = slices[i].startSample;
            outAsset.sliceBounds[i].endSample = slices[i].endSample;
            outAsset.sliceBounds[i].lengthSamples = slices[i].lengthSamples;
            outAsset.sliceBounds[i].peakEnergy = slices[i].peakEnergy;
        }
    }

    std::array<SliceInfo, kMaxSlices> slices{};
    std::array<AtomicSliceParams, kMaxSlices> atomicSliceParams{};
    std::array<BreakAsset, 3> assetBuffers{};
    alignas(64) std::atomic<uint8_t> assetMiddleAndDirty{1};
    uint8_t writerAssetSlot = 2;
    uint8_t readerAssetSlot = 0;
    std::mutex analyzeMutex;

    std::array<BreakSliceVoice, kMaxVoices> voices{};
    int64_t totalAnalyzedSamples = 0;
    double currentSampleRate = 44100.0;
    std::atomic<bool> isAnalyzedFlag{false};

    // GDAW-003 & GDAW-004: Phase Camouflage + Vintage Sampler State
    std::atomic<float> camouflageHpfHz{0.0f};
    std::atomic<float> camouflageMonoFold{0.0f};
    float camoLpL{0.0f};
    float camoLpR{0.0f};
    AkaiSamplerStage vintageSampler;
};

} // namespace DSGNRG::DSP
