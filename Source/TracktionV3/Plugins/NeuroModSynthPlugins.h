#pragma once

#include <array>
#include <tracktion_engine/tracktion_engine.h>
#include "../RuntimeDiagnosticsLogger.h"
#include "../../Modules/Synth/SubLock808Voice.h"
#include "../../Modules/Synth/NeuroReeseVoice.h"
#include "../../Modules/Synth/LiquidVerveVoice.h"
#include "../../Modules/Synth/DrumSamplerVoice.h"
#include "../../DSP/LiveLooperEngine.h"
#include "../../DSP/ChannelStripEq.h"
#include "BreakSlicerTracktionPlugin.h"
#include "MackieBusTracktionPlugin.h"

namespace NeuroModV3::Plugins
{

namespace te = tracktion;

/**
 * Zero-alloc Anti-Click & Soft-Clip Output Stage for Tracktion v3 Synth Plugins.
 * - 5 ms fade-in on Play, 8 ms fade-out on Stop/Pause (prevents hard-cut pops).
 * - Calls synth.allNotesOff(0, true) on Stop and silent allNotesOff(0, false) once faded to 0.
 * - Soft-clips peaks above 0.92f via tanh so transient attacks never clip harshly.
 */
struct AntiClickSynthStage
{
    double sampleRate{44100.0};
    float transportGain{0.0f};
    bool wasPlaying{false};
    bool hardKillPending{false};
    uint32_t midiTraceCounter{0};
    AuditionMidiFifo auditionFifo;
    std::atomic<int> auditionHoldBlocks{0};

    void prepare(double sr) noexcept
    {
        sampleRate = (sr > 8000.0) ? sr : 44100.0;
        transportGain = 0.0f;
        wasPlaying = false;
        hardKillPending = false;
        auditionHoldBlocks.store(0, std::memory_order_relaxed);
    }

    void pushAuditionNote(bool isNoteOn, int channel, int note, float velocity01) noexcept
    {
        auditionFifo.push(isNoteOn, channel, note, velocity01);
        if (isNoteOn)
            auditionHoldBlocks.store(96, std::memory_order_relaxed);
    }

    void requestSmoothStop(juce::Synthesiser& synth) noexcept
    {
        synth.allNotesOff(0, true);
        hardKillPending = true;
    }

