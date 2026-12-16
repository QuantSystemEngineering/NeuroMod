#pragma once

#ifndef DSGNRG_JUCE_HEADER_INCLUDED
#include <JuceHeader.h>
#endif
#include <memory>
#include <cmath>
#include <algorithm>

namespace DSGNRG::Synth
{

/**
 * Voice parameters for native drum synthesis and sample playback.
 */
struct DrumVoiceParams
{
    int rootNote = 36;              // Root MIDI note for 1.0x pitch tracking (C1 = 36)
    float pitchTuneSemi = 0.0f;     // Semitone tuning (-24.0f to +24.0f)
    float pitchEnvAmount = 0.0f;    // Semitones of transient drop (0.0f to 48.0f)
    float pitchEnvDecaySec = 0.045f;// Duration of pitch drop in seconds
    float attackSec = 0.001f;       // Fast attack (1ms click prevention)
    float decaySec = 0.35f;         // One-shot decay duration
    float volume = 0.85f;           // Voice gain multiplier (0.0f to 1.0f)
    float pan = 0.0f;               // Stereo pan (-1.0f left to +1.0f right)
    int chokeGroup = 0;             // 1 = Kick, 2 = Snare, 3 = Closed Hat, 4 = Open Hat
    int outputBusIndex = 1;         // 1 = Kick, 2 = Snare, 3 = Breaks
};

/**
 * Lightweight non-owning container pointing to discrete stem buffers in DSGNRGAudioProcessor.
 */
struct DrumBusRouting
{
    juce::AudioBuffer<float>* kickBuf   = nullptr; // Bus 1: "Kick Out"
    juce::AudioBuffer<float>* snareBuf  = nullptr; // Bus 2: "Snare Out"
    juce::AudioBuffer<float>* breaksBuf = nullptr; // Bus 3: "Breaks Out"
    juce::AudioBuffer<float>* masterBuf = nullptr; // Bus 0: "Master Out"
};

/**
 * Drum sample container retaining PCM buffer memory on the main thread.
 * Exposes a non-owning raw buffer pointer to audio-thread voices.
 */
class DrumSamplerSound : public juce::SynthesiserSound
{
public:
    DrumSamplerSound(int midiNote,
                     std::shared_ptr<juce::AudioBuffer<float>> audioData,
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
          maxVelocity(maxVel)
    {
    }

    bool appliesToNote(int midiNoteNumber) override { return midiNoteNumber == targetNote; }
    bool appliesToChannel(int midiChannel) override { return midiChannel == 10 || midiChannel == 11; }
    bool appliesToVelocity(int midiVelocity) const noexcept { return midiVelocity >= minVelocity && midiVelocity <= maxVelocity; }

    const juce::AudioBuffer<float>* getBuffer() const noexcept { return sampleBuffer.get(); }
    double getSampleRate() const noexcept { return sourceSampleRate; }
    int getTargetNote() const noexcept { return targetNote; }
    int getChokeGroup() const noexcept { return chokeGroup; }
    int getOutputBusIndex() const noexcept { return outputBusIndex; }
    int getMinVelocity() const noexcept { return minVelocity; }
    int getMaxVelocity() const noexcept { return maxVelocity; }

private:
    int targetNote;
    std::shared_ptr<juce::AudioBuffer<float>> sampleBuffer;
    double sourceSampleRate;
    int chokeGroup;
    int outputBusIndex;
    int minVelocity;
    int maxVelocity;
};

/**
 * Real-time safe drum sampler voice borrowing a raw non-owning pointer from DrumSamplerSound.
 * Guarantees zero heap allocations during note triggering and block rendering.
 * Implements a 64-sample click-free micro-fade choke state machine.
 */
class DrumSamplerVoice : public juce::SynthesiserVoice
{
public:
    DrumSamplerVoice() = default;

    bool canPlaySound(juce::SynthesiserSound* sound) override
    {
        return dynamic_cast<DrumSamplerSound*>(sound) != nullptr;
    }

    void setRoutingContext(const DrumBusRouting* routing) noexcept { busRouting = routing; }
    void setParameters(const DrumVoiceParams& params) noexcept
    {
        currentParams = params;
        updateCachedPanGains();
    }
    void setPitchModulation(float modSemi) noexcept { pitchModSemitones = modSemi; }
    const DrumVoiceParams& getParameters() const noexcept { return currentParams; }
    int getChokeGroup() const noexcept { return currentParams.chokeGroup; }

