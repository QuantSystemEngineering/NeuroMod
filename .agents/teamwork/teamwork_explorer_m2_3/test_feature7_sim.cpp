#include <iostream>
#include <vector>
#include <array>
#include <atomic>
#include <cstdint>
#include <cassert>
#include <cmath>
#include <cstdlib>
#include <algorithm>
#include <iomanip>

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

void* operator new[](size_t size) {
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

void operator delete[](void* p) noexcept {
    std::free(p);
}

void operator delete(void* p, size_t) noexcept {
    std::free(p);
}

void operator delete[](void* p, size_t) noexcept {
    std::free(p);
}

struct AudioThreadScope {
    AudioThreadScope()  { t_isAudioThread = true; }
    ~AudioThreadScope() { t_isAudioThread = false; }
};

#define TEST_ASSERT(cond, msg) \
    do { \
        if (!(cond)) { \
            std::cerr << "  [FAIL] " << msg << " (" << __FILE__ << ":" << __LINE__ << ")\n"; \
            std::exit(1); \
        } \
    } while (0)

#define TEST_PASS(id, msg) \
    std::cout << "  [PASS] " << id << ": " << msg << "\n"

namespace DSGNRG::DSP
{

// ==============================================================================
// 32-Sample Raised-Cosine Micro-Fade Table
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
// Transient Pitch Envelope State Machine
// P(t) = 2^((Tune + Punch * e^(-t/tau)) / 12)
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
        if (decaySeconds > 0.0001f)
        {
            decayCoeff = static_cast<float>(std::exp(-1.0 / (static_cast<double>(decaySeconds) * sr)));
        }
        else
        {
            decayCoeff = 0.0f;
        }
    }

    inline float getNextPitchMultiplier() noexcept
    {
        float mult = baseRatio;
        if (punchSemitones != 0.0f && pitchEnvPhase > 1e-7f)
        {
            const float semiOffset = punchSemitones * pitchEnvPhase;
            mult *= std::exp2f(semiOffset / 12.0f);
            pitchEnvPhase *= decayCoeff;
        }
        else
        {
            pitchEnvPhase = 0.0f;
        }
        return mult;
    }

    float getCurrentPhase() const noexcept { return pitchEnvPhase; }
    float getDecayCoeff() const noexcept { return decayCoeff; }

private:
    double sr = 44100.0;
    float baseRatio = 1.0f;
    float punchSemitones = 0.0f;
    float pitchEnvPhase = 0.0f;
    float decayCoeff = 0.0f;
};

// ==============================================================================
// Interpolation Routines
// ==============================================================================
enum class InterpolationMode : uint8_t
{
    Linear,
    Hermite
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
// BreakSliceVoice: Real-time safe slice playback voice with micro-fades and reverse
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
        startSample = 0;
        endSample = 0;
        sliceLength = 0;
        currentOffset = 0.0;
        renderedSamples = 0;
        chokeFadeRemaining = 0;
        isReverse = false;
        velocity = 1.0f;
    }

    void stop() noexcept
    {
        state = SliceVoiceState::Idle;
    }

    void startSlice(const float* const* channelData, int numChannels, int64_t bufferTotalSamples,
                    int64_t sliceStart, int64_t sliceEnd, bool reverse,
                    float tuneSemi, float punchSemi, float decaySec,
                    float noteVel, double sourceSr = 44100.0) noexcept
    {
        if (channelData == nullptr || numChannels <= 0 || sliceStart < 0 || sliceEnd <= sliceStart || sliceEnd > bufferTotalSamples)
        {
            reset();
            return;
        }

        activeBuffer = channelData;
        totalBufferSamples = bufferTotalSamples;
        channels = numChannels;
        startSample = sliceStart;
        endSample = sliceEnd;
        sliceLength = sliceEnd - sliceStart;
        isReverse = reverse;
        velocity = noteVel;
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

        // Compute source read position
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

        // Sample interpolation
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

        // Apply 32-sample micro-fade gain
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

        const float totalGain = velocity * fadeGain;
        outL += sL * totalGain;
        outR += sR * totalGain;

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
};

} // namespace DSGNRG::DSP