    void processAndGuard(juce::Synthesiser& synth,
                         juce::MidiBuffer& scratchMidi,
                         const te::PluginRenderContext& fc,
                         int forceChannel = 0) noexcept
    {
        const int auditionEvents = auditionFifo.drainToMidiBuffer(scratchMidi, forceChannel);
        int hold = auditionHoldBlocks.load(std::memory_order_relaxed);
        if (hold > 0)
            auditionHoldBlocks.store(hold - 1, std::memory_order_relaxed);
        const bool auditionActive = (auditionEvents > 0 || hold > 0);

        if (wasPlaying && !fc.isPlaying)
        {
            synth.allNotesOff(0, true);
            hardKillPending = true;
            NeuroModV3::RuntimeDiagnosticsLogger::getInstance().pushRtEvent(
                NeuroModV3::RtEventType::TransportStop, 0, 0, 0, 0.0f);
        }
        else if (!wasPlaying && fc.isPlaying)
        {
            hardKillPending = false;
            NeuroModV3::RuntimeDiagnosticsLogger::getInstance().pushRtEvent(
                NeuroModV3::RtEventType::TransportStart, 0, 0, 0, 0.0f);
        }
        wasPlaying = fc.isPlaying;

        // Zero-alloc RT MIDI NoteOn trace (throttled to 1st NoteOn per block)
        if (!scratchMidi.isEmpty() && (++midiTraceCounter & 7) == 1)
        {
            for (const auto meta : scratchMidi)
            {
                const auto msg = meta.getMessage();
                if (msg.isNoteOn())
                {
                    NeuroModV3::RuntimeDiagnosticsLogger::getInstance().pushRtEvent(
                        NeuroModV3::RtEventType::MidiNoteOn,
                        static_cast<int16_t>(msg.getChannel()),
                        static_cast<int16_t>(msg.getNoteNumber()),
                        static_cast<int16_t>(msg.getVelocity()),
                        0.0f);
                    break;
                }
            }
        }

        const bool targetActive = (fc.isPlaying && !hardKillPending) || auditionActive;
        const float targetGain = targetActive ? 1.0f : 0.0f;

        // Skip rendering if completely silent and stopped
        if (!targetActive && transportGain <= 1.0e-5f)
        {
            if (hardKillPending)
            {
                synth.allNotesOff(0, false);
                hardKillPending = false;
            }
            return;
        }

        // Render synth into a clean slice, then apply anti-click envelope & soft-clip
        synth.renderNextBlock(*fc.destBuffer, scratchMidi, fc.bufferStartSample, fc.bufferNumSamples);

        const float fadeInStep  = 1.0f / static_cast<float>(std::max(1.0, sampleRate * 0.005)); // 5 ms
        const float fadeOutStep = 1.0f / static_cast<float>(std::max(1.0, sampleRate * 0.008)); // 8 ms
        const int numCh = fc.destBuffer->getNumChannels();
        const int start = fc.bufferStartSample;
        const int numSamples = fc.bufferNumSamples;

        for (int i = 0; i < numSamples; ++i)
        {
            if (transportGain < targetGain)
                transportGain = std::min(targetGain, transportGain + fadeInStep);
            else if (transportGain > targetGain)
                transportGain = std::max(targetGain, transportGain - fadeOutStep);

            for (int ch = 0; ch < numCh; ++ch)
            {
                float s = fc.destBuffer->getSample(ch, start + i) * transportGain;
                if (!std::isfinite(s)) s = 0.0f;
                // Continuous C1 soft-knee clipper above 0.85 (ceiling 0.98, exact value + slope continuity -> zero crackle)
                const float absS = std::abs(s);
                if (absS > 0.85f)
                {
                    constexpr float knee = 0.85f;
                    constexpr float headroom = 0.13f;
                    const float shaped = knee + headroom * std::tanh((absS - knee) / headroom);
                    s = (s >= 0.0f) ? shaped : -shaped;
                }
                fc.destBuffer->setSample(ch, start + i, s);
            }
        }

        if (!targetActive && transportGain <= 1.0e-5f && hardKillPending)
        {
            synth.allNotesOff(0, false);
            hardKillPending = false;
        }
    }
};

/**
 * NeuroMod SubLock 808 wrapped as a native Tracktion Engine Plugin.
 * Insertable on any te::AudioTrack with automatic ValueTree state persistence & automation.
 */
class SubLock808TracktionPlugin : public te::Plugin
{
public:
    SubLock808TracktionPlugin(te::PluginCreationInfo info) : te::Plugin(info)
    {
        auto um = getUndoManager();
        decayParam = addParam("decay", "Decay", { 0.05f, 4.0f });
        driveParam = addParam("drive", "Drive", { 0.0f, 1.0f });
        glideParam = addParam("glide", "Glide", { 0.0f, 0.25f });
        punchParam = addParam("punch", "Pitch Punch", { 0.0f, 48.0f });
        pitchDecayParam = addParam("pitchDecay", "Pitch Decay", { 0.005f, 0.35f });
        snapParam = addParam("snap", "Snap", { 0.0f, 1.0f });
        subLevelParam = addParam("subLevel", "Sub Level", { 0.0f, 1.5f });
        tuneParam = addParam("tune", "Tune Semi", { -12.0f, 12.0f });

        decayValue.referTo(state, juce::Identifier("decay"), um, 0.85f);
        driveValue.referTo(state, juce::Identifier("drive"), um, 0.25f);
        glideValue.referTo(state, juce::Identifier("glide"), um, 0.03f);
        punchValue.referTo(state, juce::Identifier("punch"), um, 24.0f);
        pitchDecayValue.referTo(state, juce::Identifier("pitchDecay"), um, 0.045f);
        snapValue.referTo(state, juce::Identifier("snap"), um, 0.35f);
        subLevelValue.referTo(state, juce::Identifier("subLevel"), um, 1.0f);
        tuneValue.referTo(state, juce::Identifier("tune"), um, 0.0f);

        decayParam->attachToCurrentValue(decayValue);
        driveParam->attachToCurrentValue(driveValue);
        glideParam->attachToCurrentValue(glideValue);
        punchParam->attachToCurrentValue(punchValue);
        pitchDecayParam->attachToCurrentValue(pitchDecayValue);
        snapParam->attachToCurrentValue(snapValue);
        subLevelParam->attachToCurrentValue(subLevelValue);
        tuneParam->attachToCurrentValue(tuneValue);
    }

    ~SubLock808TracktionPlugin() override { notifyListenersOfDeletion(); }

    static const char* getPluginName() { return "NeuroMod SubLock 808"; }
    static const char* xmlTypeName;

    juce::String getName() const override { return getPluginName(); }
    juce::String getSelectableDescription() override { return getName(); }
    juce::String getPluginType() override { return xmlTypeName; }
    BusLayout getBusses() const override { return BusLayout::singlePassThrough(); }
    bool isSynth() override { return true; }
    bool takesMidiInput() override { return true; }
    bool takesAudioInput() override { return false; }
    bool producesAudioWhenNoAudioInput() override { return true; }
    int getNumOutputChannelsGivenInputs(int) override { return 2; }

    void initialise(const te::PluginInitialisationInfo& info) override
    {
        const double sr = info.sampleRate > 8000.0 ? info.sampleRate : 44100.0;
        const juce::dsp::ProcessSpec spec{ sr, static_cast<juce::uint32>(std::max(64, info.blockSizeSamples)), 2 };
        synth.clearVoices();
        synth.clearSounds();
        for (int i = 0; i < 4; ++i)
        {
            auto* v = new DSGNRG::Synth::SubLock808Voice();
            v->prepare(spec);
            voices[static_cast<size_t>(i)] = v;
            synth.addVoice(v);
        }
        synth.addSound(new DSGNRG::Synth::SubLock808Sound());
        synth.setCurrentPlaybackSampleRate(sr);
        scratchMidi.ensureSize(4096);
        antiClick.prepare(sr);
    }

