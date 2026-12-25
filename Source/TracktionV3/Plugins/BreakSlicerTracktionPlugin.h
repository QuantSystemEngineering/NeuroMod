#pragma once

#include <array>
#include <atomic>
#include <cmath>
#include <tracktion_engine/tracktion_engine.h>
#include "../../DSP/SpectralBreakSlicer.h"

namespace NeuroModV3::Plugins
{

namespace te = tracktion;

/**
 * Zero-alloc lock-free SPSC MIDI audition FIFO (64 events) shared by Tracktion v3 plugins.
 * Allows Piano Roll, Chord Trainer, and Pad audition even when Tracktion transport is stopped.
 */
struct AuditionMidiFifo
{
    struct Event
    {
        uint8_t isNoteOn{0};
        uint8_t channel{1};
        uint8_t note{60};
        uint8_t velocity{100};
    };

    static constexpr int kCap = 64;
    juce::AbstractFifo fifo{ kCap };
    std::array<Event, kCap> buffer{};

    bool push(bool isNoteOn, int channel, int note, float velocity01) noexcept
    {
        int start1 = 0, size1 = 0, start2 = 0, size2 = 0;
        fifo.prepareToWrite(1, start1, size1, start2, size2);
        if (size1 <= 0)
            return false;
        auto& e = buffer[static_cast<size_t>(start1)];
        e.isNoteOn = isNoteOn ? 1 : 0;
        e.channel = static_cast<uint8_t>(std::clamp(channel, 1, 16));
        e.note = static_cast<uint8_t>(std::clamp(note, 0, 127));
        e.velocity = static_cast<uint8_t>(std::clamp(static_cast<int>(std::round(velocity01 * 127.0f)), 0, 127));
        fifo.finishedWrite(1);
        return true;
    }

    int drainToMidiBuffer(juce::MidiBuffer& dest, int forceChannel = 0) noexcept
    {
        const int avail = fifo.getNumReady();
        if (avail <= 0)
            return 0;
        int start1 = 0, size1 = 0, start2 = 0, size2 = 0;
        fifo.prepareToRead(avail, start1, size1, start2, size2);
        auto emitRange = [&](int start, int count) {
            for (int i = 0; i < count; ++i)
            {
                const auto& e = buffer[static_cast<size_t>(start + i)];
                const int ch = (forceChannel > 0) ? forceChannel : static_cast<int>(e.channel);
                if (e.isNoteOn)
                    dest.addEvent(juce::MidiMessage::noteOn(ch, e.note, e.velocity), 0);
                else
                    dest.addEvent(juce::MidiMessage::noteOff(ch, e.note), 0);
            }
        };
        if (size1 > 0) emitRange(start1, size1);
        if (size2 > 0) emitRange(start2, size2);
        fifo.finishedRead(size1 + size2);
        return size1 + size2;
    }
};

/**
 * NeuroMod SpectralBreakSlicer wrapped as a native Tracktion Engine Plugin (Ch 12, Notes 36..51).
 * Includes Source Direct per-slice micro-editor, Phase Camouflage (HPF + Mono Fold),
 * and Akai S950/S3000XL vintage sampler coloration.
 */
class BreakSlicerTracktionPlugin : public te::Plugin
{
public:
    explicit BreakSlicerTracktionPlugin(te::PluginCreationInfo info) : te::Plugin(info)
    {
        auto um = getUndoManager();
        camoHpfParam = addParam("camoHpfHz", "Camouflage HPF Hz", { 0.0f, 450.0f });
        camoMonoParam = addParam("camoMonoFold", "Camouflage Mono Fold", { 0.0f, 1.0f });
        vintageModeParam = addParam("vintageMode", "Vintage Sampler Mode", { 0.0f, 2.0f });

        camoHpfValue.referTo(state, juce::Identifier("camoHpfHz"), um, 0.0f);
        camoMonoValue.referTo(state, juce::Identifier("camoMonoFold"), um, 0.0f);
        vintageModeValue.referTo(state, juce::Identifier("vintageMode"), um, 0.0f);

        camoHpfParam->attachToCurrentValue(camoHpfValue);
        camoMonoParam->attachToCurrentValue(camoMonoValue);
        vintageModeParam->attachToCurrentValue(vintageModeValue);
    }

