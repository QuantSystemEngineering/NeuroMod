#pragma once

#include <JuceHeader.h>
#include <cmath>
#include <algorithm>
#include "../../DSP/FastDspMath.h"

namespace DSGNRG::Synth
{

/**
 * @brief Parameters for SubLock 808 Sub-Bass Voice
 */
struct SubLock808Params
{
    float pitchDropCents = 24.0f;     // Initial transient drop (0 - 48 semitones / cents)
    float pitchDecaySec = 0.045f;     // Pitch drop duration (seconds)
    float harmonicDrive = 0.25f;      // 2nd/3rd harmonic saturation for audible harmonics on small speakers
    float duckDepth = 0.85f;          // Sidechain ducking depth (0.0 = none, 1.0 = full silence)
    float duckReleaseSec = 0.08f;     // Sidechain recovery time after kick trigger
    bool sidechainEnabled = true;     // Auto-duck on Channel 10 (Kick)
    bool kickPhaseLockEnabled = true; // INNOV-005: Micro-phase-lock sub fundamental to Kick transient
    float decaySec = 0.85f;           // Sub amp decay
    float glideSec = 0.03f;           // Portamento glide
    float snap = 0.35f;               // Initial click transient
    float punchSemi = 24.0f;          // Pitch drop punch semitones
    float subLevel = 1.0f;            // Master sub level
    float tuneSemi = 0.0f;            // Coarse tuning
};

/**
 * @brief SubLock 808 Sub-Bass Synthesiser Voice
 * Direct LUT phase accumulator + multiplicative exponential pitch envelope +
 * smooth 2ms kick-sidechain trigger + hoisted stereo write pointers.
 */
class SubLock808Voice : public juce::SynthesiserVoice
{
public:
    SubLock808Voice() = default;

    bool canPlaySound(juce::SynthesiserSound* sound) override
    {
        return sound != nullptr;
    }

    void startNote(int midiNoteNumber, float velocity, juce::SynthesiserSound*, int /*currentPitchWheelPosition*/) override
    {
        const bool wasActive = isVoiceActive();
        noteVelocity = velocity;
        currentMidiNote = midiNoteNumber;
        const float tunedNote = static_cast<float>(midiNoteNumber) + currentParams.tuneSemi;
        targetFreq = static_cast<float>(juce::MidiMessage::getMidiNoteInHertz(juce::jlimit(0.0f, 127.0f, tunedNote)));

        punchSemitones = (currentParams.punchSemi > 0.0f) ? currentParams.punchSemi : currentParams.pitchDropCents;
        currentPitchMult = std::exp2f(punchSemitones / 12.0f);
        pitchEnvRemaining = 1.0f;
        if (!wasActive)
        {
            phase01 = 0.0f;
            filterPost.reset();
            onsetFadeIndex = 0;
        }
        adsr.noteOn();
    }

    void stopNote(float /*velocity*/, bool allowTailOff) override
    {
        if (allowTailOff)
        {
            adsr.noteOff();
        }
        else
        {
            currentMidiNote = -1;
            clearCurrentNote();
            adsr.reset();
            filterPost.reset();
        }
    }

    bool isVoiceActive() const override
    {
        return juce::SynthesiserVoice::isVoiceActive() || adsr.isActive();
    }

    void pitchWheelMoved(int /*newPitchWheelValue*/) override {}
    void controllerMoved(int /*controllerNumber*/, int /*newControllerValue*/) override {}

    void prepare(const juce::dsp::ProcessSpec& spec)
    {
        sampleRate = static_cast<float>(spec.sampleRate > 0.0 ? spec.sampleRate : 44100.0);
        invSampleRate = 1.0f / sampleRate;

        juce::dsp::ProcessSpec monoSpec { spec.sampleRate, spec.maximumBlockSize, 1u };
        filterPost.prepare(monoSpec);
        filterPost.setType(juce::dsp::StateVariableTPTFilterType::lowpass);
        filterPost.setCutoffFrequency(160.0f);
        filterPost.setResonance(1.0f);

        adsr.setSampleRate(sampleRate);
        lastDecayParam = currentParams.decaySec;
        juce::ADSR::Parameters envParams;
        envParams.attack = 0.003f;
        envParams.decay = juce::jlimit(0.05f, 4.0f, currentParams.decaySec);
        envParams.sustain = 0.75f;
        envParams.release = 0.15f;
        adsr.setParameters(envParams);

        sidechainGain = 1.0f;
        sidechainDuckTarget = 1.0f;
        sidechainDuckRampSamples = 0;
    }

    void setParameters(const SubLock808Params& params) noexcept
    {
        currentParams = params;
        if (std::abs(params.decaySec - lastDecayParam) > 1e-4f)
        {
            lastDecayParam = params.decaySec;
            juce::ADSR::Parameters env;
            env.attack = 0.003f;
            env.decay = juce::jlimit(0.05f, 4.0f, params.decaySec);
            env.sustain = 0.75f;
            env.release = 0.15f;
            adsr.setParameters(env);
        }
    }

    const SubLock808Params& getParameters() const noexcept
    {
        return currentParams;
    }

    void setModulation(float pitchDecay, float drive, float glide) noexcept
    {
        modPitchDecay = pitchDecay;
        modDrive = drive;
        modGlide = glide;
    }

