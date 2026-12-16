/*
  ==============================================================================

    Analysis Controls Component Implementation
    
    DSGNRG Spectral BPM Detector VST3
    Copyright (c) 2025 DSGNRG/NeuroMod
    
    Licensed under BSD-3-Clause License

  ==============================================================================
*/

#include "AnalysisControls.h"
#include "../PluginProcessor.h"
#include <cmath>

//==============================================================================
AnalysisControls::AnalysisControls(BPMChordDetectorProcessor& processor)
    : audioProcessor(processor)
{
    // Set up custom look and feel
    customLookAndFeel = std::make_unique<AnalysisControlsLookAndFeel>();
    setLookAndFeel(customLookAndFeel.get());
    
    // Create enable/disable toggle
    enableButton = std::make_unique<juce::ToggleButton>("Enable Analysis");
    enableButton->setButtonText("Enable Analysis");
    enableButton->setToggleState(audioProcessor.isAnalysisEnabled(), juce::dontSendNotification);
    enableButton->onStateChange = [this] { onEnableChanged(); };
    addAndMakeVisible(enableButton.get());
    
    // Create sensitivity slider
    sensitivitySlider = std::make_unique<juce::Slider>(juce::Slider::LinearHorizontal, juce::Slider::TextBoxRight);
    sensitivitySlider->setRange(0.0, 1.0, 0.01);
    sensitivitySlider->setValue(audioProcessor.getSensitivity(), juce::dontSendNotification);
    sensitivitySlider->onValueChange = [this] { onSensitivityChanged(); };
    sensitivitySlider->setTextBoxStyle(juce::Slider::TextBoxRight, false, 50, 20);
    sensitivitySlider->setColour(juce::Slider::textBoxTextColourId, Colors::text);
    sensitivitySlider->setColour(juce::Slider::textBoxBackgroundColourId, Colors::button);
    sensitivitySlider->setColour(juce::Slider::textBoxOutlineColourId, Colors::border);
    addAndMakeVisible(sensitivitySlider.get());
    
    // Create sensitivity label
    sensitivityLabel = std::make_unique<juce::Label>("Sensitivity", "Sensitivity:");
    sensitivityLabel->setFont(juce::Font(juce::FontOptions(12.0f)));
    sensitivityLabel->setColour(juce::Label::textColourId, Colors::text);
    sensitivityLabel->setJustificationType(juce::Justification::centredLeft);
    addAndMakeVisible(sensitivityLabel.get());

    // Frequency knob
    constexpr float knobStartAngle = juce::degreesToRadians(225.0f);  // Starting at 7 o'clock
    constexpr float knobEndAngle = juce::degreesToRadians(315.0f);    // Ending at 5 o'clock (90 degree sweep)

    frequencySlider = std::make_unique<juce::Slider>(juce::Slider::RotaryHorizontalVerticalDrag, juce::Slider::TextBoxBelow);
    frequencySlider->setRange(0.5, 10.0, 0.1);
    frequencySlider->setValue(audioProcessor.getUpdateFrequency(), juce::dontSendNotification);
    frequencySlider->setTextBoxIsEditable(false);
    frequencySlider->setTextValueSuffix(" Hz");
    frequencySlider->setNumDecimalPlacesToDisplay(1);
    frequencySlider->setTextBoxStyle(juce::Slider::TextBoxBelow, false, 60, 18);
    frequencySlider->setColour(juce::Slider::textBoxTextColourId, Colors::text);
    frequencySlider->setColour(juce::Slider::textBoxBackgroundColourId, Colors::background);
    frequencySlider->setColour(juce::Slider::textBoxOutlineColourId, Colors::border);
    frequencySlider->setRotaryParameters(knobStartAngle, knobEndAngle, true);
    frequencySlider->setDoubleClickReturnValue(true, 2.0);
    frequencySlider->setTooltip("Analysis rate in Hertz. Double-click to reset to 2 Hz.");
    frequencySlider->onValueChange = [this] { onFrequencyChanged(); };
    addAndMakeVisible(frequencySlider.get());

    frequencyLabel = std::make_unique<juce::Label>("Frequency", "Update Rate (Hz)");
    frequencyLabel->setFont(juce::Font(juce::FontOptions(11.0f)));
    frequencyLabel->setColour(juce::Label::textColourId, Colors::text);
    frequencyLabel->setJustificationType(juce::Justification::centred);
    addAndMakeVisible(frequencyLabel.get());

    // Tolerance knob
    toleranceSlider = std::make_unique<juce::Slider>(juce::Slider::RotaryHorizontalVerticalDrag, juce::Slider::TextBoxBelow);
    toleranceSlider->setRange(1.0, 100.0, 1.0);
    toleranceSlider->setValue(audioProcessor.getTolerancePercent(), juce::dontSendNotification);
    toleranceSlider->setTextValueSuffix(" %");
    toleranceSlider->setTextBoxStyle(juce::Slider::TextBoxBelow, false, 60, 18);
    toleranceSlider->setColour(juce::Slider::textBoxTextColourId, Colors::text);
    toleranceSlider->setColour(juce::Slider::textBoxBackgroundColourId, Colors::background);
    toleranceSlider->setColour(juce::Slider::textBoxOutlineColourId, Colors::border);
    toleranceSlider->setRotaryParameters(knobStartAngle, knobEndAngle, true);
    toleranceSlider->setDoubleClickReturnValue(true, 10.0);
    toleranceSlider->setTooltip("Allowed tempo variance. Double-click to reset to 10%.");
    toleranceSlider->onValueChange = [this] { onToleranceChanged(); };
    addAndMakeVisible(toleranceSlider.get());

    toleranceLabel = std::make_unique<juce::Label>("Tolerance", "Tolerance (%)");
    toleranceLabel->setFont(juce::Font(juce::FontOptions(11.0f)));
    toleranceLabel->setColour(juce::Label::textColourId, Colors::text);
    toleranceLabel->setJustificationType(juce::Justification::centred);
    addAndMakeVisible(toleranceLabel.get());

    // Averaging period knob
    periodSlider = std::make_unique<juce::Slider>(juce::Slider::RotaryHorizontalVerticalDrag, juce::Slider::TextBoxBelow);
    periodSlider->setRange(1.0, 10.0, 0.1);
    periodSlider->setValue(audioProcessor.getAveragingPeriodSeconds(), juce::dontSendNotification);
    periodSlider->setTextValueSuffix(" s");
    periodSlider->setNumDecimalPlacesToDisplay(1);
    periodSlider->setTextBoxStyle(juce::Slider::TextBoxBelow, false, 60, 18);
    periodSlider->setColour(juce::Slider::textBoxTextColourId, Colors::text);
    periodSlider->setColour(juce::Slider::textBoxBackgroundColourId, Colors::background);
    periodSlider->setColour(juce::Slider::textBoxOutlineColourId, Colors::border);
    periodSlider->setRotaryParameters(knobStartAngle, knobEndAngle, true);
    periodSlider->setDoubleClickReturnValue(true, 4.0);
    periodSlider->setTooltip("Window in seconds for smoothing BPM. Double-click to reset to 4 s.");
    periodSlider->onValueChange = [this] { onPeriodChanged(); };
    addAndMakeVisible(periodSlider.get());

    periodLabel = std::make_unique<juce::Label>("Period", "Average Window (s)");
    periodLabel->setFont(juce::Font(juce::FontOptions(11.0f)));
    periodLabel->setColour(juce::Label::textColourId, Colors::text);
    periodLabel->setJustificationType(juce::Justification::centred);
    addAndMakeVisible(periodLabel.get());

    chordSensitivitySlider = std::make_unique<juce::Slider>(juce::Slider::LinearHorizontal, juce::Slider::TextBoxRight);
    chordSensitivitySlider->setRange(0.0, 1.0, 0.01);
    chordSensitivitySlider->setValue(audioProcessor.getChordSensitivity(), juce::dontSendNotification);
    chordSensitivitySlider->onValueChange = [this] { onChordSensitivityChanged(); };
    chordSensitivitySlider->setTextBoxStyle(juce::Slider::TextBoxRight, false, 50, 20);
    chordSensitivitySlider->setColour(juce::Slider::textBoxTextColourId, Colors::text);
    chordSensitivitySlider->setColour(juce::Slider::textBoxBackgroundColourId, Colors::button);
    chordSensitivitySlider->setColour(juce::Slider::textBoxOutlineColourId, Colors::border);
    addAndMakeVisible(chordSensitivitySlider.get());

    chordSensitivityLabel = std::make_unique<juce::Label>("ChordSensitivity", "Chord Sensitivity:");
    chordSensitivityLabel->setFont(juce::Font(juce::FontOptions(12.0f)));
    chordSensitivityLabel->setColour(juce::Label::textColourId, Colors::text);
    chordSensitivityLabel->setJustificationType(juce::Justification::centredLeft);
    addAndMakeVisible(chordSensitivityLabel.get());

    chordMinFrequencySlider = std::make_unique<juce::Slider>(juce::Slider::RotaryHorizontalVerticalDrag, juce::Slider::TextBoxBelow);
    chordMinFrequencySlider->setRange(20.0, 2000.0, 1.0);
    chordMinFrequencySlider->setSkewFactorFromMidPoint(200.0);
    chordMinFrequencySlider->setValue(audioProcessor.getChordMinFrequency(), juce::dontSendNotification);
    chordMinFrequencySlider->onValueChange = [this] { onChordMinFrequencyChanged(); };
    chordMinFrequencySlider->setTextValueSuffix(" Hz");
    chordMinFrequencySlider->setNumDecimalPlacesToDisplay(0);
    chordMinFrequencySlider->setTextBoxStyle(juce::Slider::TextBoxBelow, false, 60, 18);
    chordMinFrequencySlider->setColour(juce::Slider::textBoxTextColourId, Colors::text);
    chordMinFrequencySlider->setColour(juce::Slider::textBoxBackgroundColourId, Colors::background);
    chordMinFrequencySlider->setColour(juce::Slider::textBoxOutlineColourId, Colors::border);
    chordMinFrequencySlider->setRotaryParameters(knobStartAngle, knobEndAngle, true);
    chordMinFrequencySlider->setDoubleClickReturnValue(true, 80.0);
    chordMinFrequencySlider->setTooltip("Lowest pitch analysed for chords. Double-click to reset to 80 Hz.");
    addAndMakeVisible(chordMinFrequencySlider.get());

    chordMinFrequencyLabel = std::make_unique<juce::Label>("ChordMinFreq", "Min Pitch (Hz)");
    chordMinFrequencyLabel->setFont(juce::Font(juce::FontOptions(11.0f)));
    chordMinFrequencyLabel->setColour(juce::Label::textColourId, Colors::text);
    chordMinFrequencyLabel->setJustificationType(juce::Justification::centred);
    addAndMakeVisible(chordMinFrequencyLabel.get());

    chordMaxFrequencySlider = std::make_unique<juce::Slider>(juce::Slider::RotaryHorizontalVerticalDrag, juce::Slider::TextBoxBelow);
    chordMaxFrequencySlider->setRange(200.0, 5000.0, 1.0);
    chordMaxFrequencySlider->setSkewFactorFromMidPoint(1000.0);
    chordMaxFrequencySlider->setValue(audioProcessor.getChordMaxFrequency(), juce::dontSendNotification);
    chordMaxFrequencySlider->onValueChange = [this] { onChordMaxFrequencyChanged(); };
    chordMaxFrequencySlider->setTextValueSuffix(" Hz");
    chordMaxFrequencySlider->setNumDecimalPlacesToDisplay(0);
    chordMaxFrequencySlider->setTextBoxStyle(juce::Slider::TextBoxBelow, false, 60, 18);
    chordMaxFrequencySlider->setColour(juce::Slider::textBoxTextColourId, Colors::text);
    chordMaxFrequencySlider->setColour(juce::Slider::textBoxBackgroundColourId, Colors::background);
    chordMaxFrequencySlider->setColour(juce::Slider::textBoxOutlineColourId, Colors::border);
    chordMaxFrequencySlider->setRotaryParameters(knobStartAngle, knobEndAngle, true);
    chordMaxFrequencySlider->setDoubleClickReturnValue(true, 2000.0);
    chordMaxFrequencySlider->setTooltip("Highest pitch analysed for chords. Double-click to reset to 2 kHz.");
    addAndMakeVisible(chordMaxFrequencySlider.get());

    chordMaxFrequencyLabel = std::make_unique<juce::Label>("ChordMaxFreq", "Max Pitch (Hz)");
    chordMaxFrequencyLabel->setFont(juce::Font(juce::FontOptions(11.0f)));
    chordMaxFrequencyLabel->setColour(juce::Label::textColourId, Colors::text);
    chordMaxFrequencyLabel->setJustificationType(juce::Justification::centred);
    addAndMakeVisible(chordMaxFrequencyLabel.get());
    
    // Create reset button
    resetButton = std::make_unique<juce::TextButton>("Reset");
    resetButton->setButtonText("Reset");
    resetButton->onClick = [this] {
        audioProcessor.resetAnalysisState();
        bpmDetector->toggleBeatLight(); // Ensure beat light resets
    };

    hostTempoButton = std::make_unique<juce::TextButton>("Host Tempo Sync");
    hostTempoButton->setButtonText("Host Tempo Sync");
    hostTempoButton->onClick = [this] {
        bpmDetector->syncWithHostTempo(audioProcessor.getHostTempo());
    };

    addAndMakeVisible(resetButton.get());
    addAndMakeVisible(hostTempoButton.get());
}

