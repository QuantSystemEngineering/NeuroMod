#pragma once

#include <atomic>
#include <algorithm>
#include <cmath>
#include <cstdint>

namespace DSGNRG::DSP
{

/**
 * GDAW-001: Real-time safe, zero-allocation Chaotic Attractor Modulation Bank.
 *
 * Provides three continuous/interpolated dynamical systems for living neuromodular synthesis:
 *  - Lorenz Attractor  (smooth butterfly orbit, organic timbre drift)
 *  - Rössler Attractor (spiral folding oscillation, rhythmic tension sweeps)
 *  - Hénon Map         (stepped chaotic jumps with linear smoothing, glitch/breakbeat modulation)
 *
 * All outputs are strictly clamped to [-1.0f, +1.0f] and sanitized with std::isfinite()
 * so divergence can never inject NaN/Inf into the audio graph.
 */
class ChaoticAttractorBank
{
public:
    ChaoticAttractorBank() noexcept { reset(0x5EED1740ULL); }

    void prepare(double sr) noexcept
    {
        sampleRate = (sr > 1000.0) ? sr : 44100.0;
    }

    /**
     * Deterministic seed reset: identical seeds always reproduce the exact trajectory.
     */
    void reset(uint64_t seedValue = 0x5EED1740ULL) noexcept
    {
        currentSeed.store(seedValue, std::memory_order_relaxed);
        // SplitMix64 small perturbation in [-0.25, +0.25] around canonical initial conditions
        auto nextUnit = [](uint64_t& s) noexcept -> double {
            s += 0x9E3779B97F4A7C15ULL;
            uint64_t z = s;
            z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ULL;
            z = (z ^ (z >> 27)) * 0x94D049BB133111EBULL;
            z = z ^ (z >> 31);
            return (static_cast<double>(z >> 11) * (1.0 / 9007199254740992.0)) * 0.5 - 0.25;
        };

        uint64_t s = seedValue;
        lx = 0.1 + nextUnit(s);
        ly = 0.0 + nextUnit(s);
        lz = 0.0 + nextUnit(s);

        rx = 0.1 + nextUnit(s);
        ry = 0.0 + nextUnit(s);
        rz = 0.0 + nextUnit(s);

        hx = 0.1 + nextUnit(s) * 0.4;
        hy = 0.1 + nextUnit(s) * 0.4;
        henonPrev = static_cast<float>(hx);
        henonTarget = static_cast<float>(hx);
        henonPhase = 0.0;

        outLorenz.store(0.0f, std::memory_order_relaxed);
        outLorenzY.store(0.0f, std::memory_order_relaxed);
        outRossler.store(0.0f, std::memory_order_relaxed);
        outHenon.store(0.0f, std::memory_order_relaxed);
    }

    void setParameters(float rateHzVal, float chaosAmountVal, bool isFrozen) noexcept
    {
        rateHz.store(std::clamp(rateHzVal, 0.05f, 25.0f), std::memory_order_relaxed);
        chaosAmount.store(std::clamp(chaosAmountVal, 0.0f, 1.0f), std::memory_order_relaxed);
        frozen.store(isFrozen, std::memory_order_relaxed);
    }

    float getRateHz() const noexcept { return rateHz.load(std::memory_order_relaxed); }
    float getChaosAmount() const noexcept { return chaosAmount.load(std::memory_order_relaxed); }
    bool isFrozen() const noexcept { return frozen.load(std::memory_order_relaxed); }
    uint64_t getSeed() const noexcept { return currentSeed.load(std::memory_order_relaxed); }

    float getLorenzValue() const noexcept { return outLorenz.load(std::memory_order_relaxed); }
    float getLorenzYValue() const noexcept { return outLorenzY.load(std::memory_order_relaxed); }
    float getRosslerValue() const noexcept { return outRossler.load(std::memory_order_relaxed); }
    float getHenonValue() const noexcept { return outHenon.load(std::memory_order_relaxed); }