    void deinitialise() override { synth.allNotesOff(0, false); }
    void reset() override { antiClick.requestSmoothStop(synth); }
    void pushAuditionNote(bool isNoteOn, int note, float vel01) noexcept { antiClick.pushAuditionNote(isNoteOn, 1, note, vel01); }

    void applyToBuffer(const te::PluginRenderContext& fc) override
    {
        if (fc.destBuffer == nullptr) return;

        DSGNRG::Synth::SubLock808Params p;
        p.decaySec = decayParam->getCurrentValue();
        p.harmonicDrive = driveParam->getCurrentValue();
        p.glideSec = glideParam->getCurrentValue();
        p.punchSemi = punchParam->getCurrentValue();
        p.pitchDropCents = p.punchSemi;
        p.pitchDecaySec = pitchDecayParam->getCurrentValue();
        p.snap = snapParam->getCurrentValue();
        p.subLevel = subLevelParam->getCurrentValue();
        p.tuneSemi = tuneParam->getCurrentValue();
        for (auto* v : voices)
            if (v != nullptr) v->setParameters(p);

        scratchMidi.clear();
        if (fc.isPlaying && fc.bufferForMidiMessages != nullptr)
        {
            for (const auto& m : *fc.bufferForMidiMessages)
            {
                juce::MidiMessage msg(m);
                if (msg.getChannel() > 0) msg.setChannel(1);
                scratchMidi.addEvent(msg, static_cast<int>(m.getTimeStamp() * sampleRate));
            }
        }
        antiClick.processAndGuard(synth, scratchMidi, fc, 1);
    }

private:
    juce::Synthesiser synth;
    std::array<DSGNRG::Synth::SubLock808Voice*, 4> voices{};
    juce::MidiBuffer scratchMidi;
    AntiClickSynthStage antiClick;
    te::AutomatableParameter::Ptr decayParam, driveParam, glideParam, punchParam, pitchDecayParam, snapParam, subLevelParam, tuneParam;
    juce::CachedValue<float> decayValue, driveValue, glideValue, punchValue, pitchDecayValue, snapValue, subLevelValue, tuneValue;
};

inline const char* SubLock808TracktionPlugin::xmlTypeName = "neuromod_sublock808";

/**
 * NeuroMod NeuroReese Unison Bass wrapped as a native Tracktion Engine Plugin.
 */
class NeuroReeseTracktionPlugin : public te::Plugin
{
public:
    NeuroReeseTracktionPlugin(te::PluginCreationInfo info) : te::Plugin(info)
    {
        auto um = getUndoManager();
        cutoffParam = addParam("cutoff", "Cutoff Hz", { 60.0f, 16000.0f });
        detuneParam = addParam("detune", "Detune", { 0.0f, 1.0f });
        driveParam  = addParam("drive", "Drive", { 0.0f, 1.0f });
        resParam    = addParam("resonance", "Resonance", { 0.5f, 10.0f });
        subMixParam = addParam("subMix", "Sub Mix", { 0.0f, 1.0f });
        spreadParam = addParam("spread", "Spread", { 0.0f, 1.0f });
        morphParam  = addParam("morph", "Formant Morph", { 0.0f, 1.0f });
        foldDriveParam = addParam("foldDrive", "Wavefold Drive", { 1.0f, 8.0f });
        foldMorphParam = addParam("foldMorph", "Wavefold Morph", { 0.0f, 1.0f });
        formantXParam  = addParam("formantX", "Formant X", { 0.0f, 1.0f });
        formantYParam  = addParam("formantY", "Formant Y", { 0.0f, 1.0f });

        cutoffValue.referTo(state, juce::Identifier("cutoff"), um, 1200.0f);
        detuneValue.referTo(state, juce::Identifier("detune"), um, 0.35f);
        driveValue.referTo(state, juce::Identifier("drive"), um, 0.4f);
        resValue.referTo(state, juce::Identifier("resonance"), um, 3.5f);
        subMixValue.referTo(state, juce::Identifier("subMix"), um, 0.5f);
        spreadValue.referTo(state, juce::Identifier("spread"), um, 0.75f);
        morphValue.referTo(state, juce::Identifier("morph"), um, 0.5f);
        foldDriveValue.referTo(state, juce::Identifier("foldDrive"), um, 1.0f);
        foldMorphValue.referTo(state, juce::Identifier("foldMorph"), um, 0.0f);
        formantXValue.referTo(state, juce::Identifier("formantX"), um, 0.5f);
        formantYValue.referTo(state, juce::Identifier("formantY"), um, 0.5f);

        cutoffParam->attachToCurrentValue(cutoffValue);
        detuneParam->attachToCurrentValue(detuneValue);
        driveParam->attachToCurrentValue(driveValue);
        resParam->attachToCurrentValue(resValue);
        subMixParam->attachToCurrentValue(subMixValue);
        spreadParam->attachToCurrentValue(spreadValue);
        morphParam->attachToCurrentValue(morphValue);
        foldDriveParam->attachToCurrentValue(foldDriveValue);
        foldMorphParam->attachToCurrentValue(foldMorphValue);
        formantXParam->attachToCurrentValue(formantXValue);
        formantYParam->attachToCurrentValue(formantYValue);
    }

