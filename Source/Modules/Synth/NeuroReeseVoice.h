#pragma once

#include <JuceHeader.h>
#include <cmath>
#include <algorithm>
#include "../../DSP/LinkwitzRileyCrossover.h"
#include "../../DSP/ChebyshevWavefolder.h"
#include "../../DSP/FormantPad2D.h"
#include "../../DSP/FastDspMath.h"

namespace DSGNRG::Synth
{

/**
 * @brief Parameters for NeuroReese C++ Synthesis Voice
 */
struct NeuroReeseParams
{
    float detuneCents = 18.0f;       // Spread between saw oscillators (cents)
    float cutoffHz = 850.0f;         // Formant filter cutoff
    float resonance = 3.5f;          // Filter resonance / Q
    float drive = 2.4f;              // WaveShaper saturation amount (1.0 = clean, >2.0 = dirty)
    float subMix = 0.5f;             // Clean sub-oscillator mix (0.0 to 1.0)
    float lfoRateHz = 2.5f;          // Filter LFO modulation speed
    float lfoDepth = 400.0f;         // LFO modulation depth (Hz)
    char vowelFormant = 'O';         // 'A', 'E', 'O', 'U'
    float spread = 0.75f;            // Stereo spread (0.0 to 1.0)
    float morph = 0.5f;              // Formant morph (0.0 to 1.0)
    float octave = 0.0f;             // Octave shift (-2 to +2)
    float attack = 0.008f;           // Attack (seconds)
    float decay = 0.45f;             // Decay (seconds)
    float sustain = 0.85f;           // Sustain (0.0 to 1.0)
    float release = 0.12f;           // Release (seconds)

    // Milestone 1 (Phase 4 Creative DSP) Parameters:
    float crossoverLowHz = 250.0f;       // 3-band LR4 low crossover (Hz)
    float crossoverHighHz = 2800.0f;     // 3-band LR4 high crossover (Hz)
    float foldDrive = 1.0f;              // Chebyshev wavefolder drive multiplier
    float foldMorph = 0.0f;              // Chebyshev wavefolder morph (0.0 = bypass, 1.0 = wet)
    float foldBias = 0.0f;               // Chebyshev wavefolder DC bias
    int oversamplingFactor = 4;          // OPT-005: 1 (off), 2 (2x), or 4 (4x) zero-alloc oversampling on non-linear stages
    float formantX = 0.5f;               // 2D Formant Pad X (0 = Back/Deep, 1 = Front/Bright)
    float formantY = 0.5f;               // 2D Formant Pad Y (0 = Close, 1 = Open)
    float formantResonanceBoost = 1.0f;  // Formant Q scaling factor
    bool enableCrossoverMatrix = true;   // 3-band crossover processing enable
    bool enableFormantPad = true;        // 2D Formant Pad enable
};

/**
 * @brief High-performance C++ JUCE DSP Neurofunk Reese Bass Voice
 * Multi-Saw unison, vowel-formant dual SVF filtering, 3-band Linkwitz-Riley crossover matrix,
 * 2D Formant Pad, Chebyshev wavefolder, and non-linear saturation
 */
class NeuroReeseVoice : public juce::SynthesiserVoice
{
public:
    NeuroReeseVoice() = default;

    bool canPlaySound(juce::SynthesiserSound* sound) override
    {
        return sound != nullptr;
    }

