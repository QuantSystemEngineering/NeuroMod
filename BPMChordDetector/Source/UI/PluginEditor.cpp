/*
  ==============================================================================

    DSGNRG Spectral BPM Detector VST3
    Copyright (c) 2025 DSGNRG/NeuroMod
    
    Licensed under BSD-3-Clause License

  ==============================================================================
*/

#include "PluginEditor.h"
#include "BinaryData.h"

//==============================================================================
BPMChordDetectorEditor::BPMChordDetectorEditor (BPMChordDetectorProcessor& p)
    : AudioProcessorEditor (&p), audioProcessor (p)
{
    titleLabel.setText("Spectral BPM Detector", juce::dontSendNotification);
    titleLabel.setJustificationType(juce::Justification::centredLeft);
    titleLabel.setColour(juce::Label::textColourId, juce::Colours::white);
    titleLabel.setFont(juce::Font(juce::FontOptions(18.0f, juce::Font::bold)));

    bpmValueLabel.setJustificationType(juce::Justification::centred);
    bpmValueLabel.setColour(juce::Label::textColourId, juce::Colours::white);
    bpmValueLabel.setText("BPM: --", juce::dontSendNotification);
    bpmValueLabel.setFont(juce::Font(juce::FontOptions(34.0f, juce::Font::plain)));

    confidenceLabel.setJustificationType(juce::Justification::centred);
    confidenceLabel.setColour(juce::Label::textColourId, juce::Colours::lightgrey);
    confidenceLabel.setText("Confidence: 0%", juce::dontSendNotification);

    analysisToggle.onClick = [this]
    {
        const bool enabled = analysisToggle.getToggleState();
        audioProcessor.setAnalysisEnabled(enabled);
        if (!enabled)
            audioProcessor.resetAnalysisState();
    };
    analysisToggle.setToggleState(audioProcessor.isAnalysisEnabled(), juce::dontSendNotification);

    sensitivitySlider.setSliderStyle(juce::Slider::LinearHorizontal);
    sensitivitySlider.setRange(0.0, 1.0, 0.01);
    sensitivitySlider.setValue(audioProcessor.getSensitivity(), juce::dontSendNotification);
    sensitivitySlider.onValueChange = [this]
    {
        audioProcessor.setSensitivity(static_cast<float>(sensitivitySlider.getValue()));
    };

    sensitivityLabel.setText("Sensitivity", juce::dontSendNotification);
    sensitivityLabel.setJustificationType(juce::Justification::centred);

    if (auto logoImage = juce::ImageFileFormat::loadFrom(BinaryData::neuromod_logo_png,
                                                         BinaryData::neuromod_logo_pngSize);
        logoImage.isValid())
    {
        logoComponent.setImage(logoImage);
        logoComponent.setInterceptsMouseClicks(false, false);
        addAndMakeVisible(logoComponent);
    }

    beatLight.setColour(juce::Label::textColourId, juce::Colours::grey);
    beatLight.setText("Beat", juce::dontSendNotification);
    addAndMakeVisible(beatLight);

    hostTempoButton.setButtonText("Use Host Tempo");
    hostTempoButton.onClick = [this] {
        audioProcessor.syncWithHostTempo(true);
    };
    addAndMakeVisible(hostTempoButton);

    tapTempoButton.setButtonText("Tap Tempo");
    tapTempoButton.onClick = [this] {
        static std::vector<double> tapTimes;
        const double currentTime = juce::Time::getMillisecondCounterHiRes() * 0.001;

        if (!tapTimes.empty() && currentTime - tapTimes.back() > 2.0) {
            tapTimes.clear(); // Reset if more than 2 seconds between taps
        }

        tapTimes.push_back(currentTime);

        if (tapTimes.size() > 1) {
            std::vector<double> intervals;
            for (size_t i = 1; i < tapTimes.size(); ++i) {
                intervals.push_back(tapTimes[i] - tapTimes[i - 1]);
            }

            const double averageInterval = std::accumulate(intervals.begin(), intervals.end(), 0.0) / intervals.size();
            const double bpm = 60.0 / averageInterval;

            audioProcessor.setBPM(static_cast<float>(bpm));
        }
    };
    addAndMakeVisible(tapTempoButton);

    filterTypeComboBox.addItem("Low Pass", 1);
    filterTypeComboBox.addItem("High Pass", 2);
    filterTypeComboBox.addItem("Band Pass", 3);
    filterTypeComboBox.onChange = [this] {
        auto selectedId = filterTypeComboBox.getSelectedId();
        // Ensure FilterType enum is accessible
        using FilterType = BPMChordDetectorProcessor::FilterType;
        if (selectedId == 1) audioProcessor.setFilterType(FilterType::LowPass);
        else if (selectedId == 2) audioProcessor.setFilterType(FilterType::HighPass);
        else if (selectedId == 3) audioProcessor.setFilterType(FilterType::BandPass);
    };
    addAndMakeVisible(filterTypeComboBox);

    // Initialize waveform variable properly
    waveformComponent.setText("Waveform", juce::dontSendNotification);
    waveformComponent.setColour(juce::Label::backgroundColourId, juce::Colours::black);
    waveformComponent.setColour(juce::Label::textColourId, juce::Colours::white);
    addAndMakeVisible(waveformComponent);

    addAndMakeVisible(titleLabel);
    addAndMakeVisible(bpmValueLabel);
    addAndMakeVisible(confidenceLabel);
    addAndMakeVisible(analysisToggle);
    addAndMakeVisible(sensitivitySlider);
    addAndMakeVisible(sensitivityLabel);

    lookAndFeel.setColour(juce::ResizableWindow::backgroundColourId, juce::Colour(0xff202020));
    setLookAndFeel(&lookAndFeel);

    setSize(defaultWidth, defaultHeight);
    startTimerHz(15);
}