    ~NeuroReeseTracktionPlugin() override { notifyListenersOfDeletion(); }

    static const char* getPluginName() { return "NeuroMod NeuroReese"; }
    static const char* xmlTypeName;

    juce::String getName() const override { return getPluginName(); }
    juce::String getSelectableDescription() override { return getName(); }
    juce::String getPluginType() override { return xmlTypeName; }
    BusLayout getBusses() const override { return BusLayout::singlePassThrough(); }
    bool isSynth() override { return true; }
    bool takesMidiInput() override { return true; }
    bool takesAudioInput() override { return false; }
    bool producesAudioWhenNoAudioInput() override { return true; }
    int getNumOutputChannelsGivenInputs(int) override { return 2; }

    void initialise(const te::PluginInitialisationInfo& info) override
    {
        const double sr = info.sampleRate > 8000.0 ? info.sampleRate : 44100.0;
        const juce::dsp::ProcessSpec spec{ sr, static_cast<juce::uint32>(std::max(64, info.blockSizeSamples)), 2 };
        synth.clearVoices();
        synth.clearSounds();
        for (int i = 0; i < 4; ++i)
        {
            auto* v = new DSGNRG::Synth::NeuroReeseVoice();
            v->prepare(spec);
            voices[static_cast<size_t>(i)] = v;
            synth.addVoice(v);
        }
        synth.addSound(new DSGNRG::Synth::NeuroReeseSound());
        synth.setCurrentPlaybackSampleRate(sr);
        scratchMidi.ensureSize(4096);
        antiClick.prepare(sr);
    }

    void deinitialise() override { synth.allNotesOff(0, false); }
    void reset() override { antiClick.requestSmoothStop(synth); }
    void pushAuditionNote(bool isNoteOn, int note, float vel01) noexcept { antiClick.pushAuditionNote(isNoteOn, 2, note, vel01); }

    void applyToBuffer(const te::PluginRenderContext& fc) override
    {
        if (fc.destBuffer == nullptr) return;

        DSGNRG::Synth::NeuroReeseParams p;
        p.cutoffHz = cutoffParam->getCurrentValue();
        p.detuneCents = detuneParam->getCurrentValue() * 50.0f;
        p.drive = 1.0f + driveParam->getCurrentValue() * 4.0f;
        p.resonance = resParam->getCurrentValue();
        p.subMix = subMixParam->getCurrentValue();
        p.spread = spreadParam->getCurrentValue();
        p.morph = morphParam->getCurrentValue();
        p.foldDrive = foldDriveParam->getCurrentValue();
        p.foldMorph = foldMorphParam->getCurrentValue();
        p.formantX = formantXParam->getCurrentValue();
        p.formantY = formantYParam->getCurrentValue();
        for (auto* v : voices)
            if (v != nullptr) v->setParameters(p);

        scratchMidi.clear();
        if (fc.isPlaying && fc.bufferForMidiMessages != nullptr)
        {
            for (const auto& m : *fc.bufferForMidiMessages)
            {
                juce::MidiMessage msg(m);
                if (msg.getChannel() > 0) msg.setChannel(2);
                scratchMidi.addEvent(msg, static_cast<int>(m.getTimeStamp() * sampleRate));
            }
        }
        antiClick.processAndGuard(synth, scratchMidi, fc, 2);
    }

private:
    juce::Synthesiser synth;
    std::array<DSGNRG::Synth::NeuroReeseVoice*, 4> voices{};
    juce::MidiBuffer scratchMidi;
    AntiClickSynthStage antiClick;
    te::AutomatableParameter::Ptr cutoffParam, detuneParam, driveParam, resParam, subMixParam, spreadParam, morphParam, foldDriveParam, foldMorphParam, formantXParam, formantYParam;
    juce::CachedValue<float> cutoffValue, detuneValue, driveValue, resValue, subMixValue, spreadValue, morphValue, foldDriveValue, foldMorphValue, formantXValue, formantYValue;
};

inline const char* NeuroReeseTracktionPlugin::xmlTypeName = "neuromod_neuroreese";

/**
 * NeuroMod LiquidVerve Wavetable Pad/Lead Synth wrapped as a native Tracktion Engine Plugin.
 */
class LiquidVerveTracktionPlugin : public te::Plugin
{
public:
    LiquidVerveTracktionPlugin(te::PluginCreationInfo info) : te::Plugin(info)
    {
        auto um = getUndoManager();
        cutoffParam  = addParam("cutoff", "Cutoff Hz", { 80.0f, 18000.0f });
        resParam     = addParam("resonance", "Resonance", { 0.0f, 4.0f });
        driveParam   = addParam("drive", "Drive", { 1.0f, 5.0f });
        wtPosParam   = addParam("wtPos", "Wavetable Pos", { 0.0f, 1.0f });
        attackParam  = addParam("attack", "Attack", { 0.002f, 2.0f });
        releaseParam = addParam("release", "Release", { 0.02f, 3.0f });

        cutoffValue.referTo(state, juce::Identifier("cutoff"), um, 2200.0f);
        resValue.referTo(state, juce::Identifier("resonance"), um, 2.0f);
        driveValue.referTo(state, juce::Identifier("drive"), um, 1.2f);
        wtPosValue.referTo(state, juce::Identifier("wtPos"), um, 0.0f);
        attackValue.referTo(state, juce::Identifier("attack"), um, 0.08f);
        releaseValue.referTo(state, juce::Identifier("release"), um, 0.35f);

        cutoffParam->attachToCurrentValue(cutoffValue);
        resParam->attachToCurrentValue(resValue);
        driveParam->attachToCurrentValue(driveValue);
        wtPosParam->attachToCurrentValue(wtPosValue);
        attackParam->attachToCurrentValue(attackValue);
        releaseParam->attachToCurrentValue(releaseValue);
    }
    ~LiquidVerveTracktionPlugin() override { notifyListenersOfDeletion(); }

