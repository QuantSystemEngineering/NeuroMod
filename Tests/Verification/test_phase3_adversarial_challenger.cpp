#include <iostream>
#include <vector>
#include <array>
#include <atomic>
#include <algorithm>
#include <cstdint>
#include <cassert>
#include <cmath>
#include <thread>
#include <chrono>
#include <memory>
#include <string>
#include <sstream>
#include <random>

// ==============================================================================
// Memory Allocation Interceptor for Real-Time Safety Verification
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
    AudioThreadScope() { t_isAudioThread = true; }
    ~AudioThreadScope() { t_isAudioThread = false; }
};

// ==============================================================================
// Production Headers Under Test
// ==============================================================================
#include "mock_juce/JuceHeader.h"
#include "../../Source/DSP/ModulationMatrix.h"
#include "../../Source/DSP/ChaoticAttractorBank.h"
#include "../../Source/Core/LockFreeEventBus.h"
#include "../../Source/Modules/Synth/NeuroReeseVoice.h"
#include "../../Source/Modules/Synth/SubLock808Voice.h"
#include "../../Source/Modules/Synth/LiquidVerveVoice.h"
#include "../../Source/Modules/Synth/DrumSamplerVoice.h"

#define CHALLENGE_ASSERT(cond, msg) \
    do { \
        if (!(cond)) { \
            std::cerr << "\n[CHALLENGE FAILED]: " << msg << " (" << __FILE__ << ":" << __LINE__ << ")\n"; \
            std::exit(1); \
        } \
    } while(0)

#define CHALLENGE_PASS(id, msg) \
    std::cout << "  [PASS] " << id << ": " << msg << "\n"

using namespace DSGNRG::DSP;
using namespace DSGNRG::Core;
using namespace DSGNRG::Synth;

