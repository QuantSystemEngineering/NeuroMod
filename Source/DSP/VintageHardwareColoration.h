#pragma once

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>

namespace DSGNRG::DSP
{

/**
 * GDAW-004: Zero-allocation, RT-safe Vintage Sampler Coloration Stage (Akai S950 / S3000XL).
 *
 * Modes:
 *  - Bypass  (0): Bit-transparent pass-through.
 *  - S950    (1): 12-bit quantization + variable sample-rate ZOH aliasing + resonant 12 dB/oct LP filter.
 *  - S3000XL (2): 16-bit crisp punch + 32 kHz internal sample rate + gentle warm LP roll-off.
 */
enum class VintageSamplerMode : uint8_t
{
    Bypass = 0,
    S950 = 1,
    S3000XL = 2
};

class AkaiSamplerStage
{
public:
    AkaiSamplerStage() noexcept = default;

    void prepare(double sr) noexcept
    {
        sampleRate = (sr > 1000.0) ? sr : 44100.0;
        reset();
    }

    void reset() noexcept
    {
        holdPhase = 0.0f;
        heldL = 0.0f;
        heldR = 0.0f;
        lp1L = lp2L = 0.0f;
        lp1R = lp2R = 0.0f;
    }

    void setMode(VintageSamplerMode m) noexcept
    {
        mode.store(static_cast<uint8_t>(m), std::memory_order_relaxed);
    }

    VintageSamplerMode getMode() const noexcept
    {
        return static_cast<VintageSamplerMode>(mode.load(std::memory_order_relaxed));
    }

    void setCustomParams(float targetRateHzVal, float cutoffHzVal, float resonanceVal) noexcept
    {
        customRateHz.store(std::clamp(targetRateHzVal, 8000.0f, 48000.0f), std::memory_order_relaxed);
        customCutoffHz.store(std::clamp(cutoffHzVal, 1200.0f, 20000.0f), std::memory_order_relaxed);
        customResonance.store(std::clamp(resonanceVal, 0.0f, 0.85f), std::memory_order_relaxed);
    }

    /**
     * Processes stereo pair in-place. Zero allocations, zero locks.
     */
    inline void processStereo(float& L, float& R) noexcept
    {
        const auto m = getMode();
        if (m == VintageSamplerMode::Bypass)
            return;

        const bool isS950 = (m == VintageSamplerMode::S950);
        const float targetRate = isS950
            ? std::min(static_cast<float>(sampleRate), customRateHz.load(std::memory_order_relaxed))
            : std::min(static_cast<float>(sampleRate), 32000.0f);
        const float quantSteps = isS950 ? 2048.0f : 32768.0f; // 12-bit signed vs 16-bit signed
        const float cutoffHz = isS950
            ? customCutoffHz.load(std::memory_order_relaxed)
            : 13500.0f;
        const float res = isS950 ? customResonance.load(std::memory_order_relaxed) : 0.12f;

        // 1. Variable internal sample-rate Zero-Order Hold (pre-LPF aliasing)
        const float stepInc = std::clamp(targetRate / static_cast<float>(sampleRate), 0.1f, 1.0f);
        holdPhase += stepInc;
        if (holdPhase >= 1.0f)
        {
            holdPhase -= 1.0f;
            heldL = std::round(std::clamp(L, -1.0f, 1.0f) * quantSteps) / quantSteps;
            heldR = std::round(std::clamp(R, -1.0f, 1.0f) * quantSteps) / quantSteps;
        }

        // 2. 12 dB/oct resonant one-pole cascade LP filter (Akai DAC warmth)
        const float alpha = std::clamp(
            static_cast<float>(1.0 - std::exp(-6.283185307179586 * static_cast<double>(cutoffHz) / sampleRate)),
            0.01f, 0.99f);
        const float fb = res * 0.65f;

        const float inL = heldL - fb * (lp2L - heldL);
        lp1L += alpha * (inL - lp1L);
        lp2L += alpha * (lp1L - lp2L);

        const float inR = heldR - fb * (lp2R - heldR);
        lp1R += alpha * (inR - lp1R);
        lp2R += alpha * (lp1R - lp2R);

        L = std::isfinite(lp2L) ? lp2L : 0.0f;
        R = std::isfinite(lp2R) ? lp2R : 0.0f;
    }

private:
    double sampleRate = 44100.0;
    std::atomic<uint8_t> mode{ static_cast<uint8_t>(VintageSamplerMode::Bypass) };
    std::atomic<float> customRateHz{ 22050.0f };
    std::atomic<float> customCutoffHz{ 9800.0f };
    std::atomic<float> customResonance{ 0.35f };

