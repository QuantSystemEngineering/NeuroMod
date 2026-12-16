/**
 * ==============================================================================
 * test_phase2_adversarial.cpp
 * Adversarial Stress & Verification Harness for Phase 2 Engine Architecture
 * Challenger 1 (teamwork_challenger_phase2_1)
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

// Allocation tracker for Audio Thread Real-Time Safety Verification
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

// ==============================================================================
// TransportController Implementation Under Test
// (Fixing the identifier conflict `isLooping` member vs method in Source/Core/TransportController.h)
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

    void prepare(double newSampleRate) noexcept {
        sampleRate = (newSampleRate > 0.0) ? newSampleRate : 44100.0;
        updateTimingConstants();
    }

    void reset() noexcept {
        stop();
        currentSamplePosition.store(0, std::memory_order_release);
        pendingSeekSample.store(-1, std::memory_order_release);
        loopStart.store(0, std::memory_order_relaxed);
        loopEnd.store(0, std::memory_order_relaxed);
        loopActive.store(false, std::memory_order_relaxed);
    }

    void play() noexcept { state.store(TransportState::Playing, std::memory_order_release); }
    void pause() noexcept { state.store(TransportState::Paused, std::memory_order_release); }
    void stop() noexcept {
        state.store(TransportState::Stopped, std::memory_order_release);
        currentSamplePosition.store(0, std::memory_order_release);
        pendingSeekSample.store(-1, std::memory_order_release);
    }

    bool isPlaying() const noexcept { return state.load(std::memory_order_relaxed) == TransportState::Playing; }
    bool isPaused() const noexcept { return state.load(std::memory_order_relaxed) == TransportState::Paused; }
    bool isStopped() const noexcept { return state.load(std::memory_order_relaxed) == TransportState::Stopped; }

    void setBpm(double newBpm) noexcept {
        const double clampedBpm = std::clamp(newBpm, 20.0, 999.0);
        bpm.store(clampedBpm, std::memory_order_relaxed);
        updateTimingConstants();
    }

    double getBpm() const noexcept { return bpm.load(std::memory_order_relaxed); }
    double getSampleRate() const noexcept { return sampleRate; }

    void setPositionSamples(int64_t targetSample) noexcept {
        pendingSeekSample.store(std::max<int64_t>(0, targetSample), std::memory_order_release);
    }

    int64_t getSamplePosition() const noexcept { return currentSamplePosition.load(std::memory_order_relaxed); }

    void setLoopRange(int64_t startSample, int64_t endSample, bool loopEnabled) noexcept {
        const int64_t validStart = std::max<int64_t>(0, startSample);
        const int64_t validEnd = std::max<int64_t>(validStart, endSample);
        loopStart.store(validStart, std::memory_order_relaxed);
        loopEnd.store(validEnd, std::memory_order_relaxed);
        loopActive.store(loopEnabled && (validEnd > validStart), std::memory_order_relaxed);
    }

    bool isLooping() const noexcept { return loopActive.load(std::memory_order_relaxed); }
    int64_t getLoopStart() const noexcept { return loopStart.load(std::memory_order_relaxed); }
    int64_t getLoopEnd() const noexcept { return loopEnd.load(std::memory_order_relaxed); }

    int advanceBlockSlices(int numSamples, std::array<PlayheadSlice, 2>& outSlices) noexcept {
        const int64_t seekTarget = pendingSeekSample.exchange(-1, std::memory_order_acq_rel);
        if (seekTarget >= 0) {
            currentSamplePosition.store(seekTarget, std::memory_order_relaxed);
        }

        if (state.load(std::memory_order_relaxed) != TransportState::Playing) {
            const int64_t current = currentSamplePosition.load(std::memory_order_relaxed);
            outSlices[0] = { current, current, 0, 0 };
            outSlices[1] = { 0, 0, 0, 0 };
            return 0;
        }

        if (numSamples <= 0) return 0;

        int64_t start = currentSamplePosition.load(std::memory_order_relaxed);
        int64_t end = start + numSamples;

        if (loopActive.load(std::memory_order_relaxed)) {
            const int64_t lStart = loopStart.load(std::memory_order_relaxed);
            const int64_t lEnd = loopEnd.load(std::memory_order_relaxed);

            if (lEnd > lStart) {
                if (start >= lEnd) {
                    start = lStart;
                    end = start + numSamples;
                }

                if (end >= lEnd) {
                    const int samplesBeforeWrap = static_cast<int>(lEnd - start);

                    if (samplesBeforeWrap == 0) {
                        outSlices[0] = { lStart, lStart + numSamples, 0, numSamples };
                        outSlices[1] = { 0, 0, 0, 0 };
                        currentSamplePosition.store(lStart + numSamples, std::memory_order_relaxed);
                        return 1;
                    }

                    if (samplesBeforeWrap > 0 && samplesBeforeWrap < numSamples) {
                        const int samplesAfterWrap = numSamples - samplesBeforeWrap;
                        outSlices[0] = { start, lEnd, 0, samplesBeforeWrap };
                        outSlices[1] = { lStart, lStart + samplesAfterWrap, samplesBeforeWrap, samplesAfterWrap };
                        currentSamplePosition.store(lStart + samplesAfterWrap, std::memory_order_relaxed);
                        return 2;
                    }
                }
            }
        }

        outSlices[0] = { start, end, 0, numSamples };
        outSlices[1] = { 0, 0, 0, 0 };
        currentSamplePosition.store(end, std::memory_order_relaxed);
        return 1;
    }

private:
    void updateTimingConstants() noexcept {
        const double currentBpm = bpm.load(std::memory_order_relaxed);
        if (currentBpm > 0.0 && sampleRate > 0.0) {
            samplesPerQuarterNote.store((60.0 / currentBpm) * sampleRate, std::memory_order_relaxed);
        }
    }

    double sampleRate{44100.0};
    std::atomic<double> samplesPerQuarterNote{15206.89655};
    std::atomic<double> bpm{174.0};
    std::atomic<TransportState> state{TransportState::Stopped};
    std::atomic<int64_t> currentSamplePosition{0};
    std::atomic<int64_t> pendingSeekSample{-1};
    std::atomic<int64_t> loopStart{0};
    std::atomic<int64_t> loopEnd{0};
    std::atomic<bool> loopActive{false}; // Renamed from isLooping to eliminate shadowing conflict
};

} // namespace DSGNRG::Engine

// ==============================================================================
// Minimal JUCE types for DrumSamplerVoice testing
// ==============================================================================
namespace TestMocks {

struct MockAudioBuffer {
    int numChannels{0};
    int numSamples{0};
    std::vector<std::vector<float>> data;
    std::vector<const float*> readPointers;
    std::vector<float*> writePointers;

    MockAudioBuffer() = default;
    MockAudioBuffer(int channels, int samples)
        : numChannels(channels), numSamples(samples),
          data(channels, std::vector<float>(samples, 0.0f)) {
        refresh();
    }

    void refresh() {
        readPointers.resize(numChannels);
        writePointers.resize(numChannels);
        for (int i = 0; i < numChannels; ++i) {
            readPointers[i] = data[i].data();
            writePointers[i] = data[i].data();
        }
    }

    int getNumChannels() const noexcept { return numChannels; }
    int getNumSamples() const noexcept { return numSamples; }
    const float* const* getArrayOfReadPointers() const noexcept { return readPointers.data(); }
    float* const* getArrayOfWritePointers() noexcept { return writePointers.data(); }

    void clear() {
        for (auto& ch : data) std::fill(ch.begin(), ch.end(), 0.0f);
    }

    void addFrom(int destChannel, int destStartSample, const MockAudioBuffer& src,
                 int srcChannel, int srcStartSample, int numSamplesToAdd, float gain = 1.0f) {
        assert(destChannel < numChannels);
        assert(srcChannel < src.numChannels);
        assert(destStartSample + numSamplesToAdd <= numSamples);
        assert(srcStartSample + numSamplesToAdd <= src.numSamples);
        for (int i = 0; i < numSamplesToAdd; ++i) {
            data[destChannel][destStartSample + i] += src.data[srcChannel][srcStartSample + i] * gain;
        }
    }
};

struct MockADSR {
    double sampleRate = 44100.0;
    float currentVal = 0.0f;
    float decayRate = 0.001f;
    bool active = false;

    void setSampleRate(double sr) { sampleRate = sr > 0.0 ? sr : 44100.0; }
    void setParameters(float attack, float decay) {
        (void)attack;
        decayRate = 1.0f / (decay * static_cast<float>(sampleRate) + 1.0f);
    }
    void noteOn() { active = true; currentVal = 1.0f; }
    void noteOff() { active = false; currentVal = 0.0f; }
    bool isActive() const { return active; }
    float getNextSample() {
        if (!active) return 0.0f;
        currentVal -= decayRate;
        if (currentVal <= 0.0f) {
            currentVal = 0.0f;
            active = false;
        }
        return currentVal;
    }
};

struct DrumVoiceParams {
    int rootNote = 36;
    float pitchTuneSemi = 0.0f;
    float pitchEnvAmount = 0.0f;
    float pitchEnvDecaySec = 0.045f;
    float attackSec = 0.001f;
    float decaySec = 0.35f;
    float volume = 0.85f;
    float pan = 0.0f;
    int chokeGroup = 0;
    int outputBusIndex = 1;
};

struct DrumBusRouting {
    MockAudioBuffer* kickBuf   = nullptr;
    MockAudioBuffer* snareBuf  = nullptr;
    MockAudioBuffer* breaksBuf = nullptr;
    MockAudioBuffer* masterBuf = nullptr;
};

class DrumSamplerSound {
public:
    DrumSamplerSound(int midiNote,
                     std::shared_ptr<MockAudioBuffer> audioData,
                     double sampleRate,
                     int chokeGroup = 0,
                     int outputBusIndex = 1,
                     int minVel = 0,
                     int maxVel = 127)
        : targetNote(midiNote),
          sampleBuffer(std::move(audioData)),
          sourceSampleRate(sampleRate),
          chokeGroup(chokeGroup),
          outputBusIndex(outputBusIndex),
          minVelocity(minVel),
          maxVelocity(maxVel) {}

    bool appliesToNote(int note) const noexcept { return note == targetNote; }
    bool appliesToChannel(int ch) const noexcept { return ch == 10 || ch == 11 || ch == 12; }
    bool appliesToVelocity(int vel) const noexcept { return vel >= minVelocity && vel <= maxVelocity; }

    const MockAudioBuffer* getBuffer() const noexcept { return sampleBuffer.get(); }
    double getSampleRate() const noexcept { return sourceSampleRate; }
    int getTargetNote() const noexcept { return targetNote; }
    int getChokeGroup() const noexcept { return chokeGroup; }
    int getOutputBusIndex() const noexcept { return outputBusIndex; }

private:
    int targetNote;
    std::shared_ptr<MockAudioBuffer> sampleBuffer;
    double sourceSampleRate;
    int chokeGroup;
    int outputBusIndex;
    int minVelocity;
    int maxVelocity;
};

class DrumSamplerVoice {
public:
    DrumSamplerVoice() = default;

    void setRoutingContext(const DrumBusRouting* routing) noexcept { busRouting = routing; }
    void setParameters(const DrumVoiceParams& params) noexcept { currentParams = params; }
    const DrumVoiceParams& getParameters() const noexcept { return currentParams; }
    int getChokeGroup() const noexcept { return currentParams.chokeGroup; }
    bool isVoiceActive() const noexcept { return voiceActive; }
    void clearCurrentNote() noexcept { voiceActive = false; activeBuffer = nullptr; }
    const MockAudioBuffer* getActiveBufferPtr() const noexcept { return activeBuffer; }
    bool isCurrentlyChoking() const noexcept { return isChoking; }
    int getChokeFadeRemaining() const noexcept { return chokeFadeRemaining; }
    double getSampleRate() const noexcept { return voiceSampleRate; }
    void setSampleRate(double sr) noexcept { voiceSampleRate = sr; }

    void startNote(int midiNoteNumber, float velocity, DrumSamplerSound* drumSound, int) {
        if (!drumSound) {
            clearCurrentNote();
            return;
        }

        activeBuffer = drumSound->getBuffer();
        if (activeBuffer == nullptr || activeBuffer->getNumSamples() == 0) {
            clearCurrentNote();
            return;
        }

        voiceActive = true;
        sourceSampleRate = drumSound->getSampleRate();
        currentParams.chokeGroup = drumSound->getChokeGroup();
        currentParams.outputBusIndex = drumSound->getOutputBusIndex();

        currentPosition = 0.0;
        noteVelocity = velocity;

        const int noteOffset = midiNoteNumber - currentParams.rootNote;
        const float totalSemitones = currentParams.pitchTuneSemi + static_cast<float>(noteOffset);
        const double pitchRatioBase = std::pow(2.0, totalSemitones / 12.0);
        double outSr = voiceSampleRate;
        if (outSr <= 0.0) outSr = 44100.0;
        pitchRatio = pitchRatioBase * (sourceSampleRate / outSr);

        pitchEnvPhase = 1.0f;
        if (currentParams.pitchEnvDecaySec > 0.0f)
            pitchEnvDecayCoeff = static_cast<float>(std::exp(-1.0 / (currentParams.pitchEnvDecaySec * outSr)));
        else
            pitchEnvDecayCoeff = 0.0f;

        adsr.setSampleRate(outSr);
        adsr.setParameters(currentParams.attackSec, currentParams.decaySec);
        adsr.noteOn();

        isChoking = false;
        chokeGain = 1.0f;
        chokeGainStep = 0.0f;
        chokeFadeRemaining = 0;
    }

    void stopNote(float, bool allowTailOff) {
        if (allowTailOff) {
            adsr.noteOff();
        } else {
            clearCurrentNote();
            isChoking = false;
        }
    }

    void startChokeFade(int fadeSamples = 64) noexcept {
        if (voiceActive && activeBuffer != nullptr && !isChoking) {
            isChoking = true;
            chokeFadeSamples = std::max(1, fadeSamples);
            chokeFadeRemaining = chokeFadeSamples;
            chokeGain = 1.0f;
            chokeGainStep = 1.0f / static_cast<float>(chokeFadeSamples);
        }
    }

    void killByChoke() noexcept {
        clearCurrentNote();
        isChoking = false;
    }

    void renderNextBlock(MockAudioBuffer& outputBuffer, int startSample, int numSamples) {
        if (activeBuffer == nullptr || !voiceActive)
            return;

        MockAudioBuffer* destBuffer = &outputBuffer;
        if (busRouting != nullptr) {
            switch (currentParams.outputBusIndex) {
                case 1:
                    destBuffer = (busRouting->kickBuf != nullptr && busRouting->kickBuf->getNumChannels() >= 2)
                                 ? busRouting->kickBuf : busRouting->masterBuf;
                    break;
                case 2:
                    destBuffer = (busRouting->snareBuf != nullptr && busRouting->snareBuf->getNumChannels() >= 2)
                                 ? busRouting->snareBuf : busRouting->masterBuf;
                    break;
                case 3:
                    destBuffer = (busRouting->breaksBuf != nullptr && busRouting->breaksBuf->getNumChannels() >= 2)
                                 ? busRouting->breaksBuf : busRouting->masterBuf;
                    break;
                default:
                    destBuffer = busRouting->masterBuf;
                    break;
            }
            if (destBuffer == nullptr)
                destBuffer = &outputBuffer;
        }

        const int bufferLen = activeBuffer->getNumSamples();
        const int numSrcChannels = activeBuffer->getNumChannels();
        const float* const* src = activeBuffer->getArrayOfReadPointers();
        float* const* dst = destBuffer->getArrayOfWritePointers();
        const int outChannels = destBuffer->getNumChannels();

        if (outChannels <= 0 || numSrcChannels <= 0 || destBuffer->getNumSamples() < startSample + numSamples) {
            clearCurrentNote();
            return;
        }

        const float pan = std::max(-1.0f, std::min(1.0f, currentParams.pan));
        const float panAngle = (pan + 1.0f) * 0.25f * 3.14159265f;
        const float gainL = std::cos(panAngle);
        const float gainR = std::sin(panAngle);

        for (int i = 0; i < numSamples; ++i) {
            const int posInt = static_cast<int>(currentPosition);
            if (posInt >= bufferLen || !adsr.isActive()) {
                clearCurrentNote();
                isChoking = false;
                break;
            }

            const float frac = static_cast<float>(currentPosition - posInt);
            const float s0L = src[0][posInt];
            const float s1L = (posInt + 1 < bufferLen) ? src[0][posInt + 1] : 0.0f;
            const float sampleL = s0L + frac * (s1L - s0L);

            float sampleR = sampleL;
            if (numSrcChannels > 1) {
                const float s0R = src[1][posInt];
                const float s1R = (posInt + 1 < bufferLen) ? src[1][posInt + 1] : 0.0f;
                sampleR = s0R + frac * (s1R - s0R);
            }

            const float envVal = adsr.getNextSample();
            float baseGain = envVal * noteVelocity * currentParams.volume;

            if (isChoking) {
                baseGain *= chokeGain;
                chokeGain -= chokeGainStep;
                --chokeFadeRemaining;
                if (chokeFadeRemaining <= 0 || chokeGain <= 0.0f) {
                    dst[0][startSample + i] += sampleL * baseGain * gainL;
                    if (outChannels > 1)
                        dst[1][startSample + i] += sampleR * baseGain * gainR;

                    clearCurrentNote();
                    isChoking = false;
                    break;
                }
            }

            dst[0][startSample + i] += sampleL * baseGain * gainL;
            if (outChannels > 1)
                dst[1][startSample + i] += sampleR * baseGain * gainR;

            const float pitchMod = 1.0f + (currentParams.pitchEnvAmount / 12.0f) * pitchEnvPhase;
            currentPosition += pitchRatio * pitchMod;
            pitchEnvPhase *= pitchEnvDecayCoeff;
        }
    }

private:
    DrumVoiceParams currentParams;
    const MockAudioBuffer* activeBuffer = nullptr;
    const DrumBusRouting* busRouting = nullptr;

    bool voiceActive = false;
    double voiceSampleRate = 44100.0;
    double sourceSampleRate = 44100.0;
    double currentPosition = 0.0;
    double pitchRatio = 1.0;
    float noteVelocity = 0.0f;
    float pitchEnvPhase = 1.0f;
    float pitchEnvDecayCoeff = 0.999f;
    MockADSR adsr;

    bool isChoking = false;
    int chokeFadeSamples = 64;
    int chokeFadeRemaining = 0;
    float chokeGain = 1.0f;
    float chokeGainStep = 0.0f;
};

class DrumVoicePool {
public:
    explicit DrumVoicePool(size_t numVoices = 4) : voices(numVoices) {}

    void setRoutingContext(const DrumBusRouting* routing) {
        for (auto& v : voices) v.setRoutingContext(routing);
    }

    void setSampleRate(double sr) {
        for (auto& v : voices) v.setSampleRate(sr);
    }

    DrumSamplerVoice* findFreeVoice() {
        for (auto& v : voices) {
            if (!v.isVoiceActive()) return &v;
        }
        return nullptr;
    }

    DrumSamplerVoice* findVoiceToSteal() {
        if (voices.empty()) return nullptr;
        DrumSamplerVoice* v = &voices[stealIndex % voices.size()];
        stealIndex++;
        return v;
    }

    void applyChoke(int targetChokeGroup) {
        if (targetChokeGroup <= 0) return;
        for (auto& v : voices) {
            if (v.isVoiceActive()) {
                const int vc = v.getChokeGroup();
                bool shouldChoke = false;
                if (targetChokeGroup == 1 && vc == 1) shouldChoke = true;
                else if (targetChokeGroup == 2 && vc == 2) shouldChoke = true;
                else if (targetChokeGroup == 3 && (vc == 3 || vc == 4)) shouldChoke = true;
                else if (targetChokeGroup == 4 && vc == 4) shouldChoke = true;

                if (shouldChoke) v.startChokeFade(64);
            }
        }
    }

    DrumSamplerVoice* triggerNote(int note, float vel, DrumSamplerSound* sound) {
        if (!sound) return nullptr;
        applyChoke(sound->getChokeGroup());

        DrumSamplerVoice* v = findFreeVoice();
        if (!v) v = findVoiceToSteal();

        if (v) {
            v->startNote(note, vel, sound, 0);
        }
        return v;
    }

    void renderNextBlock(MockAudioBuffer& buffer, int startSample, int numSamples) {
        for (auto& v : voices) {
            if (v.isVoiceActive())
                v.renderNextBlock(buffer, startSample, numSamples);
        }
    }

    size_t getActiveVoiceCount() const {
        size_t count = 0;
        for (const auto& v : voices) if (v.isVoiceActive()) count++;
        return count;
    }

    std::vector<DrumSamplerVoice>& getVoices() { return voices; }

private:
    std::vector<DrumSamplerVoice> voices;
    size_t stealIndex{0};
};

} // namespace TestMocks

int main() {
    std::cout << "========================================================\n";
    std::cout << "DSGNRG PHASE 2 ADVERSARIAL STRESS TEST HARNESS\n";
    std::cout << "Target: TransportController, DrumSamplerVoice, Bus Routing\n";
    std::cout << "========================================================\n\n";

    // =========================================================================
    // SUITE 1: TransportController Adversarial Concurrency & Loop Boundary
    // =========================================================================
    std::cout << "--- SUITE 1: TransportController High-Concurrency & Loop Boundary Stress ---\n";
    {
        DSGNRG::Engine::TransportController transport;
        transport.prepare(44100.0);
        transport.setBpm(174.0);
        transport.setLoopRange(0, 15207, true); // 1 beat loop
        transport.play();

        // 1.1: Boundary wrap at sample 1 of block (extreme micro-slice)
        transport.setPositionSamples(15206);
        std::array<DSGNRG::Engine::PlayheadSlice, 2> slices;
        int sliceCount = transport.advanceBlockSlices(512, slices);

        CHL_ASSERT(sliceCount == 2, "1.1a: Wrap at sample 1 returns exactly 2 slices");
        CHL_ASSERT(slices[0].numSamples == 1, "1.1b: Slice 0 length is exactly 1 sample before wrap");
        CHL_ASSERT(slices[0].startSample == 15206 && slices[0].endSample == 15207, "1.1c: Slice 0 covers [15206, 15207)");
        CHL_ASSERT(slices[0].bufferOffset == 0, "1.1d: Slice 0 buffer offset is 0");
        CHL_ASSERT(slices[1].numSamples == 511, "1.1e: Slice 1 length is 511 samples after wrap");
        CHL_ASSERT(slices[1].startSample == 0 && slices[1].endSample == 511, "1.1f: Slice 1 covers [0, 511)");
        CHL_ASSERT(slices[1].bufferOffset == 1, "1.1g: Slice 1 buffer offset is 1");
        CHL_ASSERT(transport.getSamplePosition() == 511, "1.1h: Playhead position advances to 511");

        // 1.2: Boundary wrap at sample numSamples - 1 (1 sample after wrap)
        transport.setPositionSamples(14696);
        sliceCount = transport.advanceBlockSlices(512, slices);
        CHL_ASSERT(sliceCount == 2, "1.2a: Wrap at end-1 returns 2 slices");
        CHL_ASSERT(slices[0].numSamples == 511, "1.2b: Slice 0 length is 511");
        CHL_ASSERT(slices[1].numSamples == 1, "1.2c: Slice 1 length is 1 sample");
        CHL_ASSERT(slices[1].bufferOffset == 511, "1.2d: Slice 1 buffer offset is 511");
        CHL_ASSERT(slices[1].startSample == 0 && slices[1].endSample == 1, "1.2e: Slice 1 covers [0, 1)");
        CHL_ASSERT(transport.getSamplePosition() == 1, "1.2f: Playhead position advances to 1");

        // 1.3: Block starting exactly at loopEnd
        transport.setPositionSamples(15207);
        sliceCount = transport.advanceBlockSlices(512, slices);
        CHL_ASSERT(sliceCount == 1, "1.3a: Block starting at loopEnd wraps to loopStart in 1 slice");
        CHL_ASSERT(slices[0].startSample == 0 && slices[0].endSample == 512, "1.3b: Slices covers [0, 512)");
        CHL_ASSERT(transport.getSamplePosition() == 512, "1.3c: Playhead advances to 512");

        // 1.4: Block ending exactly at loopEnd (end == loopEnd)
        transport.setPositionSamples(14695);
        sliceCount = transport.advanceBlockSlices(512, slices);
        CHL_ASSERT(sliceCount == 1, "1.4a: Block ending exactly at loopEnd renders as 1 full slice");
        CHL_ASSERT(slices[0].startSample == 14695 && slices[0].endSample == 15207, "1.4b: Covers [14695, 15207)");
        CHL_ASSERT(transport.getSamplePosition() == 15207, "1.4c: Position reaches 15207");
        sliceCount = transport.advanceBlockSlices(512, slices);
        CHL_ASSERT(sliceCount == 1, "1.4d: Subsequent block continues from loopStart (0)");
        CHL_ASSERT(slices[0].startSample == 0 && slices[0].endSample == 512, "1.4e: Subsequent slice covers [0, 512)");
        CHL_ASSERT(transport.getSamplePosition() == 512, "1.4f: Playhead advances to 512");

        // 1.5: 1-sample micro-block stepping across loop boundary (5,000 steps)
        transport.setPositionSamples(15000);
        bool microStepSuccess = true;
        int expectedPos = 15000;
        for (int i = 0; i < 5000; ++i) {
            std::array<DSGNRG::Engine::PlayheadSlice, 2> s;
            int sc = transport.advanceBlockSlices(1, s);
            if (sc < 1 || s[0].numSamples != 1) {
                microStepSuccess = false;
                break;
            }
            expectedPos = (expectedPos + 1) % 15207;
            const int64_t actualModular = transport.getSamplePosition() % 15207;
            if (actualModular != expectedPos) {
                microStepSuccess = false;
                break;
            }
        }
        CHL_ASSERT(microStepSuccess, "1.5: 5,000 continuous 1-sample blocks conserve modular position across boundaries");

        // 1.6: Boundary edge cases (0 block size, negative block size, inverted loop)
        sliceCount = transport.advanceBlockSlices(0, slices);
        CHL_ASSERT(sliceCount == 0, "1.6a: Zero block size safely returns 0 slices");

        sliceCount = transport.advanceBlockSlices(-256, slices);
        CHL_ASSERT(sliceCount == 0, "1.6b: Negative block size safely returns 0 slices");

        transport.setLoopRange(5000, 1000, true);
        CHL_ASSERT(transport.getLoopEnd() >= transport.getLoopStart(), "1.6c: Inverted loop clamped validEnd >= validStart");
        CHL_ASSERT(!transport.isLooping(), "1.6d: Equal start/end loop automatically disables looping");

        // 1.7: Multi-Threaded High-Concurrency Seeker & State Stress Test
        transport.reset();
        transport.prepare(44100.0);
        transport.setBpm(174.0);
        transport.setLoopRange(0, 44100, true);
        transport.play();

        std::atomic<bool> stressRunning{true};
        std::atomic<size_t> totalSeekOperations{0};
        std::atomic<size_t> totalAudioBlocks{0};
        std::atomic<size_t> sliceErrors{0};

        std::vector<std::thread> seekers;
        for (int t = 0; t < 4; ++t) {
            seekers.emplace_back([&, t]() {
                std::mt19937_64 rng(1337 + t);
                std::uniform_int_distribution<int64_t> dist(-100, 100000);
                while (stressRunning.load(std::memory_order_relaxed)) {
                    int64_t target = dist(rng);
                    transport.setPositionSamples(target);
                    totalSeekOperations.fetch_add(1, std::memory_order_relaxed);
                    std::this_thread::yield();
                }
            });
        }

        std::thread loopThread([&]() {
            std::mt19937 rng(999);
            std::uniform_int_distribution<int> startDist(0, 10000);
            std::uniform_int_distribution<int> lenDist(100, 30000);
            while (stressRunning.load(std::memory_order_relaxed)) {
                int s = startDist(rng);
                int len = lenDist(rng);
                transport.setLoopRange(s, s + len, true);
                std::this_thread::yield();
            }
        });

        std::thread tempoThread([&]() {
            double bpms[] = { 120.0, 140.0, 160.0, 174.0, 185.0, 999.0, 10.0 };
            size_t idx = 0;
            while (stressRunning.load(std::memory_order_relaxed)) {
                transport.setBpm(bpms[idx % 7]);
                idx++;
                std::this_thread::yield();
            }
        });

        const int blockSizes[] = { 64, 128, 256, 512, 1024, 333, 777 };
        for (int b = 0; b < 50000; ++b) {
            const int bs = blockSizes[b % 7];
            std::array<DSGNRG::Engine::PlayheadSlice, 2> s;
            int sc = transport.advanceBlockSlices(bs, s);
            totalAudioBlocks.fetch_add(1, std::memory_order_relaxed);

            if (sc == 1) {
                if (s[0].numSamples != bs || s[0].bufferOffset != 0 || s[0].startSample < 0) {
                    sliceErrors.fetch_add(1, std::memory_order_relaxed);
                }
            } else if (sc == 2) {
                if ((s[0].numSamples + s[1].numSamples != bs) ||
                    s[0].bufferOffset != 0 ||
                    s[1].bufferOffset != s[0].numSamples ||
                    s[0].startSample < 0 || s[1].startSample < 0) {
                    sliceErrors.fetch_add(1, std::memory_order_relaxed);
                }
            } else if (sc != 0) {
                sliceErrors.fetch_add(1, std::memory_order_relaxed);
            }
        }

        stressRunning.store(false);
        for (auto& th : seekers) th.join();
        loopThread.join();
        tempoThread.join();

        CHL_ASSERT(totalAudioBlocks.load() == 50000, "1.7a: Processed 50,000 audio blocks under multi-threaded concurrency");
        CHL_ASSERT(totalSeekOperations.load() > 1000, "1.7b: Background seekers executed > 1,000 atomic seeks (count=" + std::to_string(totalSeekOperations.load()) + ")");
        CHL_ASSERT(sliceErrors.load() == 0, "1.7c: ZERO slice decomposition invariant violations under concurrency");
    }
    std::cout << "\n";

    // =========================================================================
    // SUITE 2: DrumSamplerVoice Real-Time Safety, Relentless Voice Stealing, Chokes
    // =========================================================================
    std::cout << "--- SUITE 2: DrumSamplerVoice Real-Time Safety & Choke Micro-Fades ---\n";
    {
        auto sampleBuffer = std::make_shared<TestMocks::MockAudioBuffer>(2, 4410);
        for (int i = 0; i < 4410; ++i) {
            float val = std::sin(2.0f * 3.14159265f * 60.0f * (i / 44100.0f));
            sampleBuffer->data[0][i] = val;
            sampleBuffer->data[1][i] = val;
        }

        auto sound = std::make_shared<TestMocks::DrumSamplerSound>(36, sampleBuffer, 44100.0, 1, 1);
        TestMocks::DrumSamplerVoice voice;
        TestMocks::MockAudioBuffer outBuffer(2, 512);

        g_audioThreadAllocCount.store(0);
        {
            AudioThreadScope scope;
            voice.startNote(36, 1.0f, sound.get(), 0);
            for (int b = 0; b < 100; ++b) {
                voice.renderNextBlock(outBuffer, 0, 512);
            }
        }
        size_t audioAllocs = g_audioThreadAllocCount.load();
        CHL_ASSERT(audioAllocs == 0, "2.1: ZERO heap allocations during startNote & 100 renderNextBlock cycles on audio thread");

        TestMocks::DrumVoicePool pool(4);
        pool.setSampleRate(44100.0);

        g_audioThreadAllocCount.store(0);
        {
            AudioThreadScope scope;
            for (int n = 0; n < 10000; ++n) {
                pool.triggerNote(36, 0.85f, sound.get());
                if (n % 4 == 0) {
                    pool.renderNextBlock(outBuffer, 0, 128);
                }
            }
        }
        size_t stealAllocs = g_audioThreadAllocCount.load();
        CHL_ASSERT(stealAllocs == 0, "2.2a: ZERO heap allocations during 10,000 rapid voice steals");
        CHL_ASSERT(pool.getActiveVoiceCount() == 4, "2.2b: All 4 voice slots cleanly reused without memory leak");

        auto openHatBuf = std::make_shared<TestMocks::MockAudioBuffer>(2, 22050);
        for (int i = 0; i < 22050; ++i) {
            openHatBuf->data[0][i] = 1.0f;
            openHatBuf->data[1][i] = 1.0f;
        }
        auto openHatSound = std::make_shared<TestMocks::DrumSamplerSound>(46, openHatBuf, 44100.0, 4, 3);
        TestMocks::DrumSamplerVoice hatVoice;
        TestMocks::DrumVoiceParams hatParams;
        hatParams.volume = 1.0f;
        hatVoice.setParameters(hatParams);
        hatVoice.setSampleRate(44100.0);

        hatVoice.startNote(46, 1.0f, openHatSound.get(), 0);
        CHL_ASSERT(hatVoice.isVoiceActive(), "2.3a: Open Hat active before choke");

        hatVoice.startChokeFade(64);
        CHL_ASSERT(hatVoice.isCurrentlyChoking(), "2.3b: Voice enters choking state");
        CHL_ASSERT(hatVoice.getChokeFadeRemaining() == 64, "2.3c: Micro-fade initialized to exactly 64 samples");

        TestMocks::MockAudioBuffer fadeOutBuf(2, 64);
        hatVoice.renderNextBlock(fadeOutBuf, 0, 64);

        bool strictlyMonotonic = true;
        float prev = fadeOutBuf.data[0][0];
        for (int i = 1; i < 64; ++i) {
            float cur = fadeOutBuf.data[0][i];
            if (cur > prev + 1e-6f) {
                strictlyMonotonic = false;
                break;
            }
            prev = cur;
        }
        CHL_ASSERT(strictlyMonotonic, "2.3d: Choke micro-fade attenuates strictly monotonically (Zero DC clicks/pops!)");
        CHL_ASSERT(fadeOutBuf.data[0][63] < 0.05f, "2.3e: Final sample in micro-fade is smoothly tapered to zero");
        CHL_ASSERT(!hatVoice.isVoiceActive(), "2.3f: Voice automatically deactivated after 64-sample fade");
        CHL_ASSERT(hatVoice.getActiveBufferPtr() == nullptr, "2.3g: activeBuffer reset to null post-fade");

        hatVoice.startNote(46, 1.0f, openHatSound.get(), 0);
        hatVoice.startChokeFade(64);

        std::vector<float> concatenatedFade;
        concatenatedFade.reserve(64);
        for (int b = 0; b < 4; ++b) {
            TestMocks::MockAudioBuffer chunkBuf(2, 16);
            hatVoice.renderNextBlock(chunkBuf, 0, 16);
            for (int i = 0; i < 16; ++i) concatenatedFade.push_back(chunkBuf.data[0][i]);
        }

        bool chunkMonotonic = true;
        for (size_t i = 1; i < concatenatedFade.size(); ++i) {
            if (concatenatedFade[i] > concatenatedFade[i - 1] + 1e-6f) {
                chunkMonotonic = false;
                break;
            }
        }
        CHL_ASSERT(chunkMonotonic, "2.4a: Choke micro-fade across 4 chunked 16-sample blocks remains strictly monotonic");
        CHL_ASSERT(!hatVoice.isVoiceActive(), "2.4b: Voice inactive after block 4");

        hatVoice.startNote(46, 1.0f, openHatSound.get(), 0);
        hatVoice.startChokeFade(64);
        TestMocks::MockAudioBuffer midFadeBuf(2, 32);
        hatVoice.renderNextBlock(midFadeBuf, 0, 32);

        hatVoice.startChokeFade(64);
        TestMocks::MockAudioBuffer postRechokeBuf(2, 1);
        hatVoice.renderNextBlock(postRechokeBuf, 0, 1);
        CHL_ASSERT(postRechokeBuf.data[0][0] <= midFadeBuf.data[0][31] + 1e-5f, 
                   "2.5: Re-choke during active fade does NOT restart chokeGain to 1.0f (no transient pop)");

        hatParams.pitchTuneSemi = +24.0f;
        hatParams.pitchEnvAmount = 48.0f;
        hatParams.pitchEnvDecaySec = 0.001f;
        hatVoice.setParameters(hatParams);
        hatVoice.startNote(46, 1.0f, openHatSound.get(), 0);

        TestMocks::MockAudioBuffer extremeBuf(2, 512);
        hatVoice.renderNextBlock(extremeBuf, 0, 512);
        bool allFinite = true;
        for (int i = 0; i < 512; ++i) {
            if (!std::isfinite(extremeBuf.data[0][i]) || !std::isfinite(extremeBuf.data[1][i])) {
                allFinite = false;
                break;
            }
        }
        CHL_ASSERT(allFinite, "2.6: Extreme pitch tuning (+24st, +48st env) renders finite non-NaN samples");

        auto emptySound = std::make_shared<TestMocks::DrumSamplerSound>(36, nullptr, 44100.0);
        TestMocks::DrumSamplerVoice safeVoice;
        safeVoice.startNote(36, 1.0f, emptySound.get(), 0);
        CHL_ASSERT(!safeVoice.isVoiceActive(), "2.7a: Null buffer sound safely ignored; voice remains inactive");
        CHL_ASSERT(safeVoice.getActiveBufferPtr() == nullptr, "2.7b: Null activeBuffer safely preserved");
    }
    std::cout << "\n";

    // =========================================================================
    // SUITE 3: Multi-Bus Buffer Extraction Under Disabled Buses
    // =========================================================================
    std::cout << "--- SUITE 3: Multi-Bus Buffer Extraction & Disabled Bus Segfault Protection ---\n";
    {
        TestMocks::MockAudioBuffer masterBuf(2, 512);
        TestMocks::MockAudioBuffer kickStem(2, 512);
        TestMocks::MockAudioBuffer breaksStem(2, 512);

        TestMocks::DrumBusRouting routingStereo;
        routingStereo.kickBuf   = nullptr;
        routingStereo.snareBuf  = nullptr;
        routingStereo.breaksBuf = nullptr;
        routingStereo.masterBuf = &masterBuf;

        TestMocks::DrumVoicePool poolStereo(4);
        poolStereo.setRoutingContext(&routingStereo);
        poolStereo.setSampleRate(44100.0);

        auto kickBuf = std::make_shared<TestMocks::MockAudioBuffer>(2, 4410);
        for (int i = 0; i < 4410; ++i) { kickBuf->data[0][i] = 0.5f; kickBuf->data[1][i] = 0.5f; }
        auto kickSound = std::make_shared<TestMocks::DrumSamplerSound>(36, kickBuf, 44100.0, 1, 1);

        masterBuf.clear();
        poolStereo.triggerNote(36, 1.0f, kickSound.get());
        TestMocks::MockAudioBuffer dummyOut(0, 0);
        poolStereo.renderNextBlock(dummyOut, 0, 512);

        CHL_ASSERT(masterBuf.data[0][0] > 0.1f, "3.1a: When kick stem is disabled, voice falls back directly to masterBuf");

        TestMocks::DrumBusRouting routingAllDisabled;
        routingAllDisabled.kickBuf   = nullptr;
        routingAllDisabled.snareBuf  = nullptr;
        routingAllDisabled.breaksBuf = nullptr;
        routingAllDisabled.masterBuf = nullptr;

        TestMocks::DrumVoicePool poolDisabled(4);
        poolDisabled.setRoutingContext(&routingAllDisabled);
        poolDisabled.setSampleRate(44100.0);

        poolDisabled.triggerNote(36, 1.0f, kickSound.get());
        TestMocks::MockAudioBuffer emptyBuffer(0, 0);
        poolDisabled.renderNextBlock(emptyBuffer, 0, 512);
        CHL_ASSERT(true, "3.2: Zero-channel output and null bus routing terminates gracefully without segfault");

        TestMocks::DrumBusRouting routingAsym;
        routingAsym.kickBuf   = &kickStem;
        routingAsym.snareBuf  = nullptr;
        routingAsym.breaksBuf = &breaksStem;
        routingAsym.masterBuf = &masterBuf;

        TestMocks::DrumVoicePool poolAsym(4);
        poolAsym.setRoutingContext(&routingAsym);
        poolAsym.setSampleRate(44100.0);

        auto snareBuf = std::make_shared<TestMocks::MockAudioBuffer>(2, 4410);
        for (int i = 0; i < 4410; ++i) { snareBuf->data[0][i] = 0.4f; snareBuf->data[1][i] = 0.4f; }
        auto snareSound = std::make_shared<TestMocks::DrumSamplerSound>(38, snareBuf, 44100.0, 2, 2);

        masterBuf.clear();
        kickStem.clear();
        breaksStem.clear();

        poolAsym.triggerNote(36, 1.0f, kickSound.get());
        poolAsym.triggerNote(38, 1.0f, snareSound.get());
        poolAsym.renderNextBlock(dummyOut, 0, 512);

        CHL_ASSERT(kickStem.data[0][0] > 0.1f, "3.3a: Kick renders into discrete kickStem");
        CHL_ASSERT(masterBuf.data[0][0] > 0.1f, "3.3b: Disabled snare falls back into masterBuf");

        float masterBeforeAcc = masterBuf.data[0][0];
        masterBuf.addFrom(0, 0, kickStem, 0, 0, 512, 1.0f);
        masterBuf.addFrom(1, 0, kickStem, 1, 0, 512, 1.0f);
        float masterAfterAcc = masterBuf.data[0][0];

        CHL_ASSERT(masterAfterAcc > masterBeforeAcc, "3.3c: Discrete kick stem successfully summed into master");
    }
    std::cout << "\n";

    // =========================================================================
    // SUMMARY
    // =========================================================================
    std::cout << "========================================================\n";
    std::cout << "ADVERSARIAL STRESS HARNESS COMPLETE\n";
    std::cout << "Tests Passed: " << g_passedTests << " / " << (g_passedTests + g_failedTests) << "\n";
    if (g_failedTests == 0) {
        std::cout << "ALL ADVERSARIAL STRESS TESTS PASSED EMPIRICALLY!\n";
    } else {
        std::cout << "CRITICAL FAILURES DETECTED: " << g_failedTests << "\n";
    }
    std::cout << "========================================================\n";

    return (g_failedTests == 0) ? 0 : 1;
}