    void startDrumNote(int midiNoteNumber, float velocity, DrumSamplerSound* drumSound) noexcept
    {
        if (drumSound == nullptr)
            return;

        currentMidiNote = midiNoteNumber;
        // Non-owning pointer borrowing - zero allocation
        activeBuffer = drumSound->getBuffer();
        if (activeBuffer == nullptr || activeBuffer->getNumSamples() == 0)
        {
            clearCurrentNote();
            return;
        }

        sourceSampleRate = drumSound->getSampleRate();
        currentParams.chokeGroup = drumSound->getChokeGroup();
        currentParams.outputBusIndex = drumSound->getOutputBusIndex();

        currentPosition = 0.0;
        noteVelocity = velocity;

        const int effectiveRoot = (currentParams.rootNote == 36)
            ? drumSound->getTargetNote()
            : currentParams.rootNote;
        const int noteOffset = midiNoteNumber - effectiveRoot;
        const float totalSemitones = currentParams.pitchTuneSemi + static_cast<float>(noteOffset);
        const double pitchRatioBase = std::exp2(static_cast<double>(totalSemitones) / 12.0);
        double outSr = getSampleRate();
        if (outSr <= 0.0) outSr = 44100.0;
        pitchRatio = pitchRatioBase * (sourceSampleRate / outSr);

        pitchEnvPhase = 1.0f;
        if (currentParams.pitchEnvDecaySec > 0.0f)
            pitchEnvDecayCoeff = static_cast<float>(std::exp(-1.0 / (currentParams.pitchEnvDecaySec * outSr)));
        else
            pitchEnvDecayCoeff = 0.0f;

        adsr.setSampleRate(outSr);
        juce::ADSR::Parameters envParams;
        // Enforce 0.5ms minimum attack floor to eliminate non-zero-crossing sample-start clicks
        envParams.attack = std::max(0.0005f, currentParams.attackSec);
        envParams.decay = currentParams.decaySec;
        envParams.sustain = 0.0f;
        envParams.release = 0.05f;
        adsr.setParameters(envParams);
        adsr.noteOn();

        isChoking = false;
        chokeGain = 1.0f;
        chokeGainStep = 0.0f;
        chokeFadeRemaining = 0;
    }

    void startNote(int midiNoteNumber, float velocity, juce::SynthesiserSound* sound, int currentPitchWheelPosition) override
    {
        juce::ignoreUnused(currentPitchWheelPosition);
        if (auto* drumSound = dynamic_cast<DrumSamplerSound*>(sound))
            startDrumNote(midiNoteNumber, velocity, drumSound);
    }

    void stopNote(float velocity, bool allowTailOff) override
    {
        juce::ignoreUnused(velocity);
        if (allowTailOff)
        {
            adsr.noteOff();
        }
        else
        {
            clearCurrentNote();
        }
    }

    bool isVoiceActive() const override
    {
        return juce::SynthesiserVoice::isVoiceActive() || (activeBuffer != nullptr && adsr.isActive());
    }

    void clearCurrentNote() noexcept
    {
        juce::SynthesiserVoice::clearCurrentNote();
        currentMidiNote = -1;
        activeBuffer = nullptr;
        isChoking = false;
        chokeFadeRemaining = 0;
        adsr.reset();
    }

    void pitchWheelMoved(int newPitchWheelValue) override { juce::ignoreUnused(newPitchWheelValue); }
    void controllerMoved(int controllerNumber, int newControllerValue) override { juce::ignoreUnused(controllerNumber, newControllerValue); }

    /**
     * Initiates a linear micro-fade attenuation across fadeSamples to eliminate DC step pops/clicks.
     */
    void startChokeFade(int fadeSamples = 64) noexcept
    {
        if (isVoiceActive() && activeBuffer != nullptr && !isChoking)
        {
            isChoking = true;
            chokeFadeSamples = std::max(1, fadeSamples);
            chokeFadeRemaining = chokeFadeSamples;
            chokeGain = 1.0f;
            chokeGainStep = 1.0f / static_cast<float>(chokeFadeSamples);
        }
    }

    void killByChoke() noexcept
    {
        clearCurrentNote();
    }

    const juce::AudioBuffer<float>* getActiveBufferPtr() const noexcept { return activeBuffer; }
    bool isCurrentlyChoking() const noexcept { return isChoking; }
    int getChokeFadeRemaining() const noexcept { return chokeFadeRemaining; }

