/*
  ==============================================================================

    Analysis Controls Component
    
  DSGNRG Spectral BPM Detector VST3
    Copyright (c) 2025 DSGNRG/NeuroMod
    
    Licensed under BSD-3-Clause License

  ==============================================================================
*/

#pragma once

#include <JuceHeader.h>

// Forward declaration
class BPMChordDetectorProcessor;

//==============================================================================
/**
 * Control panel for analysis parameters.
 * 
 * Features:
 * - Enable/disable analysis toggle
 * - Host tempo sync toggle
 * - Sensitivity slider
 * - Frequency, tolerance, and averaging period controls
 * - Reset button
 * - Professional styling matching plugin theme
 */
class AnalysisControls : public juce::Component
{
public:
    explicit AnalysisControls(BPMChordDetectorProcessor& processor);
    ~AnalysisControls() override;

    //==============================================================================
    void paint(juce::Graphics& g) override;
    void resized() override;

    //==============================================================================
    void updateFromProcessor();

private:
    //==============================================================================
    // Reference to processor
    BPMChordDetectorProcessor& audioProcessor;
    
    // UI Components
  std::unique_ptr<juce::ToggleButton> enableButton;
    std::unique_ptr<juce::Slider> sensitivitySlider;
    std::unique_ptr<juce::Label> sensitivityLabel;
    std::unique_ptr<juce::Slider> frequencySlider;
    std::unique_ptr<juce::Label> frequencyLabel;
    std::unique_ptr<juce::Slider> toleranceSlider;
    std::unique_ptr<juce::Label> toleranceLabel;
    std::unique_ptr<juce::Slider> periodSlider;
    std::unique_ptr<juce::Label> periodLabel;
    std::unique_ptr<juce::Slider> chordSensitivitySlider;
    std::unique_ptr<juce::Label> chordSensitivityLabel;
    std::unique_ptr<juce::Slider> chordMinFrequencySlider;
    std::unique_ptr<juce::Label> chordMinFrequencyLabel;
    std::unique_ptr<juce::Slider> chordMaxFrequencySlider;
    std::unique_ptr<juce::Label> chordMaxFrequencyLabel;
    std::unique_ptr<juce::TextButton> resetButton;
    
    // Colors matching plugin theme
    struct Colors
    {
        static inline const juce::Colour background { 0xff1a1a1a };
        static inline const juce::Colour text { 0xff00CED1 }; // Turquoise
        static inline const juce::Colour textSecondary { 0xff00CED1 }; // Turquoise
        static inline const juce::Colour accent { 0xff00CED1 }; // Turquoise
        static inline const juce::Colour accentDim { 0x8800CED1 }; // Turquoise with alpha
        static inline const juce::Colour border { 0xff404040 };
        static inline const juce::Colour button { 0xff3d3d3d };
        static inline const juce::Colour buttonHover { 0xff4d4d4d };
    };
    
    // Custom LookAndFeel for styled controls
    class AnalysisControlsLookAndFeel : public juce::LookAndFeel_V4
    {
    public:
        AnalysisControlsLookAndFeel();
        
        void drawToggleButton(juce::Graphics& g, juce::ToggleButton& button,
                             bool shouldDrawButtonAsHighlighted, bool shouldDrawButtonAsDown) override;
        
      void drawLinearSlider(juce::Graphics& g, int x, int y, int width, int height,
                float sliderPos, float minSliderPos, float maxSliderPos,
                const juce::Slider::SliderStyle style, juce::Slider& slider) override;
      void drawRotarySlider(juce::Graphics& g, int x, int y, int width, int height,
                float sliderPosProportional, float rotaryStartAngle,
                float rotaryEndAngle, juce::Slider& slider) override;
        
        void drawButtonBackground(juce::Graphics& g, juce::Button& button, const juce::Colour& backgroundColour,
                                 bool shouldDrawButtonAsHighlighted, bool shouldDrawButtonAsDown) override;
        
        juce::Font getTextButtonFont(juce::TextButton&, int buttonHeight) override;
    };
    
    std::unique_ptr<AnalysisControlsLookAndFeel> customLookAndFeel;
    
    // Callback handlers
    void onEnableChanged();
    void onSensitivityChanged();
    void onFrequencyChanged();
    void onToleranceChanged();
    void onPeriodChanged();
    void onChordSensitivityChanged();
    void onChordMinFrequencyChanged();
    void onChordMaxFrequencyChanged();
    void onResetClicked();

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(AnalysisControls)
};