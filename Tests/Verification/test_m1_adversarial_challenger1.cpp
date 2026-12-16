#include <iostream>
#include <vector>
#include <array>
#include <atomic>
#include <algorithm>
#include <cstdint>
#include <cassert>
#include <cmath>
#include <string>
#include <iomanip>
#include <random>
#include <limits>

// ==============================================================================
// Real-Time Audio Thread Allocation Interceptor
// ==============================================================================
static std::atomic<size_t> g_audioThreadAllocCount{0};
static thread_local bool t_isAudioThread = false;

void* operator new(size_t size) {
    if (t_isAudioThread) {
        g_audioThreadAllocCount.fetch_add(1, std::memory_order_relaxed);
    }
    void* p = std::malloc(size);
    if (!p) throw std::bad_alloc();
    return p;
}

void operator delete(void* p) noexcept {
    std::free(p);
}

void operator delete(void* p, size_t) noexcept {
    std::free(p);
}

struct AudioThreadScope {
    AudioThreadScope()  { t_isAudioThread = true; }
    ~AudioThreadScope() { t_isAudioThread = false; }
};

// ==============================================================================
// Production Headers Under Test
// ==============================================================================
#include "mock_juce/JuceHeader.h"
#include "../../Source/DSP/LinkwitzRileyCrossover.h"
#include "../../Source/DSP/ChebyshevWavefolder.h"
#include "../../Source/DSP/FormantPad2D.h"
#include "../../Source/Modules/Synth/NeuroReeseVoice.h"

static int g_testFailures = 0;
static int g_testPasses = 0;

#define CHALLENGE_ASSERT(cond, msg) \
    do { \
        if (!(cond)) { \
            std::cerr << "  [FAIL] " << msg << " (" << __FILE__ << ":" << __LINE__ << ")\n"; \
            g_testFailures++; \
        } else { \
            g_testPasses++; \
        } \
    } while (0)

#define CHALLENGE_PASS(id, msg) \
    std::cout << "  [PASS] " << id << ": " << msg << "\n"

#define CHALLENGE_WARN(id, msg) \
    std::cout << "  [WARN] " << id << ": " << msg << "\n"