    void startNote(int midiNoteNumber, float velocity, juce::SynthesiserSound*, int /*currentPitchWheelPosition*/) override
    {
        const bool wasActive = isVoiceActive();
        noteVelocity = velocity;
        currentMidiNote = midiNoteNumber;
        const int shiftedNote = midiNoteNumber + static_cast<int>(currentParams.octave) * 12;
        baseFrequency = static_cast<float>(juce::MidiMessage::getMidiNoteInHertz(juce::jlimit(0, 127, shiftedNote)));

        if (!wasActive)
        {
            filterFormant1.reset();
            filterFormant2.reset();
            crossover.reset();
            formantPad.reset();
        }
        onsetFadeSamplesRemaining = kOnsetFadeSamples;

        // 3-Oscillator Unison: Center, Detuned Left (-), Detuned Right (+)
        const float effDetune = juce::jlimit(0.0f, 100.0f, currentParams.detuneCents + modDetune * 25.0f);
        const float detuneRatio = std::exp2f((effDetune / 100.0f) / 12.0f);
        const float invSr = 1.0f / std::max(1.0f, sampleRate);
        incCenter = baseFrequency * invSr;
        incLeft = (baseFrequency / detuneRatio) * invSr;
        incRight = (baseFrequency * detuneRatio) * invSr;
        incSub = (baseFrequency * 0.5f) * invSr;

        phaseCenter = 0.0f;
        phaseLeft = 0.0f;
        phaseRight = 0.0f;
        phaseSub = 0.0f;

        adsr.noteOn();
        lfoPhase = 0.0f;
        mpePitchBendRatio = 1.0f;
        mpeTimbreMod = 0.0f;
        mpePressureMod = 0.0f;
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
        }
    }

    bool isVoiceActive() const override
    {
        return juce::SynthesiserVoice::isVoiceActive() || adsr.isActive();
    }

    // STD-001: Zero-alloc MPE & MIDI 2.0 per-note expression handlers
    void pitchWheelMoved(int newPitchWheelValue) override
    {
        const float norm = (static_cast<float>(newPitchWheelValue) - 8192.0f) / 8192.0f;
        const float bendSemitones = juce::jlimit(-1.0f, 1.0f, norm) * 12.0f; // +/- 12 semitones MPE pitch glide
        mpePitchBendRatio = std::exp2f(bendSemitones / 12.0f);
    }

    void controllerMoved(int controllerNumber, int newControllerValue) override
    {
        const float norm = juce::jlimit(0.0f, 1.0f, static_cast<float>(newControllerValue) / 127.0f);
        if (controllerNumber == 74) // MPE Y-axis Timbre / Slide (CC74)
            mpeTimbreMod = norm;
        else if (controllerNumber == 1 || controllerNumber == 11) // ModWheel / Expression
            mpePressureMod = norm;
    }

    void aftertouchChanged(int newAftertouchValue) override
    {
        mpePressureMod = juce::jlimit(0.0f, 1.0f, static_cast<float>(newAftertouchValue) / 127.0f);
    }

    void prepare(const juce::dsp::ProcessSpec& spec)
    {
        sampleRate = static_cast<float>(spec.sampleRate);
        const float invSr = 1.0f / std::max(1.0f, sampleRate);
        incCenter = baseFrequency * invSr;
        incLeft = incCenter;
        incRight = incCenter;
        incSub = incCenter * 0.5f;

        // Dual State Variable Filters for Vowel Formants
        filterFormant1.prepare(spec);
        filterFormant1.setType(juce::dsp::StateVariableTPTFilterType::bandpass);

        filterFormant2.prepare(spec);
        filterFormant2.setType(juce::dsp::StateVariableTPTFilterType::lowpass);

        // Volume Envelope
        adsr.setSampleRate(sampleRate);
        juce::ADSR::Parameters envParams;
        envParams.attack = currentParams.attack;
        envParams.decay = currentParams.decay;
        envParams.sustain = currentParams.sustain;
        envParams.release = currentParams.release;
        adsr.setParameters(envParams);

        // Milestone 1 DSP modules preparation
        crossover.prepare(spec.sampleRate);
        crossover.setCrossoverFrequencies(currentParams.crossoverLowHz, currentParams.crossoverHighHz);
        formantPad.prepare(spec.sampleRate);
        formantPad.setCoordinates(currentParams.formantX, currentParams.formantY, currentParams.formantResonanceBoost);
        wavefolder.setParameters(currentParams.foldDrive, currentParams.foldMorph, currentParams.foldBias);
        hasAppliedParams = true;
    }

