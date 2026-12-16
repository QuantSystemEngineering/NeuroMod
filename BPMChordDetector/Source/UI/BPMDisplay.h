/*
  ==============================================================================

    BPM Display Component
    
  DSGNRG Spectral BPM Detector VST3
    Copyright (c) 2025 DSGNRG/NeuroMod
    
    Licensed under BSD-3-Clause License

  ==============================================================================
*/

#pragma once

#include <JuceHeader.h>

//==============================================================================
/**
 * Animated BPM display component with confidence visualization.
 * 
 * Features:
 * - Large, readable BPM number display
 * - Animated confidence meter
 * - Smooth value transitions
 * - Professional styling matching plugin theme
 */
class BPMDisplay : public juce::Component,
                   public juce::Timer
{
public:
    BPMDisplay();
    ~BPMDisplay() override;

    //==============================================================================
    void paint(juce::Graphics& g) override;
    void resized() override;
    void timerCallback() override;

    //==============================================================================
    void setBPM(float newBPM);
    void setConfidence(float newConfidence);
    void setRunningBPM(float newRunningBPM);
    void updateConfidenceDisplay();

private:
    //==============================================================================
    // Current values
    float currentBPM { 0.0f };
    float targetBPM { 0.0f };
    float currentRunningBPM { 0.0f };
    float targetRunningBPM { 0.0f };
  float currentConfidence { 0.0f };
  float targetConfidence { 0.0f };
    
    // Animation parameters
    float bpmSmoothingFactor { 0.15f };
    float confidenceSmoothingFactor { 0.2f };
    float runningSmoothingFactor { 0.12f };
    
    // Visual elements
    juce::Rectangle<float> bpmDisplayArea;
    juce::Rectangle<float> confidenceMeterArea;
    juce::Rectangle<float> currentLabelArea;
    juce::Rectangle<float> runningLabelArea;
    juce::Rectangle<float> runningBpmArea;
    
    // Colors matching plugin theme - Turquoise scheme
    struct Colors
    {
        static inline const juce::Colour background { 0xff1a1a1a };
        static inline const juce::Colour text { 0xff00CED1 }; // Turquoise
        static inline const juce::Colour accent { 0xff00CED1 }; // Turquoise
        static inline const juce::Colour accentDim { 0x8800CED1 }; // Turquoise with alpha
        static inline const juce::Colour border { 0xff404040 };
        static inline const juce::Colour confidenceLow { 0xff00CED1 }; // Turquoise (low confidence)
        static inline const juce::Colour confidenceMid { 0xff00CED1 }; // Turquoise (mid confidence)  
        static inline const juce::Colour confidenceHigh { 0xff00CED1 }; // Turquoise (high confidence)
    };
    
    // Helper methods
    juce::Colour getConfidenceColor(float confidence) const;
  void drawLabel(juce::Graphics& g, const juce::Rectangle<float>& area, const juce::String& text);
  void drawBPMNumber(juce::Graphics& g, const juce::Rectangle<float>& area);
  void drawRunningBPM(juce::Graphics& g, const juce::Rectangle<float>& area);
  void drawConfidenceMeter(juce::Graphics& g, const juce::Rectangle<float>& area);

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(BPMDisplay)
};