    ~BreakSlicerTracktionPlugin() override { notifyListenersOfDeletion(); }

    static const char* getPluginName() { return "NeuroMod BreakSlicer Pro"; }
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
        currentSr = sr;
        slicer.prepare(sr);
        scratchMidi.ensureSize(4096);
        // Synthesize a built-in 1-bar jungle break loop if no sample has been loaded yet
        if (!slicer.isAnalyzed())
            loadDefaultSyntheticBreak(sr);
    }

    void deinitialise() override { slicer.allNotesOff(); }
    void reset() override { slicer.allNotesOff(); }

    void pushAuditionNote(bool isNoteOn, int noteNumber, float velocity01) noexcept
    {
        auditionFifo.push(isNoteOn, 12, noteNumber, velocity01);
        if (isNoteOn)
            auditionHoldBlocks.store(48, std::memory_order_relaxed);
    }

    bool loadBreakFromBuffer(const juce::AudioBuffer<float>& buf, double sr, const juce::String& name)
    {
        if (buf.getNumSamples() < 1024 || buf.getNumChannels() <= 0)
            return false;
        const bool ok = slicer.analyze(buf.getArrayOfReadPointers(), buf.getNumChannels(),
                                       buf.getNumSamples(), sr > 8000.0 ? sr : 44100.0);
        if (ok)
        {
            loadedSampleName = name;
            state.setProperty("sampleName", name, nullptr);
        }
        return ok;
    }

    DSGNRG::DSP::SpectralBreakSlicer& getSlicer() noexcept { return slicer; }
    const DSGNRG::DSP::SpectralBreakSlicer& getSlicer() const noexcept { return slicer; }
    juce::String getLoadedSampleName() const { return loadedSampleName; }

    void setVintageParams(int modeInt, float rateHz, float cutoffHz, float resonance)
    {
        const int clampedMode = std::clamp(modeInt, 0, 2);
        vintageRateHz.store(std::clamp(rateHz, 8000.0f, 48000.0f), std::memory_order_relaxed);
        vintageCutoffHz.store(std::clamp(cutoffHz, 1200.0f, 20000.0f), std::memory_order_relaxed);
        vintageResonance.store(std::clamp(resonance, 0.0f, 0.85f), std::memory_order_relaxed);
        if (vintageModeParam != nullptr)
            vintageModeParam->setParameter(static_cast<float>(clampedMode), juce::dontSendNotification);
        slicer.setVintageSamplerMode(static_cast<DSGNRG::DSP::VintageSamplerMode>(clampedMode),
                                     vintageRateHz.load(std::memory_order_relaxed),
                                     vintageCutoffHz.load(std::memory_order_relaxed),
                                     vintageResonance.load(std::memory_order_relaxed));
    }

    void setCamouflageParams(float hpfHz, float monoFold)
    {
        if (camoHpfParam != nullptr)
            camoHpfParam->setParameter(std::clamp(hpfHz, 0.0f, 450.0f), juce::dontSendNotification);
        if (camoMonoParam != nullptr)
            camoMonoParam->setParameter(std::clamp(monoFold, 0.0f, 1.0f), juce::dontSendNotification);
        slicer.setPhaseCamouflage(hpfHz, monoFold);
    }