    void setParameters(const NeuroReeseParams& params) noexcept
    {
        const bool envChanged = !hasAppliedParams
            || std::abs(params.attack - currentParams.attack) > 1.0e-5f
            || std::abs(params.decay - currentParams.decay) > 1.0e-5f
            || std::abs(params.sustain - currentParams.sustain) > 1.0e-5f
            || std::abs(params.release - currentParams.release) > 1.0e-5f;
        const bool xoverChanged = !hasAppliedParams
            || std::abs(params.crossoverLowHz - currentParams.crossoverLowHz) > 0.05f
            || std::abs(params.crossoverHighHz - currentParams.crossoverHighHz) > 0.05f;
        const bool padChanged = !hasAppliedParams
            || std::abs(params.formantX - currentParams.formantX) > 1.0e-4f
            || std::abs(params.formantY - currentParams.formantY) > 1.0e-4f
            || std::abs(params.formantResonanceBoost - currentParams.formantResonanceBoost) > 1.0e-4f;
        const bool foldChanged = !hasAppliedParams
            || std::abs(params.foldDrive - currentParams.foldDrive) > 1.0e-4f
            || std::abs(params.foldMorph - currentParams.foldMorph) > 1.0e-4f
            || std::abs(params.foldBias - currentParams.foldBias) > 1.0e-4f;

        currentParams = params;
        hasAppliedParams = true;

        if (envChanged)
        {
            juce::ADSR::Parameters env;
            env.attack = juce::jlimit(0.001f, 1.0f, params.attack);
            env.decay = juce::jlimit(0.01f, 3.0f, params.decay);
            env.sustain = juce::jlimit(0.0f, 1.0f, params.sustain);
            env.release = juce::jlimit(0.01f, 3.0f, params.release);
            adsr.setParameters(env);
        }

        if (xoverChanged)
            crossover.setCrossoverFrequencies(currentParams.crossoverLowHz, currentParams.crossoverHighHz);
        if (padChanged)
            formantPad.setCoordinates(currentParams.formantX, currentParams.formantY, currentParams.formantResonanceBoost);
        if (foldChanged)
            wavefolder.setParameters(currentParams.foldDrive, currentParams.foldMorph, currentParams.foldBias);
    }

    const NeuroReeseParams& getParameters() const noexcept
    {
        return currentParams;
    }

    void setModulation(float cutoff, float res, float detune, float drive, float subLevel,
                       float foldDriveMod = 0.0f, float foldMorphMod = 0.0f,
                       float formantXMod = 0.0f, float formantYMod = 0.0f) noexcept
    {
        modCutoff = cutoff;
        modResonance = res;
        modDetune = detune;
        modDrive = drive;
        modSubLevel = subLevel;
        modFoldDrive = foldDriveMod;
        modFoldMorph = foldMorphMod;
        modFormantX = formantXMod;
        modFormantY = formantYMod;
    }

