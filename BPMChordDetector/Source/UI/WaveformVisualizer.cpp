#include "WaveformVisualizer.h"

WaveformVisualizer::WaveformVisualizer()
{
    // Initialization if needed
}

WaveformVisualizer::~WaveformVisualizer()
{
}

void WaveformVisualizer::paint(juce::Graphics& g)
{
    g.fillAll(juce::Colours::black);

    if (!waveformPath.isEmpty())
    {
        g.setColour(juce::Colours::white);
        g.strokePath(waveformPath, juce::PathStrokeType(2.0f));
    }

    g.setColour(juce::Colours::red);
    for (auto marker : beatMarkers)
    {
        const float x = static_cast<float>(marker) / getWidth();
        g.drawLine(x, 0.0f, x, static_cast<float>(getHeight()), 1.0f);
    }
}

void WaveformVisualizer::resized()
{
    // Handle resizing if necessary
}

void WaveformVisualizer::setWaveform(const juce::AudioBuffer<float>& buffer)
{
    waveformPath.clear();

    if (buffer.getNumSamples() == 0 || getWidth() == 0 || getHeight() == 0)
        return;

    const int numSamples = buffer.getNumSamples();
    const float width = static_cast<float>(getWidth());
    const float height = static_cast<float>(getHeight());
    const float halfHeight = height * 0.5f;

    auto* readPointer = buffer.getReadPointer(0);

    waveformPath.startNewSubPath(0.0f, halfHeight);
    for (int i = 0; i < numSamples; ++i)
    {
        const float x = (static_cast<float>(i) / numSamples) * width;
        const float y = halfHeight - (readPointer[i] * halfHeight);
        waveformPath.lineTo(x, y);
    }

    repaint();
}

void WaveformVisualizer::setBeatMarkers(const std::vector<int>& markers)
{
    beatMarkers = markers;
    repaint();
}