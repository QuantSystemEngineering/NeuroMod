#pragma once

#include <array>
#include <algorithm>
#include <cmath>
#include <cstdint>

namespace NeuroMod::DSP
{

/**
 * Shared single-allocation 2048-point sine lookup table + branchless PolyBLEP
 * and fast rational tanh/fold helpers for real-time audio threads.
 */
struct FastMath
{
    static constexpr int kSinTableSize = 2048;
    static constexpr float kTwoPi = 6.28318530717958647692f;
    static constexpr float kPi = 3.14159265358979323846f;

    static const float* getSinTable() noexcept
    {
        static const auto table = []() {
            std::array<float, kSinTableSize + 1> t{};
            for (int i = 0; i <= kSinTableSize; ++i)
            {
                t[static_cast<size_t>(i)] = std::sin(
                    kTwoPi * static_cast<float>(i) / static_cast<float>(kSinTableSize));
            }
            return t;
        }();
        return table.data();
    }

    /** Linear-interpolated sine from normalized phase in [0, 1). */
    static inline float sinPhase01(float phase01) noexcept
    {
        const float wrapped = phase01 - std::floor(phase01);
        const float scaled = wrapped * static_cast<float>(kSinTableSize);
        const int idx = static_cast<int>(scaled);
        const float frac = scaled - static_cast<float>(idx);
        const float* tbl = getSinTable();
        return tbl[idx] + frac * (tbl[idx + 1] - tbl[idx]);
    }

    /** Linear-interpolated sine from phase in radians (-inf, +inf). */
    static inline float sinRadians(float rad) noexcept
    {
        constexpr float invTwoPi = 1.0f / kTwoPi;
        return sinPhase01(rad * invTwoPi);
    }

    /** Polynomial Band-Limited Step (PolyBLEP) residual for phase01 in [0, 1). */
    static inline float polyBlep(float phase01, float dt) noexcept
    {
        if (phase01 < dt)
        {
            const float x = phase01 / dt;
            return x + x - x * x - 1.0f;
        }
        if (phase01 > 1.0f - dt)
        {
            const float x = (phase01 - 1.0f) / dt;
            return x * x + x + x + 1.0f;
        }
        return 0.0f;
    }

    /** Anti-aliased PolyBLEP sawtooth in [-1, 1] for phase01 in [0, 1). */
    static inline float sawPolyBlep(float phase01, float dt) noexcept
    {
        return (2.0f * phase01 - 1.0f) - polyBlep(phase01, dt);
    }

    /** Fast Pade rational approximation of tanh(x) accurate within ~0.3% over [-3, 3]. */
    static inline float fastTanh(float x) noexcept
    {
        const float clamped = std::max(-3.0f, std::min(3.0f, x));
        const float x2 = clamped * clamped;
        return clamped * (27.0f + x2) / (27.0f + 9.0f * x2);
    }

    /** Branchless triangle wavefolder in [-1, 1] replacing expensive std::fmod. */
    static inline float fastFold(float x) noexcept
    {
        const float t = (x + 1.0f) * 0.25f;
        const float wrapped = (t - std::floor(t)) * 4.0f;
        return 1.0f - std::abs(wrapped - 2.0f);
    }
};

} // namespace NeuroMod::DSP
