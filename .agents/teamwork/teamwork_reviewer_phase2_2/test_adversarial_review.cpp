#include <iostream>
#include <vector>
#include <array>
#include <atomic>
#include <cstdint>
#include <cassert>
#include <cmath>
#include <thread>
#include <chrono>
#include <random>
#include <algorithm>

// Local copy of TransportController with the exact identifier fix (isLooping_ instead of isLooping)
// to stress test the underlying algorithm and see if any other logic bugs exist.

namespace DSGNRG::Engine
{

enum class TransportState
{
    Stopped,
    Playing,
    Paused
};

struct PlayheadSlice
{
    int64_t startSample{0};   // Absolute timeline sample index of slice start
    int64_t endSample{0};     // Absolute timeline sample index of slice end (exclusive)
    int bufferOffset{0};      // Offset in samples into the audio/MIDI block buffer
    int numSamples{0};        // Duration of slice in samples
};

class TransportController
{
public:
    TransportController() = default;
    ~TransportController() = default;

    void prepare(double newSampleRate) noexcept
    {
        sampleRate = (newSampleRate > 0.0) ? newSampleRate : 44100.0;
        updateTimingConstants();
    }

    void reset() noexcept
    {
        stop();
        currentSamplePosition.store(0, std::memory_order_release);
        pendingSeekSample.store(-1, std::memory_order_release);
        loopStart.store(0, std::memory_order_relaxed);
        loopEnd.store(0, std::memory_order_relaxed);
        loopEnabled_.store(false, std::memory_order_relaxed);
    }

    void play() noexcept
    {
        state.store(TransportState::Playing, std::memory_order_release);
    }

    void pause() noexcept
    {
        state.store(TransportState::Paused, std::memory_order_release);
    }

    void stop() noexcept
    {
        state.store(TransportState::Stopped, std::memory_order_release);
        currentSamplePosition.store(0, std::memory_order_release);
        pendingSeekSample.store(-1, std::memory_order_release);
    }

    bool isPlaying() const noexcept
    {
        return state.load(std::memory_order_relaxed) == TransportState::Playing;
    }

    bool isPaused() const noexcept
    {
        return state.load(std::memory_order_relaxed) == TransportState::Paused;
    }

    bool isStopped() const noexcept
    {
        return state.load(std::memory_order_relaxed) == TransportState::Stopped;
    }

    TransportState getState() const noexcept
    {
        return state.load(std::memory_order_relaxed);
    }

    void setBpm(double newBpm) noexcept
    {
        const double clampedBpm = std::clamp(newBpm, 20.0, 999.0);
        bpm.store(clampedBpm, std::memory_order_relaxed);
        updateTimingConstants();
    }

    double getBpm() const noexcept
    {
        return bpm.load(std::memory_order_relaxed);
    }

    double getSampleRate() const noexcept
    {
        return sampleRate;
    }

    double getSamplesPerQuarterNote() const noexcept
    {
        return samplesPerQuarterNote.load(std::memory_order_relaxed);
    }

    void setPositionSamples(int64_t targetSample) noexcept
    {
        pendingSeekSample.store(std::max<int64_t>(0, targetSample), std::memory_order_release);
    }

    void setPositionBeats(double beats) noexcept
    {
        const double spqn = samplesPerQuarterNote.load(std::memory_order_relaxed);
        const int64_t sample = static_cast<int64_t>(std::round(std::max(0.0, beats) * spqn));
        setPositionSamples(sample);
    }

    int64_t getSamplePosition() const noexcept
    {
        return currentSamplePosition.load(std::memory_order_relaxed);
    }

    double getPositionBeats() const noexcept
    {
        const double spqn = samplesPerQuarterNote.load(std::memory_order_relaxed);
        if (spqn <= 0.0) return 0.0;
        return static_cast<double>(currentSamplePosition.load(std::memory_order_relaxed)) / spqn;
    }

    void setLoopRange(int64_t startSample, int64_t endSample, bool loopEnabled) noexcept
    {
        const int64_t validStart = std::max<int64_t>(0, startSample);
        const int64_t validEnd = std::max<int64_t>(validStart, endSample);
        loopStart.store(validStart, std::memory_order_relaxed);
        loopEnd.store(validEnd, std::memory_order_relaxed);
        loopEnabled_.store(loopEnabled && (validEnd > validStart), std::memory_order_relaxed);
    }

    void setLoopRangeBeats(double startBeats, double endBeats, bool loopEnabled) noexcept
    {
        const double spqn = samplesPerQuarterNote.load(std::memory_order_relaxed);
        const int64_t startSample = static_cast<int64_t>(std::round(std::max(0.0, startBeats) * spqn));
        const int64_t endSample = static_cast<int64_t>(std::round(std::max(0.0, endBeats) * spqn));
        setLoopRange(startSample, endSample, loopEnabled);
    }

