#pragma once

#include <cmath>
#include <algorithm>
#include <array>
#include <cstddef>

namespace DSGNRG::DSP
{

#ifndef DSGNRG_BIQUAD_TDF2_DEFINED
#define DSGNRG_BIQUAD_TDF2_DEFINED
/**
 * @brief Transposed Direct Form II (TDF-II) Biquad Filter.
 * Real-time safe, zero heap allocations, 2-state memory footprint, branchless sample processing.
 */
class BiquadTDF2
{
public:
    BiquadTDF2() noexcept = default;

    void reset() noexcept
    {
        s1 = 0.0f;
        s2 = 0.0f;
    }

    void setCoefficients(float nb0, float nb1, float nb2, float na1, float na2) noexcept
    {
        b0 = nb0;
        b1 = nb1;
        b2 = nb2;
        a1 = na1;
        a2 = na2;
    }

    inline float process(float in) noexcept
    {
        if (!std::isfinite(in))
            in = 0.0f;
        // Hardware FTZ/DAZ is active via ScopedNoDenormals
        const float out = b0 * in + s1;
        s1 = b1 * in - a1 * out + s2;
        s2 = b2 * in - a2 * out;
        if (!std::isfinite(out) || !std::isfinite(s1) || !std::isfinite(s2))
        {
            s1 = 0.0f;
            s2 = 0.0f;
            return 0.0f;
        }
        return out;
    }

    // Accessors for coefficient testing and verification
    float getB0() const noexcept { return b0; }
    float getB1() const noexcept { return b1; }
    float getB2() const noexcept { return b2; }
    float getA1() const noexcept { return a1; }
    float getA2() const noexcept { return a2; }

private:
    float b0 = 1.0f;
    float b1 = 0.0f;
    float b2 = 0.0f;
    float a1 = 0.0f;
    float a2 = 0.0f;
    float s1 = 0.0f;
    float s2 = 0.0f;
};
#endif // DSGNRG_BIQUAD_TDF2_DEFINED

/**
 * @brief 3-Band 4th-Order Linkwitz-Riley Crossover with Phase Compensation.
 *
 * Implements a 3-way split (Low, Mid, High) utilizing cascaded 2nd-order Butterworth biquads.
 * A dedicated 2nd-order all-pass filter (AP_f_high) compensates the phase rotation of the
 * low-frequency band, ensuring exact 0.00 dB magnitude summation across all frequencies (20 Hz - 20 kHz).
 *
 * Zero heap allocations guaranteed across all methods.
 */
class LinkwitzRileyCrossover3Band
{
public:
    LinkwitzRileyCrossover3Band() noexcept = default;

    /**
     * @brief Prepare filter with sample rate and recalculate filter coefficients.
     * @param sampleRate Sampling rate in Hz (> 0).
     */
    void prepare(double sampleRate) noexcept
    {
        sr = (sampleRate > 0.0) ? sampleRate : 44100.0;
        reset();
        updateCoefficients();
    }

    /**
     * @brief Reset all internal filter delay states to zero.
     */
    void reset() noexcept
    {
        for (int ch = 0; ch < 2; ++ch)
        {
            lpLow1[ch].reset();
            lpLow2[ch].reset();
            hpLow1[ch].reset();
            hpLow2[ch].reset();
            apHighLow[ch].reset();

            lpHigh1[ch].reset();
            lpHigh2[ch].reset();
            hpHigh1[ch].reset();
            hpHigh2[ch].reset();
        }
    }

    /**
     * @brief Configure crossover frequencies with safety clamping and hysteresis.
     * @param fLow Low crossover frequency (Hz, typically 80 - 500 Hz).
     * @param fHigh High crossover frequency (Hz, typically 1000 - 8000 Hz).
     */
    void setCrossoverFrequencies(float fLow, float fHigh) noexcept
    {
        if (std::isnan(fLow) || std::isinf(fLow))   fLow = 250.0f;
        if (std::isnan(fHigh) || std::isinf(fHigh)) fHigh = 2800.0f;

        if (fLow > fHigh)
        {
            std::swap(fLow, fHigh);
        }

        const float minFreq = 20.0f;
        const float maxFreq = static_cast<float>(sr * 0.45);
        const float minSeparation = 20.0f;

        const float safeLow = std::clamp(fLow, minFreq, maxFreq - minSeparation);
        const float safeHigh = std::clamp(fHigh, safeLow + minSeparation, maxFreq);

        if (std::abs(freqLow - safeLow) > 1.0e-3f || std::abs(freqHigh - safeHigh) > 1.0e-3f)
        {
            freqLow = safeLow;
            freqHigh = safeHigh;
            updateCoefficients();
        }
    }

    float getLowCrossoverFrequency() const noexcept  { return freqLow; }
    float getHighCrossoverFrequency() const noexcept { return freqHigh; }
    double getSampleRate() const noexcept            { return sr; }

    /**
     * @brief Process a single stereo sample frame into 3 stereo bands.
     *
     * @param inL Left input sample
     * @param inR Right input sample
     * @param lowL Left low-band output
     * @param lowR Right low-band output
     * @param midL Left mid-band output
     * @param midR Right mid-band output
     * @param highL Left high-band output
     * @param highR Right high-band output
     */
    inline void processSample(float inL, float inR,
                              float& lowL, float& lowR,
                              float& midL, float& midR,
                              float& highL, float& highR) noexcept
    {
        processChannel(0, inL, lowL, midL, highL);
        processChannel(1, inR, lowR, midR, highR);
    }