AnalysisControls::~AnalysisControls()
{
    setLookAndFeel(nullptr);
}

//==============================================================================
void AnalysisControls::paint(juce::Graphics& g)
{
    auto bounds = getLocalBounds().toFloat();
    
    // Fill background
    g.setColour(Colors::background);
    g.fillRoundedRectangle(bounds, 6.0f);
    
    // Draw border
    g.setColour(Colors::border);
    g.drawRoundedRectangle(bounds, 6.0f, 1.0f);
}

void AnalysisControls::resized()
{
    auto bounds = getLocalBounds().reduced(10);
    const int rowSpacing = 10;

    auto topRow = bounds.removeFromTop(28);
    if (enableButton)
        enableButton->setBounds(topRow.removeFromLeft(150));
    if (resetButton)
    {
        int resetWidth = juce::jmin(80, topRow.getWidth());
        resetButton->setBounds(topRow.removeFromRight(resetWidth));
    }

    bounds.removeFromTop(rowSpacing);

    auto sensitivityArea = bounds.removeFromTop(50);
    if (sensitivityLabel)
        sensitivityLabel->setBounds(sensitivityArea.removeFromTop(16));
    if (sensitivitySlider)
        sensitivitySlider->setBounds(sensitivityArea);

    bounds.removeFromTop(rowSpacing);

    auto knobArea = bounds.removeFromTop(90);
    auto knobWidth = knobArea.getWidth() / 3;

    auto freqArea = knobArea.removeFromLeft(knobWidth);
    auto tolArea = knobArea.removeFromLeft(knobWidth);
    auto periodArea = knobArea;

    auto layoutKnob = [](juce::Label* label, juce::Slider* slider, juce::Rectangle<int> area)
    {
        if (label)
            label->setBounds(area.removeFromTop(16));
        if (slider)
            slider->setBounds(area);
    };

    layoutKnob(frequencyLabel.get(), frequencySlider.get(), freqArea.reduced(6));
    layoutKnob(toleranceLabel.get(), toleranceSlider.get(), tolArea.reduced(6));
    layoutKnob(periodLabel.get(), periodSlider.get(), periodArea.reduced(6));

    bounds.removeFromTop(rowSpacing);

    auto chordSensitivityArea = bounds.removeFromTop(50);
    if (chordSensitivityLabel)
        chordSensitivityLabel->setBounds(chordSensitivityArea.removeFromTop(16));
    if (chordSensitivitySlider)
        chordSensitivitySlider->setBounds(chordSensitivityArea);

    bounds.removeFromTop(rowSpacing);

    auto chordRangeArea = bounds.removeFromTop(110);  // Increased height to ensure visibility
    auto chordRangeWidth = chordRangeArea.getWidth() / 2;
    auto minArea = chordRangeArea.removeFromLeft(chordRangeWidth);
    auto maxArea = chordRangeArea;

    layoutKnob(chordMinFrequencyLabel.get(), chordMinFrequencySlider.get(), minArea.reduced(4));  // Less reduction
    layoutKnob(chordMaxFrequencyLabel.get(), chordMaxFrequencySlider.get(), maxArea.reduced(4));
}

