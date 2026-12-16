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

// ==============================================================================
// Real-Time Safety & Allocation Tracking Harness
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

void operator delete(void* p) noexcept { std::free(p); }
void operator delete(void* p, size_t) noexcept { std::free(p); }

// RAII Audio Thread Scope to prevent test logger string allocations from polluting counter
struct AudioThreadScope {
    AudioThreadScope() { t_isAudioThread = true; }
    ~AudioThreadScope() { t_isAudioThread = false; }
};

// ==============================================================================
// 1. TransportController Implementation (Sample-Accurate Loop Wrapping & Atomic Seek)
// ==============================================================================
namespace DSGNRG::Engine {

enum class TransportState { Stopped, Playing, Paused };

struct PlayheadSlice {
    int64_t startSample{0};
    int64_t endSample{0};
    int bufferOffset{0};
    int numSamples{0};
};

class TransportController {
public:
    TransportController() = default;

    void prepare(double sampleRate) {
        this->sampleRate = sampleRate;
        samplesPerQuarterNote = (60.0 / bpm.load(std::memory_order_relaxed)) * sampleRate;
    }

    void play() { state.store(TransportState::Playing, std::memory_order_release); }
    void pause() { state.store(TransportState::Paused, std::memory_order_release); }
    void stop() {
        state.store(TransportState::Stopped, std::memory_order_release);
        currentSamplePosition.store(0, std::memory_order_release);
        pendingSeekSample.store(-1, std::memory_order_release);
    }

    void setBpm(double newBpm) {
        bpm.store(newBpm, std::memory_order_relaxed);
        if (sampleRate > 0.0)
            samplesPerQuarterNote = (60.0 / newBpm) * sampleRate;
    }

    void setPositionSamples(int64_t sample) {
        pendingSeekSample.store(std::max<int64_t>(0, sample), std::memory_order_release);
    }

    void setLoopRange(int64_t startSample, int64_t endSample, bool loopEnabled) {
        loopStart.store(startSample, std::memory_order_relaxed);
        loopEnd.store(endSample, std::memory_order_relaxed);
        isLooping.store(loopEnabled, std::memory_order_relaxed);
    }

    int advanceBlockSlices(int numSamples, std::array<PlayheadSlice, 2>& outSlices) {
        // Drain atomic seek queue at block boundary
        int64_t seekTarget = pendingSeekSample.exchange(-1, std::memory_order_acq_rel);
        if (seekTarget >= 0) {
            currentSamplePosition.store(seekTarget, std::memory_order_relaxed);
        }

        if (state.load(std::memory_order_relaxed) != TransportState::Playing) {
            int64_t current = currentSamplePosition.load(std::memory_order_relaxed);
            outSlices[0] = { current, current, 0, 0 };
            return 0;
        }

        int64_t start = currentSamplePosition.load(std::memory_order_relaxed);
        int64_t end = start + numSamples;

        // Loop wrap detection and sub-slice decomposition
        if (isLooping.load(std::memory_order_relaxed)) {
            int64_t lStart = loopStart.load(std::memory_order_relaxed);
            int64_t lEnd = loopEnd.load(std::memory_order_relaxed);

            if (lEnd > lStart && end >= lEnd) {
                int samplesBeforeWrap = static_cast<int>(lEnd - start);
                if (samplesBeforeWrap < 0) {
                    start = lStart;
                    end = start + numSamples;
                    samplesBeforeWrap = static_cast<int>(lEnd - start);
                }

                if (samplesBeforeWrap >= 0 && samplesBeforeWrap < numSamples) {
                    int samplesAfterWrap = numSamples - samplesBeforeWrap;

                    outSlices[0] = { start, lEnd, 0, samplesBeforeWrap };
                    outSlices[1] = { lStart, lStart + samplesAfterWrap, samplesBeforeWrap, samplesAfterWrap };

                    currentSamplePosition.store(lStart + samplesAfterWrap, std::memory_order_relaxed);
                    return 2;
                }
            }
        }

        outSlices[0] = { start, end, 0, numSamples };
        currentSamplePosition.store(end, std::memory_order_relaxed);
        return 1;
    }

    bool isPlaying() const { return state.load(std::memory_order_relaxed) == TransportState::Playing; }
    double getBpm() const { return bpm.load(std::memory_order_relaxed); }
    int64_t getSamplePosition() const { return currentSamplePosition.load(std::memory_order_relaxed); }

private:
    double sampleRate = 44100.0;
    double samplesPerQuarterNote = 15206.89;
    std::atomic<double> bpm{174.0};
    std::atomic<TransportState> state{TransportState::Stopped};
    std::atomic<int64_t> currentSamplePosition{0};
    std::atomic<int64_t> pendingSeekSample{-1};
    std::atomic<int64_t> loopStart{0};
    std::atomic<int64_t> loopEnd{0};
    std::atomic<bool> isLooping{false};
};

} // namespace DSGNRG::Engine

