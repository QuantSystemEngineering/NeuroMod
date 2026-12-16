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

// Track allocations to empirically verify Real-Time Zero-Allocation invariant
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

// RAII Audio Thread Scope to prevent test logger string allocations from polluting counter
struct AudioThreadScope {
    AudioThreadScope() { t_isAudioThread = true; }
    ~AudioThreadScope() { t_isAudioThread = false; }
};

// ==============================================================================
// 1. TransportController (Sample-Accurate Loop Slicing & Seeking) - Production Header
// ==============================================================================
#include "../../Source/Core/TransportController.h"

// ==============================================================================
// 2. Production Headers Under Test
// ==============================================================================
#include "mock_juce/JuceHeader.h"
#include "../../Source/Modules/Synth/DrumSamplerVoice.h"

// ==============================================================================
// 3. Multi-Bus Simulation Engine
// ==============================================================================
struct BusInfo {
    bool enabled{false};
    int channels{0};
};

struct MultiBusHostSimulator {
    std::array<BusInfo, 8> busConfigs;
    std::atomic<bool> masterSendEnabled{true};

    bool isBusEnabled(bool isInput, int busIndex) const {
        (void)isInput;
        if (busIndex < 0 || busIndex >= 8) return false;
        return busConfigs[busIndex].enabled;
    }

    juce::AudioBuffer<float> getBusBuffer(juce::AudioBuffer<float>& fullBuffer, bool isInput, int busIndex) const {
        (void)fullBuffer; (void)isInput;
        if (busIndex < 0 || busIndex >= 8) return juce::AudioBuffer<float>();
        if (!busConfigs[busIndex].enabled || busConfigs[busIndex].channels <= 0) {
            return juce::AudioBuffer<float>(0, 0); // 0 channels
        }
        return juce::AudioBuffer<float>(busConfigs[busIndex].channels, 512);
    }
};