    bool isLooping() const noexcept
    {
        return loopEnabled_.load(std::memory_order_relaxed);
    }

    int64_t getLoopStart() const noexcept
    {
        return loopStart.load(std::memory_order_relaxed);
    }

    int64_t getLoopEnd() const noexcept
    {
        return loopEnd.load(std::memory_order_relaxed);
    }

    int advanceBlockSlices(int numSamples, std::array<PlayheadSlice, 2>& outSlices) noexcept
    {
        // 1. Drain atomic seek queue at block boundary
        const int64_t seekTarget = pendingSeekSample.exchange(-1, std::memory_order_acq_rel);
        if (seekTarget >= 0)
        {
            currentSamplePosition.store(seekTarget, std::memory_order_relaxed);
        }

        // 2. Stopped or Paused State: 0 slices active
        if (state.load(std::memory_order_relaxed) != TransportState::Playing)
        {
            const int64_t current = currentSamplePosition.load(std::memory_order_relaxed);
            outSlices[0] = { current, current, 0, 0 };
            outSlices[1] = { 0, 0, 0, 0 };
            return 0;
        }

        if (numSamples <= 0)
        {
            return 0;
        }

        int64_t start = currentSamplePosition.load(std::memory_order_relaxed);
        int64_t end = start + numSamples;

        // 3. Loop Wrap Handling
        if (loopEnabled_.load(std::memory_order_relaxed))
        {
            const int64_t lStart = loopStart.load(std::memory_order_relaxed);
            const int64_t lEnd = loopEnd.load(std::memory_order_relaxed);

            if (lEnd > lStart)
            {
                // If playhead was positioned beyond loopEnd (e.g. via seek or loop resize)
                if (start >= lEnd)
                {
                    start = lStart;
                    end = start + numSamples;
                }

                // Check if current block crosses loopEnd
                if (end >= lEnd)
                {
                    const int samplesBeforeWrap = static_cast<int>(lEnd - start);

                    if (samplesBeforeWrap == 0)
                    {
                        // Boundary alignment: block starts exactly on loop wrap
                        outSlices[0] = { lStart, lStart + numSamples, 0, numSamples };
                        outSlices[1] = { 0, 0, 0, 0 };
                        currentSamplePosition.store(lStart + numSamples, std::memory_order_relaxed);
                        return 1;
                    }

                    if (samplesBeforeWrap > 0 && samplesBeforeWrap < numSamples)
                    {
                        const int samplesAfterWrap = numSamples - samplesBeforeWrap;

                        // Slice 0: Pre-wrap portion up to loopEnd
                        outSlices[0] = { start, lEnd, 0, samplesBeforeWrap };

                        // Slice 1: Post-wrap portion starting from loopStart
                        outSlices[1] = { lStart, lStart + samplesAfterWrap, samplesBeforeWrap, samplesAfterWrap };

                        currentSamplePosition.store(lStart + samplesAfterWrap, std::memory_order_relaxed);
                        return 2;
                    }
                }
            }
        }

        // 4. Standard Linear Advancement (No wrap)
        outSlices[0] = { start, end, 0, numSamples };
        outSlices[1] = { 0, 0, 0, 0 };
        currentSamplePosition.store(end, std::memory_order_relaxed);
        return 1;
    }

private:
    void updateTimingConstants() noexcept
    {
        const double currentBpm = bpm.load(std::memory_order_relaxed);
        if (currentBpm > 0.0 && sampleRate > 0.0)
        {
            samplesPerQuarterNote.store((60.0 / currentBpm) * sampleRate, std::memory_order_relaxed);
        }
    }

    double sampleRate{44100.0};
    std::atomic<double> samplesPerQuarterNote{15206.89655};
    std::atomic<double> bpm{174.0};
    std::atomic<TransportState> state{TransportState::Stopped};
    std::atomic<int64_t> currentSamplePosition{0};
    std::atomic<int64_t> pendingSeekSample{-1}; // Atomic seek queue
    std::atomic<int64_t> loopStart{0};
    std::atomic<int64_t> loopEnd{0};
    std::atomic<bool> loopEnabled_{false};
};

} // namespace DSGNRG::Engine

// Replicate limiter logic from Source/Export/OfflineRenderer.cpp
static void applyMasterLimiterSim(float* left, float* right, int numSamples)
{
    constexpr float ceiling = 0.988553f; // -0.1 dBFS
    for (int i = 0; i < numSamples; ++i)
    {
        const float l = left[i];
        const float r = right[i];

        if (std::abs(l) > ceiling)
            left[i] = std::copysign(ceiling + (1.0f - ceiling) * std::tanh((std::abs(l) - ceiling) / (1.0f - ceiling)), l);
        if (std::abs(r) > ceiling)
            right[i] = std::copysign(ceiling + (1.0f - ceiling) * std::tanh((std::abs(r) - ceiling) / (1.0f - ceiling)), r);
    }
}

