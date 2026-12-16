#pragma once

#include <JuceHeader.h>
#include <algorithm>
#include <atomic>
#include <cmath>

namespace DSGNRG::DSP
{

/**
 * Zero-allocation, real-time safe 4-band stereo Channel Strip EQ + Phase Invert (Ø)
 * inspired by Logic Pro Channel EQ and REAPER Track Channel Strips.
 * Bands: HPF (20-400Hz), Low Shelf (40-300Hz), Mid Bell (200-6000Hz), High Shelf (2000-16000Hz).
 */
class ChannelStripEq
{
public:
    struct BiquadState
    {
        float b0{1.0f}, b1{0.0f}, b2{0.0f}, a1{0.0f}, a2{0.0f};
        float tb0{1.0f}, tb1{0.0f}, tb2{0.0f}, ta1{0.0f}, ta2{0.0f};
        float db0{0.0f}, db1{0.0f}, db2{0.0f}, da1{0.0f}, da2{0.0f};
        int smoothRemaining{0};
        float z1L{0.0f}, z2L{0.0f}, z1R{0.0f}, z2R{0.0f};

        void reset() noexcept
        {
            z1L = z2L = z1R = z2R = 0.0f;
            smoothRemaining = 0;
        }

        void setTargetCoeffs(float nb0, float nb1, float nb2, float na1, float na2, bool immediate = false) noexcept
        {
            tb0 = nb0; tb1 = nb1; tb2 = nb2; ta1 = na1; ta2 = na2;
            if (immediate)
            {
                b0 = nb0; b1 = nb1; b2 = nb2; a1 = na1; a2 = na2;
                smoothRemaining = 0;
            }
            else
            {
                constexpr int kSmoothSamples = 64;
                constexpr float kInvSmooth = 1.0f / static_cast<float>(kSmoothSamples);
                db0 = (tb0 - b0) * kInvSmooth;
                db1 = (tb1 - b1) * kInvSmooth;
                db2 = (tb2 - b2) * kInvSmooth;
                da1 = (ta1 - a1) * kInvSmooth;
                da2 = (ta2 - a2) * kInvSmooth;
                smoothRemaining = kSmoothSamples;
            }
        }

        inline void stepSmoothing() noexcept
        {
            if (smoothRemaining > 0)
            {
                b0 += db0; b1 += db1; b2 += db2; a1 += da1; a2 += da2;
                if (--smoothRemaining == 0)
                {
                    b0 = tb0; b1 = tb1; b2 = tb2; a1 = ta1; a2 = ta2;
                }
            }
        }

        inline float processSample(float x, float& z1, float& z2) noexcept
        {
            if (!std::isfinite(x)) return 0.0f;
            const float y = b0 * x + z1;
            z1 = b1 * x - a1 * y + z2;
            z2 = b2 * x - a2 * y;
            if (!std::isfinite(y))
            {
                z1 = z2 = 0.0f;
                return 0.0f;
            }
            return y;
        }
    };

    void prepare(double sr) noexcept
    {
        sampleRate = (sr > 0.0) ? sr : 44100.0;
        reset();
        coeffsDirty.store(true, std::memory_order_release);
        updateCoefficientsIfNeeded(true);
    }

    void reset() noexcept
    {
        hpf.reset();
        lowShelf.reset();
        midBell.reset();
        highShelf.reset();
    }

    void setEnabled(bool on) noexcept { enabled.store(on, std::memory_order_release); }
    void setPhaseInvert(bool inv) noexcept { phaseInvert.store(inv, std::memory_order_release); }
    void setMono(bool mono) noexcept { monoSum.store(mono, std::memory_order_release); }
    void setHpf(bool on, float freqHz) noexcept
    {
        hpfEnabled.store(on, std::memory_order_relaxed);
        hpfFreq.store(juce::jlimit(20.0f, 400.0f, freqHz), std::memory_order_relaxed);
        coeffsDirty.store(true, std::memory_order_release);
    }
    void setLowShelf(float freqHz, float gainDb) noexcept
    {
        lowFreq.store(juce::jlimit(40.0f, 300.0f, freqHz), std::memory_order_relaxed);
        lowGainDb.store(juce::jlimit(-18.0f, 18.0f, gainDb), std::memory_order_relaxed);
        coeffsDirty.store(true, std::memory_order_release);
    }
    void setMidBell(float freqHz, float gainDb, float q) noexcept
    {
        midFreq.store(juce::jlimit(200.0f, 6000.0f, freqHz), std::memory_order_relaxed);
        midGainDb.store(juce::jlimit(-18.0f, 18.0f, gainDb), std::memory_order_relaxed);
        midQ.store(juce::jlimit(0.3f, 8.0f, q), std::memory_order_relaxed);
        coeffsDirty.store(true, std::memory_order_release);
    }
    void setHighShelf(float freqHz, float gainDb) noexcept
    {
        highFreq.store(juce::jlimit(2000.0f, 16000.0f, freqHz), std::memory_order_relaxed);
        highGainDb.store(juce::jlimit(-18.0f, 18.0f, gainDb), std::memory_order_relaxed);
        coeffsDirty.store(true, std::memory_order_release);
    }