//==============================================================================
void AnalysisControls::updateFromProcessor()
{
    // Update controls with current processor state
    if (enableButton)
        enableButton->setToggleState(audioProcessor.isAnalysisEnabled(), juce::dontSendNotification);
    if (sensitivitySlider && !sensitivitySlider->isMouseButtonDown())
        sensitivitySlider->setValue(audioProcessor.getSensitivity(), juce::dontSendNotification);
    const bool enabled = audioProcessor.isAnalysisEnabled();
    if (enableButton)
        enableButton->setToggleState(enabled, juce::dontSendNotification);

    auto syncSlider = [enabled](juce::Slider* slider)
    {
        if (slider)
            slider->setEnabled(enabled);
    };

    auto syncLabel = [enabled](juce::Label* label)
    {
        if (label)
        {
            label->setEnabled(enabled);
            label->setColour(juce::Label::textColourId, enabled ? Colors::text : Colors::text.withAlpha(0.4f));
        }
    };

    if (frequencySlider && !frequencySlider->isMouseButtonDown())
        frequencySlider->setValue(audioProcessor.getUpdateFrequency(), juce::dontSendNotification);
    if (toleranceSlider && !toleranceSlider->isMouseButtonDown())
        toleranceSlider->setValue(audioProcessor.getTolerancePercent(), juce::dontSendNotification);
    if (periodSlider && !periodSlider->isMouseButtonDown())
        periodSlider->setValue(audioProcessor.getAveragingPeriodSeconds(), juce::dontSendNotification);
    if (chordSensitivitySlider && !chordSensitivitySlider->isMouseButtonDown())
        chordSensitivitySlider->setValue(audioProcessor.getChordSensitivity(), juce::dontSendNotification);
    if (chordMinFrequencySlider && !chordMinFrequencySlider->isMouseButtonDown())
        chordMinFrequencySlider->setValue(audioProcessor.getChordMinFrequency(), juce::dontSendNotification);
    if (chordMaxFrequencySlider && !chordMaxFrequencySlider->isMouseButtonDown())
        chordMaxFrequencySlider->setValue(audioProcessor.getChordMaxFrequency(), juce::dontSendNotification);

    syncSlider(sensitivitySlider.get());
    syncSlider(frequencySlider.get());
    syncSlider(toleranceSlider.get());
    syncSlider(periodSlider.get());
    syncSlider(chordSensitivitySlider.get());
    syncSlider(chordMinFrequencySlider.get());
    syncSlider(chordMaxFrequencySlider.get());

    syncLabel(sensitivityLabel.get());
    syncLabel(frequencyLabel.get());
    syncLabel(toleranceLabel.get());
    syncLabel(periodLabel.get());
    syncLabel(chordSensitivityLabel.get());
    syncLabel(chordMinFrequencyLabel.get());
    syncLabel(chordMaxFrequencyLabel.get());
}