    void renderNextBlock(juce::AudioBuffer<float>& outputBuffer, int startSample, int numSamples) override
    {
        if (!isVoiceActive())
            return;

        // Dynamic Detune + MPE Pitch Bend Update (zero-alloc)
        const float effFreq = baseFrequency * mpePitchBendRatio;
        const float effDetune = juce::jlimit(0.0f, 100.0f, currentParams.detuneCents + modDetune * 25.0f);
        const float detuneRatio = std::exp2f((effDetune / 100.0f) / 12.0f);
        const float invSr = 1.0f / std::max(1.0f, sampleRate);
        incCenter = effFreq * invSr;
        incLeft = (effFreq / detuneRatio) * invSr;
        incRight = (effFreq * detuneRatio) * invSr;
        incSub = (effFreq * 0.5f) * invSr;

        const float effSubMix = juce::jlimit(0.0f, 1.0f, currentParams.subMix + modSubLevel);
        const float effDrive = std::max(0.1f, currentParams.drive + (modDrive + mpePressureMod * 0.8f) * 2.0f);

        // Effective parameters for M1 DSP modules
        const float baseFoldDrive = (currentParams.foldDrive > 1.0f || currentParams.foldMorph > 0.0f)
                                        ? currentParams.foldDrive
                                        : currentParams.drive;
        const float baseFoldMorph = (currentParams.foldMorph > 0.0f)
                                        ? currentParams.foldMorph
                                        : std::clamp((currentParams.drive - 1.0f) / 9.0f, 0.0f, 1.0f);
        const float effFoldDrive = std::max(0.1f, baseFoldDrive + modFoldDrive * 4.0f);
        const float effFoldMorph = std::clamp(baseFoldMorph + modFoldMorph, 0.0f, 1.0f);
        wavefolder.setParameters(effFoldDrive, effFoldMorph, currentParams.foldBias);

        const float effFormantX = std::clamp(currentParams.formantX + modFormantX, 0.0f, 1.0f);
        const float effFormantY = std::clamp(currentParams.formantY + modFormantY, 0.0f, 1.0f);
        formantPad.setCoordinates(effFormantX, effFormantY, currentParams.formantResonanceBoost);

        // Hoist per-block modulation math outside the per-sample loop (incl. MPE CC74 Timbre)
        const float octMod = (modCutoff + mpeTimbreMod * 0.6f) * 3.5f; // +/- 3.5 octaves
        const float cutoffOctScale = std::exp2f(octMod);
        const float baseModulatedCutoff = currentParams.cutoffHz * cutoffOctScale;
        const float effRes = juce::jlimit(0.5f, 10.0f, currentParams.resonance + modResonance * 3.0f);
        const float effRes2 = juce::jlimit(0.1f, 10.0f, effRes * 0.7f);
        filterFormant1.setResonance(effRes);
        filterFormant2.setResonance(effRes2);

        const float leftWeight = 0.5f + 0.5f * currentParams.spread;
        const float rightWeight = 0.5f - 0.5f * currentParams.spread;
        const float lfoPhaseInc = currentParams.lfoRateHz * invSr;
        const int numOutChannels = outputBuffer.getNumChannels();
        if (numOutChannels <= 0)
            return;
        float* const outL = outputBuffer.getWritePointer(0) + startSample;
        float* const outR = (numOutChannels > 1) ? (outputBuffer.getWritePointer(1) + startSample) : nullptr;
        const float morphWet = currentParams.morph;
        const float morphDry = 1.0f - morphWet;

        for (int sample = 0; sample < numSamples; ++sample)
        {
            const float envVal = adsr.getNextSample();
            if (envVal <= 0.0001f && !adsr.isActive())
            {
                clearCurrentNote();
                break;
            }

            // 1. Unison PolyBLEP Saw & Sub Generation
            phaseCenter += incCenter; if (phaseCenter >= 1.0f) phaseCenter -= 1.0f;
            phaseLeft += incLeft;     if (phaseLeft >= 1.0f)   phaseLeft -= 1.0f;
            phaseRight += incRight;   if (phaseRight >= 1.0f)  phaseRight -= 1.0f;
            phaseSub += incSub;       if (phaseSub >= 1.0f)    phaseSub -= 1.0f;

            const float sCenter = NeuroMod::DSP::FastMath::sawPolyBlep(phaseCenter, incCenter);
            const float sLeft = NeuroMod::DSP::FastMath::sawPolyBlep(phaseLeft, incLeft);
            const float sRight = NeuroMod::DSP::FastMath::sawPolyBlep(phaseRight, incRight);
            const float sSub = NeuroMod::DSP::FastMath::sinPhase01(phaseSub) * effSubMix;

            // Stereo sum with spread
            float sampleL = (sCenter * 0.4f + sLeft * leftWeight + sRight * rightWeight) + sSub;
            float sampleR = (sCenter * 0.4f + sRight * leftWeight + sLeft * rightWeight) + sSub;

            // 2. LFO Modulation (32-sample control rate via lookup sine)
            if ((sample & 31) == 0)
            {
                const float lfoMod = NeuroMod::DSP::FastMath::sinPhase01(lfoPhase) * currentParams.lfoDepth;
                const float effCutoff = juce::jlimit(40.0f, 16000.0f, baseModulatedCutoff + lfoMod);
                filterFormant1.setCutoffFrequency(effCutoff);
                filterFormant2.setCutoffFrequency(juce::jlimit(40.0f, 18000.0f, effCutoff * 1.8f));
            }
            lfoPhase += lfoPhaseInc;
            if (lfoPhase >= 1.0f)
                lfoPhase -= 1.0f;

            // 3. Filter Processing (Formant shaping)
            sampleL = filterFormant1.processSample(0, sampleL) + filterFormant2.processSample(0, sampleL) * 0.5f;
            sampleR = filterFormant1.processSample(1, sampleR) + filterFormant2.processSample(1, sampleR) * 0.5f;

            // 4. Milestone 1 DSP: 3-Band Linkwitz-Riley Crossover + 2D Formant Pad + Chebyshev Wavefolder
            if (currentParams.enableCrossoverMatrix)
            {
                float lowL = 0.0f, lowR = 0.0f;
                float midL = 0.0f, midR = 0.0f;
                float highL = 0.0f, highR = 0.0f;

                crossover.processSample(sampleL, sampleR, lowL, lowR, midL, midR, highL, highR);

                if (currentParams.enableFormantPad || morphWet > 0.0f)
                {
                    float padMidL = 0.0f, padMidR = 0.0f;
                    formantPad.processSample(midL, midR, padMidL, padMidR);
                    midL = morphDry * midL + morphWet * padMidL;
                    midR = morphDry * midR + morphWet * padMidR;
                }

                midL = (currentParams.oversamplingFactor >= 4) ? wavefolder.processSample4x(midL, 0) : wavefolder.processSample(midL);
                midR = (currentParams.oversamplingFactor >= 4) ? wavefolder.processSample4x(midR, 1) : wavefolder.processSample(midR);

                sampleL = lowL + midL + highL;
                sampleR = lowR + midR + highR;
            }
            else
            {
                if (currentParams.enableFormantPad)
                {
                    float padL = 0.0f, padR = 0.0f;
                    formantPad.processSample(sampleL, sampleR, padL, padR);
                    sampleL = morphDry * sampleL + morphWet * padL;
                    sampleR = morphDry * sampleR + morphWet * padR;
                }

                if (currentParams.foldMorph > 0.0f)
                {
                    sampleL = (currentParams.oversamplingFactor >= 4) ? wavefolder.processSample4x(sampleL, 0) : wavefolder.processSample(sampleL);
                    sampleR = (currentParams.oversamplingFactor >= 4) ? wavefolder.processSample4x(sampleR, 1) : wavefolder.processSample(sampleR);
                }
            }

            // 5. OPT-005: Zero-Alloc 2x/4x Oversampled Fast Pade Tanh Saturation (alias-free neuro distortion)
            const int osFactor = std::max(1, std::min(4, currentParams.oversamplingFactor));
            if (osFactor > 1)
            {
                const float prevL = satPrevIn[0];
                const float prevR = satPrevIn[1];
                satPrevIn[0] = sampleL;
                satPrevIn[1] = sampleR;
                const float invOs = 1.0f / static_cast<float>(osFactor);
                constexpr float aaCoeff = 0.54f;
                float l1 = satLp1[0], l2 = satLp2[0];
                float r1 = satLp1[1], r2 = satLp2[1];
                for (int k = 1; k <= osFactor; ++k)
                {
                    const float t = static_cast<float>(k) * invOs;
                    const float upL = prevL + (sampleL - prevL) * t;
                    const float upR = prevR + (sampleR - prevR) * t;
                    const float nlL = NeuroMod::DSP::FastMath::fastTanh(upL * effDrive);
                    const float nlR = NeuroMod::DSP::FastMath::fastTanh(upR * effDrive);
                    l1 += aaCoeff * (nlL - l1);
                    l2 += aaCoeff * (l1 - l2);
                    r1 += aaCoeff * (nlR - r1);
                    r2 += aaCoeff * (r1 - r2);
                }
                satLp1[0] = l1; satLp2[0] = l2;
                satLp1[1] = r1; satLp2[1] = r2;
                sampleL = l2;
                sampleR = r2;
            }
            else
            {
                sampleL = NeuroMod::DSP::FastMath::fastTanh(sampleL * effDrive);
                sampleR = NeuroMod::DSP::FastMath::fastTanh(sampleR * effDrive);
            }

            // 6. Final Output Stage with Velocity, Envelope, and 32-sample Anti-Click Onset Fade
            float onsetScale = 1.0f;
            if (onsetFadeSamplesRemaining > 0)
            {
                onsetScale = static_cast<float>(kOnsetFadeSamples - onsetFadeSamplesRemaining + 1)
                           / static_cast<float>(kOnsetFadeSamples);
                --onsetFadeSamplesRemaining;
            }
            const float gain = envVal * noteVelocity * 0.4f * onsetScale;
            outL[sample] += sampleL * gain;
            if (outR != nullptr)
                outR[sample] += sampleR * gain;
        }
    }