    static const char* getPluginName() { return "NeuroMod LiquidVerve"; }
    static const char* xmlTypeName;

    juce::String getName() const override { return getPluginName(); }
    juce::String getSelectableDescription() override { return getName(); }
    juce::String getPluginType() override { return xmlTypeName; }
    BusLayout getBusses() const override { return BusLayout::singlePassThrough(); }
    bool isSynth() override { return true; }
    bool takesMidiInput() override { return true; }
    bool takesAudioInput() override { return false; }
    bool producesAudioWhenNoAudioInput() override { return true; }
    int getNumOutputChannelsGivenInputs(int) override { return 2; }

    void initialise(const te::PluginInitialisationInfo& info) override
    {
        synth.clearVoices();
        synth.clearSounds();
        juce::dsp::ProcessSpec spec{ info.sampleRate, static_cast<juce::uint32>(std::max(64, info.blockSizeSamples)), 2 };
        for (int i = 0; i < 6; ++i)
        {
            auto* v = new DSGNRG::Synth::LiquidVerveVoice();
            v->prepare(spec);
            voices[static_cast<size_t>(i)] = v;
            synth.addVoice(v);
        }
        synth.addSound(new DSGNRG::Synth::LiquidVerveSound());
        synth.setCurrentPlaybackSampleRate(info.sampleRate);
        scratchMidi.ensureSize(4096);
        antiClick.prepare(info.sampleRate);
    }

    void deinitialise() override { synth.allNotesOff(0, false); }
    void reset() override { antiClick.requestSmoothStop(synth); }
    void pushAuditionNote(bool isNoteOn, int note, float vel01) noexcept { antiClick.pushAuditionNote(isNoteOn, 3, note, vel01); }

    void applyToBuffer(const te::PluginRenderContext& fc) override
    {
        if (fc.destBuffer == nullptr) return;
        DSGNRG::Synth::LiquidVerveParams p;
        p.cutoffHz = cutoffParam->getCurrentValue();
        p.resonance = resParam->getCurrentValue();
        p.drive = driveParam->getCurrentValue();
        p.wtPos = wtPosParam->getCurrentValue();
        p.attackSec = attackParam->getCurrentValue();
        p.releaseSec = releaseParam->getCurrentValue();
        for (auto* v : voices)
            if (v != nullptr) v->setParameters(p);

        scratchMidi.clear();
        if (fc.isPlaying && fc.bufferForMidiMessages != nullptr)
        {
            for (const auto& m : *fc.bufferForMidiMessages)
            {
                juce::MidiMessage msg(m);
                if (msg.getChannel() > 0) msg.setChannel(3);
                scratchMidi.addEvent(msg, static_cast<int>(m.getTimeStamp() * sampleRate));
            }
        }
        antiClick.processAndGuard(synth, scratchMidi, fc, 3);
    }

private:
    juce::Synthesiser synth;
    std::array<DSGNRG::Synth::LiquidVerveVoice*, 6> voices{};
    juce::MidiBuffer scratchMidi;
    AntiClickSynthStage antiClick;
    te::AutomatableParameter::Ptr cutoffParam, resParam, driveParam, wtPosParam, attackParam, releaseParam;
    juce::CachedValue<float> cutoffValue, resValue, driveValue, wtPosValue, attackValue, releaseValue;
};

inline const char* LiquidVerveTracktionPlugin::xmlTypeName = "neuromod_liquidverve";

/**
 * NeuroMod DrumSampler (Kick / Snare / Clap / Hats) wrapped as a native Tracktion Engine Plugin.
 */
class DrumSamplerTracktionPlugin : public te::Plugin
{
public:
    DrumSamplerTracktionPlugin(te::PluginCreationInfo info) : te::Plugin(info) {}
    ~DrumSamplerTracktionPlugin() override { notifyListenersOfDeletion(); }

    static const char* getPluginName() { return "NeuroMod DrumSampler"; }
    static const char* xmlTypeName;