//==============================================================================
void AnalysisControls::onEnableChanged()
{
    audioProcessor.setAnalysisEnabled(enableButton->getToggleState());
}

void AnalysisControls::onSensitivityChanged()
{
    float newSensitivity = static_cast<float>(sensitivitySlider->getValue());
    audioProcessor.setSensitivity(newSensitivity);
}

void AnalysisControls::onFrequencyChanged()
{
    audioProcessor.setUpdateFrequency(static_cast<float>(frequencySlider->getValue()));
}

void AnalysisControls::onToleranceChanged()
{
    audioProcessor.setTolerancePercent(static_cast<float>(toleranceSlider->getValue()));
}

void AnalysisControls::onPeriodChanged()
{
    audioProcessor.setAveragingPeriodSeconds(static_cast<float>(periodSlider->getValue()));
}

void AnalysisControls::onChordSensitivityChanged()
{
    if (chordSensitivitySlider)
        audioProcessor.setChordSensitivity(static_cast<float>(chordSensitivitySlider->getValue()));
}

void AnalysisControls::onChordMinFrequencyChanged()
{
    if (!chordMinFrequencySlider)
        return;

    const float minHz = static_cast<float>(chordMinFrequencySlider->getValue());
    const float maxHz = chordMaxFrequencySlider ? static_cast<float>(chordMaxFrequencySlider->getValue()) : minHz + 100.0f;
    audioProcessor.setChordPitchRange(minHz, maxHz);
    chordMinFrequencySlider->setValue(audioProcessor.getChordMinFrequency(), juce::dontSendNotification);
    if (chordMaxFrequencySlider)
        chordMaxFrequencySlider->setValue(audioProcessor.getChordMaxFrequency(), juce::dontSendNotification);
}

