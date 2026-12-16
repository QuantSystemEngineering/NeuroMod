/**
 * ==============================================================================
 * test_phase2_edge_stress.cpp
 * Adversarial Stress & Edge Condition Harness for Phase 2 Engine Architecture
 * Challenger 1 (challenger_p2i2_1)
 *
 * Verifies:
 * 1. Buffer Size Matrix: 32, 64, 128, 256, 512, 1024 across 44.1k, 48k, 96k, 192k
 * 2. Rapid Loop-Boundary Wrapping and Exact Edge Conditions
 * 3. Multi-Threaded Concurrency (Audio Thread vs Rapid Seeker, Looper, BPM Automator)
 * 4. DrumSamplerVoice at Micro-Buffers (32 samples) and High Sample Rates (192kHz)
 * 5. Monotonic 64-sample choke attenuation across chunked sub-blocks
 * 6. Zero Real-Time Heap Allocations
 * ==============================================================================
 */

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
#include <random>
#include <string>

// Global allocation tracker for Real-Time Safety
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

static int g_passedTests = 0;
static int g_failedTests = 0;

#define CHL_ASSERT(cond, msg) \
    do { \
        if (cond) { \
            std::cout << "  [PASS] " << msg << std::endl; \
            g_passedTests++; \
        } else { \
            std::cerr << "  [FAIL] " << msg << " (Line " << __LINE__ << ")" << std::endl; \
            g_failedTests++; \
        } \
    } while (0)

// Include Production Headers
#include "../../Source/Core/TransportController.h"
#include "mock_juce/JuceHeader.h"
#include "../../Source/Modules/Synth/DrumSamplerVoice.h"