    // Direct DSP component accessors
    DSGNRG::DSP::LinkwitzRileyCrossover3Band& getCrossover() noexcept { return crossover; }
    const DSGNRG::DSP::LinkwitzRileyCrossover3Band& getCrossover() const noexcept { return crossover; }

    DSGNRG::DSP::ChebyshevWavefolder& getWavefolder() noexcept { return wavefolder; }
    const DSGNRG::DSP::ChebyshevWavefolder& getWavefolder() const noexcept { return wavefolder; }

    DSGNRG::DSP::FormantPad2D& getFormantPad() noexcept { return formantPad; }
    const DSGNRG::DSP::FormantPad2D& getFormantPad() const noexcept { return formantPad; }

private:
    float sampleRate = 44100.0f;
    float noteVelocity = 0.0f;
    int currentMidiNote = -1;
    float baseFrequency = 110.0f;
    float lfoPhase = 0.0f;

    float modCutoff = 0.0f;
    float modResonance = 0.0f;
    float modDetune = 0.0f;
    float modDrive = 0.0f;
    float modSubLevel = 0.0f;
    float modFoldDrive = 0.0f;
    float modFoldMorph = 0.0f;
    float modFormantX = 0.0f;
    float modFormantY = 0.0f;
    float mpePitchBendRatio = 1.0f;
    float mpeTimbreMod = 0.0f;
    float mpePressureMod = 0.0f;