void AnalysisControls::onChordMaxFrequencyChanged()
{
    if (!chordMaxFrequencySlider)
        return;

    const float maxHz = static_cast<float>(chordMaxFrequencySlider->getValue());
    const float minHz = chordMinFrequencySlider ? static_cast<float>(chordMinFrequencySlider->getValue()) : 80.0f;
    audioProcessor.setChordPitchRange(minHz, maxHz);
    chordMaxFrequencySlider->setValue(audioProcessor.getChordMaxFrequency(), juce::dontSendNotification);
    if (chordMinFrequencySlider)
        chordMinFrequencySlider->setValue(audioProcessor.getChordMinFrequency(), juce::dontSendNotification);
}

void AnalysisControls::onResetClicked()
{
    // Reset to default values
    audioProcessor.setAnalysisEnabled(true);
    audioProcessor.setSensitivity(0.75f);
    audioProcessor.setUpdateFrequency(2.0f);
    audioProcessor.setTolerancePercent(10.0f);
    audioProcessor.setAveragingPeriodSeconds(4.0f);
    audioProcessor.setChordSensitivity(0.75f);
    audioProcessor.setChordPitchRange(80.0f, 2000.0f);
    audioProcessor.resetAnalysisState();
    
    // Update UI
    updateFromProcessor();
}