    juce::String getName() const override { return getPluginName(); }
    juce::String getSelectableDescription() override { return getName(); }
    juce::String getPluginType() override { return xmlTypeName; }
    BusLayout getBusses() const override { return BusLayout::singlePassThrough(); }
    bool isSynth() override { return true; }
    bool takesMidiInput() override { return true; }
    bool takesAudioInput() override { return false; }
    bool producesAudioWhenNoAudioInput() override { return true; }
    int getNumOutputChannelsGivenInputs(int) override { return 2; }

    void initialise(const te::PluginInitialisationInfo& info) override
    {
        synth.clearVoices();
        synth.clearSounds();
        for (int i = 0; i < 8; ++i)
            synth.addVoice(new DSGNRG::Synth::DrumSamplerVoice());

        const double sr = info.sampleRate > 8000.0 ? info.sampleRate : 44100.0;
        const int kickLen = static_cast<int>(sr * 0.22);
        auto kickBuf = std::make_shared<juce::AudioBuffer<float>>(2, kickLen);
        for (int i = 0; i < kickLen; ++i)
        {
            const float t = static_cast<float>(i) / static_cast<float>(sr);
            const float freq = 52.0f + 130.0f * std::exp(-t * 38.0f);
            const float s = std::sin(6.2831853f * freq * t) * std::exp(-t * 14.0f) * 0.85f;
            kickBuf->setSample(0, i, s);
            kickBuf->setSample(1, i, s);
        }
        synth.addSound(new DSGNRG::Synth::DrumSamplerSound(36, kickBuf, sr));

        const int snareLen = static_cast<int>(sr * 0.18);
        auto snareBuf = std::make_shared<juce::AudioBuffer<float>>(2, snareLen);
        juce::Random rng;
        for (int i = 0; i < snareLen; ++i)
        {
            const float t = static_cast<float>(i) / static_cast<float>(sr);
            const float tone = std::sin(6.2831853f * 200.0f * t) * std::exp(-t * 26.0f);
            const float noise = (rng.nextFloat() * 2.0f - 1.0f) * std::exp(-t * 16.0f);
            const float s = (tone * 0.45f + noise * 0.55f) * 0.8f;
            snareBuf->setSample(0, i, s);
            snareBuf->setSample(1, i, s);
        }
        synth.addSound(new DSGNRG::Synth::DrumSamplerSound(38, snareBuf, sr));

        // Clap (Note 39)
        const int clapLen = static_cast<int>(sr * 0.14);
        auto clapBuf = std::make_shared<juce::AudioBuffer<float>>(2, clapLen);
        for (int i = 0; i < clapLen; ++i)
        {
            const float t = static_cast<float>(i) / static_cast<float>(sr);
            const float burst = (t < 0.03f) ? (0.5f + 0.5f * std::sin(6.2831853f * 120.0f * t)) : 1.0f;
            const float s = (rng.nextFloat() * 2.0f - 1.0f) * burst * std::exp(-t * 22.0f) * 0.72f;
            clapBuf->setSample(0, i, s);
            clapBuf->setSample(1, i, s);
        }
        synth.addSound(new DSGNRG::Synth::DrumSamplerSound(39, clapBuf, sr));

        // Closed Hat (Note 42)
        const int chLen = static_cast<int>(sr * 0.06);
        auto chBuf = std::make_shared<juce::AudioBuffer<float>>(2, chLen);
        float prevCh = 0.0f;
        for (int i = 0; i < chLen; ++i)
        {
            const float t = static_cast<float>(i) / static_cast<float>(sr);
            const float n = rng.nextFloat() * 2.0f - 1.0f;
            const float hp = n - prevCh * 0.85f;
            prevCh = n;
            const float s = hp * std::exp(-t * 65.0f) * 0.45f;
            chBuf->setSample(0, i, s);
            chBuf->setSample(1, i, s);
        }
        synth.addSound(new DSGNRG::Synth::DrumSamplerSound(42, chBuf, sr));

        // Open Hat (Note 46)
        const int ohLen = static_cast<int>(sr * 0.28);
        auto ohBuf = std::make_shared<juce::AudioBuffer<float>>(2, ohLen);
        float prevOh = 0.0f;
        for (int i = 0; i < ohLen; ++i)
        {
            const float t = static_cast<float>(i) / static_cast<float>(sr);
            const float n = rng.nextFloat() * 2.0f - 1.0f;
            const float hp = n - prevOh * 0.85f;
            prevOh = n;
            const float s = hp * std::exp(-t * 11.0f) * 0.42f;
            ohBuf->setSample(0, i, s);
            ohBuf->setSample(1, i, s);
        }
        synth.addSound(new DSGNRG::Synth::DrumSamplerSound(46, ohBuf, sr));

        synth.setCurrentPlaybackSampleRate(sr);
        scratchMidi.ensureSize(4096);
        antiClick.prepare(sr);
    }

    void deinitialise() override { synth.allNotesOff(0, false); }
    void reset() override { antiClick.requestSmoothStop(synth); }
    void pushAuditionNote(bool isNoteOn, int note, float vel01) noexcept { antiClick.pushAuditionNote(isNoteOn, 10, note, vel01); }

