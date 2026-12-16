#pragma once

#include <JuceHeader.h>
#include <array>
#include <cmath>
#include <algorithm>
#include "../../DSP/FastDspMath.h"

namespace DSGNRG::Synth
{

/**
 * @brief Parameters for LiquidVerve Polyphonic Synthesizer
 */
struct LiquidVerveParams
{
    float cutoffHz = 2200.0f;       // Ladder filter cutoff (Hz)
    float resonance = 2.0f;         // Moog 24dB ladder resonance (0.0 to 4.0)
    float drive = 1.2f;             // Ladder filter saturation drive (>= 1.0)
    float subMix = 0.35f;           // Sub-oscillator level
    float chorusRateHz = 0.8f;      // Stereo Chorus rate
    float chorusDepth = 0.45f;      // Stereo Chorus depth
    float delayFeedback = 0.35f;    // Delay feedback
    float delayTimeSec = 0.3448f;   // 174 BPM 1/8 note delay
    float wtPos = 0.0f;             // Wavetable / waveform morph (0.0=PolyBLEP saw, 1.0=sine/sub)
    float warp = 0.0f;              // Spectral / phase warp
    float attackSec = 0.08f;        // Amp attack time (s)
    float releaseSec = 0.35f;       // Amp release time (s)
};

/**
 * @brief Polyphonic Pad and Lead Synthesiser Voice
 * PolyBLEP Saw + LUT Sine oscillators batched in 32-sample sub-blocks into
 * a Moog 24dB Ladder Filter with dirty-checked parameters & hoisted write pointers.
 */
class LiquidVerveVoice : public juce::SynthesiserVoice
{
public:
    LiquidVerveVoice() = default;

    bool canPlaySound(juce::SynthesiserSound* sound) override
    {
        return sound != nullptr;
    }

    void startNote(int midiNoteNumber, float velocity, juce::SynthesiserSound*, int /*currentPitchWheelPosition*/) override
    {
        if (!isVoiceActive())
        {
            ladderFilter.reset();
        }
        onsetFadeSamplesRemaining = kOnsetFadeSamples;
        noteVelocity = velocity;
        currentMidiNote = midiNoteNumber;
        const float baseFreq = static_cast<float>(juce::MidiMessage::getMidiNoteInHertz(midiNoteNumber));

        phaseInc1 = baseFreq * invSampleRate;
        phaseInc2 = (baseFreq * 1.006f) * invSampleRate;
        phaseIncSub = (baseFreq * 0.5f) * invSampleRate;
        phase1 = 0.0f;
        phase2 = 0.0f;
        phaseSub = 0.0f;

        adsrAmp.noteOn();
        adsrFilter.noteOn();
    }

    void stopNote(float /*velocity*/, bool allowTailOff) override
    {
        if (allowTailOff)
        {
            adsrAmp.noteOff();
            adsrFilter.noteOff();
        }
        else
        {
            currentMidiNote = -1;
            clearCurrentNote();
            adsrAmp.reset();
            adsrFilter.reset();
            ladderFilter.reset();
        }
    }

    bool isVoiceActive() const override
    {
        return juce::SynthesiserVoice::isVoiceActive() || adsrAmp.isActive();
    }

    void pitchWheelMoved(int /*newPitchWheelValue*/) override {}
    void controllerMoved(int /*controllerNumber*/, int /*newControllerValue*/) override {}

    void prepare(const juce::dsp::ProcessSpec& spec)
    {
        sampleRate = static_cast<float>(spec.sampleRate > 0.0 ? spec.sampleRate : 44100.0);
        invSampleRate = 1.0f / sampleRate;

        juce::dsp::ProcessSpec monoSpec { spec.sampleRate, spec.maximumBlockSize, 1u };
        ladderFilter.prepare(monoSpec);
        ladderFilter.setMode(juce::dsp::LadderFilterMode::LPF24);
        lastDrive = -1.0f;
        lastResonance = -1.0f;
        lastCutoffHz = -1.0f;

        adsrAmp.setSampleRate(sampleRate);
        lastAttack = currentParams.attackSec;
        lastRelease = currentParams.releaseSec;
        juce::ADSR::Parameters ampParams;
        ampParams.attack = juce::jlimit(0.005f, 2.0f, currentParams.attackSec);
        ampParams.decay = 0.5f;
        ampParams.sustain = 0.7f;
        ampParams.release = juce::jlimit(0.01f, 5.0f, currentParams.releaseSec);
        adsrAmp.setParameters(ampParams);

        adsrFilter.setSampleRate(sampleRate);
        juce::ADSR::Parameters filterParams;
        filterParams.attack = 0.12f;
        filterParams.decay = 0.6f;
        filterParams.sustain = 0.4f;
        filterParams.release = 0.25f;
        adsrFilter.setParameters(filterParams);
    }

    void setParameters(const LiquidVerveParams& params) noexcept
    {
        currentParams = params;
        if (std::abs(params.attackSec - lastAttack) > 1e-4f || std::abs(params.releaseSec - lastRelease) > 1e-4f)
        {
            lastAttack = params.attackSec;
            lastRelease = params.releaseSec;
            juce::ADSR::Parameters ampParams;
            ampParams.attack = juce::jlimit(0.005f, 2.0f, params.attackSec);
            ampParams.decay = 0.5f;
            ampParams.sustain = 0.7f;
            ampParams.release = juce::jlimit(0.01f, 5.0f, params.releaseSec);
            adsrAmp.setParameters(ampParams);
        }
    }

    const LiquidVerveParams& getParameters() const noexcept
    {
        return currentParams;
    }

    void setModulation(float wtPos, float cutoff) noexcept
    {
        modWtPos = wtPos;
        modCutoff = cutoff;
    }