    void applyToBuffer(const te::PluginRenderContext& fc) override
    {
        if (fc.destBuffer == nullptr)
            return;

        // Sync automatable ValueTree parameters to DSP
        slicer.setPhaseCamouflage(camoHpfParam->getCurrentValue(), camoMonoParam->getCurrentValue());
        const int vMode = std::clamp(static_cast<int>(std::round(vintageModeParam->getCurrentValue())), 0, 2);
        slicer.setVintageSamplerMode(static_cast<DSGNRG::DSP::VintageSamplerMode>(vMode),
                                     vintageRateHz.load(std::memory_order_relaxed),
                                     vintageCutoffHz.load(std::memory_order_relaxed),
                                     vintageResonance.load(std::memory_order_relaxed));

        scratchMidi.clear();
        const int auditionCount = auditionFifo.drainToMidiBuffer(scratchMidi, 12);
        if (fc.isPlaying && fc.bufferForMidiMessages != nullptr)
        {
            for (const auto& m : *fc.bufferForMidiMessages)
            {
                juce::MidiMessage msg(m);
                if (msg.getChannel() > 0)
                    msg.setChannel(12);
                scratchMidi.addEvent(msg, static_cast<int>(m.getTimeStamp() * currentSr));
            }
        }

        if (wasPlaying && !fc.isPlaying)
            slicer.allNotesOff();
        wasPlaying = fc.isPlaying;

        for (const auto meta : scratchMidi)
        {
            const auto msg = meta.getMessage();
            if (msg.isNoteOn())
                slicer.noteOn(12, msg.getNoteNumber(), msg.getFloatVelocity());
            else if (msg.isNoteOff())
                slicer.noteOff(12, msg.getNoteNumber());
        }

        const int hold = auditionHoldBlocks.load(std::memory_order_relaxed);
        if (hold > 0)
            auditionHoldBlocks.store(hold - 1, std::memory_order_relaxed);

        if (!fc.isPlaying && auditionCount == 0 && hold <= 0)
            return;

        float* chans[2] = {
            fc.destBuffer->getWritePointer(0),
            fc.destBuffer->getNumChannels() > 1 ? fc.destBuffer->getWritePointer(1) : fc.destBuffer->getWritePointer(0)
        };
        slicer.renderNextBlock(chans, std::min(2, fc.destBuffer->getNumChannels()),
                               fc.bufferStartSample, fc.bufferNumSamples);
    }

private:
    void loadDefaultSyntheticBreak(double sr)
    {
        // Generate a crisp 1-bar 174 BPM synthetic Amen-style break (16 hits) so BreakSlicer produces audio immediately
        const int totalSamples = static_cast<int>(sr * (240.0 / 174.0));
        juce::AudioBuffer<float> buf(2, std::max(4096, totalSamples));
        buf.clear();
        juce::Random rng(174);
        const int stepLen = buf.getNumSamples() / 16;
        for (int step = 0; step < 16; ++step)
        {
            const int offset = step * stepLen;
            const bool isKick = (step == 0 || step == 2 || step == 10 || step == 11);
            const bool isSnare = (step == 4 || step == 7 || step == 9 || step == 12 || step == 15);
            for (int i = 0; i < stepLen && (offset + i) < buf.getNumSamples(); ++i)
            {
                const float t = static_cast<float>(i) / static_cast<float>(sr);
                float s = 0.0f;
                if (isKick)
                {
                    const float freq = 54.0f + 125.0f * std::exp(-t * 42.0f);
                    s += std::sin(6.2831853f * freq * t) * std::exp(-t * 18.0f) * 0.85f;
                }
                if (isSnare)
                {
                    const float body = std::sin(6.2831853f * 210.0f * t) * std::exp(-t * 28.0f);
                    const float wire = (rng.nextFloat() * 2.0f - 1.0f) * std::exp(-t * 18.0f);
                    s += (body * 0.4f + wire * 0.6f) * 0.75f;
                }
                // Crisp ride/hat on every 16th
                const float hat = (rng.nextFloat() * 2.0f - 1.0f) * std::exp(-t * 55.0f) * 0.25f;
                s = std::clamp(s + hat, -0.95f, 0.95f);
                buf.setSample(0, offset + i, s);
                buf.setSample(1, offset + i, s);
            }
        }
        loadBreakFromBuffer(buf, sr, "Built-in Synthetic Jungle Break (174 BPM)");
    }

    DSGNRG::DSP::SpectralBreakSlicer slicer;
    AuditionMidiFifo auditionFifo;
    std::atomic<int> auditionHoldBlocks{0};
    juce::MidiBuffer scratchMidi;
    double currentSr{44100.0};
    bool wasPlaying{false};
    juce::String loadedSampleName;

    std::atomic<float> vintageRateHz{22050.0f};
    std::atomic<float> vintageCutoffHz{9800.0f};
    std::atomic<float> vintageResonance{0.35f};

    te::AutomatableParameter::Ptr camoHpfParam, camoMonoParam, vintageModeParam;
    juce::CachedValue<float> camoHpfValue, camoMonoValue, vintageModeValue;
};

inline const char* BreakSlicerTracktionPlugin::xmlTypeName = "neuromod_breakslicer";

} // namespace NeuroModV3::Plugins
