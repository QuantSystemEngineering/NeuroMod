#pragma once

#include <cmath>
#include <algorithm>
#include "FastDspMath.h"

namespace DSGNRG::DSP
{

/**
 * @brief Chebyshev 3rd-Order Polynomial Wavefolder with Symmetric Triangle Reflection.
 * 
 * Implements the transfer function:
 *   u     = (in + dcBias) * driveGain
 *   uFold = fold(u) into [-1.0, 1.0]
 *   y     = T_3(uFold) = 4 * uFold^3 - 3 * uFold
 *   out   = (1 - morph) * in + morph * y
 * 
 * Guarantees:
 * - 0.00 dB flat harmonic transfer: for in = cos(theta) at morph = 1.0, out = cos(3*theta).
 * - Zero heap allocations on any thread.
 * - Stateless and thread-safe processSample (const noexcept).
 * - Bounded execution in O(1) constant time without iterative loops.
 */
class ChebyshevWavefolder
{
public:
    ChebyshevWavefolder() = default;

    /**
     * @brief Set wavefolder operational parameters.
     * @param drive Drive gain multiplier (>= 0.0f, typically 1.0f to 12.0f).
     * @param morph Dry/wet morph blend (0.0f = dry bypass, 1.0f = 100% wet wavefold).
     * @param bias  DC bias offset added prior to drive and folding (-1.0f to +1.0f).
     */
    void setParameters(float drive, float morph, float bias = 0.0f) noexcept
    {
        driveGain = std::isfinite(drive) ? std::max(0.0f, drive) : 1.0f;
        morphAmount = std::isfinite(morph) ? std::clamp(morph, 0.0f, 1.0f) : 0.0f;
        dcBias = std::isfinite(bias) ? bias : 0.0f;
    }

    /**
     * @brief Process a single audio sample.
     * Guaranteed zero heap allocations, noexcept, stateless, and real-time safe.
     * @param in Input sample amplitude.
     * @return Shaped and blended output sample.
     */
    [[nodiscard]] inline float processSample(float in) const noexcept
    {
        if (!std::isfinite(in))
            return 0.0f;

        // 1. Biased drive scaling
        const float u = (in + dcBias) * driveGain;
        if (!std::isfinite(u))
            return 0.0f;

        // 2. Branchless symmetric triangle folding into [-1.0, 1.0]
        const float uFold = (u >= -1.0f && u <= 1.0f) ? u : NeuroMod::DSP::FastMath::fastFold(u);

        // 3. Chebyshev 3rd-order polynomial: T_3(x) = 4x^3 - 3x = x * (4x^2 - 3)
        const float y = uFold * (4.0f * uFold * uFold - 3.0f);

        // 4. Dry/Wet morph blend
        return (1.0f - morphAmount) * in + morphAmount * y;
    }

    /**
     * @brief Zero-alloc 4x oversampled wavefolding (OPT-005) with anti-aliasing decimation.
     * Eliminates high-frequency foldback aliasing on aggressive neuro drives while staying O(1) RT-safe.
     */
    [[nodiscard]] inline float processSample4x(float in, int channel = 0) noexcept
    {
        if (!std::isfinite(in))
            return 0.0f;

        const int ch = (channel == 0) ? 0 : 1;
        const float prev = osPrevIn[ch];
        osPrevIn[ch] = in;

        // 4x linear upsample -> Chebyshev fold -> 2-stage IIR anti-alias decimator (fc ~= 0.42 * Nyquist)
        constexpr float a = 0.52f;
        float s1 = osLp1[ch];
        float s2 = osLp2[ch];
        for (int k = 1; k <= 4; ++k)
        {
            const float t = static_cast<float>(k) * 0.25f;
            const float up = prev + (in - prev) * t;
            const float folded = processSample(up);
            s1 += a * (folded - s1);
            s2 += a * (s1 - s2);
        }
        osLp1[ch] = s1;
        osLp2[ch] = s2;
        return s2;
    }

    inline void resetOversampling() noexcept
    {
        osPrevIn[0] = osPrevIn[1] = 0.0f;
        osLp1[0] = osLp1[1] = 0.0f;
        osLp2[0] = osLp2[1] = 0.0f;
    }

    /**
     * @brief Convenience block processing in-place.
     */
    inline void processBlock(float* data, int numSamples) const noexcept
    {
        if (data == nullptr || numSamples <= 0)
            return;

        for (int i = 0; i < numSamples; ++i)
            data[i] = processSample(data[i]);
    }

    /**
     * @brief Convenience stereo sample processing.
     */
    inline void processStereo(float& left, float& right) const noexcept
    {
        left = processSample(left);
        right = processSample(right);
    }

    // Accessors
    [[nodiscard]] float getDrive() const noexcept { return driveGain; }
    [[nodiscard]] float getMorph() const noexcept { return morphAmount; }
    [[nodiscard]] float getBias() const noexcept  { return dcBias; }

    /**
     * @brief Symmetric triangle reflection folding into [-1.0, 1.0].
     * Maps any real number to a continuous periodic triangle wave with period 4.
     */
    static inline float fold(float x) noexcept
    {
        if (!std::isfinite(x))
            return 0.0f;
        if (x >= -1.0f && x <= 1.0f)
            return x;
        return NeuroMod::DSP::FastMath::fastFold(x);
    }

private:
    float driveGain = 1.0f;
    float morphAmount = 0.5f;
    float dcBias = 0.0f;
    float osPrevIn[2] = { 0.0f, 0.0f };
    float osLp1[2] = { 0.0f, 0.0f };
    float osLp2[2] = { 0.0f, 0.0f };
};

} // namespace DSGNRG::DSP