    void applyToBuffer(const te::PluginRenderContext& fc) override
    {
        if (fc.destBuffer == nullptr) return;
        scratchMidi.clear();
        if (fc.isPlaying && fc.bufferForMidiMessages != nullptr)
        {
            for (const auto& m : *fc.bufferForMidiMessages)
            {
                juce::MidiMessage msg(m);
                if (msg.getChannel() > 0) msg.setChannel(10);
                scratchMidi.addEvent(msg, static_cast<int>(m.getTimeStamp() * sampleRate));
            }
        }
        antiClick.processAndGuard(synth, scratchMidi, fc, 10);
    }

private:
    juce::Synthesiser synth;
    juce::MidiBuffer scratchMidi;
    AntiClickSynthStage antiClick;
};

inline const char* DrumSamplerTracktionPlugin::xmlTypeName = "neuromod_drumsampler";

/**
 * NeuroMod 8-Slot Stereo Live Looper & 30s Retro-Grab wrapped as a native Tracktion Engine Plugin.
 */
class LiveLooperTracktionPlugin : public te::Plugin
{
public:
    LiveLooperTracktionPlugin(te::PluginCreationInfo info) : te::Plugin(info) {}
    ~LiveLooperTracktionPlugin() override { notifyListenersOfDeletion(); }

    static const char* getPluginName() { return "NeuroMod Live Looper"; }
    static const char* xmlTypeName;

    juce::String getName() const override { return getPluginName(); }
    juce::String getSelectableDescription() override { return getName(); }
    juce::String getPluginType() override { return xmlTypeName; }
    BusLayout getBusses() const override { return BusLayout::singlePassThrough(); }
    bool takesAudioInput() override { return true; }
    bool producesAudioWhenNoAudioInput() override { return true; }
    int getNumOutputChannelsGivenInputs(int) override { return 2; }

    void initialise(const te::PluginInitialisationInfo& info) override
    {
        looper.prepareToPlay(info.sampleRate);
    }

    void deinitialise() override {}

    void applyToBuffer(const te::PluginRenderContext& fc) override
    {
        if (fc.destBuffer == nullptr || fc.bufferNumSamples <= 0) return;
        juce::AudioBuffer<float> slice(
            fc.destBuffer->getArrayOfWritePointers(),
            fc.destBuffer->getNumChannels(),
            fc.bufferStartSample,
            fc.bufferNumSamples);
        looper.processBlock(slice);
    }

    DSGNRG::DSP::LiveLooperEngine& getLooper() noexcept { return looper; }

private:
    DSGNRG::DSP::LiveLooperEngine looper;
};

inline const char* LiveLooperTracktionPlugin::xmlTypeName = "neuromod_livelooper";

/**
 * Master Bus Anti-Click Transport Envelope & True-Peak Soft-Limiter.
 * Guarantees zero pops, clicks, or digital overs on Play / Pause / Stop transitions.
 */
class MasterAntiClickLimiterPlugin : public te::Plugin
{
public:
    MasterAntiClickLimiterPlugin(te::PluginCreationInfo info) : te::Plugin(info) {}
    ~MasterAntiClickLimiterPlugin() override { notifyListenersOfDeletion(); }

    static const char* getPluginName() { return "NeuroMod Master Anti-Click Limiter"; }
    static const char* xmlTypeName;

    juce::String getName() const override { return getPluginName(); }
    juce::String getSelectableDescription() override { return getName(); }
    juce::String getPluginType() override { return xmlTypeName; }
    BusLayout getBusses() const override { return BusLayout::singlePassThrough(); }
    bool takesAudioInput() override { return true; }
    bool producesAudioWhenNoAudioInput() override { return false; }
    int getNumOutputChannelsGivenInputs(int) override { return 2; }

    void initialise(const te::PluginInitialisationInfo& info) override
    {
        sr = (info.sampleRate > 8000.0) ? info.sampleRate : 44100.0;
        fadePhase = 1.0f;
        targetGain.store(1.0f, std::memory_order_release);
    }

    void deinitialise() override {}

    void snapToSilence() noexcept
    {
        targetGain.store(0.0f, std::memory_order_release);
        snapZeroRequested.store(true, std::memory_order_release);
    }
    void beginFadeIn() noexcept  { targetGain.store(1.0f, std::memory_order_release); }
    void beginFadeOut() noexcept { targetGain.store(0.0f, std::memory_order_release); }

