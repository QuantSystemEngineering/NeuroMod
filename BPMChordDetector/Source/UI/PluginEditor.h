/*
  ==============================================================================

  DSGNRG Spectral BPM Detector VST3
    Copyright (c) 2025 DSGNRG/NeuroMod
    
    Licensed under BSD-3-Clause License

  ==============================================================================
*/

#pragma once

#include <JuceHeader.h>
#include "../PluginProcessor.h"
#include <memory>
#include "WaveformVisualizer.h"

class BPMChordDetectorEditor : public juce::AudioProcessorEditor,
                 private juce::Timer
{
public:
    BPMChordDetectorEditor (BPMChordDetectorProcessor&);
    ~BPMChordDetectorEditor() override;

    //==============================================================================
    void paint (juce::Graphics&) override;
    void resized() override;
    void timerCallback() override;

private:
    BPMChordDetectorProcessor& audioProcessor;

    juce::Label titleLabel;
    juce::Label bpmValueLabel;
    juce::Label confidenceLabel;
    juce::ToggleButton analysisToggle { "Enable analysis" };
    juce::Slider sensitivitySlider;
    juce::Label sensitivityLabel;
  juce::ImageComponent logoComponent;
    juce::TextButton tapTempoButton;
    juce::ComboBox filterTypeComboBox;
    juce::Label waveformComponent; // Component to display waveform and beat markers
    juce::Label beatLight;
    juce::TextButton hostTempoButton;

    juce::LookAndFeel_V4 lookAndFeel;

  static constexpr int defaultWidth = 360;
    static constexpr int defaultHeight = 200;
  static constexpr int layoutMargin = 12;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (BPMChordDetectorEditor)

    WaveformVisualizer waveformVisualizer;
};