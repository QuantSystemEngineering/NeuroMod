#include <iostream>
#include <vector>
#include <array>
#include <atomic>
#include <algorithm>
#include <cstdint>
#include <cassert>
#include <cmath>
#include <memory>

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

struct AudioThreadScope {
    AudioThreadScope() { t_isAudioThread = true; }
    ~AudioThreadScope() { t_isAudioThread = false; }
};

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

class DrumSamplerSound : public MockJUCE::SynthesiserSound {
public:
    DrumSamplerSound(int midiNote, std::shared_ptr<MockJUCE::AudioBuffer> audioData, double sampleRate)
        : targetNote(midiNote), sampleBuffer(std::move(audioData)), sourceSampleRate(sampleRate) {}

    const MockJUCE::AudioBuffer* getBuffer() const noexcept { return sampleBuffer.get(); }
    double getSampleRate() const noexcept { return sourceSampleRate; }
    int getTargetNote() const noexcept { return targetNote; }

private:
    int targetNote;
    std::shared_ptr<MockJUCE::AudioBuffer> sampleBuffer;
    double sourceSampleRate;
};

class DrumSamplerVoice : public MockJUCE::SynthesiserVoice {
public:
    DrumSamplerVoice() = default;

    void startNote(int midiNoteNumber, float velocity, MockJUCE::SynthesiserSound* sound, int currentPitchWheelPosition) {
        (void)midiNoteNumber; (void)currentPitchWheelPosition;
        if (auto* drumSound = dynamic_cast<DrumSamplerSound*>(sound)) {
            activeBuffer = drumSound->getBuffer();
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
};

} // namespace DSGNRG::Synth

int main() {
    auto sampleBuffer = std::make_shared<MockJUCE::AudioBuffer>(2, 4410);
    auto sound = std::make_shared<DSGNRG::Synth::DrumSamplerSound>(36, sampleBuffer, 44100.0);
    DSGNRG::Synth::DrumSamplerVoice voice;
    MockJUCE::AudioBuffer outBuffer(2, 512);

    int passed = 0;
    auto ASSERT_TRUE = [&](bool cond, const std::string& msg) {
        if (cond) {
            std::cout << "[PASS] " << msg << "\n";
            passed++;
        } else {
            std::cerr << "[FAIL] " << msg << "\n";
        }
    };

    // Subtest 2.2: Note Triggering with AudioThreadScope
    g_audioThreadAllocCount.store(0);
    {
        AudioThreadScope scope;
        voice.startNote(36, 1.0f, sound.get(), 0);
    }
    // Now back on normal thread before running assertions:
    ASSERT_TRUE(voice.getActiveBufferPtr() == sampleBuffer.get(), "2.2a: borrows raw pointer");
    ASSERT_TRUE(g_audioThreadAllocCount.load() == 0, "2.2b: ZERO heap allocations during startNote");

    // Subtest 2.3: Audio block rendering
    g_audioThreadAllocCount.store(0);
    {
        AudioThreadScope scope;
        voice.renderNextBlock(outBuffer, 0, 512);
    }
    ASSERT_TRUE(g_audioThreadAllocCount.load() == 0, "2.3a: ZERO heap allocations during renderNextBlock");

    std::cout << "All passed: " << passed << " / 3\n";
    return 0;
}