    /**
     * @brief Smooth 2ms ramp kick-sidechain trigger avoiding low-end click artifacts.
     */
    void triggerKickSidechain() noexcept
    {
        if (currentParams.sidechainEnabled)
        {
            sidechainDuckTarget = std::max(0.0f, 1.0f - currentParams.duckDepth);
            sidechainDuckRampSamples = std::max(1, static_cast<int>(0.002f * sampleRate));
            sidechainAttackStep = (sidechainGain - sidechainDuckTarget) / static_cast<float>(sidechainDuckRampSamples);
            if (currentParams.kickPhaseLockEnabled)
                phaseLockPending = true;
        }
    }

    void renderNextBlock(juce::AudioBuffer<float>& outputBuffer, int startSample, int numSamples) override
    {
        if (!isVoiceActive() || numSamples <= 0 || outputBuffer.getNumChannels() <= 0)
            return;

        const float effPitchDecay = juce::jlimit(0.005f, 0.5f, currentParams.pitchDecaySec * std::exp2f(modPitchDecay * 2.0f));
        const float pitchDecayCoeff = std::exp(-1.0f / (effPitchDecay * sampleRate));
        const float sidechainRecoveryRate = 1.0f / (std::max(0.01f, currentParams.duckReleaseSec) * sampleRate);
        const float effDrive = juce::jlimit(0.0f, 1.0f, currentParams.harmonicDrive + modDrive * 0.5f);
        const float glideMultiplier = std::exp2f(modGlide);
        const float blockFreqBase = targetFreq * glideMultiplier * invSampleRate;
        const float subGainScale = 0.65f * currentParams.subLevel;

        float* outL = outputBuffer.getWritePointer(0, startSample);
        float* outR = (outputBuffer.getNumChannels() > 1) ? outputBuffer.getWritePointer(1, startSample) : nullptr;

        // Exponential multiplicative recurrence step ratio per sample: currentPitchMult -> 1.0
        for (int sample = 0; sample < numSamples; ++sample)
        {
            const float envVal = adsr.getNextSample();
            if (envVal <= 0.0001f && !adsr.isActive())
            {
                clearCurrentNote();
                break;
            }

            if (pitchEnvRemaining > 1.0e-4f)
            {
                currentPitchMult = 1.0f + (currentPitchMult - 1.0f) * pitchDecayCoeff;
                pitchEnvRemaining *= pitchDecayCoeff;
            }
            else
            {
                currentPitchMult = 1.0f;
                pitchEnvRemaining = 0.0f;
            }

            phase01 += blockFreqBase * currentPitchMult;
            if (phase01 >= 1.0f)
                phase01 -= std::floor(phase01);

            float rawSample = NeuroMod::DSP::FastMath::sinPhase01(phase01);

            smoothedDrive += (effDrive - smoothedDrive) * 0.005f;
            if (smoothedDrive > 0.01f)
            {
                rawSample += smoothedDrive * (rawSample * rawSample - 0.5f) * 0.4f;
            }

            rawSample = filterPost.processSample(0, rawSample);

            float onsetGain = 1.0f;
            if (onsetFadeIndex < kOnsetFadeSamples)
            {
                onsetGain = static_cast<float>(onsetFadeIndex) / static_cast<float>(kOnsetFadeSamples);
                ++onsetFadeIndex;
            }

            if (sidechainDuckRampSamples > 0)
            {
                sidechainGain = std::max(sidechainDuckTarget, sidechainGain - sidechainAttackStep);
                --sidechainDuckRampSamples;
                // INNOV-005: Align sub fundamental phase cleanly at the duck trough (click-free)
                if (sidechainDuckRampSamples == 0 && phaseLockPending)
                {
                    phase01 = 0.0f;
                    phaseLockPending = false;
                }
            }
            else if (sidechainGain < 1.0f)
            {
                sidechainGain = std::min(1.0f, sidechainGain + sidechainRecoveryRate);
            }

            const float outVal = rawSample * (envVal * noteVelocity * sidechainGain * subGainScale * onsetGain);
            outL[sample] += outVal;
            if (outR != nullptr)
                outR[sample] += outVal;
        }
    }

private:
    float sampleRate = 44100.0f;
    float invSampleRate = 1.0f / 44100.0f;
    float noteVelocity = 0.0f;
    int currentMidiNote = -1;
    float targetFreq = 44.0f;
    float punchSemitones = 24.0f;
    float phase01 = 0.0f;
    float currentPitchMult = 1.0f;
    float pitchEnvRemaining = 0.0f;

    float sidechainGain = 1.0f;
    float sidechainDuckTarget = 1.0f;
    float sidechainAttackStep = 0.0f;
    int sidechainDuckRampSamples = 0;
    bool phaseLockPending = false;

    float modPitchDecay = 0.0f;
    float modDrive = 0.0f;
    float modGlide = 0.0f;
    float smoothedDrive = 0.0f;
    static constexpr int kOnsetFadeSamples = 24;
    int onsetFadeIndex = kOnsetFadeSamples;
    float lastDecayParam = -1.0f;

    SubLock808Params currentParams;
    juce::dsp::StateVariableTPTFilter<float> filterPost;
    juce::ADSR adsr;
};

/**
 * @brief Sound definition required by JUCE Synthesiser
 */
class SubLock808Sound : public juce::SynthesiserSound
{
public:
    bool appliesToNote(int /*midiNoteNumber*/) override { return true; }
    bool appliesToChannel(int midiChannel) override { return midiChannel == 1; }
};

} // namespace DSGNRG::Synth