int main()
{
    std::cout << "========================================================\n";
    std::cout << "REVIEWER 2 INDEPENDENT ADVERSARIAL STRESS TEST SUITE\n";
    std::cout << "========================================================\n\n";

    int passed = 0;
    int failed = 0;

    auto TEST = [&](bool cond, const std::string& name) {
        if (cond) {
            std::cout << "[PASS] " << name << "\n";
            passed++;
        } else {
            std::cerr << "[FAIL] " << name << "\n";
            failed++;
        }
    };

    // -------------------------------------------------------------------------
    // SECTION 1: TransportController Autonomous Clocking & Sub-Slicing
    // -------------------------------------------------------------------------
    std::cout << "--- 1. Testing TransportController Logic ---\n";
    {
        DSGNRG::Engine::TransportController tc;
        tc.prepare(44100.0);
        tc.setBpm(174.0);

        TEST(tc.isStopped(), "1.1: Initially stopped");
        TEST(!tc.isPlaying(), "1.2: Initially not playing");

        std::array<DSGNRG::Engine::PlayheadSlice, 2> slices;
        int nSlices = tc.advanceBlockSlices(512, slices);
        TEST(nSlices == 0, "1.3: Returns 0 slices when stopped");

        // Start playback
        tc.play();
        TEST(tc.isPlaying(), "1.4: Now playing");

        // Linear advancement
        nSlices = tc.advanceBlockSlices(512, slices);
        TEST(nSlices == 1, "1.5: Linear advancement returns 1 slice");
        TEST(slices[0].startSample == 0 && slices[0].endSample == 512, "1.6: Slice 0 covers [0, 512)");
        TEST(slices[0].bufferOffset == 0 && slices[0].numSamples == 512, "1.7: Slice 0 bufferOffset=0, numSamples=512");
        TEST(tc.getSamplePosition() == 512, "1.8: Position advanced to 512");

        // Configure Loop [1000, 50000]
        tc.setLoopRange(1000, 50000, true);
        TEST(tc.isLooping(), "1.9: Loop enabled");
        TEST(tc.getLoopStart() == 1000, "1.10: Loop start is 1000");
        TEST(tc.getLoopEnd() == 50000, "1.11: Loop end is 50000");

        // Seek to 49800 (200 samples before loop end)
        tc.setPositionSamples(49800);
        nSlices = tc.advanceBlockSlices(512, slices);
        TEST(nSlices == 2, "1.12: Wrapping block decomposed into 2 slices");
        TEST(slices[0].startSample == 49800 && slices[0].endSample == 50000, "1.13: Slice 0 covers [49800, 50000)");
        TEST(slices[0].bufferOffset == 0 && slices[0].numSamples == 200, "1.14: Slice 0 offset=0, numSamples=200");
        TEST(slices[1].startSample == 1000 && slices[1].endSample == 1312, "1.15: Slice 1 covers [1000, 1312)");
        TEST(slices[1].bufferOffset == 200 && slices[1].numSamples == 312, "1.16: Slice 1 offset=200, numSamples=312");
        TEST(slices[0].numSamples + slices[1].numSamples == 512, "1.17: Sample conservation 200 + 312 == 512");
        TEST(tc.getSamplePosition() == 1312, "1.18: Next sample position is exactly 1312");

        // Boundary test: Block starts exactly at loopEnd
        tc.setPositionSamples(50000);
        nSlices = tc.advanceBlockSlices(512, slices);
        TEST(nSlices == 1, "1.19: Block starting at loopEnd returns 1 slice starting from loopStart");
        TEST(slices[0].startSample == 1000 && slices[0].endSample == 1512, "1.20: Slice covers [1000, 1512)");
        TEST(slices[0].numSamples == 512, "1.21: Num samples == 512");
        TEST(tc.getSamplePosition() == 1512, "1.22: Position is 1512");

        // Boundary test: Block ends exactly on loopEnd (e.g. start=49488, end=50000)
        tc.setPositionSamples(49488);
        nSlices = tc.advanceBlockSlices(512, slices);
        TEST(slices[0].startSample == 49488 && slices[0].endSample == 50000, "1.23: Block ending exactly at loopEnd covers [49488, 50000)");
        TEST(slices[0].numSamples == 512, "1.24: Num samples == 512");
        TEST(tc.getSamplePosition() == 50000, "1.25: Position is 50000");

        // Following block immediately wraps
        nSlices = tc.advanceBlockSlices(512, slices);
        TEST(slices[0].startSample == 1000 && slices[0].endSample == 1512, "1.26: Immediate next block wraps to [1000, 1512)");
        TEST(tc.getSamplePosition() == 1512, "1.27: Position is 1512");

        // Zero or negative input block size
        nSlices = tc.advanceBlockSlices(0, slices);
        TEST(nSlices == 0, "1.28: 0 samples returns 0 slices safely");
        nSlices = tc.advanceBlockSlices(-100, slices);
        TEST(nSlices == 0, "1.29: Negative samples returns 0 slices safely");

        // Inverted loop bounds safety
        tc.setLoopRange(5000, 2000, true);
        TEST(!tc.isLooping(), "1.30: Inverted loop bounds automatically disables looping");
    }

    // -------------------------------------------------------------------------
    // SECTION 2: Atomic Seek Queue Concurrency Stress Test
    // -------------------------------------------------------------------------
    std::cout << "\n--- 2. Concurrency Stress Testing pendingSeekSample ---\n";
    {
        DSGNRG::Engine::TransportController tc;
        tc.prepare(44100.0);
        tc.play();

        std::atomic<bool> keepRunning{true};
        std::atomic<int64_t> seeksDone{0};

        std::thread seeker([&]() {
            std::mt19937_64 rng(42);
            std::uniform_int_distribution<int64_t> dist(0, 1000000);
            while (keepRunning.load(std::memory_order_relaxed)) {
                tc.setPositionSamples(dist(rng));
                seeksDone.fetch_add(1, std::memory_order_relaxed);
            }
        });

        std::array<DSGNRG::Engine::PlayheadSlice, 2> slices;
        int64_t blocksProcessed = 0;
        bool validPositions = true;

        for (int i = 0; i < 20000; ++i) {
            int n = tc.advanceBlockSlices(256, slices);
            if (n < 1) validPositions = false;
            int64_t pos = tc.getSamplePosition();
            if (pos < 0) validPositions = false;
            blocksProcessed++;
        }

        keepRunning.store(false, std::memory_order_relaxed);
        seeker.join();

        TEST(validPositions, "2.1: All positions strictly >= 0 under heavy seeking");
        TEST(blocksProcessed == 20000, "2.2: Processed 20,000 blocks with zero deadlocks");
        TEST(seeksDone.load() > 1000, "2.3: Seeker thread completed thousands of concurrent seeks (" + std::to_string(seeksDone.load()) + " seeks)");
    }

    // -------------------------------------------------------------------------
    // SECTION 3: Cubic/Tanh Master Limiter Mathematics & Bounds
    // -------------------------------------------------------------------------
    std::cout << "\n--- 3. Stress Testing Master Limiter Ceiling & Mathematics ---\n";
    {
        constexpr int N = 10;
        float left[N];
        float right[N];

        // 3.1: Sub-ceiling linear transparency
        left[0] = 0.0f;       right[0] = 0.5f;
        left[1] = 0.988550f;  right[1] = -0.988550f; // Just below ceiling (0.988553)
        applyMasterLimiterSim(left, right, 2);
        TEST(left[0] == 0.0f && right[0] == 0.5f, "3.1: 0.0f and 0.5f are 100% untouched bit-exact");
        TEST(left[1] == 0.988550f && right[1] == -0.988550f, "3.2: 0.988550f below ceiling is untouched bit-exact");

        // 3.2: Overshoot saturation
        constexpr float ceiling = 0.988553f;
        left[2] = 1.0f;       right[2] = -1.0f;
        left[3] = 2.0f;       right[3] = -2.0f;
        left[4] = 10.0f;      right[4] = -10.0f;
        left[5] = 1000.0f;    right[5] = -1000.0f;
        applyMasterLimiterSim(left + 2, right + 2, 4);

        bool allWithinCeiling = true;
        for (int i = 2; i <= 5; ++i) {
            if (std::abs(left[i]) > 1.0f || std::abs(right[i]) > 1.0f) allWithinCeiling = false;
            if (left[i] < ceiling || right[i] > -ceiling) allWithinCeiling = false;
        }
        TEST(allWithinCeiling, "3.3: Extreme overshoots (+6dB to +60dB) saturate strictly in [ceiling, 1.0f]");
        TEST(std::abs(left[2] + right[2]) < 1e-6f, "3.4: Symmetric around 0: f(-x) == -f(x)");

        // 3.3: Strict monotonicity
        bool monotonic = true;
        float prev = 0.0f;
        for (float v = 0.0f; v <= 10.0f; v += 0.01f) {
            float l = v, r = 0.0f;
            applyMasterLimiterSim(&l, &r, 1);
            if (l < prev) {
                monotonic = false;
                break;
            }
            prev = l;
        }
        TEST(monotonic, "3.5: Limiter transfer function is strictly monotonic (no downward slope)");
    }

    std::cout << "\n========================================================\n";
    std::cout << "SUMMARY: Passed: " << passed << " | Failed: " << failed << "\n";
    std::cout << "========================================================\n";

    return (failed == 0) ? 0 : 1;
}