//==============================================================================
// Custom LookAndFeel Implementation
//==============================================================================

AnalysisControls::AnalysisControlsLookAndFeel::AnalysisControlsLookAndFeel()
{
    setColour(juce::ToggleButton::textColourId, Colors::text);
    setColour(juce::ToggleButton::tickColourId, Colors::accent);
    setColour(juce::ToggleButton::tickDisabledColourId, Colors::border);
    
    setColour(juce::Slider::thumbColourId, Colors::accent);
    setColour(juce::Slider::trackColourId, Colors::border);
    setColour(juce::Slider::backgroundColourId, Colors::background);
    
    setColour(juce::TextButton::buttonColourId, Colors::button);
    setColour(juce::TextButton::buttonOnColourId, Colors::accent);
    setColour(juce::TextButton::textColourOffId, Colors::text);
    setColour(juce::TextButton::textColourOnId, Colors::background);
}

void AnalysisControls::AnalysisControlsLookAndFeel::drawToggleButton(juce::Graphics& g, juce::ToggleButton& button,
                                                                    bool shouldDrawButtonAsHighlighted, bool shouldDrawButtonAsDown)
{
    juce::ignoreUnused(shouldDrawButtonAsDown);

    auto bounds = button.getLocalBounds().toFloat();
    auto tickBounds = bounds.removeFromLeft(bounds.getHeight()).reduced(2.0f);
    
    // Draw checkbox background
    auto buttonColour = button.getToggleState() ? Colors::accent : Colors::button;
    if (shouldDrawButtonAsHighlighted)
        buttonColour = buttonColour.brighter(0.1f);
    g.setColour(buttonColour);
    
    g.fillRoundedRectangle(tickBounds, 3.0f);
    
    // Draw checkbox border
    g.setColour(Colors::border.brighter(0.2f));
    g.drawRoundedRectangle(tickBounds, 3.0f, 1.0f);
    
    // Draw checkmark
    if (button.getToggleState())
    {
        g.setColour(Colors::background);
        juce::Path checkmark;
        checkmark.startNewSubPath(tickBounds.getX() + tickBounds.getWidth() * 0.3f,
                                 tickBounds.getY() + tickBounds.getHeight() * 0.5f);
        checkmark.lineTo(tickBounds.getX() + tickBounds.getWidth() * 0.45f,
                        tickBounds.getY() + tickBounds.getHeight() * 0.7f);
        checkmark.lineTo(tickBounds.getX() + tickBounds.getWidth() * 0.7f,
                        tickBounds.getY() + tickBounds.getHeight() * 0.3f);
        
        g.strokePath(checkmark, juce::PathStrokeType(2.0f, juce::PathStrokeType::curved, juce::PathStrokeType::rounded));
    }
    
    // Draw text
    bounds.removeFromLeft(6.0f); // Spacing
    g.setColour(Colors::text);
    g.setFont(juce::Font(juce::FontOptions(12.0f)));
    g.drawText(button.getButtonText(), bounds, juce::Justification::centredLeft);
}