    /**
     * @brief Process a block of stereo samples. Zero heap allocations.
     */
    void processBlock(const float* inL, const float* inR,
                      float* lowL, float* lowR,
                      float* midL, float* midR,
                      float* highL, float* highR,
                      int numSamples) noexcept
    {
        for (int i = 0; i < numSamples; ++i)
        {
            processSample(inL[i], inR[i],
                          lowL[i], lowR[i],
                          midL[i], midR[i],
                          highL[i], highR[i]);
        }
    }

private:
    inline void processChannel(int ch, float in, float& low, float& mid, float& high) noexcept
    {
        // 1. Split input at f_low: LR4 Lowpass and Highpass
        const float lRaw = lpLow2[ch].process(lpLow1[ch].process(in));
        const float mh   = hpLow2[ch].process(hpLow1[ch].process(in));

        // 2. Phase-compensating all-pass on the low band: AP_f_high(lRaw)
        low = apHighLow[ch].process(lRaw);

        // 3. Split Mid+High at f_high: LR4 Lowpass and Highpass
        mid  = lpHigh2[ch].process(lpHigh1[ch].process(mh));
        high = hpHigh2[ch].process(hpHigh1[ch].process(mh));
    }

    void updateCoefficients() noexcept
    {
        constexpr double kPi = 3.14159265358979323846;
        constexpr double kSqrt2 = 1.41421356237309504880;

        // --- Low crossover (f_low) ---
        {
            const double w0 = 2.0 * kPi * static_cast<double>(freqLow) / sr;
            const double cos_w0 = std::cos(w0);
            const double sin_w0 = std::sin(w0);
            const double alpha = sin_w0 / kSqrt2;
            const double a0_inv = 1.0 / (1.0 + alpha);

            const float b0_lp = static_cast<float>((1.0 - cos_w0) * 0.5 * a0_inv);
            const float b1_lp = static_cast<float>((1.0 - cos_w0) * a0_inv);
            const float b2_lp = b0_lp;

            const float b0_hp = static_cast<float>((1.0 + cos_w0) * 0.5 * a0_inv);
            const float b1_hp = static_cast<float>(-(1.0 + cos_w0) * a0_inv);
            const float b2_hp = b0_hp;

            const float a1 = static_cast<float>(-2.0 * cos_w0 * a0_inv);
            const float a2 = static_cast<float>((1.0 - alpha) * a0_inv);

            for (int ch = 0; ch < 2; ++ch)
            {
                lpLow1[ch].setCoefficients(b0_lp, b1_lp, b2_lp, a1, a2);
                lpLow2[ch].setCoefficients(b0_lp, b1_lp, b2_lp, a1, a2);
                hpLow1[ch].setCoefficients(b0_hp, b1_hp, b2_hp, a1, a2);
                hpLow2[ch].setCoefficients(b0_hp, b1_hp, b2_hp, a1, a2);
            }
        }

        // --- High crossover (f_high) ---
        {
            const double w0 = 2.0 * kPi * static_cast<double>(freqHigh) / sr;
            const double cos_w0 = std::cos(w0);
            const double sin_w0 = std::sin(w0);
            const double alpha = sin_w0 / kSqrt2;
            const double a0_inv = 1.0 / (1.0 + alpha);

            const float b0_lp = static_cast<float>((1.0 - cos_w0) * 0.5 * a0_inv);
            const float b1_lp = static_cast<float>((1.0 - cos_w0) * a0_inv);
            const float b2_lp = b0_lp;

            const float b0_hp = static_cast<float>((1.0 + cos_w0) * 0.5 * a0_inv);
            const float b1_hp = static_cast<float>(-(1.0 + cos_w0) * a0_inv);
            const float b2_hp = b0_hp;

            const float a1 = static_cast<float>(-2.0 * cos_w0 * a0_inv);
            const float a2 = static_cast<float>((1.0 - alpha) * a0_inv);

            // 2nd-order All-Pass Compensator at f_high:
            // b0 = a2, b1 = a1, b2 = 1.0, a1 = a1, a2 = a2
            const float b0_ap = a2;
            const float b1_ap = a1;
            const float b2_ap = 1.0f;

            for (int ch = 0; ch < 2; ++ch)
            {
                apHighLow[ch].setCoefficients(b0_ap, b1_ap, b2_ap, a1, a2);
                lpHigh1[ch].setCoefficients(b0_lp, b1_lp, b2_lp, a1, a2);
                lpHigh2[ch].setCoefficients(b0_lp, b1_lp, b2_lp, a1, a2);
                hpHigh1[ch].setCoefficients(b0_hp, b1_hp, b2_hp, a1, a2);
                hpHigh2[ch].setCoefficients(b0_hp, b1_hp, b2_hp, a1, a2);
            }
        }
    }

    double sr = 44100.0;
    float freqLow = 250.0f;
    float freqHigh = 2800.0f;

    // 18 Biquad Sections (9 per channel, 2 channels)
    std::array<BiquadTDF2, 2> lpLow1{};
    std::array<BiquadTDF2, 2> lpLow2{};
    std::array<BiquadTDF2, 2> hpLow1{};
    std::array<BiquadTDF2, 2> hpLow2{};
    std::array<BiquadTDF2, 2> apHighLow{}; // Phase-compensating all-pass at f_high

    std::array<BiquadTDF2, 2> lpHigh1{};
    std::array<BiquadTDF2, 2> lpHigh2{};
    std::array<BiquadTDF2, 2> hpHigh1{};
    std::array<BiquadTDF2, 2> hpHigh2{};
};

} // namespace DSGNRG::DSP