    /**
     * Advances all three attractors by one audio block (zero-alloc, zero-lock).
     */
    void processBlock(int numSamples, double sr = 0.0) noexcept
    {
        if (sr > 1000.0)
            sampleRate = sr;

        if (numSamples <= 0 || frozen.load(std::memory_order_relaxed))
            return;

        const double rate = static_cast<double>(rateHz.load(std::memory_order_relaxed));
        const double chaos = static_cast<double>(chaosAmount.load(std::memory_order_relaxed));
        const double blockSec = static_cast<double>(numSamples) / sampleRate;

        // Sub-step integration (max dt = 0.005 for rock-solid RK2 stability)
        const double totalLorenzDt = std::min(0.05, blockSec * rate * 1.4);
        const int steps = std::max(1, std::min(16, static_cast<int>(std::ceil(totalLorenzDt / 0.004))));
        const double dtL = totalLorenzDt / static_cast<double>(steps);

        // 1. Lorenz Attractor: sigma=10, rho=24..28 (steered by chaos), beta=8/3
        const double sigma = 10.0;
        const double rho = 22.0 + chaos * 7.5;
        const double beta = 8.0 / 3.0;
        for (int i = 0; i < steps; ++i)
        {
            const double dx1 = sigma * (ly - lx);
            const double dy1 = lx * (rho - lz) - ly;
            const double dz1 = lx * ly - beta * lz;

            const double mx = lx + 0.5 * dtL * dx1;
            const double my = ly + 0.5 * dtL * dy1;
            const double mz = lz + 0.5 * dtL * dz1;

            lx += dtL * (sigma * (my - mx));
            ly += dtL * (mx * (rho - mz) - my);
            lz += dtL * (mx * my - beta * mz);

            if (!std::isfinite(lx) || !std::isfinite(ly) || !std::isfinite(lz) ||
                std::abs(lx) > 60.0 || std::abs(ly) > 60.0 || std::abs(lz) > 80.0)
            {
                lx = 0.1; ly = 0.0; lz = 0.0;
            }
        }

        // 2. Rössler Attractor: a=0.2, b=0.2, c=4.2..5.8
        const double dtR = dtL * 2.2;
        const double a = 0.2;
        const double b = 0.2;
        const double c = 4.0 + chaos * 1.8;
        for (int i = 0; i < steps; ++i)
        {
            const double dx1 = -ry - rz;
            const double dy1 = rx + a * ry;
            const double dz1 = b + rz * (rx - c);

            const double mx = rx + 0.5 * dtR * dx1;
            const double my = ry + 0.5 * dtR * dy1;
            const double mz = rz + 0.5 * dtR * dz1;

            rx += dtR * (-my - mz);
            ry += dtR * (mx + a * my);
            rz += dtR * (b + mz * (mx - c));

            if (!std::isfinite(rx) || !std::isfinite(ry) || !std::isfinite(rz) ||
                std::abs(rx) > 40.0 || std::abs(ry) > 40.0 || std::abs(rz) > 60.0)
            {
                rx = 0.1; ry = 0.0; rz = 0.0;
            }
        }

        // 3. Hénon Map: discrete chaotic map stepped at rateHz*2 with smooth interpolation
        henonPhase += blockSec * rate * 2.0;
        const double ha = 1.15 + chaos * 0.25; // [1.15 .. 1.40]
        const double hb = 0.3;
        while (henonPhase >= 1.0)
        {
            henonPhase -= 1.0;
            henonPrev = henonTarget;
            const double nextX = 1.0 - ha * hx * hx + hy;
            const double nextY = hb * hx;
            if (!std::isfinite(nextX) || !std::isfinite(nextY) || std::abs(nextX) > 4.0 || std::abs(nextY) > 4.0)
            {
                hx = 0.1; hy = 0.1;
            }
            else
            {
                hx = nextX;
                hy = nextY;
            }
            henonTarget = sanitizeUnit(static_cast<float>(hx * 0.72));
        }

        const float frac = static_cast<float>(std::clamp(henonPhase, 0.0, 1.0));
        const float lorenzNormX = sanitizeUnit(static_cast<float>(lx / 22.0));
        const float lorenzNormY = sanitizeUnit(static_cast<float>(ly / 28.0));
        const float rosslerNorm = sanitizeUnit(static_cast<float>(rx / 12.0));
        const float henonNorm   = sanitizeUnit(henonPrev + frac * (henonTarget - henonPrev));

        outLorenz.store(lorenzNormX, std::memory_order_relaxed);
        outLorenzY.store(lorenzNormY, std::memory_order_relaxed);
        outRossler.store(rosslerNorm, std::memory_order_relaxed);
        outHenon.store(henonNorm, std::memory_order_relaxed);
    }

private:
    static inline float sanitizeUnit(float v) noexcept
    {
        if (!std::isfinite(v))
            return 0.0f;
        return std::clamp(v, -1.0f, 1.0f);
    }

    double sampleRate = 44100.0;
    double lx = 0.1, ly = 0.0, lz = 0.0;
    double rx = 0.1, ry = 0.0, rz = 0.0;
    double hx = 0.1, hy = 0.1;
    double henonPhase = 0.0;
    float henonPrev = 0.0f;
    float henonTarget = 0.0f;

    std::atomic<float> rateHz{ 1.8f };
    std::atomic<float> chaosAmount{ 0.75f };
    std::atomic<bool> frozen{ false };
    std::atomic<uint64_t> currentSeed{ 0x5EED1740ULL };

    std::atomic<float> outLorenz{ 0.0f };
    std::atomic<float> outLorenzY{ 0.0f };
    std::atomic<float> outRossler{ 0.0f };
    std::atomic<float> outHenon{ 0.0f };
};

} // namespace DSGNRG::DSP