void AnalysisControls::AnalysisControlsLookAndFeel::drawLinearSlider(juce::Graphics& g, int x, int y, int width, int height,
                                                                    float sliderPos, float minSliderPos, float maxSliderPos,
                                                                    const juce::Slider::SliderStyle style, juce::Slider& slider)
{
    juce::ignoreUnused(minSliderPos, maxSliderPos, style, slider);
    
    auto bounds = juce::Rectangle<int>(x, y, width, height).toFloat();
    auto trackBounds = bounds.reduced(0.0f, bounds.getHeight() * 0.3f);
    
    // Draw track background
    g.setColour(Colors::button);
    g.fillRoundedRectangle(trackBounds, trackBounds.getHeight() * 0.5f);
    
    // Draw track fill
    auto fillBounds = trackBounds;
    float sliderPosClamped = juce::jlimit(trackBounds.getX(), trackBounds.getRight(), sliderPos);
    fillBounds.setWidth(sliderPosClamped - trackBounds.getX());
    g.setColour(Colors::accent.withAlpha(0.8f));
    g.fillRoundedRectangle(fillBounds, trackBounds.getHeight() * 0.5f);
    
    // Draw thumb
    auto thumbRadius = trackBounds.getHeight() * 0.8f;
    g.setColour(Colors::accent);
    g.fillEllipse(sliderPos - thumbRadius * 0.5f, trackBounds.getY() - (thumbRadius - trackBounds.getHeight()) * 0.5f,
                  thumbRadius, thumbRadius);
    
    // Draw thumb border
    g.setColour(Colors::accent.brighter(0.3f));
    g.drawEllipse(sliderPos - thumbRadius * 0.5f, trackBounds.getY() - (thumbRadius - trackBounds.getHeight()) * 0.5f,
                  thumbRadius, thumbRadius, 1.0f);
}

void AnalysisControls::AnalysisControlsLookAndFeel::drawRotarySlider(juce::Graphics& g, int x, int y, int width, int height,
                                                                    float sliderPosProportional, float rotaryStartAngle,
                                                                    float rotaryEndAngle, juce::Slider& slider)
{
    juce::ignoreUnused(slider);

    auto bounds = juce::Rectangle<float>(static_cast<float>(x), static_cast<float>(y),
                                         static_cast<float>(width), static_cast<float>(height)).reduced(6.0f);

    auto radius = juce::jmin(bounds.getWidth(), bounds.getHeight()) * 0.5f;
    auto centre = bounds.getCentre();
    auto angle = rotaryStartAngle + sliderPosProportional * (rotaryEndAngle - rotaryStartAngle);

    juce::Path backgroundArc;
    juce::Path valueArc;
    float thickness = juce::jmax(2.0f, radius * 0.12f);

    backgroundArc.addCentredArc(centre.x, centre.y, radius, radius, 0.0f,
                                rotaryStartAngle, rotaryEndAngle, true);
    valueArc.addCentredArc(centre.x, centre.y, radius, radius, 0.0f,
                           rotaryStartAngle, angle, true);

    g.setColour(Colors::button);
    g.strokePath(backgroundArc, juce::PathStrokeType(thickness, juce::PathStrokeType::curved, juce::PathStrokeType::rounded));

    g.setColour(Colors::accent);
    g.strokePath(valueArc, juce::PathStrokeType(thickness, juce::PathStrokeType::curved, juce::PathStrokeType::rounded));

    juce::Point<float> pointer(std::cos(angle), std::sin(angle));
    pointer *= (radius - thickness * 1.5f);
    g.setColour(Colors::accent);
    g.drawLine(centre.x, centre.y, centre.x + pointer.x, centre.y + pointer.y, thickness * 0.9f);

    g.setColour(Colors::background);
    g.fillEllipse(centre.x - thickness, centre.y - thickness, thickness * 2.0f, thickness * 2.0f);
}

void AnalysisControls::AnalysisControlsLookAndFeel::drawButtonBackground(juce::Graphics& g, juce::Button& button, 
                                                                        const juce::Colour& backgroundColour,
                                                                        bool shouldDrawButtonAsHighlighted, bool shouldDrawButtonAsDown)
{
    auto bounds = button.getLocalBounds().toFloat();
    
    juce::Colour buttonColour = backgroundColour;
    
    if (shouldDrawButtonAsDown)
        buttonColour = buttonColour.darker(0.2f);
    else if (shouldDrawButtonAsHighlighted)
        buttonColour = buttonColour.brighter(0.1f);
    
    g.setColour(buttonColour);
    g.fillRoundedRectangle(bounds, 4.0f);
    
    // Draw border
    g.setColour(Colors::border.brighter(0.2f));
    g.drawRoundedRectangle(bounds, 4.0f, 1.0f);
}

juce::Font AnalysisControls::AnalysisControlsLookAndFeel::getTextButtonFont(juce::TextButton&, int buttonHeight)
{
    return juce::Font(juce::FontOptions(juce::jmin(12.0f, static_cast<float>(buttonHeight) * 0.6f)));
}