#pragma once

#include <JuceHeader.h>

class WaveformVisualizer : public juce::Component
{
public:
    WaveformVisualizer();
    ~WaveformVisualizer() override;

    void paint(juce::Graphics& g) override;
    void resized() override;

    void setWaveform(const juce::AudioBuffer<float>& buffer);
    void setBeatMarkers(const std::vector<int>& markers);

private:
    juce::Path waveformPath;
    std::vector<int> beatMarkers;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(WaveformVisualizer)
};