#pragma once

#include <JuceHeader.h>
#include "PluginProcessor.h"

class DSGNRGAudioProcessorEditor : public juce::AudioProcessorEditor,
                                   public juce::Timer,
                                   public juce::Button::Listener,
                                   public juce::Slider::Listener
{
public:
    DSGNRGAudioProcessorEditor(DSGNRGAudioProcessor&);
    ~DSGNRGAudioProcessorEditor() override;

    // Component interface
    void paint(juce::Graphics&) override;
    void resized() override;
    
    // Timer interface
    void timerCallback() override;
    
    // Button::Listener interface
    void buttonClicked(juce::Button* button) override;
    
    // Slider::Listener interface  
    void sliderValueChanged(juce::Slider* slider) override;

private:
    DSGNRGAudioProcessor& audioProcessor;
    
    // UI Components
    juce::TextButton generateButton;
    juce::TextButton connectReaperButton;
    juce::TextButton loadAIModelButton;
    
    juce::Slider tempoSlider;
    juce::Slider complexitySlider;
    juce::Slider keySlider;
    
    juce::Label tempoLabel;
    juce::Label complexityLabel;
    juce::Label keyLabel;
    juce::Label statusLabel;
    
    juce::ComboBox scaleSelector;
    juce::ComboBox genreSelector;
    
    // Real-time visualization
    juce::Rectangle<int> visualizationArea;
    std::vector<int> activeNotes;
    
    void updateVisualization();
    void setupComponents();

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(DSGNRGAudioProcessorEditor)
};