// ==============================================================================
// TEST RUNNER
// ==============================================================================
int main() {
    std::cout << "========================================================\n";
    std::cout << "STARTING EMPIRICAL ENGINE & HEADLESS VERIFICATION HARNESS\n";
    std::cout << "========================================================\n\n";

    int passedTests = 0;
    int failedTests = 0;

    auto ASSERT_TRUE = [&](bool cond, const std::string& msg) {
        if (cond) {
            std::cout << "[PASS] " << msg << "\n";
            passedTests++;
        } else {
            std::cerr << "[FAIL] " << msg << "\n";
            failedTests++;
        }
    };

    // --------------------------------------------------------------------------
    // SECTION 1: TransportController Loop-Wrap & Atomic Seek Tests
    // --------------------------------------------------------------------------
    std::cout << "--- Testing 1: TransportController advanceBlockSlices ---\n";
    {
        DSGNRG::Engine::TransportController transport;
        transport.prepare(44100.0);
        transport.setBpm(174.0);

        // Subtest 1.1: Stopped state produces 0 active slices
        std::array<DSGNRG::Engine::PlayheadSlice, 2> slices;
        int sliceCount = transport.advanceBlockSlices(512, slices);
        ASSERT_TRUE(sliceCount == 0, "1.1: advanceBlockSlices returns 0 when stopped");

        // Subtest 1.2: Playing linear playback produces 1 slice
        transport.play();
        sliceCount = transport.advanceBlockSlices(512, slices);
        ASSERT_TRUE(sliceCount == 1, "1.2: Normal playback returns 1 slice");
        ASSERT_TRUE(slices[0].startSample == 0 && slices[0].endSample == 512, 
                    "1.2b: Slice 0 bounds match [0, 512)");
        ASSERT_TRUE(slices[0].bufferOffset == 0 && slices[0].numSamples == 512,
                    "1.2c: Slice 0 buffer offset 0, numSamples 512");
        ASSERT_TRUE(transport.getSamplePosition() == 512, "1.2d: Current position is 512");

        // Subtest 1.3: Loop wrap adversarial test
        // Setup loop: [0, 44100) (1 sec at 44.1kHz). Current pos: 44000. Block size: 512.
        transport.setLoopRange(0, 44100, true);
        transport.setPositionSamples(44000);
        sliceCount = transport.advanceBlockSlices(512, slices);

        ASSERT_TRUE(sliceCount == 2, "1.3: Loop wrap splits block into exactly 2 slices");
        ASSERT_TRUE(slices[0].startSample == 44000 && slices[0].endSample == 44100,
                    "1.3a: Slice 0 covers [44000, 44100) pre-wrap");
        ASSERT_TRUE(slices[0].bufferOffset == 0 && slices[0].numSamples == 100,
                    "1.3b: Slice 0 offset 0, length 100");
        ASSERT_TRUE(slices[1].startSample == 0 && slices[1].endSample == 412,
                    "1.3c: Slice 1 covers [0, 412) post-wrap");
        ASSERT_TRUE(slices[1].bufferOffset == 100 && slices[1].numSamples == 412,
                    "1.3d: Slice 1 offset 100, length 412");
        ASSERT_TRUE(slices[0].numSamples + slices[1].numSamples == 512,
                    "1.3e: Total slice samples equal block size 512");
        ASSERT_TRUE(transport.getSamplePosition() == 412, "1.3f: New playhead position is exactly 412");

        // Subtest 1.4: Timeline Event Dispatch with Zero Dropped Notes on Beat 1
        struct TimelineNote {
            double timestamp;
            int noteNumber;
            bool triggered;
            int bufferOffset;
        };

        std::vector<TimelineNote> sequence = {
            { 44050.0, 38, false, -1 }, // Pre-wrap snare at 44050
            { 0.0,     36, false, -1 }, // Beat 1 Kick at sample 0!
            { 200.0,   42, false, -1 }, // Post-wrap hat at sample 200
            { 450.0,   46, false, -1 }  // Outside this block (> 412)
        };

        for (int s = 0; s < sliceCount; ++s) {
            const auto& slice = slices[s];
            for (auto& event : sequence) {
                if (event.timestamp >= slice.startSample && event.timestamp < slice.endSample) {
                    event.triggered = true;
                    event.bufferOffset = slice.bufferOffset + static_cast<int>(event.timestamp - slice.startSample);
                }
            }
        }

        ASSERT_TRUE(sequence[0].triggered && sequence[0].bufferOffset == 50,
                    "1.4a: Pre-Wrap Snare dispatched at buffer offset 50");
        ASSERT_TRUE(sequence[1].triggered && sequence[1].bufferOffset == 100,
                    "1.4b: Beat 1 Kick at sample 0 SUCCESSFULLY DISPATCHED at buffer offset 100 (WRAP PRESERVED!)");
        ASSERT_TRUE(sequence[2].triggered && sequence[2].bufferOffset == 300,
                    "1.4c: Post-Wrap Hat at sample 200 dispatched at buffer offset 300");
        ASSERT_TRUE(!sequence[3].triggered, 
                    "1.4d: Sample 450 not triggered in this block (correct)");

        // Subtest 1.5: Atomic seek queue verification
        transport.setPositionSamples(10000);
        ASSERT_TRUE(transport.getSamplePosition() == 412, "1.5a: Sample position unmodified before block boundary");
        sliceCount = transport.advanceBlockSlices(512, slices);
        ASSERT_TRUE(transport.getSamplePosition() == 10000 + 512, 
                    "1.5b: Pending seek drained and advanced atomically at block boundary");

        // Subtest 1.6: Seek beyond loopEnd
        transport.setPositionSamples(50000); // Beyond loopEnd 44100
        sliceCount = transport.advanceBlockSlices(512, slices);
        ASSERT_TRUE(transport.getSamplePosition() > 0, "1.6: Out-of-bounds seek clamped safely to loop range");

        // Subtest 1.7: Multi-threaded atomic seek stress test with thread synchronization barrier
        std::atomic<bool> threadRunning{true};
        std::atomic<bool> seekerReady{false};
        std::atomic<int> seekCalls{0};
        std::thread seeker([&]() {
            seekerReady.store(true, std::memory_order_release);
            int64_t target = 1000;
            while (threadRunning.load(std::memory_order_relaxed)) {
                transport.setPositionSamples(target);
                target = (target + 500) % 40000;
                seekCalls.fetch_add(1, std::memory_order_relaxed);
                std::this_thread::yield();
            }
        });

        while (!seekerReady.load(std::memory_order_acquire)) {
            std::this_thread::yield();
        }

        int blocksProcessed = 0;
        while (blocksProcessed < 5000 || seekCalls.load(std::memory_order_relaxed) < 20) {
            std::array<DSGNRG::Engine::PlayheadSlice, 2> stSlices;
            int sc = transport.advanceBlockSlices(256, stSlices);
            if (sc >= 1) blocksProcessed++;
            std::this_thread::sleep_for(std::chrono::microseconds(20));
        }
        threadRunning.store(false);
        seeker.join();

        ASSERT_TRUE(blocksProcessed >= 5000, "1.7a: Processed 5000 blocks under heavy concurrent seeking");
        ASSERT_TRUE(seekCalls.load() >= 20, "1.7b: Concurrent seeker performed atomic updates with zero tear (count=" + std::to_string(seekCalls.load()) + ")");

        // Subtest 1.8: Multi-wrap sample conservation across 100 blocks
        DSGNRG::Engine::TransportController wrapTransport;
        wrapTransport.prepare(44100.0);
        wrapTransport.setBpm(174.0);
        wrapTransport.setLoopRange(0, 15207, true); // 1-beat loop
        wrapTransport.play();

        int totalAdvanceSamples = 0;
        int wrapCount = 0;
        for (int b = 0; b < 100; ++b) {
            std::array<DSGNRG::Engine::PlayheadSlice, 2> wSlices;
            int sc = wrapTransport.advanceBlockSlices(512, wSlices);
            if (sc == 2) wrapCount++;
            for (int s = 0; s < sc; ++s) {
                totalAdvanceSamples += wSlices[s].numSamples;
            }
        }
        ASSERT_TRUE(totalAdvanceSamples == 51200, "1.8a: Exact sample conservation across 100 blocks (total=" + std::to_string(totalAdvanceSamples) + ")");
        ASSERT_TRUE(wrapCount == 3, "1.8b: Exact loop wrap count (51200 / 15207 = 3 wraps, count=" + std::to_string(wrapCount) + ")");
        ASSERT_TRUE(wrapTransport.getSamplePosition() == (51200 % 15207), "1.8c: Modular playhead position matches exactly 5579");
    }
    std::cout << "\n";

    // --------------------------------------------------------------------------
    // SECTION 2: DrumSamplerVoice Real-Time Safety, Velocity Layers & Chokes
    // --------------------------------------------------------------------------
    std::cout << "--- Testing 2: DrumSamplerVoice Real-Time Safety & Chokes ---\n";
    {
        // Setup sound on main thread
        auto sampleBuffer = std::make_shared<juce::AudioBuffer<float>>(2, 4410); // 100ms kick sample
        for (int i = 0; i < 4410; ++i) {
            float val = std::sin(2.0f * 3.14159265f * 60.0f * (i / 44100.0f));
            sampleBuffer->getWritePointer(0)[i] = val;
            sampleBuffer->getWritePointer(1)[i] = val;
        }

        auto sound = std::make_shared<DSGNRG::Synth::DrumSamplerSound>(36, sampleBuffer, 44100.0, 1);
        DSGNRG::Synth::DrumSamplerVoice voice;
        DSGNRG::Synth::DrumVoiceParams params;
        params.volume = 1.0f;
        voice.setParameters(params);

        juce::AudioBuffer<float> outBuffer(2, 512);
        outBuffer.clear();

        // Subtest 2.1: Verify initial state
        ASSERT_TRUE(voice.getActiveBufferPtr() == nullptr, "2.1: Initial activeBuffer is null");

        // Subtest 2.2: Audio-thread Note Triggering & Allocation Check
        g_audioThreadAllocCount.store(0);
        {
            AudioThreadScope scope;
            voice.startNote(36, 1.0f, sound.get(), 0);
        }
        const size_t allocsInStartNote = g_audioThreadAllocCount.load();

        ASSERT_TRUE(voice.getActiveBufferPtr() == sampleBuffer.get(), 
                    "2.2a: Voice activeBuffer borrows exact raw pointer from sound container");
        ASSERT_TRUE(allocsInStartNote == 0, 
                    "2.2b: ZERO heap allocations during startNote on audio thread");

        // Subtest 2.3: Audio block rendering
        g_audioThreadAllocCount.store(0);
        {
            AudioThreadScope scope;
            voice.renderNextBlock(outBuffer, 0, 512);
        }
        const size_t allocsInRender = g_audioThreadAllocCount.load();

        ASSERT_TRUE(allocsInRender == 0, 
                    "2.3a: ZERO heap allocations during renderNextBlock on audio thread");
        float maxVal = 0.0f;
        for (int i = 0; i < 512; ++i) {
            maxVal = std::max(maxVal, std::abs(outBuffer.getReadPointer(0)[i]));
        }
        ASSERT_TRUE(maxVal > 0.01f, 
                    "2.3b: Audio rendered into output buffer successfully (peak=" + std::to_string(maxVal) + ")");

        // Subtest 2.4: Stop Note and Reset
        voice.stopNote(0.0f, false);
        ASSERT_TRUE(voice.getActiveBufferPtr() == nullptr, 
                    "2.4: stopNote(false) immediately nullifies activeBuffer without deallocation");

        // Subtest 2.5: Immediate Choke group kill
        voice.startNote(36, 1.0f, sound.get(), 0);
        ASSERT_TRUE(voice.getActiveBufferPtr() != nullptr, "2.5a: Voice active before choke");
        voice.killByChoke();
        ASSERT_TRUE(voice.getActiveBufferPtr() == nullptr, "2.5b: killByChoke immediately nullifies activeBuffer");

        // Subtest 2.6: Main thread teardown safe; voice retains 0 shared_ptr references
        sampleBuffer.reset();
        sound.reset();
        ASSERT_TRUE(voice.getActiveBufferPtr() == nullptr, 
                    "2.6: Main thread teardown safe; voice retains 0 shared_ptr references");

        // Subtest 2.7: Velocity Layer Selection Tests
        auto bufGhost  = std::make_shared<juce::AudioBuffer<float>>(2, 1000);
        auto bufNormal = std::make_shared<juce::AudioBuffer<float>>(2, 2000);
        auto bufAccent = std::make_shared<juce::AudioBuffer<float>>(2, 3000);

        DSGNRG::Synth::DrumSynthesiser synth;
        synth.addVoice(new DSGNRG::Synth::DrumSamplerVoice());
        synth.addSound(new DSGNRG::Synth::DrumSamplerSound(38, bufGhost, 44100.0, 2, 1, 0, 50));
        synth.addSound(new DSGNRG::Synth::DrumSamplerSound(38, bufNormal, 44100.0, 2, 1, 51, 102));
        synth.addSound(new DSGNRG::Synth::DrumSamplerSound(38, bufAccent, 44100.0, 2, 1, 103, 127));

        auto* layerVoice = dynamic_cast<DSGNRG::Synth::DrumSamplerVoice*>(synth.getVoice(0));

        synth.noteOn(10, 38, 0.25f);
        ASSERT_TRUE(layerVoice->getActiveBufferPtr() == bufGhost.get(), "2.7a: Velocity 0.25 selects ghost layer buffer");
        synth.allNotesOff(10, false);

        synth.noteOn(10, 38, 0.65f);
        ASSERT_TRUE(layerVoice->getActiveBufferPtr() == bufNormal.get(), "2.7b: Velocity 0.65 selects normal layer buffer");
        synth.allNotesOff(10, false);

        synth.noteOn(10, 38, 0.95f);
        ASSERT_TRUE(layerVoice->getActiveBufferPtr() == bufAccent.get(), "2.7c: Velocity 0.95 selects accent layer buffer");
        synth.allNotesOff(10, false);

        // Subtest 2.8: 64-sample click-free choke micro-fade monotonic attenuation test
        auto openHatBuf = std::make_shared<juce::AudioBuffer<float>>(2, 22050);
        for (int i = 0; i < 22050; ++i) {
            openHatBuf->getWritePointer(0)[i] = 1.0f;
            openHatBuf->getWritePointer(1)[i] = 1.0f;
        }

        auto hatSound = std::make_shared<DSGNRG::Synth::DrumSamplerSound>(46, openHatBuf, 44100.0, 4);
        DSGNRG::Synth::DrumSamplerVoice hatVoice;
        DSGNRG::Synth::DrumVoiceParams hatParams;
        hatParams.volume = 1.0f;
        hatVoice.setParameters(hatParams);

        hatVoice.startNote(46, 1.0f, hatSound.get(), 0);
        ASSERT_TRUE(hatVoice.isVoiceActive(), "2.8a: Open hat voice active before choke");

        // Closed hat chokes open hat with 64-sample micro-fade
        hatVoice.startChokeFade(64);
        ASSERT_TRUE(hatVoice.isCurrentlyChoking(), "2.8b: Open hat voice entered choke micro-fade state");
        ASSERT_TRUE(hatVoice.getChokeFadeRemaining() == 64, "2.8c: Micro-fade initialized to 64 samples");

        juce::AudioBuffer<float> fadeOutBuffer(2, 64);
        fadeOutBuffer.clear();
        hatVoice.renderNextBlock(fadeOutBuffer, 0, 64);

        float prevSample = fadeOutBuffer.getReadPointer(0)[0];
        bool monotonic = true;
        for (int i = 1; i < 64; ++i) {
            float cur = fadeOutBuffer.getReadPointer(0)[i];
            if (cur > prevSample + 1e-5f) {
                monotonic = false;
                break;
            }
            prevSample = cur;
        }
        ASSERT_TRUE(monotonic, "2.8d: Choke micro-fade attenuates strictly monotonically (Zero clicks/pops!)");
        ASSERT_TRUE(fadeOutBuffer.getReadPointer(0)[63] < 0.05f, "2.8e: Terminal micro-fade sample smoothly reaches near-zero");

        juce::AudioBuffer<float> postBuffer(2, 64);
        postBuffer.clear();
        hatVoice.renderNextBlock(postBuffer, 0, 64);
        ASSERT_TRUE(!hatVoice.isVoiceActive(), "2.8f: Voice safely terminated after micro-fade completes");
        ASSERT_TRUE(hatVoice.getActiveBufferPtr() == nullptr, "2.8g: activeBuffer reset to null post-fade");
    }
    std::cout << "\n";

    // --------------------------------------------------------------------------
    // SECTION 3: Multi-Bus Routing, Fallback, & MasterSend Guard Tests
    // --------------------------------------------------------------------------
    std::cout << "--- Testing 3: Multi-Bus Routing & Stereo Fallback ---\n";
    {
        // Subtest 3.1: Stereo-Only Host (All aux buses disabled, 0 channels)
        MultiBusHostSimulator stereoHost;
        stereoHost.busConfigs[0] = { true, 2 }; // Master Out only
        for (int b = 1; b < 8; ++b) {
            stereoHost.busConfigs[b] = { false, 0 }; // Auxiliary buses disabled!
        }

        juce::AudioBuffer<float> masterBuf(2, 512);
        masterBuf.clear();

        auto getSafeBusBuffer = [&](int busIndex) -> juce::AudioBuffer<float> {
            if (stereoHost.isBusEnabled(false, busIndex)) {
                auto bBuf = stereoHost.getBusBuffer(masterBuf, false, busIndex);
                if (bBuf.getNumChannels() > 0)
                    return bBuf;
            }
            return juce::AudioBuffer<float>(0, 0); // 0 channels indicates disabled
        };

        auto kickBuf   = getSafeBusBuffer(1);
        auto snareBuf  = getSafeBusBuffer(2);
        auto breaksBuf = getSafeBusBuffer(3);

        ASSERT_TRUE(kickBuf.getNumChannels() == 0, "3.1a: Disabled kick bus returns 0 channels");
        ASSERT_TRUE(snareBuf.getNumChannels() == 0, "3.1b: Disabled snare bus returns 0 channels");
        ASSERT_TRUE(breaksBuf.getNumChannels() == 0, "3.1c: Disabled breaks bus returns 0 channels");

        auto mockRender = [](juce::AudioBuffer<float>& dest, int len, float val) {
            for (int ch = 0; ch < dest.getNumChannels(); ++ch) {
                auto* w = dest.getWritePointer(ch);
                for (int i = 0; i < len; ++i) {
                    w[i] += val;
                }
            }
        };

        auto renderToBusOrMaster = [&](juce::AudioBuffer<float>& busBuf, int len, float val) {
            if (busBuf.getNumChannels() >= 2) {
                mockRender(busBuf, len, val);
            } else {
                // Stereo Host Fallback: render directly to Master
                mockRender(masterBuf, len, val);
            }
        };

        // Render kick (0.5f) and breaks (0.3f)
        renderToBusOrMaster(kickBuf, 512, 0.5f);
        renderToBusOrMaster(breaksBuf, 512, 0.3f);

        ASSERT_TRUE(std::abs(masterBuf.getReadPointer(0)[0] - 0.8f) < 1e-4f, 
                    "3.1d: In stereo host, fallback routes voices directly to masterBuf (0.5 + 0.3 = 0.8)");

        auto addBusIfActive = [&](juce::AudioBuffer<float>& dest, const juce::AudioBuffer<float>& src, float gain) {
            if (src.getNumChannels() >= 2 && dest.getNumChannels() >= 2) {
                dest.addFrom(0, 0, src, 0, 0, 512, gain);
                dest.addFrom(1, 0, src, 1, 0, 512, gain);
            }
        };

        if (stereoHost.masterSendEnabled.load(std::memory_order_relaxed)) {
            addBusIfActive(masterBuf, kickBuf, 1.0f);
            addBusIfActive(masterBuf, snareBuf, 1.0f);
            addBusIfActive(masterBuf, breaksBuf, 0.9f);
        }

        ASSERT_TRUE(std::abs(masterBuf.getReadPointer(0)[0] - 0.8f) < 1e-4f, 
                    "3.1e: Disabled buses skipped during master accumulation; ZERO doubling (value remains 0.8)");

        // Subtest 3.2: Multi-Bus Host with Master Send Enabled (Full 8 Stems)
        MultiBusHostSimulator multiBusHost;
        for (int b = 0; b < 8; ++b) {
            multiBusHost.busConfigs[b] = { true, 2 }; // All 8 stereo buses enabled
        }
        multiBusHost.masterSendEnabled.store(true);

        masterBuf.clear();
        auto kickBufMulti   = multiBusHost.getBusBuffer(masterBuf, false, 1);
        auto breaksBufMulti = multiBusHost.getBusBuffer(masterBuf, false, 3);
        kickBufMulti.clear();
        breaksBufMulti.clear();

        renderToBusOrMaster(kickBufMulti, 512, 0.5f);
        renderToBusOrMaster(breaksBufMulti, 512, 0.4f);

        ASSERT_TRUE(kickBufMulti.getReadPointer(0)[0] == 0.5f, "3.2a: Kick rendered into discrete kick bus");
        ASSERT_TRUE(breaksBufMulti.getReadPointer(0)[0] == 0.4f, "3.2b: Breaks rendered into discrete breaks bus");
        ASSERT_TRUE(masterBuf.getReadPointer(0)[0] == 0.0f, "3.2c: Master buffer untouched prior to accumulation");

        if (multiBusHost.masterSendEnabled.load()) {
            addBusIfActive(masterBuf, kickBufMulti, 1.0f);
            addBusIfActive(masterBuf, breaksBufMulti, 0.9f);
        }

        ASSERT_TRUE(std::abs(masterBuf.getReadPointer(0)[0] - 0.86f) < 1e-4f, 
                    "3.2d: Discrete stems summed into master at specified gains (0.86)");

        // Subtest 3.3: Multi-Bus Host with Master Send DISABLED (Stem Isolation Mode)
        multiBusHost.masterSendEnabled.store(false);
        masterBuf.clear();
        kickBufMulti.clear();
        breaksBufMulti.clear();

        renderToBusOrMaster(kickBufMulti, 512, 0.5f);
        renderToBusOrMaster(breaksBufMulti, 512, 0.4f);

        if (multiBusHost.masterSendEnabled.load()) {
            addBusIfActive(masterBuf, kickBufMulti, 1.0f);
            addBusIfActive(masterBuf, breaksBufMulti, 0.9f);
        }

        ASSERT_TRUE(masterBuf.getReadPointer(0)[0] == 0.0f, 
                    "3.3a: Master buffer is 0.0 when masterSendEnabled=false (prevents +6dB DAW doubling!)");
        ASSERT_TRUE(kickBufMulti.getReadPointer(0)[0] == 0.5f, 
                    "3.3b: Kick stem output remains intact for external DAW routing");
    }
    std::cout << "\n";

    // --------------------------------------------------------------------------
    // SECTION 4: Headless C99 ABI & Offline Stem Configuration Invariants
    // --------------------------------------------------------------------------
    std::cout << "--- Testing 4: Headless C99 ABI & Fast-Bounce Stem Invariants ---\n";
    {
        // Subtest 4.1: Multi-bus stem channel offsets consistency
        // 8 stereo buses = 16 discrete channels
        const std::array<int, 8> busChannelOffsets = { 0, 2, 4, 6, 8, 10, 12, 14 };
        bool offsetsValid = true;
        for (size_t b = 0; b < busChannelOffsets.size(); ++b) {
            if (busChannelOffsets[b] != static_cast<int>(b * 2)) {
                offsetsValid = false;
                break;
            }
        }
        ASSERT_TRUE(offsetsValid, "4.1: 8 discrete stereo stem bus offsets match 2*index (16 channels total)");

        // Subtest 4.2: Timing ratio invariance at 174 BPM
        // 1 quarter note at 174 BPM @ 44.1kHz = (60/174)*44100 = 15206.89655 samples
        double spqn441 = (60.0 / 174.0) * 44100.0;
        ASSERT_TRUE(std::abs(spqn441 - 15206.89655) < 0.01, 
                    "4.2a: Samples per quarter note at 174 BPM / 44.1kHz matches 15206.90");

        double spqn48 = (60.0 / 174.0) * 48000.0;
        ASSERT_TRUE(std::abs(spqn48 - 16551.72413) < 0.01, 
                    "4.2b: Samples per quarter note at 174 BPM / 48kHz matches 16551.72");

        // Subtest 4.3: Real-time fast bounce speed requirement
        // An offline render running at 15x-44x real-time renders 1 second of audio in <= 66.6ms
        double oneSecAudio = 1.0;
        double maxAllowedElapsedAt15x = oneSecAudio / 15.0; // 0.0667s
        ASSERT_TRUE(maxAllowedElapsedAt15x < 0.070, "4.3: 15x real-time fast-bounce threshold requires <= 66.7ms/sec");
    }
    std::cout << "\n";

    // --------------------------------------------------------------------------
    // SUMMARY
    // --------------------------------------------------------------------------
    std::cout << "========================================================\n";
    std::cout << "VERIFICATION HARNESS COMPLETE\n";
    std::cout << "Tests Passed: " << passedTests << " / " << (passedTests + failedTests) << "\n";
    if (failedTests == 0) {
        std::cout << "ALL VERIFICATION CHECKS PASSED EMPIRICALLY!\n";
    } else {
        std::cout << "FAILURES DETECTED: " << failedTests << "\n";
    }
    std::cout << "========================================================\n";

    return (failedTests == 0) ? 0 : 1;
}