    float holdPhase = 0.0f;
    float heldL = 0.0f;
    float heldR = 0.0f;
    float lp1L = 0.0f, lp2L = 0.0f;
    float lp1R = 0.0f, lp2R = 0.0f;
};

/**
 * GDAW-004: Zero-allocation 4x Oversampled Analog Console Preamp Overdrive Stage
 * modeled on classic 1990s multi-bus mixing desks (Mackie CR1604 / 24-8).
 *
 * Uses 4x linear upsampling -> asymmetric tanh soft-clipping -> 2-stage decimation LPF
 * + DC blocker so driven drum/bass buses gain punch and glue with zero digital aliasing
 * and zero DC offset.
 */
class MackieConsoleOverdriveStage
{
public:
    MackieConsoleOverdriveStage() noexcept = default;

    void prepare(double sr) noexcept
    {
        sampleRate = (sr > 1000.0) ? sr : 44100.0;
        dcCoeff = static_cast<float>(1.0 - (6.283185307179586 * 15.0 / sampleRate));
        dcCoeff = std::clamp(dcCoeff, 0.990f, 0.9999f);
        reset();
    }

    void reset() noexcept
    {
        prevInL = prevInR = 0.0f;
        aa1L = aa2L = 0.0f;
        aa1R = aa2R = 0.0f;
        dcInL = dcOutL = 0.0f;
        dcInR = dcOutR = 0.0f;
    }

    void setDrive(float driveNorm) noexcept
    {
        drive.store(std::clamp(driveNorm, 0.0f, 1.0f), std::memory_order_relaxed);
    }

    float getDrive() const noexcept
    {
        return drive.load(std::memory_order_relaxed);
    }

    inline void processStereo(float& L, float& R) noexcept
    {
        const float dNorm = drive.load(std::memory_order_relaxed);
        if (dNorm <= 1e-4f)
            return;

        const float gain = 1.2f + dNorm * 8.8f;
        const float makeup = 0.78f / std::sqrt(0.45f * gain);
        const float asymBias = 0.06f * dNorm;

        // 4x oversampled non-linear soft-clip + 2-stage anti-alias decimation
        float outL = 0.0f;
        float outR = 0.0f;
        constexpr float aaAlpha = 0.38f;

        for (int k = 1; k <= 4; ++k)
        {
            const float frac = 0.25f * static_cast<float>(k);
            const float upL = prevInL + frac * (L - prevInL);
            const float upR = prevInR + frac * (R - prevInR);

            const float satL = std::tanh(upL * gain + asymBias * upL * upL) * makeup;
            const float satR = std::tanh(upR * gain + asymBias * upR * upR) * makeup;

            aa1L += aaAlpha * (satL - aa1L);
            aa2L += aaAlpha * (aa1L - aa2L);

            aa1R += aaAlpha * (satR - aa1R);
            aa2R += aaAlpha * (aa1R - aa2R);

            outL = aa2L;
            outR = aa2R;
        }

        prevInL = L;
        prevInR = R;

        // 15 Hz DC blocker removes any even-harmonic asymmetry DC shift
        const float yL = outL - dcInL + dcCoeff * dcOutL;
        dcInL = outL;
        dcOutL = std::isfinite(yL) ? yL : 0.0f;

        const float yR = outR - dcInR + dcCoeff * dcOutR;
        dcInR = outR;
        dcOutR = std::isfinite(yR) ? yR : 0.0f;

        L = dcOutL;
        R = dcOutR;
    }

private:
    double sampleRate = 44100.0;
    float dcCoeff = 0.9978f;
    std::atomic<float> drive{ 0.55f };

    float prevInL = 0.0f, prevInR = 0.0f;
    float aa1L = 0.0f, aa2L = 0.0f;
    float aa1R = 0.0f, aa2R = 0.0f;
    float dcInL = 0.0f, dcOutL = 0.0f;
    float dcInR = 0.0f, dcOutR = 0.0f;
};

} // namespace DSGNRG::DSP