// ==============================================================================
// 2. Audio Mock & DrumSamplerVoice with Micro-Fade & Velocity Layering
// ==============================================================================
namespace MockJUCE {

struct AudioBuffer {
    int numChannels{0};
    int numSamples{0};
    std::vector<std::vector<float>> data;
    std::vector<const float*> readPointers;
    std::vector<float*> writePointers;

    AudioBuffer() = default;

    AudioBuffer(int channels, int samples) 
        : numChannels(channels), numSamples(samples),
          data(channels, std::vector<float>(samples, 0.0f)) {
        refreshPointers();
    }

    void refreshPointers() {
        readPointers.resize(numChannels);
        writePointers.resize(numChannels);
        for (int i = 0; i < numChannels; ++i) {
            readPointers[i] = data[i].data();
            writePointers[i] = data[i].data();
        }
    }

    int getNumChannels() const noexcept { return numChannels; }
    int getNumSamples() const noexcept { return numSamples; }

    const float* const* getArrayOfReadPointers() const noexcept {
        return readPointers.data();
    }

    float* const* getArrayOfWritePointers() noexcept {
        return writePointers.data();
    }

    void clear() {
        for (auto& ch : data) {
            std::fill(ch.begin(), ch.end(), 0.0f);
        }
    }
};

struct ADSR {
    float env = 1.0f;
    bool active = false;

    void setSampleRate(double) {}
    void setParameters(const std::array<float, 4>&) {}
    void noteOn() { active = true; env = 1.0f; }
    void noteOff() { active = false; env = 0.0f; }
    bool isActive() const { return active; }
    float getNextSample() { return active ? env : 0.0f; }
};

struct SynthesiserSound {
    virtual ~SynthesiserSound() = default;
};

struct SynthesiserVoice {
    virtual ~SynthesiserVoice() = default;
    virtual void clearCurrentNote() {}
    virtual bool isVoiceActive() const { return true; }
    virtual double getSampleRate() const { return 44100.0; }
};

} // namespace MockJUCE

namespace DSGNRG::Synth {

struct DrumVoiceParams {
    int rootNote = 36;
    float pitchTuneSemi = 0.0f;
    float pitchEnvAmount = 0.0f;
    float pitchEnvDecaySec = 0.05f;
    float attackSec = 0.001f;
    float decaySec = 0.25f;
    float volume = 0.8f;
    float pan = 0.0f;
    int chokeGroup = 0;
    int outputBusIndex = 1;
};

struct VelocityLayer {
    float minVelocity = 0.0f;
    float maxVelocity = 1.0f;
    std::shared_ptr<MockJUCE::AudioBuffer> sampleBuffer;
};

class DrumSamplerSound : public MockJUCE::SynthesiserSound {
public:
    DrumSamplerSound(int midiNote, double sampleRate)
        : targetNote(midiNote), sourceSampleRate(sampleRate) {}

    void addVelocityLayer(float minVel, float maxVel, std::shared_ptr<MockJUCE::AudioBuffer> buffer) {
        layers.push_back({ minVel, maxVel, std::move(buffer) });
    }

    bool appliesToNote(int note) const { return note == targetNote; }
    bool appliesToChannel(int channel) const { return channel == 10; }

    // Borrow non-owning pointer to buffer for velocity layer
    const MockJUCE::AudioBuffer* getBufferForVelocity(float velocity) const noexcept {
        for (const auto& layer : layers) {
            if (velocity >= layer.minVelocity && velocity <= layer.maxVelocity) {
                return layer.sampleBuffer.get();
            }
        }
        if (!layers.empty()) return layers.back().sampleBuffer.get();
        return nullptr;
    }

    double getSampleRate() const noexcept { return sourceSampleRate; }
    int getTargetNote() const noexcept { return targetNote; }

private:
    int targetNote;
    double sourceSampleRate;
    std::vector<VelocityLayer> layers;
};

class DrumSamplerVoice : public MockJUCE::SynthesiserVoice {
public:
    static constexpr int MICRO_FADE_SAMPLES = 64; // ~1.45ms at 44.1kHz for click-free choke

    DrumSamplerVoice() = default;