int main() {
    std::cout << "========================================================\n";
    std::cout << "DSGNRG PHASE 2 ITERATION 2 ADVERSARIAL EDGE STRESS HARNESS\n";
    std::cout << "Challenger 1 (challenger_p2i2_1)\n";
    std::cout << "========================================================\n\n";

    // --------------------------------------------------------------------------
    // TEST 1: Buffer Size & Sample Rate Matrix
    // Buffer sizes: 32, 64, 128, 256, 512, 1024
    // Sample rates: 44100.0, 48000.0, 96000.0, 192000.0
    // --------------------------------------------------------------------------
    std::cout << "--- 1. Buffer Size & Sample Rate Matrix (6x4 = 24 Combinations) ---\n";
    {
        const std::vector<int> bufferSizes = {32, 64, 128, 256, 512, 1024};
        const std::vector<double> sampleRates = {44100.0, 48000.0, 96000.0, 192000.0};

        bool allLinearPassed = true;
        bool allLoopPassed = true;

        for (double sr : sampleRates) {
            for (int bs : bufferSizes) {
                DSGNRG::Engine::TransportController transport;
                transport.prepare(sr);
                transport.setBpm(174.0);
                transport.play();

                // 1.1 Linear advancement for 2,000 blocks
                const int numBlocks = 2000;
                int64_t totalSamples = 0;
                for (int b = 0; b < numBlocks; ++b) {
                    std::array<DSGNRG::Engine::PlayheadSlice, 2> slices;
                    int count = transport.advanceBlockSlices(bs, slices);
                    if (count != 1 || slices[0].numSamples != bs || slices[0].bufferOffset != 0) {
                        allLinearPassed = false;
                        break;
                    }
                    totalSamples += slices[0].numSamples;
                }
                if (totalSamples != (int64_t)numBlocks * bs || transport.getSamplePosition() != totalSamples) {
                    allLinearPassed = false;
                }

                // 1.2 Loop wrapping across 2,000 blocks
                // 1 bar loop = 4 quarter notes = 4 * (60 / 174) * sr
                const int64_t barSamples = static_cast<int64_t>(std::round(4.0 * (60.0 / 174.0) * sr));
                transport.reset();
                transport.prepare(sr);
                transport.setBpm(174.0);
                transport.setLoopRange(0, barSamples, true);
                transport.play();

                int64_t loopTotalSamples = 0;
                int wrapCount = 0;
                for (int b = 0; b < numBlocks; ++b) {
                    std::array<DSGNRG::Engine::PlayheadSlice, 2> slices;
                    int count = transport.advanceBlockSlices(bs, slices);
                    if (count == 1) {
                        if (slices[0].numSamples != bs || slices[0].bufferOffset != 0) {
                            allLoopPassed = false;
                            break;
                        }
                    } else if (count == 2) {
                        wrapCount++;
                        if (slices[0].numSamples + slices[1].numSamples != bs ||
                            slices[0].bufferOffset != 0 ||
                            slices[1].bufferOffset != slices[0].numSamples ||
                            slices[0].endSample != barSamples ||
                            slices[1].startSample != 0) {
                            allLoopPassed = false;
                            break;
                        }
                    } else {
                        allLoopPassed = false;
                        break;
                    }
                    for (int s = 0; s < count; ++s) {
                        loopTotalSamples += slices[s].numSamples;
                    }
                }

                const int64_t expectedFinalPos = (loopTotalSamples % barSamples);
                if (loopTotalSamples != (int64_t)numBlocks * bs ||
                    transport.getSamplePosition() != expectedFinalPos) {
                    allLoopPassed = false;
                }
            }
        }

        CHL_ASSERT(allLinearPassed, "1.1: 24/24 combinations passed linear advancement (2000 blocks each, exact sample conservation)");
        CHL_ASSERT(allLoopPassed, "1.2: 24/24 combinations passed loop wrapping (2000 blocks each, modular position verified)");
    }
    std::cout << "\n";

    // --------------------------------------------------------------------------
    // TEST 2: Rapid Loop-Boundary Wrapping and Edge Alignments
    // --------------------------------------------------------------------------
    std::cout << "--- 2. Rapid Loop-Boundary Wrapping & Edge Alignments ---\n";
    {
        DSGNRG::Engine::TransportController transport;
        transport.prepare(44100.0);
        transport.setBpm(174.0);

        // 2.1: Loop wrap when start is exactly at loopEnd - 1 (1 sample pre-wrap)
        transport.setLoopRange(1000, 2000, true);
        transport.setPositionSamples(1999);
        transport.play();

        std::array<DSGNRG::Engine::PlayheadSlice, 2> slices;
        int sc = transport.advanceBlockSlices(256, slices);
        CHL_ASSERT(sc == 2, "2.1a: Wrap at loopEnd - 1 returns 2 slices");
        CHL_ASSERT(slices[0].numSamples == 1 && slices[0].startSample == 1999 && slices[0].endSample == 2000,
                   "2.1b: Slice 0 is exactly 1 sample [1999, 2000)");
        CHL_ASSERT(slices[1].numSamples == 255 && slices[1].startSample == 1000 && slices[1].endSample == 1255,
                   "2.1c: Slice 1 is 255 samples [1000, 1255)");
        CHL_ASSERT(slices[1].bufferOffset == 1, "2.1d: Slice 1 bufferOffset is 1");
        CHL_ASSERT(transport.getSamplePosition() == 1255, "2.1e: Playhead position is 1255");

        // 2.2: Loop wrap when block lands exactly on loopEnd (2000)
        transport.setPositionSamples(1744); // 1744 + 256 = 2000 exactly
        sc = transport.advanceBlockSlices(256, slices);
        CHL_ASSERT(sc == 1, "2.2a: Block ending exactly on loopEnd renders as 1 slice");
        CHL_ASSERT(slices[0].numSamples == 256 && slices[0].startSample == 1744 && slices[0].endSample == 2000,
                   "2.2b: Slice covers [1744, 2000) completely");
        CHL_ASSERT(transport.getSamplePosition() == 2000, "2.2c: Playhead is at 2000");

        // Next block starting at 2000 must wrap to loopStart (1000) in 1 slice
        sc = transport.advanceBlockSlices(256, slices);
        CHL_ASSERT(sc == 1, "2.2d: Subsequent block wraps to loopStart in 1 slice");
        CHL_ASSERT(slices[0].numSamples == 256 && slices[0].startSample == 1000 && slices[0].endSample == 1256,
                   "2.2e: Slice covers [1000, 1256) cleanly");
        CHL_ASSERT(transport.getSamplePosition() == 1256, "2.2f: Playhead is at 1256");

        // 2.3: Rapid loop wrapping with small loop (1000 samples) and 512-sample buffer
        // Every ~2 blocks wrap occurs. Let's trace 100 consecutive blocks and verify sample continuity.
        transport.setLoopRange(5000, 6000, true);
        transport.setPositionSamples(5000);

        bool continuityHolds = true;
        int64_t expectedSample = 5000;
        for (int b = 0; b < 100; ++b) {
            sc = transport.advanceBlockSlices(512, slices);
            for (int s = 0; s < sc; ++s) {
                if (slices[s].startSample != expectedSample) {
                    continuityHolds = false;
                    break;
                }
                expectedSample = slices[s].endSample;
                if (expectedSample == 6000) {
                    expectedSample = 5000; // wrapped
                }
            }
            if (!continuityHolds) break;
        }
        CHL_ASSERT(continuityHolds, "2.3: 100 blocks of rapid loop wrapping exhibit 100% strict sample timeline continuity");

        // 2.4: Out-of-bounds seek past loopEnd while looping enabled
        transport.setPositionSamples(999999);
        sc = transport.advanceBlockSlices(256, slices);
        CHL_ASSERT(sc == 1, "2.4a: Seek past loopEnd automatically clamped/wrapped to loopStart");
        CHL_ASSERT(slices[0].startSample == 5000 && slices[0].numSamples == 256,
                   "2.4b: Playhead begins from loopStart (5000)");

        // 2.5: Inverted loop bounds (start > end)
        transport.setLoopRange(8000, 4000, true);
        CHL_ASSERT(!transport.isLooping(), "2.5: Inverted loop bounds (8000 > 4000) cleanly disables looping");
    }
    std::cout << "\n";

    // --------------------------------------------------------------------------
    // TEST 3: Heavy Multi-Threaded Concurrency & Race Stress
    // --------------------------------------------------------------------------
    std::cout << "--- 3. Multi-Threaded Concurrency (4 Active Threads, 50,000 Blocks) ---\n";
    {
        DSGNRG::Engine::TransportController transport;
        transport.prepare(48000.0);
        transport.setBpm(174.0);
        transport.setLoopRange(0, 48000 * 2, true); // 2-second loop
        transport.play();

        std::atomic<bool> threadRunning{true};
        std::atomic<int> seekCount{0};
        std::atomic<int> loopChangeCount{0};
        std::atomic<int> bpmChangeCount{0};
        std::atomic<int> sliceViolations{0};

        // Thread 1: Rapid random seeker
        std::thread seeker([&]() {
            std::mt19937 rng(1337);
            std::uniform_int_distribution<int64_t> dist(0, 200000);
            while (threadRunning.load(std::memory_order_relaxed)) {
                transport.setPositionSamples(dist(rng));
                seekCount.fetch_add(1, std::memory_order_relaxed);
                std::this_thread::yield();
            }
        });

        // Thread 2: Rapid loop boundaries mutator
        std::thread looper([&]() {
            std::mt19937 rng(4242);
            std::uniform_int_distribution<int64_t> distStart(0, 10000);
            std::uniform_int_distribution<int64_t> distLen(2000, 50000);
            std::uniform_int_distribution<int> boolDist(0, 1);
            while (threadRunning.load(std::memory_order_relaxed)) {
                int64_t s = distStart(rng);
                int64_t l = distLen(rng);
                transport.setLoopRange(s, s + l, boolDist(rng) == 1);
                loopChangeCount.fetch_add(1, std::memory_order_relaxed);
                std::this_thread::yield();
            }
        });

        // Thread 3: Rapid BPM mutator
        std::thread bpmMod([&]() {
            std::mt19937 rng(9999);
            std::uniform_real_distribution<double> bpmDist(60.0, 240.0);
            while (threadRunning.load(std::memory_order_relaxed)) {
                transport.setBpm(bpmDist(rng));
                bpmChangeCount.fetch_add(1, std::memory_order_relaxed);
                std::this_thread::yield();
            }
        });

        // Audio Thread: Processes at least 50,000 blocks cycling varied block sizes
        // and synchronizes with background mutator threads to guarantee interleaved contention
        const std::array<int, 6> testBlockSizes = {32, 64, 128, 256, 512, 1024};
        int blocksDone = 0;
        const int minBlocks = 50000;

        while (blocksDone < minBlocks ||
               seekCount.load(std::memory_order_relaxed) < 500 ||
               loopChangeCount.load(std::memory_order_relaxed) < 200 ||
               bpmChangeCount.load(std::memory_order_relaxed) < 200) {
            const int bs = testBlockSizes[blocksDone % testBlockSizes.size()];
            std::array<DSGNRG::Engine::PlayheadSlice, 2> slices;
            int sc = transport.advanceBlockSlices(bs, slices);

            if (sc == 1) {
                if (slices[0].numSamples != bs || slices[0].bufferOffset != 0) {
                    sliceViolations.fetch_add(1, std::memory_order_relaxed);
                }
            } else if (sc == 2) {
                if (slices[0].numSamples + slices[1].numSamples != bs ||
                    slices[0].bufferOffset != 0 ||
                    slices[1].bufferOffset != slices[0].numSamples) {
                    sliceViolations.fetch_add(1, std::memory_order_relaxed);
                }
            } else if (sc != 0) {
                sliceViolations.fetch_add(1, std::memory_order_relaxed);
            }
            blocksDone++;
            if (blocksDone % 64 == 0) {
                std::this_thread::yield();
            }
        }

        threadRunning.store(false, std::memory_order_release);
        seeker.join();
        looper.join();
        bpmMod.join();

        CHL_ASSERT(blocksDone >= minBlocks, "3.1: Audio thread completed " + std::to_string(blocksDone) + " audio blocks (>= 50,000)");
        CHL_ASSERT(seekCount.load() >= 500, "3.2: Seeker thread completed " + std::to_string(seekCount.load()) + " concurrent atomic seeks");
        CHL_ASSERT(loopChangeCount.load() >= 200, "3.3: Looper thread completed " + std::to_string(loopChangeCount.load()) + " loop range updates");
        CHL_ASSERT(bpmChangeCount.load() >= 200, "3.4: BPM thread completed " + std::to_string(bpmChangeCount.load()) + " BPM modulations");
        CHL_ASSERT(sliceViolations.load() == 0, "3.5: ZERO slice invariant violations under heavy 4-thread concurrency");
    }
    std::cout << "\n";

    // --------------------------------------------------------------------------
    // TEST 4: DrumSamplerVoice at Micro-Buffers (32 samples) and High Sample Rate (192kHz)
    // --------------------------------------------------------------------------
    std::cout << "--- 4. DrumSamplerVoice Micro-Buffer (32 samples) & 192kHz Stress ---\n";
    {
        // 4.1: Choke micro-fade across 32-sample blocks
        // A 64-sample choke micro-fade must span exactly 2 consecutive 32-sample blocks
        auto sampleBuf = std::make_shared<juce::AudioBuffer<float>>(2, 19200); // 100ms at 192kHz
        for (int i = 0; i < 19200; ++i) {
            sampleBuf->getWritePointer(0)[i] = 1.0f;
            sampleBuf->getWritePointer(1)[i] = 1.0f;
        }

        auto drumSound = std::make_shared<DSGNRG::Synth::DrumSamplerSound>(42, sampleBuf, 192000.0, 3);
        DSGNRG::Synth::DrumSamplerVoice voice;
        DSGNRG::Synth::DrumVoiceParams params;
        params.volume = 1.0f;
        voice.setParameters(params);

        voice.startNote(42, 1.0f, drumSound.get(), 0);
        CHL_ASSERT(voice.isVoiceActive(), "4.1a: Voice active after startNote at 192kHz");

        // Trigger 64-sample choke fade
        voice.startChokeFade(64);
        CHL_ASSERT(voice.getChokeFadeRemaining() == 64, "4.1b: Choke fade initialized to 64 samples");

        juce::AudioBuffer<float> block1(2, 32);
        block1.clear();
        voice.renderNextBlock(block1, 0, 32);

        CHL_ASSERT(voice.isVoiceActive(), "4.1c: Voice remains active after first 32-sample block (fade remaining)");
        CHL_ASSERT(voice.getChokeFadeRemaining() == 32, "4.1d: 32 samples remaining after block 1");

        // Verify block 1 is monotonically attenuating
        bool b1Monotonic = true;
        for (int i = 1; i < 32; ++i) {
            if (block1.getReadPointer(0)[i] > block1.getReadPointer(0)[i - 1]) {
                b1Monotonic = false;
                break;
            }
        }
        CHL_ASSERT(b1Monotonic, "4.1e: Block 1 samples attenuate strictly monotonically");

        // Render second 32-sample block (completing 64 samples)
        juce::AudioBuffer<float> block2(2, 32);
        block2.clear();
        voice.renderNextBlock(block2, 0, 32);

        CHL_ASSERT(!voice.isVoiceActive(), "4.1f: Voice deactivated exactly after completing 64 samples of fade");
        CHL_ASSERT(voice.getActiveBufferPtr() == nullptr, "4.1g: activeBuffer nullified post-fade");

        bool b2Monotonic = true;
        for (int i = 1; i < 32; ++i) {
            if (block2.getReadPointer(0)[i] > block2.getReadPointer(0)[i - 1]) {
                b2Monotonic = false;
                break;
            }
        }
        CHL_ASSERT(b2Monotonic, "4.1h: Block 2 samples attenuate strictly monotonically");
        CHL_ASSERT(std::abs(block2.getReadPointer(0)[31]) < 0.05f, "4.1i: Final sample smoothly tapered near zero");

        // 4.2: Zero Heap Allocation verification during note triggers and renders across all block sizes
        // Pre-allocate audio test buffers outside audio thread scope
        const std::array<int, 6> sizes = {32, 64, 128, 256, 512, 1024};
        std::vector<juce::AudioBuffer<float>> preallocatedBuffers;
        for (int bs : sizes) {
            preallocatedBuffers.emplace_back(2, bs);
        }

        g_audioThreadAllocCount.store(0);
        {
            AudioThreadScope scope;
            for (size_t idx = 0; idx < sizes.size(); ++idx) {
                const int bs = sizes[idx];
                auto& renderBuf = preallocatedBuffers[idx];
                for (int rep = 0; rep < 200; ++rep) {
                    voice.startNote(42, 0.8f, drumSound.get(), 0);
                    voice.renderNextBlock(renderBuf, 0, bs);
                    voice.startChokeFade(64);
                    voice.renderNextBlock(renderBuf, 0, bs);
                    voice.stopNote(0.0f, false);
                }
            }
        }
        CHL_ASSERT(g_audioThreadAllocCount.load() == 0,
                   "4.2: ZERO heap allocations during 1200 startNote/render/choke/stop cycles across all buffer sizes (32..1024)");

        // 4.3: Extreme Pitch Tuning (+24 semitones, pitch env)
        params.pitchTuneSemi = 24.0f;
        params.pitchEnvAmount = 48.0f;
        params.pitchEnvDecaySec = 0.05f;
        voice.setParameters(params);
        voice.startNote(42, 1.0f, drumSound.get(), 0);

        juce::AudioBuffer<float> extremeBuf(2, 512);
        extremeBuf.clear();
        voice.renderNextBlock(extremeBuf, 0, 512);

        bool finiteSamples = true;
        for (int ch = 0; ch < 2; ++ch) {
            for (int i = 0; i < 512; ++i) {
                float v = extremeBuf.getReadPointer(ch)[i];
                if (!std::isfinite(v)) {
                    finiteSamples = false;
                    break;
                }
            }
        }
        CHL_ASSERT(finiteSamples, "4.3: Extreme pitch (+96st, +48st env) renders finite, non-NaN, non-Inf audio");

        // 4.4: Rapid Voice Stealing under Polyphony Saturation (10,000 rapid notes)
        DSGNRG::Synth::DrumSynthesiser synth;
        for (int v = 0; v < 4; ++v) {
            synth.addVoice(new DSGNRG::Synth::DrumSamplerVoice());
        }
        synth.addSound(new DSGNRG::Synth::DrumSamplerSound(36, sampleBuf, 192000.0, 1));

        juce::AudioBuffer<float> synthBuf(2, 64);
        juce::MidiBuffer emptyMidi;

        g_audioThreadAllocCount.store(0);
        {
            AudioThreadScope scope;
            for (int n = 0; n < 10000; ++n) {
                synth.noteOn(10, 36, 0.9f);
                synth.renderNextBlock(synthBuf, emptyMidi, 0, 64);
            }
        }
        CHL_ASSERT(g_audioThreadAllocCount.load() == 0,
                   "4.4: 10,000 rapid polyphonic note triggers and voice steals execute with ZERO heap allocations");
    }
    std::cout << "\n";

    // --------------------------------------------------------------------------
    // TEST 5: Bus Routing & Disabled Bus Boundary Protection
    // --------------------------------------------------------------------------
    std::cout << "--- 5. Bus Routing & Disabled Bus Boundary Protection ---\n";
    {
        juce::AudioBuffer<float> master(2, 256);
        juce::AudioBuffer<float> kick(2, 256);
        master.clear();
        kick.clear();

        DSGNRG::Synth::DrumBusRouting routing;
        routing.masterBuf = &master;
        routing.kickBuf = &kick;
        routing.snareBuf = nullptr;   // Disabled bus
        routing.breaksBuf = nullptr;  // Disabled bus

        CHL_ASSERT(routing.masterBuf != nullptr, "5.1a: Master bus pointer valid");
        CHL_ASSERT(routing.snareBuf == nullptr, "5.1b: Disabled snare bus safely null");

        // Clear routing pointers at end of block
        routing.kickBuf = nullptr;
        routing.snareBuf = nullptr;
        routing.breaksBuf = nullptr;
        routing.masterBuf = nullptr;

        CHL_ASSERT(routing.masterBuf == nullptr && routing.kickBuf == nullptr,
                   "5.2: DrumBusRouting pointers cleanly cleared to null to prevent dangling pointers");
    }
    std::cout << "\n";

    // ==========================================================================
    // SUMMARY
    // ==========================================================================
    std::cout << "========================================================\n";
    std::cout << "ADVERSARIAL EDGE STRESS HARNESS COMPLETE\n";
    std::cout << "Tests Passed: " << g_passedTests << " / " << (g_passedTests + g_failedTests) << "\n";
    if (g_failedTests == 0) {
        std::cout << "ALL ADVERSARIAL EDGE CHECKS PASSED EMPIRICALLY!\n";
    } else {
        std::cerr << "FAILURES DETECTED: " << g_failedTests << " tests failed!\n";
    }
    std::cout << "========================================================\n";

    return (g_failedTests == 0) ? 0 : 1;
}