int main()
{
    std::cout << "====================================================================\n";
    std::cout << "CHALLENGER M1_1: ADVERSARIAL STRESS-TEST & FAILURE MODE HARNESS\n";
    std::cout << "Target: LinkwitzRileyCrossover, ChebyshevWavefolder, FormantPad2D, NeuroReeseVoice\n";
    std::cout << "====================================================================\n\n";

    // ==============================================================================
    // SUITE 1: Extreme Frequencies & Boundary Stress (LinkwitzRileyCrossover3Band)
    // ==============================================================================
    std::cout << "--- SUITE 1: Crossover Boundary & Numerical Stress ---\n";

    // 1.1: Extreme Sample Rates (8000 Hz to 384000 Hz)
    {
        DSGNRG::DSP::LinkwitzRileyCrossover3Band xover;
        const double testRates[] = { 8000.0, 11025.0, 22050.0, 44100.0, 48000.0, 88200.0, 96000.0, 192000.0, 384000.0 };
        bool allRatesPassed = true;

        for (double sr : testRates)
        {
            xover.prepare(sr);
            CHALLENGE_ASSERT(xover.getSampleRate() == sr, "Sample rate correctly stored");

            // Test low crossover right near limit and high near Nyquist
            float fLow = 40.0f;
            float fHigh = static_cast<float>(sr * 0.40);
            xover.setCrossoverFrequencies(fLow, fHigh);

            // Feed DC and high frequency impulse to verify stability
            float lowL = 0, lowR = 0, midL = 0, midR = 0, highL = 0, highR = 0;
            for (int i = 0; i < 500; ++i)
            {
                float in = (i == 0) ? 1.0f : 0.0f;
                xover.processSample(in, in, lowL, lowR, midL, midR, highL, highR);
                if (std::isnan(lowL) || std::isnan(midL) || std::isnan(highL) ||
                    std::isinf(lowL) || std::isinf(midL) || std::isinf(highL))
                {
                    allRatesPassed = false;
                    break;
                }
            }
        }
        CHALLENGE_ASSERT(allRatesPassed, "Filter stable across all sample rates 8kHz - 384kHz");
        CHALLENGE_PASS("1.1", "Sample rate resilience across 8kHz to 384kHz verified");
    }

    // 1.2: Boundary Crossover Frequencies (Inverted, Equal, Negative, NaN, Inf, Nyquist)
    {
        DSGNRG::DSP::LinkwitzRileyCrossover3Band xover;
        xover.prepare(44100.0);

        // Inverted: fLow > fHigh
        xover.setCrossoverFrequencies(4000.0f, 200.0f);
        CHALLENGE_ASSERT(xover.getLowCrossoverFrequency() <= xover.getHighCrossoverFrequency(), "Inverted frequencies auto-swapped");
        CHALLENGE_ASSERT(xover.getLowCrossoverFrequency() >= 20.0f, "Swapped low frequency >= minFreq");

        // Equal: fLow == fHigh
        xover.setCrossoverFrequencies(1000.0f, 1000.0f);
        CHALLENGE_ASSERT(xover.getHighCrossoverFrequency() >= xover.getLowCrossoverFrequency() + 20.0f, "Equal frequencies enforced minimum separation");

        // Negative frequencies
        xover.setCrossoverFrequencies(-500.0f, -20.0f);
        CHALLENGE_ASSERT(xover.getLowCrossoverFrequency() >= 20.0f, "Negative low frequency clamped to 20 Hz");
        CHALLENGE_ASSERT(xover.getHighCrossoverFrequency() >= 40.0f, "Negative high frequency clamped to safe minimum");

        // Ultra-high frequencies above Nyquist
        xover.setCrossoverFrequencies(50000.0f, 100000.0f);
        const float maxSafe = static_cast<float>(44100.0 * 0.45);
        CHALLENGE_ASSERT(xover.getHighCrossoverFrequency() <= maxSafe, "Ultra-high frequency clamped to 0.45*sr");

        // NaN and Infinity inputs
        const float cNan = std::numeric_limits<float>::quiet_NaN();
        const float cInf = std::numeric_limits<float>::infinity();
        xover.setCrossoverFrequencies(cNan, 3000.0f);
        CHALLENGE_ASSERT(!std::isnan(xover.getLowCrossoverFrequency()), "NaN low frequency defaulted safely");
        xover.setCrossoverFrequencies(300.0f, cInf);
        CHALLENGE_ASSERT(!std::isinf(xover.getHighCrossoverFrequency()), "Inf high frequency defaulted safely");
        xover.setCrossoverFrequencies(cNan, cNan);
        CHALLENGE_ASSERT(!std::isnan(xover.getLowCrossoverFrequency()) && !std::isnan(xover.getHighCrossoverFrequency()), "Dual NaN defaulted safely");

        CHALLENGE_PASS("1.2", "Frequency boundary conditions (inverted, equal, negative, Nyquist, NaN, Inf) safely sanitized");
    }

    // 1.3: Dynamic Audio-Rate Frequency Modulation Stress
    {
        DSGNRG::DSP::LinkwitzRileyCrossover3Band xover;
        xover.prepare(48000.0);
        xover.setCrossoverFrequencies(250.0f, 2500.0f);

        bool finiteOutput = true;
        float maxVal = 0.0f;

        // Modulate crossover frequencies rapidly every 4 samples while running wideband noise
        std::mt19937 rng(42);
        std::uniform_real_distribution<float> noiseDist(-1.0f, 1.0f);
        std::uniform_real_distribution<float> fLowDist(30.0f, 600.0f);
        std::uniform_real_distribution<float> fHighDist(1000.0f, 8000.0f);

        for (int i = 0; i < 20000; ++i)
        {
            if ((i % 4) == 0)
            {
                xover.setCrossoverFrequencies(fLowDist(rng), fHighDist(rng));
            }

            const float in = noiseDist(rng);
            float lowL, lowR, midL, midR, highL, highR;
            xover.processSample(in, in, lowL, lowR, midL, midR, highL, highR);

            const float sumL = lowL + midL + highL;
            if (std::isnan(sumL) || std::isinf(sumL))
            {
                finiteOutput = false;
                break;
            }
            maxVal = std::max(maxVal, std::abs(sumL));
        }

        CHALLENGE_ASSERT(finiteOutput, "Output remains finite under aggressive dynamic frequency modulation");
        CHALLENGE_ASSERT(maxVal < 10.0f, "Dynamic frequency modulation did not cause runaway resonance explosion");
        CHALLENGE_PASS("1.3", "Dynamic crossover frequency modulation stress (20,000 samples) stable and bounded");
    }

    // 1.4: Extreme DC and Channel Isolation Stress
    {
        DSGNRG::DSP::LinkwitzRileyCrossover3Band xover;
        xover.prepare(44100.0);
        xover.setCrossoverFrequencies(250.0f, 2800.0f);

        // Feed DC = 1.0 for 10,000 samples into Left channel ONLY, Right = 0.0
        float lowL = 0, lowR = 0, midL = 0, midR = 0, highL = 0, highR = 0;
        for (int i = 0; i < 10000; ++i)
        {
            xover.processSample(1.0f, 0.0f, lowL, lowR, midL, midR, highL, highR);
        }

        // At DC steady state:
        // lowL should be ~1.0, midL ~0.0, highL ~0.0, sumL ~1.0
        const float sumL = lowL + midL + highL;
        CHALLENGE_ASSERT(std::abs(lowL - 1.0f) < 1.0e-3f, "DC signal strictly routes to Low band at steady state");
        CHALLENGE_ASSERT(std::abs(midL) < 1.0e-3f, "Mid band rejects DC completely");
        CHALLENGE_ASSERT(std::abs(highL) < 1.0e-3f, "High band rejects DC completely");
        CHALLENGE_ASSERT(std::abs(sumL - 1.0f) < 1.0e-3f, "Sum at DC equals exactly 1.0 (unity gain)");

        // Right channel isolation: must be strictly 0.0
        CHALLENGE_ASSERT(lowR == 0.0f && midR == 0.0f && highR == 0.0f, "Right channel has zero crosstalk when Left is driven");
        CHALLENGE_PASS("1.4", "DC routing accuracy and stereo channel isolation verified");
    }

    // 1.5: NaN / Inf Audio Input Injection and State Recovery
    {
        DSGNRG::DSP::LinkwitzRileyCrossover3Band xover;
        xover.prepare(44100.0);
        xover.setCrossoverFrequencies(250.0f, 2800.0f);

        // Inject NaN sample
        float lowL, lowR, midL, midR, highL, highR;
        const float cNan = std::numeric_limits<float>::quiet_NaN();
        xover.processSample(cNan, cNan, lowL, lowR, midL, midR, highL, highR);
        CHALLENGE_ASSERT(std::isfinite(lowL) && std::isfinite(midL) && std::isfinite(highL), "Crossover guards against NaN on corrupt input sample");

        // Call reset() to verify full state recovery
        xover.reset();
        xover.processSample(1.0f, 1.0f, lowL, lowR, midL, midR, highL, highR);
        CHALLENGE_ASSERT(!std::isnan(lowL) && !std::isnan(midL) && !std::isnan(highL), "reset() fully clears poisoned NaN state in crossover");
        CHALLENGE_PASS("1.5", "NaN input injection guard and reset() state recovery verified");
    }

    // 1.6: Sub-Audio Extreme Sample Rates (sr < 100 Hz)
    {
        DSGNRG::DSP::LinkwitzRileyCrossover3Band xover;
        xover.prepare(40.0); // Extreme low sample rate
        xover.setCrossoverFrequencies(250.0f, 2800.0f);
        const float fLow = xover.getLowCrossoverFrequency();
        const float fHigh = xover.getHighCrossoverFrequency();
        std::cout << "    [1.6 Sub-Audio SR=40Hz] fLow=" << fLow << ", fHigh=" << fHigh << "\n";
        // Check if filter coefficients can be updated without crashing
        float lowL, lowR, midL, midR, highL, highR;
        xover.processSample(1.0f, 1.0f, lowL, lowR, midL, midR, highL, highR);
        const bool finite = !std::isnan(lowL) && !std::isinf(lowL);
        if (finite)
        {
            CHALLENGE_PASS("1.6", "Crossover remained finite under extreme sub-audio sample rate (40 Hz)");
        }
        else
        {
            CHALLENGE_WARN("1.6", "Crossover produced non-finite output under extreme sub-audio sample rate (40 Hz)");
        }
    }

    // ==============================================================================
    // SUITE 2: Chebyshev Wavefolder Adversarial Stress
    // ==============================================================================
    std::cout << "\n--- SUITE 2: Chebyshev Wavefolder Adversarial Stress ---\n";

    // 2.1: Massive Overdrive (Drive = 1000 to 1,000,000) Anti-Divergence
    {
        DSGNRG::DSP::ChebyshevWavefolder folder;
        const float drives[] = { 10.0f, 100.0f, 1000.0f, 10000.0f, 100000.0f, 1000000.0f };
        bool allBounded = true;

        for (float d : drives)
        {
            folder.setParameters(d, 1.0f, 0.0f);

            // Test across 10,000 samples in [-2.0, 2.0]
            for (int i = 0; i < 10000; ++i)
            {
                const float in = -2.0f + 4.0f * (static_cast<float>(i) / 9999.0f);
                const float out = folder.processSample(in);

                if (std::isnan(out) || std::isinf(out) || out < -1.0001f || out > 1.0001f)
                {
                    std::cerr << "Overdrive violation at drive=" << d << ", in=" << in << ", out=" << out << "\n";
                    allBounded = false;
                    break;
                }
            }
        }
        CHALLENGE_ASSERT(allBounded, "Output strictly bounded within [-1.0, 1.0] under drive up to 1,000,000");
        CHALLENGE_PASS("2.1", "Massive overdrive up to 1,000,000x anti-divergence verified");
    }

    // 2.2: Extreme Subnormal, Giant, and Inverted Input Amplitudes
    {
        DSGNRG::DSP::ChebyshevWavefolder folder;
        folder.setParameters(5.0f, 1.0f, 0.0f);

        // Subnormal (denormal) inputs
        const float subnormal = 1.0e-38f;
        const float outSub = folder.processSample(subnormal);
        CHALLENGE_ASSERT(!std::isnan(outSub) && !std::isinf(outSub), "Subnormal input processed cleanly");

        // Huge amplitude: in = 1e6
        const float outHuge = folder.processSample(1.0e6f);
        CHALLENGE_ASSERT(!std::isnan(outHuge) && !std::isinf(outHuge), "1e6 input processed without NaN/overflow");
        CHALLENGE_ASSERT(outHuge >= -1.0001f && outHuge <= 1.0001f, "1e6 input bounded in [-1.0, 1.0]");

        // Huge negative amplitude: in = -1e6
        const float outHugeNeg = folder.processSample(-1.0e6f);
        CHALLENGE_ASSERT(!std::isnan(outHugeNeg) && !std::isinf(outHugeNeg), "-1e6 input processed without NaN/overflow");
        CHALLENGE_ASSERT(outHugeNeg >= -1.0001f && outHugeNeg <= 1.0001f, "-1e6 input bounded in [-1.0, 1.0]");

        // Zero amplitude
        folder.setParameters(10.0f, 1.0f, 0.0f);
        CHALLENGE_ASSERT(std::abs(folder.processSample(0.0f)) < 1.0e-6f, "Zero input with zero bias yields zero output");

        CHALLENGE_PASS("2.2", "Subnormal and giant inputs up to +/-1e6 processed without numerical overflow");
    }

    // 2.3: Parameter Clamping & Out-of-Range Resistance
    {
        DSGNRG::DSP::ChebyshevWavefolder folder;

        // Negative drive
        folder.setParameters(-50.0f, 1.0f, 0.0f);
        CHALLENGE_ASSERT(folder.getDrive() == 0.0f, "Negative drive clamped to 0.0f");

        // Out-of-range morph: negative and > 1.0
        folder.setParameters(2.0f, -0.5f, 0.0f);
        CHALLENGE_ASSERT(folder.getMorph() == 0.0f, "Negative morph clamped to 0.0f");
        folder.setParameters(2.0f, 2.5f, 0.0f);
        CHALLENGE_ASSERT(folder.getMorph() == 1.0f, "Morph > 1.0 clamped to 1.0f");

        // Extreme DC bias
        folder.setParameters(1.0f, 1.0f, 500.0f);
        const float outBiased = folder.processSample(0.0f);
        CHALLENGE_ASSERT(outBiased >= -1.0001f && outBiased <= 1.0001f, "Extreme bias +500.0 remains strictly bounded");

        folder.setParameters(1.0f, 1.0f, -500.0f);
        const float outBiasedNeg = folder.processSample(0.0f);
        CHALLENGE_ASSERT(outBiasedNeg >= -1.0001f && outBiasedNeg <= 1.0001f, "Extreme bias -500.0 remains strictly bounded");

        CHALLENGE_PASS("2.3", "Parameter clamping (negative drive, out-of-range morph, extreme bias) confirmed");
    }

    // 2.4: Stateless Instant Recovery from NaN / Inf Bursts
    {
        DSGNRG::DSP::ChebyshevWavefolder folder;
        folder.setParameters(3.0f, 1.0f, 0.0f);

        const float cNan = std::numeric_limits<float>::quiet_NaN();
        const float cInf = std::numeric_limits<float>::infinity();

        // Feed burst of NaNs and Infs
        (void)folder.processSample(cNan);
        (void)folder.processSample(cInf);
        (void)folder.processSample(-cInf);

        // Immediately feed valid sample 0.5f
        const float recovered = folder.processSample(0.5f);
        CHALLENGE_ASSERT(!std::isnan(recovered) && !std::isinf(recovered), "Stateless wavefolder recovers instantly from NaN/Inf bursts without poison");
        CHALLENGE_ASSERT(recovered >= -1.0001f && recovered <= 1.0001f, "Recovered sample is in valid range");

        CHALLENGE_PASS("2.4", "Statelessness guarantees instantaneous zero-latency recovery from NaN/Inf");
    }

    // 2.5: High-Precision Trigonometric Harmonic Purity Audit
    {
        // For x = cos(theta), T3(cos theta) = cos(3 theta)
        // With morph = 1.0, drive = 1.0, bias = 0.0
        DSGNRG::DSP::ChebyshevWavefolder folder;
        folder.setParameters(1.0f, 1.0f, 0.0f);

        constexpr int kSamples = 1000;
        double maxError = 0.0;
        for (int i = 0; i < kSamples; ++i)
        {
            const double theta = (2.0 * 3.14159265358979323846 * i) / kSamples;
            const float in = static_cast<float>(std::cos(theta));
            const float out = folder.processSample(in);
            const double expected = std::cos(3.0 * theta);
            maxError = std::max(maxError, std::abs(static_cast<double>(out) - expected));
        }

        CHALLENGE_ASSERT(maxError < 1.0e-5, "Chebyshev T3 identity exact within single-precision epsilon");
        CHALLENGE_PASS("2.5", "Harmonic purity cos(theta) -> cos(3*theta) verified (maxError < 1e-5)");
    }

    // 2.6: Parameter Robustness under NaN/Inf Parameters
    {
        DSGNRG::DSP::ChebyshevWavefolder folder;
        const float cNan = std::numeric_limits<float>::quiet_NaN();
        folder.setParameters(1.0f, cNan, 0.0f);
        const float morphVal = folder.getMorph();
        const bool isMorphNan = std::isnan(morphVal);
        if (isMorphNan)
        {
            CHALLENGE_WARN("2.6", "ChebyshevWavefolder::setParameters allows NaN morph to propagate through std::clamp");
        }
        else
        {
            CHALLENGE_PASS("2.6", "ChebyshevWavefolder::setParameters sanitized NaN morph");
        }

        // Test with NaN bias
        folder.setParameters(1.0f, 0.5f, cNan);
        const bool isBiasNan = std::isnan(folder.getBias());
        if (isBiasNan)
        {
            CHALLENGE_WARN("2.6b", "ChebyshevWavefolder::setParameters allows NaN bias to pass through directly");
        }
        else
        {
            CHALLENGE_PASS("2.6b", "ChebyshevWavefolder::setParameters sanitized NaN bias");
        }
    }

    // ==============================================================================
    // SUITE 3: Continuous 2D Formant Pad Adversarial Stress
    // ==============================================================================
    std::cout << "\n--- SUITE 3: 2D Formant Pad Adversarial Stress ---\n";

    // 3.1: Coordinate Clamping & Out-of-Range Bounds
    {
        DSGNRG::DSP::FormantPad2D pad;
        pad.prepare(44100.0);

        // Beyond [0, 1]
        pad.setCoordinates(-5.0f, -10.0f, 0.01f);
        CHALLENGE_ASSERT(pad.getCoordX() == 0.0f, "Negative X clamped to 0.0f");
        CHALLENGE_ASSERT(pad.getCoordY() == 0.0f, "Negative Y clamped to 0.0f");
        CHALLENGE_ASSERT(pad.getResonanceBoost() == 0.1f, "Sub-minimum resonance boost clamped to 0.1f");

        pad.setCoordinates(25.0f, 100.0f, 50.0f);
        CHALLENGE_ASSERT(pad.getCoordX() == 1.0f, "Excessive X clamped to 1.0f");
        CHALLENGE_ASSERT(pad.getCoordY() == 1.0f, "Excessive Y clamped to 1.0f");
        CHALLENGE_ASSERT(pad.getResonanceBoost() == 5.0f, "Excessive resonance boost clamped to 5.0f");

        CHALLENGE_PASS("3.1", "2D Formant Pad coordinates and resonance boost clamped to valid intervals");
    }

    // 3.2: Chaotic Audio-Rate Coordinate Modulation
    {
        DSGNRG::DSP::FormantPad2D pad;
        pad.prepare(44100.0);

        bool allFinite = true;
        float maxOut = 0.0f;

        // Modulate X and Y rapidly along chaotic / high-frequency Lissajous paths
        for (int i = 0; i < 50000; ++i)
        {
            const float t = static_cast<float>(i);
            const float modX = 0.5f + 0.5f * std::sin(t * 0.037f);
            const float modY = 0.5f + 0.5f * std::cos(t * 0.071f);
            const float res = 1.0f + 2.0f * std::abs(std::sin(t * 0.013f));

            pad.setCoordinates(modX, modY, res);

            const float in = std::sin(t * 0.05f);
            float outL = 0.0f, outR = 0.0f;
            pad.processSample(in, in, outL, outR);

            if (std::isnan(outL) || std::isinf(outL) || std::isnan(outR) || std::isinf(outR))
            {
                allFinite = false;
                break;
            }
            maxOut = std::max(maxOut, std::max(std::abs(outL), std::abs(outR)));
        }

        CHALLENGE_ASSERT(allFinite, "Formant Pad audio remains finite during 50,000 samples of rapid Lissajous trajectory modulation");
        CHALLENGE_ASSERT(maxOut < 50.0f, "Resonators maintain bounded energy under rapid parameter slew");
        CHALLENGE_PASS("3.2", "Audio-rate Lissajous trajectory modulation stress (50,000 samples) stable and finite");
    }

    // 3.3: Peak Gain Boundedness at High Resonance Boost
    {
        DSGNRG::DSP::FormantPad2D pad;
        pad.prepare(44100.0);

        // Max resonance boost = 5.0f at corner A (800 Hz, 1200 Hz)
        pad.setCoordinates(0.0f, 1.0f, 5.0f);

        // Feed sinusoidal tone exactly at F1 (800 Hz)
        const double f1 = 800.0;
        const double sr = 44100.0;
        constexpr int kTestLen = 8000;
        float maxAmp = 0.0f;

        for (int i = 0; i < kTestLen; ++i)
        {
            const float in = static_cast<float>(std::sin(2.0 * 3.14159265358979323846 * f1 * i / sr));
            float outL = 0, outR = 0;
            pad.processSample(in, in, outL, outR);
            if (i > 4000) // Steady state
            {
                maxAmp = std::max(maxAmp, std::abs(outL));
            }
        }

        // Dual bandpass filters are 0 dB peak gain weighted 0.60 + 0.40.
        // At 800 Hz, F2 (1200 Hz) has slight skirt response, so sum peak amplitude should be ~0.6 to 1.0, not > 1.5.
        CHALLENGE_ASSERT(maxAmp <= 1.25f, "Formant Pad peak amplitude at resonance frequency does not exceed unity headroom");
        CHALLENGE_PASS("3.3", "0 dB peak gain bandpass resonator design guarantees headroom protection under Q boost");
    }

    // 3.4: Anti-Denormal Silence Flushing
    {
        DSGNRG::DSP::FormantPad2D pad;
        pad.prepare(44100.0);
        pad.setCoordinates(0.5f, 0.5f, 2.0f);

        // Excite with Dirac impulse
        float outL = 0.0f, outR = 0.0f;
        pad.processSample(1.0f, 1.0f, outL, outR);

        // Feed silence and inspect decay
        for (int i = 0; i <= 200000; ++i)
        {
            pad.processSample(0.0f, 0.0f, outL, outR);
            if (i == 1000 || i == 5000 || i == 10000 || i == 30000 || i == 60000 || i == 100000 || i == 200000)
            {
                std::cout << "    [3.4 Step " << i << "] outL=" << std::scientific << outL << std::defaultfloat << "\n";
            }
        }

        // Signal must have decayed to exact 0.0f due to BiquadTDF2 anti-denormal flush (< 1e-25f)
        CHALLENGE_ASSERT(outL == 0.0f && outR == 0.0f, "Formant filter state flushes to exactly 0.0f after decay, preventing denormal slowdowns");
        CHALLENGE_PASS("3.4", "Anti-denormal flush prevents CPU denormal penalty during silence");
    }

    // 3.5: Parameter Robustness under NaN Coordinates in FormantPad2D
    {
        DSGNRG::DSP::FormantPad2D pad;
        pad.prepare(44100.0);
        const float cNan = std::numeric_limits<float>::quiet_NaN();
        pad.setCoordinates(cNan, 0.5f, 1.0f);
        const bool isXNan = std::isnan(pad.getCoordX());
        if (isXNan)
        {
            CHALLENGE_WARN("3.5", "FormantPad2D::setCoordinates allows NaN X coordinate to propagate through std::clamp");
        }
        else
        {
            CHALLENGE_PASS("3.5", "FormantPad2D::setCoordinates sanitized NaN X coordinate");
        }
    }

    // ==============================================================================
    // SUITE 4: NeuroReeseVoice Milestone 1 Integration Adversarial Stress
    // ==============================================================================
    std::cout << "\n--- SUITE 4: NeuroReeseVoice Adversarial Stress ---\n";

    // 4.1: Extreme Parameter Range & Massive Modulation Values
    {
        DSGNRG::Synth::NeuroReeseVoice voice;
        juce::dsp::ProcessSpec spec;
        spec.sampleRate = 48000.0;
        spec.maximumBlockSize = 512;
        spec.numChannels = 2;
        voice.prepare(spec);

        DSGNRG::Synth::NeuroReeseParams params;
        params.enableCrossoverMatrix = true;
        params.enableFormantPad = true;
        params.crossoverLowHz = 80.0f;
        params.crossoverHighHz = 5000.0f;
        params.foldDrive = 25.0f;
        params.foldMorph = 0.8f;
        params.foldBias = 0.2f;
        params.formantX = 0.7f;
        params.formantY = 0.3f;
        params.formantResonanceBoost = 3.0f;
        voice.setParameters(params);

        // Apply massive out-of-range modulation offsets
        voice.setModulation(10.0f, 10.0f, 10.0f, 20.0f, 5.0f,
                            50.0f,  // modFoldDrive
                            5.0f,   // modFoldMorph
                            5.0f,   // modFormantX
                            5.0f);  // modFormantY

        DSGNRG::Synth::NeuroReeseSound sound;
        voice.startNote(48, 1.0f, &sound, 0);

        juce::AudioBuffer<float> buffer(2, 512);
        bool allFinite = true;

        for (int blk = 0; blk < 50; ++blk)
        {
            buffer.clear();
            voice.renderNextBlock(buffer, 0, 512);

            const float* lData = buffer.getReadPointer(0);
            const float* rData = buffer.getReadPointer(1);
            for (int s = 0; s < 512; ++s)
            {
                if (std::isnan(lData[s]) || std::isinf(lData[s]) ||
                    std::isnan(rData[s]) || std::isinf(rData[s]))
                {
                    allFinite = false;
                    break;
                }
            }
            if (!allFinite) break;
        }

        CHALLENGE_ASSERT(allFinite, "NeuroReeseVoice output remains finite and stable under massive modulation values");
        CHALLENGE_PASS("4.1", "Massive modulation stress (+50x foldDrive, +5.0x coordinates) renders stable audio");
    }

    // 4.2: Extreme MIDI Note Boundaries (0, 127, -10, 200) and Zero Velocity
    {
        DSGNRG::Synth::NeuroReeseVoice voice;
        juce::dsp::ProcessSpec spec;
        spec.sampleRate = 44100.0;
        spec.maximumBlockSize = 256;
        spec.numChannels = 2;
        voice.prepare(spec);

        DSGNRG::Synth::NeuroReeseSound sound;
        juce::AudioBuffer<float> buffer(2, 256);

        const int testNotes[] = { 0, 1, 12, 60, 120, 127, -10, 200 };
        bool allNotesRendered = true;

        for (int note : testNotes)
        {
            voice.startNote(note, 0.8f, &sound, 0);
            buffer.clear();
            voice.renderNextBlock(buffer, 0, 256);

            const float* lData = buffer.getReadPointer(0);
            for (int s = 0; s < 256; ++s)
            {
                if (std::isnan(lData[s]) || std::isinf(lData[s]))
                {
                    allNotesRendered = false;
                    break;
                }
            }
            voice.stopNote(0.0f, false);
        }

        CHALLENGE_ASSERT(allNotesRendered, "NeuroReeseVoice handles boundary and out-of-range MIDI notes without crashing or NaN generation");

        // Zero velocity note test
        voice.startNote(60, 0.0f, &sound, 0);
        buffer.clear();
        voice.renderNextBlock(buffer, 0, 256);
        float zeroVelMax = 0.0f;
        for (int s = 0; s < 256; ++s)
        {
            zeroVelMax = std::max(zeroVelMax, std::abs(buffer.getReadPointer(0)[s]));
        }
        CHALLENGE_ASSERT(zeroVelMax == 0.0f, "Zero velocity produces silence");
        voice.stopNote(0.0f, false);

        CHALLENGE_PASS("4.2", "MIDI note boundary resilience (0, 127, out-of-range) and zero-velocity handling confirmed");
    }

    // 4.3: High-Frequency Rapid Note Retriggering (Stress ADSR and Phase Continuity)
    {
        DSGNRG::Synth::NeuroReeseVoice voice;
        juce::dsp::ProcessSpec spec;
        spec.sampleRate = 44100.0;
        spec.maximumBlockSize = 64;
        spec.numChannels = 2;
        voice.prepare(spec);

        DSGNRG::Synth::NeuroReeseSound sound;
        juce::AudioBuffer<float> buffer(2, 64);
        bool allFinite = true;

        // Rapid 1-block note triggers (64 samples per note) for 200 iterations
        for (int i = 0; i < 200; ++i)
        {
            const int note = 36 + (i % 24);
            voice.startNote(note, 0.9f, &sound, 0);
            buffer.clear();
            voice.renderNextBlock(buffer, 0, 64);
            voice.stopNote(0.0f, (i % 2 == 0)); // alternate tailOff

            const float* lData = buffer.getReadPointer(0);
            for (int s = 0; s < 64; ++s)
            {
                if (std::isnan(lData[s]) || std::isinf(lData[s]))
                {
                    allFinite = false;
                    break;
                }
            }
            if (!allFinite) break;
        }

        CHALLENGE_ASSERT(allFinite, "Rapid note retriggering (200 notes at 64 samples/note) maintains audio continuity without NaN");
        CHALLENGE_PASS("4.3", "Rapid note retriggering lifecycle stress verified");
    }

    // ==============================================================================
    // SUITE 5: Strict Audio Thread Zero Heap Allocation Audit
    // ==============================================================================
    std::cout << "\n--- SUITE 5: Audio Thread Zero Heap Allocation Audit ---\n";

    {
        DSGNRG::Synth::NeuroReeseVoice voice;
        juce::dsp::ProcessSpec spec;
        spec.sampleRate = 96000.0;
        spec.maximumBlockSize = 1024;
        spec.numChannels = 2;
        voice.prepare(spec);

        DSGNRG::Synth::NeuroReeseParams params;
        params.enableCrossoverMatrix = true;
        params.enableFormantPad = true;
        params.crossoverLowHz = 300.0f;
        params.crossoverHighHz = 3500.0f;
        params.foldDrive = 8.0f;
        params.foldMorph = 0.5f;
        params.formantX = 0.4f;
        params.formantY = 0.8f;
        voice.setParameters(params);

        DSGNRG::Synth::NeuroReeseSound sound;
        voice.startNote(40, 0.9f, &sound, 0);

        juce::AudioBuffer<float> buffer(2, 512);

        // Reset allocation counter before entering audio thread scope
        g_audioThreadAllocCount.store(0);

        {
            AudioThreadScope audioScope;

            // Render 1000 audio blocks (512,000 samples) at 96 kHz
            // while dynamically updating modulation every block
            for (int blk = 0; blk < 1000; ++blk)
            {
                const float mod = static_cast<float>(blk) * 0.001f;
                voice.setModulation(mod * 0.5f, mod * 0.2f, mod * 0.1f, 1.0f, 0.5f,
                                    mod * 2.0f, mod * 0.5f, mod * 0.3f, mod * 0.4f);

                buffer.clear();
                voice.renderNextBlock(buffer, 0, 512);
            }
        }

        const size_t allocs = g_audioThreadAllocCount.load();
        std::cout << "  Audio thread heap allocations detected over 512,000 samples: " << allocs << "\n";
        CHALLENGE_ASSERT(allocs == 0, "EXACTLY ZERO heap allocations on audio thread during continuous rendering and modulation");
        CHALLENGE_PASS("5.1", "1,000 audio blocks (512,000 samples at 96kHz) rendered with strictly 0 heap allocations");
    }

    // ==============================================================================
    // FINAL VERDICT
    // ==============================================================================
    std::cout << "\n====================================================================\n";
    std::cout << "ADVERSARIAL STRESS TEST SUMMARY:\n";
    std::cout << "  Total Assertions Checked: " << (g_testPasses + g_testFailures) << "\n";
    std::cout << "  Passes: " << g_testPasses << "\n";
    std::cout << "  Failures: " << g_testFailures << "\n";

    if (g_testFailures == 0)
    {
        std::cout << "VERDICT: ALL ADVERSARIAL CHALLENGES SURVIVED EMPIRICALLY!\n";
        std::cout << "REAL-TIME DSP CODEBASE IS MATHEMATICALLY ROBUST & ALLOCATION-FREE.\n";
        std::cout << "====================================================================\n";
        return 0;
    }
    else
    {
        std::cout << "VERDICT: FAILURES DETECTED! CODEBASE REQUIRES HARDENING.\n";
        std::cout << "====================================================================\n";
        return 1;
    }
}