    void renderNextBlock(juce::AudioBuffer<float>& outputBuffer, int startSample, int numSamples) override
    {
        if (activeBuffer == nullptr || !isVoiceActive())
            return;

        // Resolve target destination buffer via bus routing
        juce::AudioBuffer<float>* destBuffer = &outputBuffer;
        if (busRouting != nullptr)
        {
            switch (currentParams.outputBusIndex)
            {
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

        if (outChannels <= 0 || numSrcChannels <= 0)
        {
            clearCurrentNote();
            activeBuffer = nullptr;
            return;
        }

        const float gainL = cachedGainL;
        const float gainR = cachedGainR;
        const float matrixPitchScale = std::exp2f(pitchModSemitones * 2.0f);
        const float* srcL = src[0];
        const float* srcR = (numSrcChannels > 1) ? src[1] : src[0];
        float* outL = dst[0] + startSample;
        float* outR = (outChannels > 1) ? (dst[1] + startSample) : nullptr;
        const double invPitchDropNorm = static_cast<double>(currentParams.pitchEnvAmount) * (1.0 / 12.0);

        for (int i = 0; i < numSamples; ++i)
        {
            const int posInt = static_cast<int>(currentPosition);
            if (posInt >= bufferLen || !adsr.isActive())
            {
                clearCurrentNote();
                activeBuffer = nullptr;
                isChoking = false;
                break;
            }

            // Linear interpolation
            const float frac = static_cast<float>(currentPosition - posInt);
            const int nextIdx = posInt + 1;
            const float s0L = srcL[posInt];
            const float s1L = (nextIdx < bufferLen) ? srcL[nextIdx] : 0.0f;
            const float sampleL = s0L + frac * (s1L - s0L);

            float sampleR = sampleL;
            if (numSrcChannels > 1)
            {
                const float s0R = srcR[posInt];
                const float s1R = (nextIdx < bufferLen) ? srcR[nextIdx] : 0.0f;
                sampleR = s0R + frac * (s1R - s0R);
            }

            const float envVal = adsr.getNextSample();
            float baseGain = envVal * noteVelocity * currentParams.volume;

            if (isChoking)
            {
                baseGain *= chokeGain;
                chokeGain -= chokeGainStep;
                --chokeFadeRemaining;
                if (chokeFadeRemaining <= 0 || chokeGain <= 0.0f)
                {
                    outL[i] += sampleL * baseGain * gainL;
                    if (outR != nullptr)
                        outR[i] += sampleR * baseGain * gainR;

                    clearCurrentNote();
                    activeBuffer = nullptr;
                    isChoking = false;
                    break;
                }
            }

            outL[i] += sampleL * baseGain * gainL;
            if (outR != nullptr)
                outR[i] += sampleR * baseGain * gainR;

            const double pitchMod = 1.0 + invPitchDropNorm * static_cast<double>(pitchEnvPhase);
            currentPosition += pitchRatio * pitchMod * static_cast<double>(matrixPitchScale);
            pitchEnvPhase *= pitchEnvDecayCoeff;
        }
    }

private:
    void updateCachedPanGains() noexcept
    {
        const float pan = juce::jlimit(-1.0f, 1.0f, currentParams.pan);
        if (std::abs(pan - cachedPan) <= 1.0e-5f)
            return;
        cachedPan = pan;
        const float panAngle = (pan + 1.0f) * 0.25f * juce::MathConstants<float>::pi;
        cachedGainL = std::cos(panAngle);
        cachedGainR = std::sin(panAngle);
    }

    DrumVoiceParams currentParams;
    const juce::AudioBuffer<float>* activeBuffer = nullptr;
    const DrumBusRouting* busRouting = nullptr;

    double sourceSampleRate = 44100.0;
    double currentPosition = 0.0;
    double pitchRatio = 1.0;
    float noteVelocity = 0.0f;
    int currentMidiNote = -1;
    float pitchEnvPhase = 1.0f;
    float pitchEnvDecayCoeff = 0.999f;
    float pitchModSemitones = 0.0f;
    float cachedPan = 0.0f;
    float cachedGainL = 0.70710678f;
    float cachedGainR = 0.70710678f;
    juce::ADSR adsr;

    bool isChoking = false;
    int chokeFadeSamples = 64;
    int chokeFadeRemaining = 0;
    float chokeGain = 1.0f;
    float chokeGainStep = 0.0f;
};

/**
 * Coordinates drum voice allocation, velocity layer mapping, and choke groups.
 */
class DrumSynthesiser : public juce::Synthesiser
{
public:
    DrumSynthesiser() = default;

    void syncTypedCaches()
    {
        typedVoices.clear();
        typedVoices.reserve(static_cast<size_t>(voices.size()));
        for (auto* v : voices)
            if (auto* dv = dynamic_cast<DrumSamplerVoice*>(v))
                typedVoices.push_back(dv);

        typedSounds.clear();
        typedSounds.reserve(static_cast<size_t>(sounds.size()));
        for (auto* s : sounds)
            if (auto* ds = dynamic_cast<DrumSamplerSound*>(s))
                typedSounds.push_back(ds);
    }

    void handleMidiEvent(const juce::MidiMessage& m) override
    {
        juce::Synthesiser::handleMidiEvent(m);
    }

    void noteOn(int midiChannel, int midiNoteNumber, float velocity) override
    {
        const juce::ScopedLock sl(lock);
        const int velInt = juce::jlimit(1, 127, static_cast<int>(velocity * 127.0f));

        if (!typedSounds.empty())
        {
            for (auto* drumSound : typedSounds)
            {
                if (drumSound->appliesToNote(midiNoteNumber) && drumSound->appliesToChannel(midiChannel))
                {
                    if (!drumSound->appliesToVelocity(velInt))
                        continue;

                    applyChokeForGroup(drumSound->getChokeGroup());

                    if (!typedVoices.empty())
                    {
                        for (auto* dv : typedVoices)
                        {
                            if (!dv->isVoiceActive())
                            {
                                dv->startDrumNote(midiNoteNumber, velocity, drumSound);
                                return;
                            }
                        }

                        if (auto* stolenVoice = findVoiceToSteal(drumSound, midiChannel, midiNoteNumber))
                        {
                            startVoice(stolenVoice, drumSound, midiChannel, midiNoteNumber, velocity);
                            return;
                        }
                    }
                    else
                    {
                        for (auto* voice : voices)
                        {
                            if (voice->canPlaySound(drumSound) && !voice->isVoiceActive())
                            {
                                startVoice(voice, drumSound, midiChannel, midiNoteNumber, velocity);
                                return;
                            }
                        }

                        if (auto* stolenVoice = findVoiceToSteal(drumSound, midiChannel, midiNoteNumber))
                        {
                            startVoice(stolenVoice, drumSound, midiChannel, midiNoteNumber, velocity);
                            return;
                        }
                    }
                }
            }
            return;
        }

        for (auto* sound : sounds)
        {
            if (sound->appliesToNote(midiNoteNumber) && sound->appliesToChannel(midiChannel))
            {
                if (auto* drumSound = dynamic_cast<DrumSamplerSound*>(sound))
                {
                    if (!drumSound->appliesToVelocity(velInt))
                        continue;
                }

                applyChokeForSound(sound);

                for (auto* voice : voices)
                {
                    if (voice->canPlaySound(sound) && !voice->isVoiceActive())
                    {
                        startVoice(voice, sound, midiChannel, midiNoteNumber, velocity);
                        return;
                    }
                }

                if (auto* stolenVoice = findVoiceToSteal(sound, midiChannel, midiNoteNumber))
                {
                    startVoice(stolenVoice, sound, midiChannel, midiNoteNumber, velocity);
                    return;
                }
            }
        }
    }

    void applyChokeGroups(int midiChannel, int midiNoteNumber)
    {
        for (auto* drumSound : typedSounds)
        {
            if (drumSound->appliesToNote(midiNoteNumber) && drumSound->appliesToChannel(midiChannel))
            {
                applyChokeForGroup(drumSound->getChokeGroup());
                return;
            }
        }
        for (auto* sound : sounds)
        {
            if (sound->appliesToNote(midiNoteNumber) && sound->appliesToChannel(midiChannel))
            {
                applyChokeForSound(sound);
                break;
            }
        }
    }

    void applyChokeForGroup(int chokeGrp) noexcept
    {
        if (chokeGrp <= 0) return;

        for (auto* dVoice : typedVoices)
        {
            if (dVoice->isVoiceActive())
            {
                const int vChoke = dVoice->getChokeGroup();
                const bool shouldChoke =
                    (chokeGrp == vChoke) ||
                    (chokeGrp == 3 && vChoke == 4); // Closed Hat chokes Open Hat

                if (shouldChoke)
                    dVoice->startChokeFade(64);
            }
        }
    }

    void applyChokeForSound(juce::SynthesiserSound* sound)
    {
        if (auto* drumSound = dynamic_cast<DrumSamplerSound*>(sound))
        {
            const int chokeGrp = drumSound->getChokeGroup();
            if (chokeGrp <= 0) return;

            if (!typedVoices.empty())
            {
                applyChokeForGroup(chokeGrp);
                return;
            }

            for (auto* voice : voices)
            {
                if (auto* dVoice = dynamic_cast<DrumSamplerVoice*>(voice))
                {
                    if (dVoice->isVoiceActive())
                    {
                        const int vChoke = dVoice->getChokeGroup();
                        const bool shouldChoke =
                            (chokeGrp == vChoke) ||
                            (chokeGrp == 3 && vChoke == 4);

                        if (shouldChoke)
                            dVoice->startChokeFade(64);
                    }
                }
            }
        }
    }

    void setPitchModulation(float modSemi) noexcept
    {
        if (!typedVoices.empty())
        {
            for (auto* dVoice : typedVoices)
                dVoice->setPitchModulation(modSemi);
            return;
        }
        for (auto* voice : voices)
        {
            if (auto* dVoice = dynamic_cast<DrumSamplerVoice*>(voice))
                dVoice->setPitchModulation(modSemi);
        }
    }

private:
    std::vector<DrumSamplerVoice*> typedVoices;
    std::vector<DrumSamplerSound*> typedSounds;
};

} // namespace DSGNRG::Synth