    NeuroReeseParams currentParams;

    // DSP Components
    float phaseCenter = 0.0f;
    float phaseLeft = 0.0f;
    float phaseRight = 0.0f;
    float phaseSub = 0.0f;
    float incCenter = 0.0f;
    float incLeft = 0.0f;
    float incRight = 0.0f;
    float incSub = 0.0f;
    bool hasAppliedParams = false;
    static constexpr int kOnsetFadeSamples = 32;
    int onsetFadeSamplesRemaining = 0;

    juce::dsp::StateVariableTPTFilter<float> filterFormant1;
    juce::dsp::StateVariableTPTFilter<float> filterFormant2;

    juce::ADSR adsr;

    // Milestone 1 (Phase 4 Creative DSP) Components
    DSGNRG::DSP::LinkwitzRileyCrossover3Band crossover;
    DSGNRG::DSP::ChebyshevWavefolder wavefolder;
    float satPrevIn[2] = { 0.0f, 0.0f };
    float satLp1[2] = { 0.0f, 0.0f };
    float satLp2[2] = { 0.0f, 0.0f };
    DSGNRG::DSP::FormantPad2D formantPad;
};

/**
 * @brief Sound definition required by JUCE Synthesiser
 */
class NeuroReeseSound : public juce::SynthesiserSound
{
public:
    bool appliesToNote(int /*midiNoteNumber*/) override { return true; }
    bool appliesToChannel(int midiChannel) override { return midiChannel == 2; }
};

} // namespace DSGNRG::Synth