    /**
     * Real-Time Audio Thread (Zero Locks, Zero Heap Allocations):
     * Processes stereo buffer in-place with active Channel EQ bands and Phase Invert (Ø).
     */
    void processBlock(juce::AudioBuffer<float>& buffer, int numSamples) noexcept
    {
        const bool eqOn = enabled.load(std::memory_order_acquire);
        const bool invert = phaseInvert.load(std::memory_order_acquire);
        const bool isMono = monoSum.load(std::memory_order_acquire);
        if ((!eqOn && !invert && !isMono) || numSamples <= 0 || buffer.getNumChannels() <= 0)
            return;

        if (eqOn)
            updateCoefficientsIfNeeded();

        const bool useHpf = eqOn && hpfEnabled.load(std::memory_order_relaxed);
        const bool useLow = eqOn && std::abs(lowGainDb.load(std::memory_order_relaxed)) > 0.05f;
        const bool useMid = eqOn && std::abs(midGainDb.load(std::memory_order_relaxed)) > 0.05f;
        const bool useHigh = eqOn && std::abs(highGainDb.load(std::memory_order_relaxed)) > 0.05f;

        float* chL = buffer.getWritePointer(0);
        float* chR = (buffer.getNumChannels() > 1) ? buffer.getWritePointer(1) : nullptr;
        const float phaseSign = invert ? -1.0f : 1.0f;

        for (int i = 0; i < numSamples; ++i)
        {
            if (useHpf)  hpf.stepSmoothing();
            if (useLow)  lowShelf.stepSmoothing();
            if (useMid)  midBell.stepSmoothing();
            if (useHigh) highShelf.stepSmoothing();

            float sL = chL[i] * phaseSign;
            if (useHpf)  sL = hpf.processSample(sL, hpf.z1L, hpf.z2L);
            if (useLow)  sL = lowShelf.processSample(sL, lowShelf.z1L, lowShelf.z2L);
            if (useMid)  sL = midBell.processSample(sL, midBell.z1L, midBell.z2L);
            if (useHigh) sL = highShelf.processSample(sL, highShelf.z1L, highShelf.z2L);
            chL[i] = sL;

            if (chR != nullptr)
            {
                float sR = chR[i] * phaseSign;
                if (useHpf)  sR = hpf.processSample(sR, hpf.z1R, hpf.z2R);
                if (useLow)  sR = lowShelf.processSample(sR, lowShelf.z1R, lowShelf.z2R);
                if (useMid)  sR = midBell.processSample(sR, midBell.z1R, midBell.z2R);
                if (useHigh) sR = highShelf.processSample(sR, highShelf.z1R, highShelf.z2R);
                if (isMono)
                {
                    const float m = 0.5f * (sL + sR);
                    chL[i] = m;
                    chR[i] = m;
                }
                else
                {
                    chR[i] = sR;
                }
            }
        }
    }

private:
    void updateCoefficientsIfNeeded(bool immediate = false) noexcept
    {
        if (!coeffsDirty.exchange(false, std::memory_order_acq_rel))
            return;

        const double sr = std::max(8000.0, sampleRate);
        constexpr double kPi = 3.14159265358979323846;

        // 1. 2nd-order Butterworth HPF
        {
            const double f0 = juce::jlimit(20.0, sr * 0.45, static_cast<double>(hpfFreq.load(std::memory_order_relaxed)));
            const double w0 = 2.0 * kPi * f0 / sr;
            const double cosW = std::cos(w0);
            const double alpha = std::sin(w0) / (2.0 * 0.70710678);
            const double a0 = 1.0 + alpha;
            const float nb0 = static_cast<float>(((1.0 + cosW) * 0.5) / a0);
            hpf.setTargetCoeffs(
                nb0,
                static_cast<float>((-(1.0 + cosW)) / a0),
                nb0,
                static_cast<float>((-2.0 * cosW) / a0),
                static_cast<float>((1.0 - alpha) / a0),
                immediate);
        }

        // 2. Low Shelf
        {
            const double f0 = juce::jlimit(40.0, sr * 0.45, static_cast<double>(lowFreq.load(std::memory_order_relaxed)));
            const double db = static_cast<double>(lowGainDb.load(std::memory_order_relaxed));
            const double A = std::pow(10.0, db / 40.0);
            const double w0 = 2.0 * kPi * f0 / sr;
            const double cosW = std::cos(w0);
            const double alpha = std::sin(w0) / 2.0 * std::sqrt(2.0);
            const double twoSqrtAAlpha = 2.0 * std::sqrt(A) * alpha;
            const double a0 = (A + 1.0) + (A - 1.0) * cosW + twoSqrtAAlpha;
            lowShelf.setTargetCoeffs(
                static_cast<float>((A * ((A + 1.0) - (A - 1.0) * cosW + twoSqrtAAlpha)) / a0),
                static_cast<float>((2.0 * A * ((A - 1.0) - (A + 1.0) * cosW)) / a0),
                static_cast<float>((A * ((A + 1.0) - (A - 1.0) * cosW - twoSqrtAAlpha)) / a0),
                static_cast<float>((-2.0 * ((A - 1.0) + (A + 1.0) * cosW)) / a0),
                static_cast<float>(((A + 1.0) + (A - 1.0) * cosW - twoSqrtAAlpha) / a0),
                immediate);
        }

        // 3. Mid Peaking Bell
        {
            const double f0 = juce::jlimit(200.0, sr * 0.45, static_cast<double>(midFreq.load(std::memory_order_relaxed)));
            const double db = static_cast<double>(midGainDb.load(std::memory_order_relaxed));
            const double Q = std::max(0.3, static_cast<double>(midQ.load(std::memory_order_relaxed)));
            const double A = std::pow(10.0, db / 40.0);
            const double w0 = 2.0 * kPi * f0 / sr;
            const double cosW = std::cos(w0);
            const double alpha = std::sin(w0) / (2.0 * Q);
            const double a0 = 1.0 + alpha / A;
            midBell.setTargetCoeffs(
                static_cast<float>((1.0 + alpha * A) / a0),
                static_cast<float>((-2.0 * cosW) / a0),
                static_cast<float>((1.0 - alpha * A) / a0),
                static_cast<float>((-2.0 * cosW) / a0),
                static_cast<float>((1.0 - alpha / A) / a0),
                immediate);
        }

        // 4. High Shelf
        {
            const double f0 = juce::jlimit(2000.0, sr * 0.45, static_cast<double>(highFreq.load(std::memory_order_relaxed)));
            const double db = static_cast<double>(highGainDb.load(std::memory_order_relaxed));
            const double A = std::pow(10.0, db / 40.0);
            const double w0 = 2.0 * kPi * f0 / sr;
            const double cosW = std::cos(w0);
            const double alpha = std::sin(w0) / 2.0 * std::sqrt(2.0);
            const double twoSqrtAAlpha = 2.0 * std::sqrt(A) * alpha;
            const double a0 = (A + 1.0) - (A - 1.0) * cosW + twoSqrtAAlpha;
            highShelf.setTargetCoeffs(
                static_cast<float>((A * ((A + 1.0) + (A - 1.0) * cosW + twoSqrtAAlpha)) / a0),
                static_cast<float>((-2.0 * A * ((A - 1.0) + (A + 1.0) * cosW)) / a0),
                static_cast<float>((A * ((A + 1.0) + (A - 1.0) * cosW - twoSqrtAAlpha)) / a0),
                static_cast<float>((2.0 * ((A - 1.0) - (A + 1.0) * cosW)) / a0),
                static_cast<float>(((A + 1.0) - (A - 1.0) * cosW - twoSqrtAAlpha) / a0),
                immediate);
        }
    }

    double sampleRate{44100.0};
    std::atomic<bool> enabled{true};
    std::atomic<bool> phaseInvert{false};
    std::atomic<bool> monoSum{false};
    std::atomic<bool> hpfEnabled{false};
    std::atomic<float> hpfFreq{30.0f};
    std::atomic<float> lowFreq{100.0f};
    std::atomic<float> lowGainDb{0.0f};
    std::atomic<float> midFreq{1000.0f};
    std::atomic<float> midGainDb{0.0f};
    std::atomic<float> midQ{1.0f};
    std::atomic<float> highFreq{8000.0f};
    std::atomic<float> highGainDb{0.0f};
    std::atomic<bool> coeffsDirty{true};

    BiquadState hpf, lowShelf, midBell, highShelf;
};

} // namespace DSGNRG::DSP
