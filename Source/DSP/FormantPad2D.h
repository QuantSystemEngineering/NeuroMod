#pragma once

#include <cmath>
#include <algorithm>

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
 * @brief Vowel corner definition for 2D Formant Pad
 */
struct FormantCorner
{
    float f1;
    float f2;
    float q1;
    float q2;
};

// Acoustic Vowel Corner Coordinates: U(0,0), O(1,0), A(0,1), E(1,1)
static constexpr FormantCorner kCornerU = { 320.0f,  800.0f, 5.0f, 5.0f };
static constexpr FormantCorner kCornerO = { 500.0f,  850.0f, 5.0f, 6.0f };
static constexpr FormantCorner kCornerA = { 800.0f, 1200.0f, 5.0f, 6.0f };
static constexpr FormantCorner kCornerE = { 500.0f, 1800.0f, 5.0f, 7.0f };

/**
 * @brief Continuous 2D Formant Pad modulating vocal formant characteristics
 * across vowels U(0,0), O(1,0), A(0,1), E(1,1) using dual bandpass resonators,
 * bilinear interpolation, and zero heap allocations.
 */
class FormantPad2D
{
public:
    FormantPad2D() = default;

    /**
     * @brief Prepare filter state and sample rate.
     */
    void prepare(double sampleRate) noexcept
    {
        sr = sampleRate > 0.0 ? sampleRate : 44100.0;
        reset();
        coeffsInitialized = false;
        updateFilterCoeffs();
        coeffsInitialized = true;
    }

    /**
     * @brief Reset internal resonator state variables.
     */
    void reset() noexcept
    {
        bpf1_L.reset();
        bpf1_R.reset();
        bpf2_L.reset();
        bpf2_R.reset();
    }

    /**
     * @brief Set 2D XY coordinates and optional resonance boost.
     * Evaluates bilinear interpolation across corners U, O, A, E.
     * 
     * @param x Horizontal coordinate in [0.0, 1.0] (0 = Back, 1 = Front)
     * @param y Vertical coordinate in [0.0, 1.0] (0 = Close/Deep, 1 = Open/Bright)
     * @param resonanceBoost Multiplier on formant Q factors (default 1.0f)
     */
    void setCoordinates(float x, float y, float resonanceBoost = 1.0f) noexcept
    {
        const float safeX = std::isfinite(x) ? x : 0.5f;
        const float safeY = std::isfinite(y) ? y : 0.5f;
        const float safeRes = std::isfinite(resonanceBoost) ? resonanceBoost : 1.0f;

        const float nextX = std::clamp(safeX, 0.0f, 1.0f);
        const float nextY = std::clamp(safeY, 0.0f, 1.0f);
        const float nextRes = std::clamp(safeRes, 0.1f, 5.0f);

        if (coeffsInitialized
            && std::abs(nextX - coordX) <= 1.0e-4f
            && std::abs(nextY - coordY) <= 1.0e-4f
            && std::abs(nextRes - resBoost) <= 1.0e-4f)
            return;

        coordX = nextX;
        coordY = nextY;
        resBoost = nextRes;
        coeffsInitialized = true;

        const float wU = (1.0f - coordX) * (1.0f - coordY);
        const float wO = coordX * (1.0f - coordY);
        const float wA = (1.0f - coordX) * coordY;
        const float wE = coordX * coordY;

        targetF1 = wU * kCornerU.f1 + wO * kCornerO.f1 + wA * kCornerA.f1 + wE * kCornerE.f1;
        targetF2 = wU * kCornerU.f2 + wO * kCornerO.f2 + wA * kCornerA.f2 + wE * kCornerE.f2;
        targetQ1 = (wU * kCornerU.q1 + wO * kCornerO.q1 + wA * kCornerA.q1 + wE * kCornerE.q1) * resBoost;
        targetQ2 = (wU * kCornerU.q2 + wO * kCornerO.q2 + wA * kCornerA.q2 + wE * kCornerE.q2) * resBoost;

        updateFilterCoeffs();
    }

    /**
     * @brief Process a single stereo sample frame.
     * Audio thread real-time safe: zero allocations, noexcept, constant-time execution.
     */
    inline void processSample(float inL, float inR, float& outL, float& outR) noexcept
    {
        // Dual bandpass formant filter summing:
        // Formant 1 (weight 0.60) + Formant 2 (weight 0.40)
        // Acoustic vocal tract weighting preserves spectral tilt and provides headroom.
        outL = bpf1_L.process(inL) * 0.6f + bpf2_L.process(inL) * 0.4f;
        outR = bpf1_R.process(inR) * 0.6f + bpf2_R.process(inR) * 0.4f;
    }