// ==============================================================================
// Standalone Test Runner
// ==============================================================================
int main()
{
    std::cout << "====================================================================\n";
    std::cout << "DSGNRG FEATURE 7 SIMULATION & VERIFICATION TEST\n";
    std::cout << "Target: Transient Pitch Envelope, Reverse Playback, 32-sample Micro-Fade\n";
    std::cout << "====================================================================\n\n";

    using namespace DSGNRG::DSP;

    // Test 1: Raised-Cosine Micro-Fade Table Properties
    {
        std::cout << "--- TEST 1: Raised-Cosine Micro-Fade Properties ---\n";
        TEST_ASSERT(std::abs(MicroFadeLookup::getGain(0) - 0.0f) < 1e-6f, "Index 0 must be 0.0 (silence)");
        TEST_ASSERT(std::abs(MicroFadeLookup::getGain(16) - 0.5f) < 1e-6f, "Index 16 must be 0.5 (-6dB)");
        TEST_ASSERT(std::abs(MicroFadeLookup::getGain(32) - 1.0f) < 1e-6f, "Index 32 must be 1.0 (unity)");
        TEST_ASSERT(MicroFadeLookup::getGain(50) == 1.0f, "Index > 32 must clamp to 1.0");

        // Verify monotonic strictly increasing
        for (int i = 1; i <= 32; ++i)
        {
            TEST_ASSERT(MicroFadeLookup::getGain(i) > MicroFadeLookup::getGain(i - 1), "Table must be strictly monotonic");
        }

        // Verify C1 smooth derivatives at endpoints:
        const float slopeStart = MicroFadeLookup::getGain(1) - MicroFadeLookup::getGain(0);
        const float slopeCenter = MicroFadeLookup::getGain(17) - MicroFadeLookup::getGain(16);
        const float slopeEnd = MicroFadeLookup::getGain(32) - MicroFadeLookup::getGain(31);
        TEST_ASSERT(slopeStart < slopeCenter, "Start slope must be much flatter than center slope");
        TEST_ASSERT(slopeEnd < slopeCenter, "End slope must be much flatter than center slope");
        TEST_PASS("1.1", "MicroFadeLookup table verified for C1 smoothness and exact endpoints");
    }

    // Test 2: Transient Pitch Envelope Equation Verification
    {
        std::cout << "\n--- TEST 2: Transient Pitch Envelope P(t) Verification ---\n";
        const double sr = 44100.0;
        const float tune = 0.0f;
        const float punch = 12.0f; // +1 octave punch
        const float tau = 0.035f;  // 35 ms

        TransientPitchEnvelope env;
        env.prepare(sr);
        env.trigger(tune, punch, tau);

        // At sample 0: P(0) should equal 2^(12/12) = 2.0
        const float mult0 = env.getNextPitchMultiplier();
        TEST_ASSERT(std::abs(mult0 - 2.0f) < 0.01f, "Onset multiplier must be ~2.0 for 12 semitones punch");

        // Simulate 35ms (1543.5 samples)
        const int samplesTau = static_cast<int>(tau * sr);
        float multTau = 0.0f;
        for (int i = 1; i < samplesTau; ++i)
        {
            multTau = env.getNextPitchMultiplier();
        }
        // At t = tau: Punch * e^(-1) = 12 * 0.367879 = 4.4145 semitones. 2^(4.4145/12) = 1.2899
        const double expectedTau = std::pow(2.0, (12.0 * std::exp(-1.0)) / 12.0);
        TEST_ASSERT(std::abs(multTau - static_cast<float>(expectedTau)) < 0.02f, "Multiplier at t=tau must match theoretical decay");

        // Simulate up to 5*tau (~175ms)
        float multFinal = 0.0f;
        for (int i = samplesTau; i < samplesTau * 5; ++i)
        {
            multFinal = env.getNextPitchMultiplier();
        }
        // At 5*tau: Punch * e^(-5) = 12 * 0.0067 = 0.08 semitones. Multiplier ~1.004
        TEST_ASSERT(std::abs(multFinal - 1.0f) < 0.01f, "Multiplier at 5*tau must settle back to base ratio 1.0");

        TEST_PASS("2.1", "TransientPitchEnvelope matches continuous formula P(t) = 2^((Tune + Punch * e^(-t/tau))/12)");
    }

    // Test 3: Forward vs Reverse Slice Playback Pointer Trajectories
    {
        std::cout << "\n--- TEST 3: Forward vs Reverse Slice Playback Trajectories ---\n";
        const int64_t totalBufSize = 44100;
        std::vector<float> buffer(totalBufSize);
        for (int64_t i = 0; i < totalBufSize; ++i)
        {
            buffer[i] = static_cast<float>(i); // Linear ramp: value equals sample index
        }
        const float* channelPtrs[1] = { buffer.data() };

        const int64_t sliceStart = 1000;
        const int64_t sliceEnd = 2000;
        const int64_t sliceLen = sliceEnd - sliceStart; // 1000 samples

        // 3.1: Forward playback
        BreakSliceVoice voiceFwd;
        voiceFwd.prepare(44100.0);
        voiceFwd.startSlice(channelPtrs, 1, totalBufSize, sliceStart, sliceEnd, false, 0.0f, 0.0f, 0.0f, 1.0f);

        std::vector<float> renderedFwd;
        renderedFwd.reserve(1200);

        while (voiceFwd.isActive())
        {
            float outL = 0.0f, outR = 0.0f;
            voiceFwd.renderSample(outL, outR, InterpolationMode::Linear);
            if (outL > 0.0f || voiceFwd.isActive())
                renderedFwd.push_back(outL);
        }

        TEST_ASSERT(voiceFwd.getRenderedSamples() == sliceLen, "Forward voice should render exactly sliceLength samples at 1.0x speed");
        // Verify steady state sample values match source indices (after micro-fade onset)
        TEST_ASSERT(std::abs(renderedFwd[100] - 1100.0f) < 1e-3f, "Forward sample at n=100 should be buffer[1100]");
        TEST_PASS("3.1", "Forward playback reads linearly from startSample to endSample");

        // 3.2: Reverse playback
        BreakSliceVoice voiceRev;
        voiceRev.prepare(44100.0);
        voiceRev.startSlice(channelPtrs, 1, totalBufSize, sliceStart, sliceEnd, true, 0.0f, 0.0f, 0.0f, 1.0f);

        std::vector<float> renderedRev;
        renderedRev.reserve(1200);

        while (voiceRev.isActive())
        {
            float outL = 0.0f, outR = 0.0f;
            voiceRev.renderSample(outL, outR, InterpolationMode::Linear);
            if (outL > 0.0f || voiceRev.isActive())
                renderedRev.push_back(outL);
        }

        TEST_ASSERT(voiceRev.getRenderedSamples() == sliceLen, "Reverse voice should render exactly sliceLength samples at 1.0x speed");
        // Reverse playback at n=100 should be reading downwards from endSample - 1: 1999 - 100 = 1899
        TEST_ASSERT(std::abs(renderedRev[100] - 1899.0f) < 1e-3f, "Reverse sample at n=100 should be buffer[1899]");
        TEST_PASS("3.2", "Reverse playback reads downwards from (endSample - 1) to startSample");
    }

    // Test 4: Choke Group 32-Sample Crossfade Test
    {
        std::cout << "\n--- TEST 4: Choke Group 32-Sample Crossfade & Micro-Fades ---\n";
        const int64_t totalBufSize = 44100;
        std::vector<float> buffer(totalBufSize, 1.0f); // Constant DC 1.0f to test crossfade summation
        const float* channelPtrs[1] = { buffer.data() };

        BreakSliceVoice v1, v2;
        v1.prepare(44100.0);
        v2.prepare(44100.0);

        v1.startSlice(channelPtrs, 1, totalBufSize, 0, 10000, false, 0.0f, 0.0f, 0.0f, 1.0f);

        // Render 100 samples of v1: verify onset micro-fade and steady state
        for (int i = 0; i < 100; ++i)
        {
            float outL = 0.0f, outR = 0.0f;
            v1.renderSample(outL, outR);
            if (i < 32)
            {
                const float expectedGain = MicroFadeLookup::getGain(i);
                TEST_ASSERT(std::abs(outL - expectedGain) < 1e-4f, "Onset micro-fade gain must match table");
            }
            else
            {
                TEST_ASSERT(std::abs(outL - 1.0f) < 1e-4f, "Steady state gain must be 1.0");
            }
        }
        TEST_PASS("4.1", "Voice onset micro-fade verified against raised-cosine curve");

        // Now trigger choke on v1 and start v2
        v1.startChoke(32);
        v2.startSlice(channelPtrs, 1, totalBufSize, 10000, 20000, false, 0.0f, 0.0f, 0.0f, 1.0f);

        // During the 32-sample crossfade, measure sum of v1 + v2
        for (int i = 0; i < 32; ++i)
        {
            float outL1 = 0.0f, outR1 = 0.0f;
            float outL2 = 0.0f, outR2 = 0.0f;
            v1.renderSample(outL1, outR1);
            v2.renderSample(outL2, outR2);

            const float sum = outL1 + outL2;
            TEST_ASSERT(std::abs(sum - 1.0f) < 1e-4f, "Crossfade sum of v1 + v2 during choke must be perfectly 1.000000");
        }

        TEST_ASSERT(!v1.isActive(), "Voice 1 must be inactive after 32-sample choke fade");
        TEST_ASSERT(v2.isActive(), "Voice 2 must continue active after crossfade");
        TEST_PASS("4.2", "Choke crossfade achieves exact 1.000000 summation without pop or amplitude dip");
    }

    // Test 5: Real-Time Audio Thread Zero Heap Allocations
    {
        std::cout << "\n--- TEST 5: Real-Time Audio Thread Zero Heap Allocations ---\n";
        const int64_t totalBufSize = 88200;
        std::vector<float> bufL(totalBufSize, 0.5f);
        std::vector<float> bufR(totalBufSize, 0.5f);
        const float* channelPtrs[2] = { bufL.data(), bufR.data() };

        BreakSliceVoice voices[4];
        for (int v = 0; v < 4; ++v)
            voices[v].prepare(44100.0);

        g_audioThreadAllocCount.store(0);

        {
            AudioThreadScope scope;

            // Trigger multiple voices with pitch envelopes, reverse, chokes across 100,000 samples
            for (int block = 0; block < 1000; ++block)
            {
                if (block % 50 == 0)
                {
                    // Choke voice 0 and start voice 1
                    voices[0].startChoke(32);
                    voices[1].startSlice(channelPtrs, 2, totalBufSize, 500, 15000, (block % 100 == 0), 2.0f, 24.0f, 0.04f, 0.9f);
                }
                if (block % 70 == 0)
                {
                    voices[2].startSlice(channelPtrs, 2, totalBufSize, 20000, 35000, true, -3.0f, 12.0f, 0.02f, 0.8f);
                }

                float sumL = 0.0f, sumR = 0.0f;
                for (int s = 0; s < 100; ++s)
                {
                    for (int v = 0; v < 4; ++v)
                    {
                        voices[v].renderSample(sumL, sumR, InterpolationMode::Hermite);
                    }
                }
            }
        }

        const size_t allocs = g_audioThreadAllocCount.load();
        std::cout << "  [INFO] Audio thread allocations during steady-state rendering: " << allocs << "\n";
        TEST_ASSERT(allocs == 0, "Audio thread must perform ZERO heap allocations!");
        TEST_PASS("5.1", "Real-Time Audio Thread Safety certified: 0 heap allocations across 100,000 samples");
    }

    std::cout << "\n====================================================================\n";
    std::cout << "ALL 5 TEST SUITES PASSED EMPIRICALLY WITH ZERO ERRORS & ZERO ALLOCATIONS\n";
    std::cout << "====================================================================\n";
    return 0;
}