BPMChordDetectorEditor::~BPMChordDetectorEditor()
{
    stopTimer();
    setLookAndFeel(nullptr);
}

//==============================================================================
void BPMChordDetectorEditor::paint (juce::Graphics& g)
{
    g.fillAll(juce::Colour(0xff202020));
}

void BPMChordDetectorEditor::resized()
{
    auto bounds = getLocalBounds().reduced(layoutMargin);

    int logoWidth = 0;
    int logoHeight = 0;
    if (auto image = logoComponent.getImage(); image.isValid())
    {
        logoWidth = image.getWidth();
        logoHeight = image.getHeight();
        logoComponent.setBounds(getWidth() - logoWidth - layoutMargin,
                                layoutMargin,
                                logoWidth,
                                logoHeight);
    }

    const int headerHeight = juce::jmax(logoHeight, 40);
    auto headerArea = bounds.removeFromTop(headerHeight);

    auto titleArea = headerArea;
    if (logoWidth > 0)
        titleArea.removeFromRight(logoWidth + layoutMargin);
    const int titleHeight = 32;
    auto titleBounds = titleArea.withHeight(titleHeight);
    titleBounds.setY(headerArea.getY() + juce::jmax(0, (headerHeight - titleHeight) / 2));
    titleLabel.setBounds(titleBounds);

    auto bpmArea = bounds.removeFromTop(60);
    bpmValueLabel.setBounds(bpmArea.reduced(10));

    confidenceLabel.setBounds(bounds.removeFromTop(24));

    bounds.removeFromTop(10);
    analysisToggle.setBounds(bounds.removeFromTop(30));

    bounds.removeFromTop(6);
    sensitivityLabel.setBounds(bounds.removeFromTop(20));
    sensitivitySlider.setBounds(bounds.removeFromTop(40));

    beatLight.setBounds(bounds.removeFromTop(40).reduced(10));
    hostTempoButton.setBounds(bounds.removeFromTop(40).reduced(10));
    tapTempoButton.setBounds(bounds.removeFromTop(40).reduced(10));

    // Adjust dropdown menu for better readability
    filterTypeComboBox.setBounds(bounds.removeFromTop(40).reduced(10));
    filterTypeComboBox.setJustificationType(juce::Justification::centred);
    filterTypeComboBox.setFont(juce::Font(16.0f));

    // Adjust waveform bounds for better visibility
    waveformComponent.setBounds(bounds.removeFromTop(150).reduced(10));
    waveformVisualizer.setBounds(10, 100, getWidth() - 20, 150);
}

void BPMChordDetectorEditor::timerCallback()
{
    const float bpm = audioProcessor.getCurrentBPM();
    if (bpm > 0.0f)
        bpmValueLabel.setText(juce::String("BPM: ") + juce::String(bpm, 1), juce::dontSendNotification);
    else
        bpmValueLabel.setText("BPM: --", juce::dontSendNotification);

    const int confidencePercent = juce::roundToInt(audioProcessor.getConfidenceLevel() * 100.0f);
    confidenceLabel.setText("Confidence: " + juce::String(confidencePercent) + "%", juce::dontSendNotification);

    if (analysisToggle.getToggleState() != audioProcessor.isAnalysisEnabled())
        analysisToggle.setToggleState(audioProcessor.isAnalysisEnabled(), juce::dontSendNotification);

    // Ensure compatibility with JUCE API
    beatLight.setColour(juce::Label::textColourId, audioProcessor.isBeatDetected() ? juce::Colours::red : juce::Colours::grey);

    const auto& waveform = audioProcessor.getWaveform();
    const auto& beatMarkers = audioProcessor.getBeatMarkers();

    // Update waveform visualizer with waveform and beat markers
    if (audioProcessor.getWaveformBuffer().getNumSamples() > 0)
    {
        waveformVisualizer.setWaveform(audioProcessor.getWaveformBuffer());
    }

    if (!audioProcessor.getBeatMarkers().empty())
    {
        waveformVisualizer.setBeatMarkers(audioProcessor.getBeatMarkers());
    }
}