int main()
{
    std::cout << "====================================================================\n";
    std::cout << "DSGNRG PHASE 3 ADVERSARIAL CHALLENGER STRESS & AUDIT HARNESS\n";
    std::cout << "Challenger 1: DSP Interpolation, 64-Slot Stress & Real-Time Safety\n";
    std::cout << "====================================================================\n\n";

    size_t totalPasses = 0;

    // =========================================================================
    // SUITE 1: 64-Slot Modulation Matrix Concurrency & Boundary Stress
    // =========================================================================
    std::cout << "--- SUITE 1: 64-Slot Concurrency & Boundary Stress ---\n";
    {
        ModulationMatrix matrix;
        matrix.prepare(44100.0, 512);

        // 1.1 All 64 slots populated simultaneously with boundary bipolar amounts (-1.0f, +1.0f)
        for (size_t i = 0; i < ModulationMatrix::kMaxSlots; ++i)
        {
            auto src = static_cast<ModSource>((i % (ModulationMatrix::kNumSources - 1)) + 1);
            auto dst = static_cast<ModDestination>((i % (ModulationMatrix::kNumDestinations - 1)) + 1);
            float amt = (i % 2 == 0) ? 1.0f : -1.0f;
            matrix.setSlot(i, src, dst, amt, true);
        }

        CHALLENGE_ASSERT(matrix.getNumActiveSlots() == 64, "All 64 slots active");

        // Drive all sources to full-scale +1.0f
        for (size_t s = 1; s < ModulationMatrix::kNumSources; ++s)
        {
            matrix.setSourceValue(static_cast<ModSource>(s), 1.0f);
        }

        matrix.processSubBlock(32);

        // Verify finite numbers across all destinations
        for (size_t d = 1; d < ModulationMatrix::kNumDestinations; ++d)
        {
            float mod = matrix.getModulation(static_cast<ModDestination>(d));
            CHALLENGE_ASSERT(!std::isnan(mod) && !std::isinf(mod), "Destination modulation must be finite");
        }
        CHALLENGE_PASS("1.1", "64 slots fully populated with bipolar depths [-1.0, +1.0] render finite audio");
        totalPasses++;

        // 1.2 Boundary depth clamping on extreme values: -100.0f and +999.0f clamped strictly to [-1.0f, 1.0f]
        matrix.setSlot(0, ModSource::LFO1, ModDestination::ReeseCutoff, 999.0f, true);
        auto slot0 = matrix.getSlot(0);
        CHALLENGE_ASSERT(slot0.amount == 1.0f, "Extreme positive depth clamped to +1.0f");

        matrix.setSlot(1, ModSource::LFO1, ModDestination::ReeseCutoff, -100.0f, true);
        auto slot1 = matrix.getSlot(1);
        CHALLENGE_ASSERT(slot1.amount == -1.0f, "Extreme negative depth clamped to -1.0f");
        CHALLENGE_PASS("1.2", "Depth inputs outside [-1.0, +1.0] are strictly clamped");
        totalPasses++;

        // 1.3 Superposition of all 64 slots targeting a SINGLE destination (ReeseCutoff)
        matrix.reset();
        for (size_t i = 0; i < 64; ++i)
        {
            matrix.setSlot(i, ModSource::Macro1, ModDestination::ReeseCutoff, 1.0f, true);
        }
        matrix.setSourceValue(ModSource::Macro1, 0.5f);
        matrix.processSubBlock(32);

        float singleDestAccum = matrix.getRawModulation(ModDestination::ReeseCutoff);
        // Expected: 64 slots * (1.0 * 0.5) = 32.0f
        CHALLENGE_ASSERT(std::abs(singleDestAccum - 32.0f) < 1e-4f, "64 slots targeting single destination sum to exact 32.0f");
        CHALLENGE_PASS("1.3", "64 slots superposing onto single destination accumulate strictly to 32.0f");
        totalPasses++;

        // 1.4 High-speed multi-threaded slot re-routing vs audio rendering
        // Audio thread calls processSubBlock(32) 100,000 times while UI thread alters slot configurations
        std::atomic<bool> audioStop{false};
        std::atomic<size_t> uiMutations{0};

        std::thread uiThread([&]() {
            std::mt19937 rng(1337);
            std::uniform_int_distribution<size_t> slotDist(0, 63);
            std::uniform_int_distribution<int> srcDist(1, static_cast<int>(ModSource::Count) - 1);
            std::uniform_int_distribution<int> dstDist(1, static_cast<int>(ModDestination::Count) - 1);
            std::uniform_real_distribution<float> amtDist(-1.0f, 1.0f);

            while (!audioStop.load(std::memory_order_relaxed))
            {
                size_t slotIdx = slotDist(rng);
                auto src = static_cast<ModSource>(srcDist(rng));
                auto dst = static_cast<ModDestination>(dstDist(rng));
                float amt = amtDist(rng);
                bool enabled = (rng() % 2 == 0);

                if (rng() % 5 == 0)
                    matrix.clearSlot(slotIdx);
                else
                    matrix.setSlot(slotIdx, src, dst, amt, enabled);

                uiMutations.fetch_add(1, std::memory_order_relaxed);
            }
        });

        std::thread audioThread([&]() {
            for (int b = 0; b < 100000; ++b)
            {
                matrix.setSourceValue(ModSource::LFO1, std::sin(b * 0.05f));
                matrix.setSourceValue(ModSource::Macro1, std::cos(b * 0.02f));
                matrix.processSubBlock(32);

                for (size_t d = 1; d < ModulationMatrix::kNumDestinations; ++d)
                {
                    float val = matrix.getModulation(static_cast<ModDestination>(d));
                    CHALLENGE_ASSERT(!std::isnan(val) && !std::isinf(val), "Audio thread must never observe NaN/Inf during concurrent re-routing");
                }
            }
            audioStop.store(true, std::memory_order_release);
        });

        audioThread.join();
        uiThread.join();

        CHALLENGE_PASS("1.4", "Concurrent UI slot re-routing (" << uiMutations.load()
                              << " mutations) vs 100,000 audio sub-blocks completed with ZERO race crashes or NaNs");
        totalPasses++;
    }

    // =========================================================================
    // SUITE 2: Sub-Block Anti-Zipper Interpolation Smoothness & Boundary Check
    // =========================================================================
    std::cout << "\n--- SUITE 2: Sub-Block Anti-Zipper Interpolation Smoothness ---\n";
    {
        ModulationMatrix matrix;
        matrix.prepare(44100.0, 512);

        // 2.1 Normalized step-jump (0.0 to 1.0): |Delta M| <= 1.0 / 32 + 1e-6 strictly per sample
        matrix.setSlot(0, ModSource::Macro1, ModDestination::ReeseCutoff, 1.0f, true);
        matrix.setSourceValue(ModSource::Macro1, 0.0f);
        matrix.processSubBlock(32); // Settle at 0.0

        // Step jump to 1.0
        matrix.setSourceValue(ModSource::Macro1, 1.0f);
        matrix.processSubBlock(32);

        float maxInternalDelta = 0.0f;
        for (int i = 1; i < 32; ++i)
        {
            float sPrev = matrix.getModulationSample(ModDestination::ReeseCutoff, i - 1);
            float sCur = matrix.getModulationSample(ModDestination::ReeseCutoff, i);
            float delta = std::abs(sCur - sPrev);
            if (delta > maxInternalDelta) maxInternalDelta = delta;
        }

        const float kMaxAllowedDelta = (1.0f / 32.0f) + 1e-6f;
        CHALLENGE_ASSERT(maxInternalDelta <= kMaxAllowedDelta, "Internal sample step delta <= 1/32 + 1e-6");
        CHALLENGE_PASS("2.1", "Sample delta strictly bounded: maxInternalDelta = " << maxInternalDelta
                              << " <= " << kMaxAllowedDelta);
        totalPasses++;

        // 2.2 Boundary continuity: Delta across sub-block boundary (sample 31 of block 1 to sample 0 of block 2)
        float endSampleBlock1 = matrix.getModulationSample(ModDestination::ReeseCutoff, 31);
        matrix.processSubBlock(32); // Block 2 holding at 1.0
        float startSampleBlock2 = matrix.getModulationSample(ModDestination::ReeseCutoff, 0);

        float boundaryDelta = std::abs(startSampleBlock2 - endSampleBlock1);
        CHALLENGE_ASSERT(boundaryDelta <= kMaxAllowedDelta, "Boundary delta <= 1/32 + 1e-6");
        CHALLENGE_PASS("2.2", "Sub-block boundary step delta strictly bounded: boundaryDelta = "
                              << boundaryDelta << " <= " << kMaxAllowedDelta);
        totalPasses++;

        // 2.3 Bipolar maximum jump: -1.0 to +1.0 (jump amplitude 2.0)
        matrix.setSourceValue(ModSource::Macro1, -1.0f);
        matrix.processSubBlock(32); // Settle at -1.0
        matrix.processSubBlock(32);

        matrix.setSourceValue(ModSource::Macro1, 1.0f);
        matrix.processSubBlock(32); // Jump from -1.0 to +1.0

        float maxBipolarDelta = 0.0f;
        for (int i = 1; i < 32; ++i)
        {
            float sPrev = matrix.getModulationSample(ModDestination::ReeseCutoff, i - 1);
            float sCur = matrix.getModulationSample(ModDestination::ReeseCutoff, i);
            float delta = std::abs(sCur - sPrev);
            if (delta > maxBipolarDelta) maxBipolarDelta = delta;
        }
        float boundaryBipolarDelta = std::abs(
            matrix.getModulationSample(ModDestination::ReeseCutoff, 0) -
            (-1.0f)
        );
        (void)boundaryBipolarDelta;

        const float kMaxBipolarAllowed = (2.0f / 32.0f) + 1e-6f;
        CHALLENGE_ASSERT(maxBipolarDelta <= kMaxBipolarAllowed, "Bipolar swing delta <= 2/32 + 1e-6");
        CHALLENGE_PASS("2.3", "Bipolar swing [-1.0 -> +1.0] delta bounded: maxDelta = " << maxBipolarDelta
                              << " <= " << kMaxBipolarAllowed);
        totalPasses++;

        // 2.4 Arbitrary and odd block sizes [1, 2, 7, 13, 27, 32, 64, 128, 512]
        for (int blkSize : { 1, 2, 7, 13, 27, 32, 64, 128, 512 })
        {
            matrix.setSourceValue(ModSource::Macro1, 0.75f);
            matrix.processSubBlock(blkSize);
            float mid = matrix.getModulation(ModDestination::ReeseCutoff);
            CHALLENGE_ASSERT(!std::isnan(mid) && !std::isinf(mid), "Arbitrary block size produces valid finite modulation");

            float s0 = matrix.getModulationSample(ModDestination::ReeseCutoff, 0);
            float sLast = matrix.getModulationSample(ModDestination::ReeseCutoff, blkSize - 1);
            CHALLENGE_ASSERT(!std::isnan(s0) && !std::isnan(sLast), "First and last samples must be finite");
        }
        CHALLENGE_PASS("2.4", "Arbitrary & odd sub-block sizes (1, 2, 7, 13, 27, 64, 128, 512) remain numerically stable");
        totalPasses++;

        // 2.5 Zero and negative block size safety: processSubBlock(0), processSubBlock(-10) must not crash or div-by-zero
        matrix.processSubBlock(0);
        float modZero = matrix.getModulation(ModDestination::ReeseCutoff);
        CHALLENGE_ASSERT(!std::isnan(modZero) && !std::isinf(modZero), "processSubBlock(0) handled safely without div-by-zero");

        matrix.processSubBlock(-10);
        float modNeg = matrix.getModulation(ModDestination::ReeseCutoff);
        CHALLENGE_ASSERT(!std::isnan(modNeg) && !std::isinf(modNeg), "processSubBlock(-10) clamped safely");
        CHALLENGE_PASS("2.5", "Zero and negative block size safety confirmed (no division-by-zero or crash)");
        totalPasses++;
    }

    // =========================================================================
    // SUITE 3: Real-Time Audio Thread Zero-Allocation Verification
    // =========================================================================
    std::cout << "\n--- SUITE 3: Real-Time Audio Thread Zero-Allocation Stress ---\n";
    {
        ModulationMatrix matrix;
        matrix.prepare(44100.0, 512);

        for (size_t i = 0; i < 32; ++i)
        {
            matrix.setSlot(i, static_cast<ModSource>((i % 16) + 1),
                              static_cast<ModDestination>((i % 13) + 1),
                              0.5f, true);
        }

        LockFreeEventBus<RealtimeEvent, 1024> bus;

        // 3.1 100,000 continuous sub-blocks under AudioThreadScope
        g_audioThreadAllocCount.store(0);
        {
            AudioThreadScope audioScope;
            for (int b = 0; b < 100000; ++b)
            {
                matrix.setSourceValue(ModSource::LFO1, 0.5f);
                matrix.processSubBlock(32);
                float m = matrix.getModulation(ModDestination::ReeseCutoff);
                float s = matrix.getModulationSample(ModDestination::ReeseCutoff, 15);
                (void)m;
                (void)s;

                // Push and pop event bus on audio thread
                RealtimeEvent ev = RealtimeEvent::makeCV(1, 0.5f, 0);
                bus.push(ev);
                RealtimeEvent popped;
                bus.pop(popped);
            }
        }
        size_t allocsSubBlocks = g_audioThreadAllocCount.load();
        CHALLENGE_ASSERT(allocsSubBlocks == 0, "Audio thread must perform ZERO heap allocations across 100,000 sub-blocks");
        CHALLENGE_PASS("3.1", "ZERO heap allocations across 100,000 continuous audio sub-blocks & event bus push/pop (allocCount=0)");
        totalPasses++;

        // 3.2 Voices audio thread zero-allocation rendering: 500 blocks of 512 samples
        NeuroReeseVoice reese;
        SubLock808Voice sub808;
        LiquidVerveVoice verve;
        DrumSamplerVoice drum;

        juce::dsp::ProcessSpec spec{ 44100.0, 512, 2 };
        reese.prepare(spec);
        sub808.prepare(spec);
        verve.prepare(spec);

        juce::AudioBuffer<float> outputBuffer(2, 512);

        g_audioThreadAllocCount.store(0);
        {
            AudioThreadScope audioScope;
            reese.startNote(40, 0.9f, nullptr, 0);
            sub808.startNote(36, 0.9f, nullptr, 0);
            verve.startNote(48, 0.9f, nullptr, 0);

            for (int b = 0; b < 500; ++b)
            {
                reese.setModulation(0.1f, 0.1f, 0.1f, 0.2f, 0.0f);
                sub808.setModulation(0.0f, 0.1f, 0.0f);
                verve.setModulation(0.3f, 0.2f);
                drum.setPitchModulation(2.0f);

                outputBuffer.clear();
                reese.renderNextBlock(outputBuffer, 0, 512);
                sub808.renderNextBlock(outputBuffer, 0, 512);
                verve.renderNextBlock(outputBuffer, 0, 512);
            }
        }
        size_t allocsVoices = g_audioThreadAllocCount.load();
        CHALLENGE_ASSERT(allocsVoices == 0, "Audio thread must perform ZERO heap allocations across all voices during rendering");
        CHALLENGE_PASS("3.2", "ZERO heap allocations during 500 blocks of multi-voice synthesis rendering (allocCount=0)");
        totalPasses++;
    }

    // =========================================================================
    // SUITE 4: NeuroReeseVoice Drive Saturation RMS Energy Audit
    // =========================================================================
    std::cout << "\n--- SUITE 4: NeuroReeseVoice Drive Saturation RMS Energy Audit ---\n";
    {
        NeuroReeseVoice reese;
        juce::dsp::ProcessSpec spec{ 44100.0, 512, 2 };
        reese.prepare(spec);

        // Helper to compute True RMS: sqrt( (1/N) * sum(x^2) )
        auto computeRMS = [](const juce::AudioBuffer<float>& buf) -> float {
            double sumSq = 0.0;
            const float* channelData = buf.getReadPointer(0);
            const int numSamples = buf.getNumSamples();
            for (int i = 0; i < numSamples; ++i)
            {
                sumSq += static_cast<double>(channelData[i]) * static_cast<double>(channelData[i]);
            }
            return static_cast<float>(std::sqrt(sumSq / static_cast<double>(numSamples)));
        };

        // Helper to compute True RMS across multiple render blocks for stationary accuracy
        auto computeMultiBlockRMS = [&](NeuroReeseVoice& v, int numBlocks, int blockSize = 512) -> float {
            double totalSumSq = 0.0;
            int totalSamples = numBlocks * blockSize;
            juce::AudioBuffer<float> tempBuf(2, blockSize);
            for (int b = 0; b < numBlocks; ++b)
            {
                tempBuf.clear();
                v.renderNextBlock(tempBuf, 0, blockSize);
                const float* ch = tempBuf.getReadPointer(0);
                for (int i = 0; i < blockSize; ++i)
                    totalSumSq += static_cast<double>(ch[i]) * static_cast<double>(ch[i]);
            }
            return static_cast<float>(std::sqrt(totalSumSq / static_cast<double>(totalSamples)));
        };

        // 4.1 Parameter Drive: compare low drive (1.0x) vs high drive (6.0x)
        NeuroReeseParams pLow;
        pLow.drive = 1.0f;
        pLow.cutoffHz = 4000.0f; // High cutoff so harmonics pass through
        pLow.lfoDepth = 0.0f;    // Neutralize vowel LFO to isolate pure waveshaper saturation
        pLow.sustain = 1.0f;     // Full sustain for stationary RMS measurement
        reese.setParameters(pLow);
        reese.setModulation(0.0f, 0.0f, 0.0f, 0.0f, 0.0f);
        reese.startNote(44, 1.0f, nullptr, 0);

        // Pre-roll 2 blocks for attack envelope settle, then average over 8 blocks (4096 samples)
        juce::AudioBuffer<float> preRoll(2, 512);
        reese.renderNextBlock(preRoll, 0, 512);
        reese.renderNextBlock(preRoll, 0, 512);

        float rmsLow = computeMultiBlockRMS(reese, 8, 512);
        reese.stopNote(0.0f, false);

        NeuroReeseParams pHigh = pLow;
        pHigh.drive = 6.0f;
        reese.setParameters(pHigh);
        reese.startNote(44, 1.0f, nullptr, 0);

        reese.renderNextBlock(preRoll, 0, 512);
        reese.renderNextBlock(preRoll, 0, 512);

        float rmsHigh = computeMultiBlockRMS(reese, 8, 512);
        reese.stopNote(0.0f, false);

        CHALLENGE_ASSERT(rmsHigh > rmsLow * 1.08f, "High drive (6.0x) must produce significantly higher RMS energy than low drive (1.0x)");
        CHALLENGE_PASS("4.1", "Parameter Drive 1.0x -> 6.0x RMS energy: clean=" << rmsLow
                              << " vs saturated=" << rmsHigh << " (Ratio: " << (rmsHigh / rmsLow) << "x > 1.08x)");
        totalPasses++;

        // 4.2 Dynamic Modulation Matrix Drive: Base drive 1.0x with modDrive 0.0 vs modDrive 2.5 (effDrive = 1.0 + 2.5*2.0 = 6.0x)
        reese.setParameters(pLow);
        reese.setModulation(0.0f, 0.0f, 0.0f, 0.0f, 0.0f); // modDrive = 0.0
        reese.startNote(44, 1.0f, nullptr, 0);

        reese.renderNextBlock(preRoll, 0, 512);
        reese.renderNextBlock(preRoll, 0, 512);

        float rmsModClean = computeMultiBlockRMS(reese, 8, 512);
        reese.stopNote(0.0f, false);

        // Hot dynamic modulation
        reese.setModulation(0.0f, 0.0f, 0.0f, 2.5f, 0.0f); // modDrive = +2.5f => effDrive = 6.0f
        reese.startNote(44, 1.0f, nullptr, 0);

        reese.renderNextBlock(preRoll, 0, 512);
        reese.renderNextBlock(preRoll, 0, 512);

        float rmsModHot = computeMultiBlockRMS(reese, 8, 512);
        reese.stopNote(0.0f, false);

        CHALLENGE_ASSERT(rmsModHot > rmsModClean * 1.08f, "Dynamic modDrive must directly scale waveshaper saturation");
        CHALLENGE_PASS("4.2", "Modulation Matrix Drive modDrive=0.0 -> 2.5 RMS energy: clean=" << rmsModClean
                              << " vs modHot=" << rmsModHot << " (Ratio: " << (rmsModHot / rmsModClean) << "x > 1.08x)");
        totalPasses++;

        // 4.3 Adversarial drive stress: negative modulation and extreme overshoot
        reese.setModulation(0.0f, 0.0f, 0.0f, -50.0f, 0.0f); // Should clamp to effDrive >= 0.1f safely
        reese.startNote(44, 1.0f, nullptr, 0);
        juce::AudioBuffer<float> bufMinDrive(2, 512);
        reese.renderNextBlock(bufMinDrive, 0, 512);
        float rmsMin = computeRMS(bufMinDrive);
        CHALLENGE_ASSERT(!std::isnan(rmsMin) && !std::isinf(rmsMin), "Minimum drive clamped safely");

        reese.setModulation(0.0f, 0.0f, 0.0f, +50.0f, 0.0f); // Extreme overdrive
        juce::AudioBuffer<float> bufMaxDrive(2, 512);
        reese.renderNextBlock(bufMaxDrive, 0, 512);
        float rmsMax = computeRMS(bufMaxDrive);
        CHALLENGE_ASSERT(!std::isnan(rmsMax) && !std::isinf(rmsMax), "Extreme overdrive stays finite via tanh()");
        CHALLENGE_PASS("4.3", "Adversarial drive bounds [-50.0, +50.0] clamped safely without NaN or Inf");
        totalPasses++;
    }

    // =========================================================================
    // SUITE 5: LockFreeEventBus Queue Invariant & Overflow Stress
    // =========================================================================
    std::cout << "\n--- SUITE 5: LockFreeEventBus Queue Invariant & Overflow Stress ---\n";
    {
        LockFreeEventBus<RealtimeEvent, 1024> bus;

        // 5.1 Push exactly 1024 items: all succeed. 1025th push returns false (no overwrite)
        for (size_t i = 0; i < 1024; ++i)
        {
            RealtimeEvent ev = RealtimeEvent::makeCV(static_cast<uint16_t>(i), 0.5f, 0);
            CHALLENGE_ASSERT(bus.push(ev), "Push up to capacity must succeed");
        }
        CHALLENGE_ASSERT(bus.size() == 1024, "Size is 1024");

        RealtimeEvent overflowEv = RealtimeEvent::makeCV(9999, 1.0f, 0);
        CHALLENGE_ASSERT(!bus.push(overflowEv), "Push when full MUST return false to prevent queue corruption");
        CHALLENGE_PASS("5.1", "Capacity boundary enforced: 1024 pushes succeeded, 1025th rejected");
        totalPasses++;

        // 5.2 Pop 1 item, then push succeeds
        RealtimeEvent popped;
        CHALLENGE_ASSERT(bus.pop(popped), "Pop succeeds");
        CHALLENGE_ASSERT(popped.targetId == 0, "FIFO ordering matches item 0");
        CHALLENGE_ASSERT(bus.push(overflowEv), "Push succeeds once space is freed");
        CHALLENGE_PASS("5.2", "FIFO popping and wrap-around space reclamation verified");
        totalPasses++;

        // 5.3 Drain remaining 1024 items
        size_t drainCount = 0;
        bus.drain([&](const RealtimeEvent&) {
            drainCount++;
        });
        CHALLENGE_ASSERT(drainCount == 1024, "Drain extracted all 1024 remaining items");
        CHALLENGE_ASSERT(bus.isEmpty(), "Bus is now completely empty");
        CHALLENGE_PASS("5.3", "Complete queue drain verified (isEmpty=true, size=0)");
        totalPasses++;

        // 5.4 SPSC 2,000,000 Event Concurrency Stress
        constexpr size_t kStressEvents = 2000000;
        std::atomic<bool> producerDone{false};
        std::atomic<size_t> consumedCount{0};
        std::atomic<uint64_t> sumProduced{0};
        std::atomic<uint64_t> sumConsumed{0};

        auto startTime = std::chrono::high_resolution_clock::now();

        std::thread consumer([&]() {
            RealtimeEvent ev;
            while (!producerDone.load(std::memory_order_relaxed) || !bus.isEmpty())
            {
                if (bus.pop(ev))
                {
                    sumConsumed.fetch_add(ev.targetId, std::memory_order_relaxed);
                    consumedCount.fetch_add(1, std::memory_order_relaxed);
                }
                else
                {
                    std::this_thread::yield();
                }
            }
        });

        std::thread producer([&]() {
            for (size_t i = 1; i <= kStressEvents; ++i)
            {
                RealtimeEvent ev = RealtimeEvent::makeCV(static_cast<uint16_t>(i & 0xFFFF), 0.5f, 0);
                while (!bus.push(ev))
                {
                    std::this_thread::yield();
                }
                sumProduced.fetch_add(ev.targetId, std::memory_order_relaxed);
            }
            producerDone.store(true, std::memory_order_release);
        });

        producer.join();
        consumer.join();

        auto endTime = std::chrono::high_resolution_clock::now();
        double elapsed = std::chrono::duration<double>(endTime - startTime).count();
        double throughput = static_cast<double>(kStressEvents) / elapsed;

        CHALLENGE_ASSERT(consumedCount.load() == kStressEvents, "All 2,000,000 events consumed");
        CHALLENGE_ASSERT(sumConsumed.load() == sumProduced.load(), "Checksum equality across 2,000,000 events");
        CHALLENGE_PASS("5.4", "SPSC stress: 2,000,000 events transferred in " << elapsed
                              << "s -> " << (throughput / 1e6) << " Million events/sec with zero loss");
        totalPasses++;
    }

    // ------------------------------------------------------------------
    // SECTION 6: GDAW-001 Chaotic Attractor Bank & Audio-Rate Mod Taps
    // ------------------------------------------------------------------
    {
        ChaoticAttractorBank bankA;
        ChaoticAttractorBank bankB;
        bankA.prepare(48000.0);
        bankB.prepare(48000.0);
        bankA.reset(0x1740C0DEULL);
        bankB.reset(0x1740C0DEULL);
        bankA.setParameters(6.5f, 0.95f, false);
        bankB.setParameters(6.5f, 0.95f, false);

        float maxAbs = 0.0f;
        for (int blk = 0; blk < 400; ++blk)
        {
            bankA.processBlock(128, 48000.0);
            bankB.processBlock(128, 48000.0);
            const float lA = bankA.getLorenzValue();
            const float rA = bankA.getRosslerValue();
            const float hA = bankA.getHenonValue();
            CHALLENGE_ASSERT(std::isfinite(lA) && std::isfinite(rA) && std::isfinite(hA), "Chaos outputs finite");
            CHALLENGE_ASSERT(std::abs(lA) <= 1.0f && std::abs(rA) <= 1.0f && std::abs(hA) <= 1.0f, "Chaos outputs bounded");
            CHALLENGE_ASSERT(std::abs(lA - bankB.getLorenzValue()) < 1e-6f, "Deterministic replay with identical seed");
            maxAbs = std::max(maxAbs, std::max(std::abs(lA), std::abs(rA)));
        }
        CHALLENGE_ASSERT(maxAbs > 0.05f, "Chaotic attractors produce non-trivial motion");

        // Verify Freeze Seed immutability
        const float frozenL = bankA.getLorenzValue();
        bankA.setParameters(6.5f, 0.95f, true);
        bankA.processBlock(512, 48000.0);
        CHALLENGE_ASSERT(bankA.getLorenzValue() == frozenL, "Frozen chaos attractor holds exact state");

        // Verify Audio-Rate Modulation Tap
        ModulationMatrix mm;
        mm.prepare(48000.0, 256);
        mm.setSlot(0, ModSource::AudioRateSub, ModDestination::ReeseCutoff, 0.5f, true);
        std::array<float, 64> audioBlock{};
        for (size_t i = 0; i < audioBlock.size(); ++i)
            audioBlock[i] = (i == 16) ? -0.8f : 0.1f;
        mm.pushAudioRateTap(ModSource::AudioRateSub, audioBlock.data(), static_cast<int>(audioBlock.size()));
        mm.processSubBlock(64);
        CHALLENGE_ASSERT(std::abs(mm.getRawModulation(ModDestination::ReeseCutoff) - (-0.4f)) < 1e-5f,
                         "Audio-rate tap routes signed peak through ModulationMatrix");

        CHALLENGE_PASS("6.1", "GDAW-001 Chaotic Attractor Bank (51,200 samples) & Audio-Rate Tap verified");
        totalPasses++;
    }

    std::cout << "\n====================================================================\n";
    std::cout << "CHALLENGER 1 ADVERSARIAL VERIFICATION COMPLETE\n";
    std::cout << "Tests Passed: " << totalPasses << " / " << totalPasses << "\n";
    std::cout << "ALL EMPIRICAL ADVERSARIAL STRESS CHALLENGES PASSED!\n";
    std::cout << "====================================================================\n";

    return 0;
}