    /**
     * @brief Block processing convenience method.
     */
    inline void processBlock(float* left, float* right, int numSamples) noexcept
    {
        if (left == nullptr || numSamples <= 0) return;
        if (right == nullptr)
        {
            for (int i = 0; i < numSamples; ++i)
            {
                float dummyR = 0.0f;
                processSample(left[i], 0.0f, left[i], dummyR);
            }
        }
        else
        {
            for (int i = 0; i < numSamples; ++i)
            {
                processSample(left[i], right[i], left[i], right[i]);
            }
        }
    }

    // Inspectable getters for verification, UI display, and telemetry
    float getTargetF1() const noexcept        { return targetF1; }
    float getTargetF2() const noexcept        { return targetF2; }
    float getTargetQ1() const noexcept        { return targetQ1; }
    float getTargetQ2() const noexcept        { return targetQ2; }
    float getCoordX() const noexcept          { return coordX; }
    float getCoordY() const noexcept          { return coordY; }
    float getResonanceBoost() const noexcept  { return resBoost; }

private:
    void updateFilterCoeffs() noexcept
    {
        const float sampleRateF = static_cast<float>(sr);
        const float safeNyquist = sampleRateF * 0.45f;

        const float safeF1 = std::clamp(targetF1, 20.0f, safeNyquist);
        const float safeF2 = std::clamp(targetF2, 50.0f, safeNyquist);
        const float safeQ1 = std::clamp(targetQ1, 0.5f, 30.0f);
        const float safeQ2 = std::clamp(targetQ2, 0.5f, 30.0f);

        // Formant 1 Bandpass Filter Coefficients (0 dB Peak Gain)
        // H(s) = (s * w0 / Q) / (s^2 + s * w0 / Q + w0^2)
        // Bilinear transform:
        // b0 = alpha, b1 = 0, b2 = -alpha, a0 = 1 + alpha, a1 = -2*cos(w0), a2 = 1 - alpha
        const float omega1 = 2.0f * 3.14159265358979323846f * safeF1 / sampleRateF;
        const float alpha1 = std::sin(omega1) / (2.0f * safeQ1);
        const float a0_1   = 1.0f + alpha1;
        const float a0_inv1 = 1.0f / a0_1;
        const float b0_1   = alpha1 * a0_inv1;
        const float b1_1   = 0.0f;
        const float b2_1   = -b0_1;
        const float a1_1   = (-2.0f * std::cos(omega1)) * a0_inv1;
        const float a2_1   = (1.0f - alpha1) * a0_inv1;

        bpf1_L.setCoefficients(b0_1, b1_1, b2_1, a1_1, a2_1);
        bpf1_R.setCoefficients(b0_1, b1_1, b2_1, a1_1, a2_1);

        // Formant 2 Bandpass Filter Coefficients (0 dB Peak Gain)
        const float omega2 = 2.0f * 3.14159265358979323846f * safeF2 / sampleRateF;
        const float alpha2 = std::sin(omega2) / (2.0f * safeQ2);
        const float a0_2   = 1.0f + alpha2;
        const float a0_inv2 = 1.0f / a0_2;
        const float b0_2   = alpha2 * a0_inv2;
        const float b1_2   = 0.0f;
        const float b2_2   = -b0_2;
        const float a1_2   = (-2.0f * std::cos(omega2)) * a0_inv2;
        const float a2_2   = (1.0f - alpha2) * a0_inv2;

        bpf2_L.setCoefficients(b0_2, b1_2, b2_2, a1_2, a2_2);
        bpf2_R.setCoefficients(b0_2, b1_2, b2_2, a1_2, a2_2);
    }

    double sr = 44100.0;
    bool coeffsInitialized = false;
    float coordX = 0.0f;
    float coordY = 0.0f;
    float resBoost = 1.0f;

    float targetF1 = 320.0f;
    float targetF2 = 800.0f;
    float targetQ1 = 5.0f;
    float targetQ2 = 5.0f;

    BiquadTDF2 bpf1_L, bpf1_R;
    BiquadTDF2 bpf2_L, bpf2_R;
};

} // namespace DSGNRG::DSP