    void startNote(int midiNoteNumber, float velocity, MockJUCE::SynthesiserSound* sound, int currentPitchWheelPosition) {
        (void)midiNoteNumber; (void)currentPitchWheelPosition;
        if (auto* drumSound = dynamic_cast<DrumSamplerSound*>(sound)) {
            // Audio-thread Real-Time Safety: Non-owning borrowed pointer
            activeBuffer = drumSound->getBufferForVelocity(velocity);
            sourceSampleRate = drumSound->getSampleRate();
            currentPosition = 0.0;
            noteVelocity = velocity;
            pitchEnvPhase = 1.0f;

            double pitchRatioBase = std::pow(2.0, currentParams.pitchTuneSemi / 12.0);
            pitchRatio = pitchRatioBase * (sourceSampleRate / getSampleRate());

            envelope.setSampleRate(getSampleRate());
            envelope.setParameters({ currentParams.attackSec, currentParams.decaySec, 0.0f, 0.05f });
            envelope.noteOn();
            voiceActive = true;
            chokeFading = false;
            chokeFadeRemaining = 0;
        }
    }

    void stopNote(float velocity, bool allowTailOff) {
        (void)velocity;
        if (allowTailOff) {
            envelope.noteOff();
        } else {
            clearCurrentNote();
            activeBuffer = nullptr;
        }
    }

    void clearCurrentNote() override {
        voiceActive = false;
        chokeFading = false;
        chokeFadeRemaining = 0;
    }

    bool isVoiceActive() const override { return voiceActive; }

    void renderNextBlock(MockJUCE::AudioBuffer& outputBuffer, int startSample, int numSamples) {
        if (activeBuffer == nullptr || !isVoiceActive()) return;

        const int bufferLen = activeBuffer->getNumSamples();
        const int numChannels = activeBuffer->getNumChannels();
        const float* const* src = activeBuffer->getArrayOfReadPointers();
        float* const* dst = outputBuffer.getArrayOfWritePointers();
        const int outChannels = outputBuffer.getNumChannels();

        for (int i = 0; i < numSamples; ++i) {
            int posInt = static_cast<int>(currentPosition);
            if (posInt >= bufferLen || !envelope.isActive()) {
                clearCurrentNote();
                activeBuffer = nullptr;
                break;
            }

            float envVal = envelope.getNextSample();
            float gain = envVal * noteVelocity * currentParams.volume;

            // Apply smooth micro-fade if being choked
            if (chokeFading) {
                if (chokeFadeRemaining > 0) {
                    float chokeGain = static_cast<float>(chokeFadeRemaining) / static_cast<float>(MICRO_FADE_SAMPLES);
                    gain *= chokeGain;
                    --chokeFadeRemaining;
                } else {
                    // Micro-fade complete, release voice without click
                    clearCurrentNote();
                    activeBuffer = nullptr;
                    break;
                }
            }

            for (int ch = 0; ch < outChannels; ++ch) {
                int srcCh = (ch < numChannels) ? ch : 0;
                dst[ch][startSample + i] += src[srcCh][posInt] * gain;
            }

            float pitchMod = 1.0f + (currentParams.pitchEnvAmount / 12.0f) * pitchEnvPhase;
            currentPosition += pitchRatio * pitchMod;
            pitchEnvPhase *= 0.999f;
        }
    }

    void setParameters(const DrumVoiceParams& params) { currentParams = params; }
    int getChokeGroup() const { return currentParams.chokeGroup; }

    // Click-free choke preemption with micro-fade
    void triggerChokeMicroFade() {
        if (voiceActive && !chokeFading) {
            chokeFading = true;
            chokeFadeRemaining = MICRO_FADE_SAMPLES;
        }
    }

    bool isChokeFading() const { return chokeFading; }
    int getChokeFadeRemaining() const { return chokeFadeRemaining; }
    const MockJUCE::AudioBuffer* getActiveBufferPtr() const { return activeBuffer; }

private:
    DrumVoiceParams currentParams;
    const MockJUCE::AudioBuffer* activeBuffer = nullptr;
    double sourceSampleRate = 44100.0;
    double currentPosition = 0.0;
    double pitchRatio = 1.0;
    float noteVelocity = 0.0f;
    float pitchEnvPhase = 1.0f;
    MockJUCE::ADSR envelope;
    bool voiceActive{false};
    bool chokeFading{false};
    int chokeFadeRemaining{0};
};

} // namespace DSGNRG::Synth