    void renderNextBlock(juce::AudioBuffer<float>& outputBuffer, int startSample, int numSamples) override
    {
        if (!isVoiceActive() || numSamples <= 0 || outputBuffer.getNumChannels() <= 0)
            return;

        const float effWtPos = juce::jlimit(0.0f, 1.0f, currentParams.wtPos + modWtPos);
        const float effDrive = juce::jlimit(1.0f, 5.0f, currentParams.drive);
        const float effRes = juce::jlimit(0.0f, 1.0f, currentParams.resonance * 0.25f);
        const float baseModulatedCutoff = currentParams.cutoffHz * std::exp2f(modCutoff * 4.0f);

        if (std::abs(effRes - lastResonance) > 1e-4f)
        {
            ladderFilter.setResonance(effRes);
            lastResonance = effRes;
        }
        if (std::abs(effDrive - lastDrive) > 1e-4f)
        {
            ladderFilter.setDrive(effDrive);
            lastDrive = effDrive;
        }

        float* outL = outputBuffer.getWritePointer(0, startSample);
        float* outR = (outputBuffer.getNumChannels() > 1) ? outputBuffer.getWritePointer(1, startSample) : nullptr;
        const float gainScale = noteVelocity * 0.35f;

        constexpr int kSubBlockSize = 32;
        std::array<float, kSubBlockSize> subMono{};
        std::array<float, kSubBlockSize> ampEnvBuf{};

        for (int offset = 0; offset < numSamples; offset += kSubBlockSize)
        {
            const int chunk = std::min(kSubBlockSize, numSamples - offset);
            int activeCount = chunk;

            float filterEnvMid = 0.0f;
            for (int i = 0; i < chunk; ++i)
            {
                const float ampEnv = adsrAmp.getNextSample();
                const float filterEnv = adsrFilter.getNextSample();
                if (i == 0)
                    filterEnvMid = filterEnv;

                if (ampEnv <= 0.0001f && !adsrAmp.isActive())
                {
                    clearCurrentNote();
                    activeCount = i;
                    break;
                }

                phase1 += phaseInc1;
                if (phase1 >= 1.0f) phase1 -= 1.0f;
                phase2 += phaseInc2;
                if (phase2 >= 1.0f) phase2 -= 1.0f;
                phaseSub += phaseIncSub;
                if (phaseSub >= 1.0f) phaseSub -= 1.0f;

                const float s1 = NeuroMod::DSP::FastMath::sawPolyBlep(phase1, phaseInc1);
                const float s2 = NeuroMod::DSP::FastMath::sinPhase01(phase2);
                const float sub = NeuroMod::DSP::FastMath::sinPhase01(phaseSub) * currentParams.subMix;

                subMono[static_cast<size_t>(i)] = ((1.0f - effWtPos) * s1 + effWtPos * s2) + sub;
                ampEnvBuf[static_cast<size_t>(i)] = ampEnv * gainScale;
            }

            if (activeCount <= 0)
                break;

            const float dynCutoff = juce::jlimit(20.0f, 18000.0f, baseModulatedCutoff + filterEnvMid * 3000.0f);
            if (std::abs(dynCutoff - lastCutoffHz) > 1.0f)
            {
                ladderFilter.setCutoffFrequencyHz(dynCutoff);
                lastCutoffHz = dynCutoff;
            }

            float* ptr = subMono.data();
            juce::dsp::AudioBlock<float> block(&ptr, 1, static_cast<size_t>(activeCount));
            juce::dsp::ProcessContextReplacing<float> context(block);
            ladderFilter.process(context);

            for (int i = 0; i < activeCount; ++i)
            {
                float onsetScale = 1.0f;
                if (onsetFadeSamplesRemaining > 0)
                {
                    onsetScale = static_cast<float>(kOnsetFadeSamples - onsetFadeSamplesRemaining + 1)
                               / static_cast<float>(kOnsetFadeSamples);
                    --onsetFadeSamplesRemaining;
                }
                const float outVal = subMono[static_cast<size_t>(i)] * ampEnvBuf[static_cast<size_t>(i)] * onsetScale;
                outL[offset + i] += outVal;
                if (outR != nullptr)
                    outR[offset + i] += outVal;
            }

            if (activeCount < chunk)
                break;
        }
    }

private:
    float sampleRate = 44100.0f;
    float invSampleRate = 1.0f / 44100.0f;
    float noteVelocity = 0.0f;
    int currentMidiNote = -1;
    static constexpr int kOnsetFadeSamples = 32;
    int onsetFadeSamplesRemaining = 0;

    float modWtPos = 0.0f;
    float modCutoff = 0.0f;

    float phase1 = 0.0f;
    float phase2 = 0.0f;
    float phaseSub = 0.0f;
    float phaseInc1 = 0.0f;
    float phaseInc2 = 0.0f;
    float phaseIncSub = 0.0f;

    float lastAttack = -1.0f;
    float lastRelease = -1.0f;
    float lastDrive = -1.0f;
    float lastResonance = -1.0f;
    float lastCutoffHz = -1.0f;

    LiquidVerveParams currentParams;
    juce::dsp::LadderFilter<float> ladderFilter;

    juce::ADSR adsrAmp;
    juce::ADSR adsrFilter;
};

/**
 * @brief Sound definition required by JUCE Synthesiser
 */
class LiquidVerveSound : public juce::SynthesiserSound
{
public:
    bool appliesToNote(int /*midiNoteNumber*/) override { return true; }
    bool appliesToChannel(int midiChannel) override { return midiChannel == 3 || midiChannel == 4; }
};

} // namespace DSGNRG::Synth
