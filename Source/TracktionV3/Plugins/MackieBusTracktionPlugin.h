#pragma once

#include <cmath>
#include <tracktion_engine/tracktion_engine.h>
#include "../../DSP/VintageHardwareColoration.h"

namespace NeuroModV3::Plugins
{

namespace te = tracktion;

/**
 * NeuroMod Mackie CR1604 / 24-8 4x Oversampled Console Bus Overdrive wrapped as a native Tracktion Plugin.
 * Features an idle-silence fast-path so quiet buses consume near-zero CPU.
 */
class MackieBusTracktionPlugin : public te::Plugin
{
public:
    explicit MackieBusTracktionPlugin(te::PluginCreationInfo info) : te::Plugin(info)
    {
        auto um = getUndoManager();
        driveParam = addParam("drive", "Console Drive", { 0.0f, 1.0f });
        mixParam = addParam("mix", "Wet Mix", { 0.0f, 1.0f });

        driveValue.referTo(state, juce::Identifier("drive"), um, 0.30f);
        mixValue.referTo(state, juce::Identifier("mix"), um, 0.0f); // Default 0% wet (bypassed until dialed in)

        driveParam->attachToCurrentValue(driveValue);
        mixParam->attachToCurrentValue(mixValue);
    }

    ~MackieBusTracktionPlugin() override { notifyListenersOfDeletion(); }

    static const char* getPluginName() { return "NeuroMod Mackie Bus Overdrive"; }
    static const char* xmlTypeName;

    juce::String getName() const override { return getPluginName(); }
    juce::String getSelectableDescription() override { return getName(); }
    juce::String getPluginType() override { return xmlTypeName; }
    BusLayout getBusses() const override { return BusLayout::singlePassThrough(); }
    bool isSynth() override { return false; }
    bool takesMidiInput() override { return false; }
    bool takesAudioInput() override { return true; }
    bool producesAudioWhenNoAudioInput() override { return false; }
    int getNumOutputChannelsGivenInputs(int numInputs) override { return std::max(2, numInputs); }

    void initialise(const te::PluginInitialisationInfo& info) override
    {
        const double sr = info.sampleRate > 8000.0 ? info.sampleRate : 44100.0;
        stage.prepare(sr);
    }

    void deinitialise() override { stage.reset(); }
    void reset() override { stage.reset(); }

    void applyToBuffer(const te::PluginRenderContext& fc) override
    {
        if (fc.destBuffer == nullptr || fc.bufferNumSamples <= 0)
            return;

        const float mix = std::clamp(mixParam->getCurrentValue(), 0.0f, 1.0f);
        const float drive = std::clamp(driveParam->getCurrentValue(), 0.0f, 1.0f);
        if (mix <= 1e-4f || drive <= 1e-4f)
            return;

        const int numCh = fc.destBuffer->getNumChannels();
        if (numCh <= 0)
            return;

        const int start = fc.bufferStartSample;
        const int n = fc.bufferNumSamples;
        float* chL = fc.destBuffer->getWritePointer(0) + start;
        float* chR = (numCh > 1) ? (fc.destBuffer->getWritePointer(1) + start) : chL;

        // Idle-silence fast-path
        float peak = 0.0f;
        for (int i = 0; i < n; i += 4)
        {
            peak = std::max(peak, std::abs(chL[i]));
            if (numCh > 1)
                peak = std::max(peak, std::abs(chR[i]));
        }
        if (peak < 1.0e-6f)
            return;

        stage.setDrive(drive);
        const float dryMix = 1.0f - mix;
        for (int i = 0; i < n; ++i)
        {
            const float dL = chL[i];
            const float dR = (numCh > 1) ? chR[i] : dL;
            float wL = dL;
            float wR = dR;
            stage.processStereo(wL, wR);
            chL[i] = dL * dryMix + wL * mix;
            if (numCh > 1)
                chR[i] = dR * dryMix + wR * mix;
        }
    }

private:
    DSGNRG::DSP::MackieConsoleOverdriveStage stage;
    te::AutomatableParameter::Ptr driveParam, mixParam;
    juce::CachedValue<float> driveValue, mixValue;
};

inline const char* MackieBusTracktionPlugin::xmlTypeName = "neuromod_mackie_bus";

} // namespace NeuroModV3::Plugins