// ==============================================================================
// TEST RUNNER
// ==============================================================================
int main() {
    std::cout << "========================================================\n";
    std::cout << "EXPANDED ENGINE, CHOKE & VELOCITY VERIFICATION HARNESS\n";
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
    // SECTION 1: TransportController Multi-Wrap Continuity & Seek
    // --------------------------------------------------------------------------
    std::cout << "--- 1. TransportController Continuity & Seek Tests ---\n";
    {
        DSGNRG::Engine::TransportController transport;
        transport.prepare(44100.0);
        transport.setBpm(174.0);

        // 1-beat loop: 44100 * 60 / 174 = 15206.89 -> 15207 samples
        transport.setLoopRange(0, 15207, true);
        transport.play();

        // Advance 100 blocks of 512 samples (= 51,200 samples)
        int totalAdvanceSamples = 0;
        int wrapCount = 0;
        std::array<DSGNRG::Engine::PlayheadSlice, 2> slices;

        for (int b = 0; b < 100; ++b) {
            int sc = transport.advanceBlockSlices(512, slices);
            if (sc == 2) wrapCount++;
            for (int s = 0; s < sc; ++s) {
                totalAdvanceSamples += slices[s].numSamples;
            }
        }

        ASSERT_TRUE(totalAdvanceSamples == 51200, 
                    "1.1: Exact sample conservation across 100 blocks (total=" + std::to_string(totalAdvanceSamples) + ")");
        ASSERT_TRUE(wrapCount == 3, 
                    "1.2: Exact loop wrap count (51200 / 15207 = 3 wraps, count=" + std::to_string(wrapCount) + ")");
        ASSERT_TRUE(transport.getSamplePosition() == (51200 % 15207), 
                    "1.3: Playhead position matches modular arithmetic (pos=" + std::to_string(transport.getSamplePosition()) + ")");
    }
    std::cout << "\n";

    // --------------------------------------------------------------------------
    // SECTION 2: DrumSamplerVoice Real-Time Safety & Zero Allocation (Scaped)
    // --------------------------------------------------------------------------
    std::cout << "--- 2. DrumSamplerVoice Zero-Allocation Verification ---\n";
    {
        auto sampleBuffer = std::make_shared<MockJUCE::AudioBuffer>(2, 4410);
        auto sound = std::make_shared<DSGNRG::Synth::DrumSamplerSound>(36, 44100.0);
        sound->addVelocityLayer(0.0f, 1.0f, sampleBuffer);

        DSGNRG::Synth::DrumSamplerVoice voice;
        MockJUCE::AudioBuffer outBuffer(2, 512);

        // Subtest 2.1: Note trigger allocation check
        g_audioThreadAllocCount.store(0);
        {
            AudioThreadScope scope;
            voice.startNote(36, 0.9f, sound.get(), 0);
        }
        ASSERT_TRUE(g_audioThreadAllocCount.load() == 0, "2.1: ZERO heap allocations during startNote");
        ASSERT_TRUE(voice.getActiveBufferPtr() == sampleBuffer.get(), "2.2: Borrowed raw non-owning pointer");

        // Subtest 2.2: Render block allocation check
        g_audioThreadAllocCount.store(0);
        {
            AudioThreadScope scope;
            voice.renderNextBlock(outBuffer, 0, 512);
        }
        ASSERT_TRUE(g_audioThreadAllocCount.load() == 0, "2.3: ZERO heap allocations during renderNextBlock");
    }
    std::cout << "\n";

    // --------------------------------------------------------------------------
    // SECTION 3: Velocity Layer Selection Tests
    // --------------------------------------------------------------------------
    std::cout << "--- 3. DrumSamplerVoice Velocity Layer Selection ---\n";
    {
        // 3 discrete velocity layers:
        // Layer 0: Ghost snare (0.0 to 0.4)
        // Layer 1: Normal snare (0.41 to 0.8)
        // Layer 2: Hard accent rimshot (0.81 to 1.0)
        auto bufGhost  = std::make_shared<MockJUCE::AudioBuffer>(2, 1000);
        auto bufNormal = std::make_shared<MockJUCE::AudioBuffer>(2, 2000);
        auto bufAccent = std::make_shared<MockJUCE::AudioBuffer>(2, 3000);

        auto sound = std::make_shared<DSGNRG::Synth::DrumSamplerSound>(38, 44100.0);
        sound->addVelocityLayer(0.0f, 0.40f, bufGhost);
        sound->addVelocityLayer(0.41f, 0.80f, bufNormal);
        sound->addVelocityLayer(0.81f, 1.00f, bufAccent);

        DSGNRG::Synth::DrumSamplerVoice voice;

        // Trigger with velocity 0.25 -> should select Ghost
        voice.startNote(38, 0.25f, sound.get(), 0);
        ASSERT_TRUE(voice.getActiveBufferPtr() == bufGhost.get(), 
                    "3.1: Velocity 0.25 selects ghost layer buffer");

        // Trigger with velocity 0.65 -> should select Normal
        voice.startNote(38, 0.65f, sound.get(), 0);
        ASSERT_TRUE(voice.getActiveBufferPtr() == bufNormal.get(), 
                    "3.2: Velocity 0.65 selects normal layer buffer");

        // Trigger with velocity 0.95 -> should select Accent
        voice.startNote(38, 0.95f, sound.get(), 0);
        ASSERT_TRUE(voice.getActiveBufferPtr() == bufAccent.get(), 
                    "3.3: Velocity 0.95 selects accent layer buffer");
    }
    std::cout << "\n";

    // --------------------------------------------------------------------------
    // SECTION 4: Choke Group Preemption with Micro-Fade Tests
    // --------------------------------------------------------------------------
    std::cout << "--- 4. Choke Group Preemption & Click-Free Micro-Fade ---\n";
    {
        // Setup Open Hi-Hat (Group 3) and Closed Hi-Hat (Group 3)
        auto openHatBuf = std::make_shared<MockJUCE::AudioBuffer>(2, 22050); // 0.5s sustain
        // Fill with constant 1.0f signal to measure fade curve exactly
        for (int i = 0; i < 22050; ++i) {
            openHatBuf->data[0][i] = 1.0f;
            openHatBuf->data[1][i] = 1.0f;
        }

        auto sound = std::make_shared<DSGNRG::Synth::DrumSamplerSound>(46, 44100.0);
        sound->addVelocityLayer(0.0f, 1.0f, openHatBuf);

        DSGNRG::Synth::DrumVoiceParams params;
        params.chokeGroup = 3;
        params.volume = 1.0f;

        DSGNRG::Synth::DrumSamplerVoice openVoice;
        openVoice.setParameters(params);

        // Start open hihat
        openVoice.startNote(46, 1.0f, sound.get(), 0);
        ASSERT_TRUE(openVoice.isVoiceActive(), "4.1a: Open hat voice active");

        // Closed hat triggers and preempts open hat with micro-fade
        openVoice.triggerChokeMicroFade();
        ASSERT_TRUE(openVoice.isChokeFading(), "4.1b: Open hat enters choke micro-fade state");
        ASSERT_TRUE(openVoice.getChokeFadeRemaining() == DSGNRG::Synth::DrumSamplerVoice::MICRO_FADE_SAMPLES, 
                    "4.1c: Micro-fade initialized to 64 samples");

        // Render next 64 samples into buffer
        MockJUCE::AudioBuffer fadeOutBuffer(2, 64);
        openVoice.renderNextBlock(fadeOutBuffer, 0, 64);

        // Check that gain ramps down monotonically to zero without discontinuity
        float prevSample = fadeOutBuffer.data[0][0];
        bool monotonic = true;
        for (int i = 1; i < 64; ++i) {
            float cur = fadeOutBuffer.data[0][i];
            if (cur > prevSample + 1e-5f) {
                monotonic = false;
                break;
            }
            prevSample = cur;
        }
        ASSERT_TRUE(monotonic, "4.2: Choke micro-fade decays strictly monotonically (Zero clicks/pops!)");
        ASSERT_TRUE(fadeOutBuffer.data[0][63] < 0.05f, "4.3: Terminal sample smoothly reaches near-zero");

        // Next block: Voice is now completely inactive and buffer reset
        MockJUCE::AudioBuffer postBuffer(2, 64);
        openVoice.renderNextBlock(postBuffer, 0, 64);
        ASSERT_TRUE(!openVoice.isVoiceActive(), "4.4a: Voice safely terminated after micro-fade completes");
        ASSERT_TRUE(openVoice.getActiveBufferPtr() == nullptr, "4.4b: activeBuffer reset to null");
    }
    std::cout << "\n";

    // --------------------------------------------------------------------------
    // SUMMARY
    // --------------------------------------------------------------------------
    std::cout << "========================================================\n";
    std::cout << "EXPANDED HARNESS COMPLETE: " << passedTests << " / " << (passedTests + failedTests) << " PASSED\n";
    if (failedTests == 0) {
        std::cout << "ALL PHASE 2 ENGINE & HARNESS REFINEMENTS VERIFIED EMPIRICALLY!\n";
    } else {
        std::cout << "FAILURES DETECTED: " << failedTests << "\n";
    }
    std::cout << "========================================================\n";

    return (failedTests == 0) ? 0 : 1;
}