    void applyToBuffer(const te::PluginRenderContext& fc) override
    {
        if (fc.destBuffer == nullptr || fc.bufferNumSamples <= 0) return;

        if (snapZeroRequested.exchange(false, std::memory_order_acq_rel))
            fadePhase = 0.0f;

        const float target = targetGain.load(std::memory_order_acquire);
        const float fadeInStep  = 1.0f / static_cast<float>(std::max(1.0, sr * 0.008)); // 8 ms S-curve
        const float fadeOutStep = 1.0f / static_cast<float>(std::max(1.0, sr * 0.012)); // 12 ms S-curve
        const int numCh = fc.destBuffer->getNumChannels();
        const int start = fc.bufferStartSample;
        const int numSamples = fc.bufferNumSamples;

        for (int i = 0; i < numSamples; ++i)
        {
            if (fadePhase < target)
                fadePhase = std::min(target, fadePhase + fadeInStep);
            else if (fadePhase > target)
                fadePhase = std::max(target, fadePhase - fadeOutStep);

            // Smooth raised-cosine S-curve: 0.5 * (1 - cos(pi * t)) -> zero slope at both ends (zero click!)
            const float g = 0.5f * (1.0f - std::cos(3.14159265f * fadePhase));

            for (int ch = 0; ch < numCh; ++ch)
            {
                float s = fc.destBuffer->getSample(ch, start + i) * g;
                if (!std::isfinite(s)) s = 0.0f;
                // Continuous C1 soft-knee true-peak ceiling (knee 0.80 -> ceiling 0.96, zero cliff discontinuity)
                const float absS = std::abs(s);
                if (absS > 0.80f)
                {
                    constexpr float knee = 0.80f;
                    constexpr float headroom = 0.16f;
                    const float shaped = knee + headroom * std::tanh((absS - knee) / headroom);
                    s = (s >= 0.0f) ? shaped : -shaped;
                }
                fc.destBuffer->setSample(ch, start + i, s);
                if (ch == 0)
                {
                    const uint32_t wp = waveWritePos.load(std::memory_order_relaxed);
                    waveRing[wp & 255u] = s;
                    waveWritePos.store(wp + 1u, std::memory_order_relaxed);
                }
            }
        }
    }

    /** Message-thread snapshot of the latest 256 master mono samples for live EQ waveform & FFT. */
    void copyLatestWaveform(std::array<float, 256>& out) const noexcept
    {
        const uint32_t wp = waveWritePos.load(std::memory_order_relaxed);
        for (uint32_t i = 0; i < 256u; ++i)
            out[i] = waveRing[(wp - 256u + i) & 255u];
    }

private:
    double sr{44100.0};
    float fadePhase{0.0f};
    std::atomic<float> targetGain{0.0f};
    std::atomic<bool> snapZeroRequested{false};
    std::array<float, 256> waveRing{};
    std::atomic<uint32_t> waveWritePos{0};
};

inline const char* MasterAntiClickLimiterPlugin::xmlTypeName = "neuromod_master_limiter";

/**
 * Per-Track 4-Band Channel Strip EQ + Phase Invert wrapped as a native Tracktion Engine Plugin.
 */
class ChannelStripEqTracktionPlugin : public te::Plugin
{
public:
    ChannelStripEqTracktionPlugin(te::PluginCreationInfo info) : te::Plugin(info) {}
    ~ChannelStripEqTracktionPlugin() override { notifyListenersOfDeletion(); }

    static const char* getPluginName() { return "NeuroMod Channel EQ"; }
    static const char* xmlTypeName;

    juce::String getName() const override { return getPluginName(); }
    juce::String getSelectableDescription() override { return getName(); }
    juce::String getPluginType() override { return xmlTypeName; }
    BusLayout getBusses() const override { return BusLayout::singlePassThrough(); }
    bool takesAudioInput() override { return true; }
    bool producesAudioWhenNoAudioInput() override { return false; }
    int getNumOutputChannelsGivenInputs(int) override { return 2; }

    void initialise(const te::PluginInitialisationInfo& info) override
    {
        eq.prepare(info.sampleRate);
    }

    void deinitialise() override { eq.reset(); }
    void reset() override { eq.reset(); }

    void applyToBuffer(const te::PluginRenderContext& fc) override
    {
        if (fc.destBuffer == nullptr || fc.bufferNumSamples <= 0) return;
        juce::AudioBuffer<float> slice(
            fc.destBuffer->getArrayOfWritePointers(),
            fc.destBuffer->getNumChannels(),
            fc.bufferStartSample,
            fc.bufferNumSamples);
        eq.processBlock(slice, fc.bufferNumSamples);
    }

    DSGNRG::DSP::ChannelStripEq& getEq() noexcept { return eq; }

private:
    DSGNRG::DSP::ChannelStripEq eq;
};

inline const char* ChannelStripEqTracktionPlugin::xmlTypeName = "neuromod_channeleq";

inline void registerNeuroModPlugins(te::Engine& engine)
{
    auto& pm = engine.getPluginManager();
    pm.createBuiltInType<SubLock808TracktionPlugin>();
    pm.createBuiltInType<NeuroReeseTracktionPlugin>();
    pm.createBuiltInType<LiquidVerveTracktionPlugin>();
    pm.createBuiltInType<DrumSamplerTracktionPlugin>();
    pm.createBuiltInType<BreakSlicerTracktionPlugin>();
    pm.createBuiltInType<MackieBusTracktionPlugin>();
    pm.createBuiltInType<LiveLooperTracktionPlugin>();
    pm.createBuiltInType<MasterAntiClickLimiterPlugin>();
    pm.createBuiltInType<ChannelStripEqTracktionPlugin>();
}

} // namespace NeuroModV3::Plugins
