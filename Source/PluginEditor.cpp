#include "PluginProcessor.h"
#include "PluginEditor.h"

DSGNRGAudioProcessorEditor::DSGNRGAudioProcessorEditor(DSGNRGAudioProcessor& p)
    : AudioProcessorEditor(&p), audioProcessor(p)
{
#ifdef DSGNRG_DEBUG_LOG
    juce::File f("G:/ANITGRAVITY_PROJECTS/DSGNRG_DNB_MIDI_VST3/standalone_debug.log");
    f.appendText("DSGNRGAudioProcessorEditor constructor entered.\n");
#endif
    setSize(800, 600);
    setupComponents();
    startTimerHz(30); // 30 FPS for real-time updates
#ifdef DSGNRG_DEBUG_LOG
    f.appendText("DSGNRGAudioProcessorEditor constructor finished.\n");
#endif
}

DSGNRGAudioProcessorEditor::~DSGNRGAudioProcessorEditor()
{
#ifdef DSGNRG_DEBUG_LOG
    juce::File f("G:/ANITGRAVITY_PROJECTS/DSGNRG_DNB_MIDI_VST3/standalone_debug.log");
    f.appendText("DSGNRGAudioProcessorEditor destructor called.\n");
#endif
}

void DSGNRGAudioProcessorEditor::setupComponents()
{
    // Generate Button
    generateButton.setButtonText("Generate Composition");
    generateButton.addListener(this);
    addAndMakeVisible(generateButton);
    
    // Reaper Connection Button
    connectReaperButton.setButtonText("Connect to Reaper");
    connectReaperButton.addListener(this);
    addAndMakeVisible(connectReaperButton);
    
    // AI Model Button
    loadAIModelButton.setButtonText("Load AI Model");
    loadAIModelButton.addListener(this);
    addAndMakeVisible(loadAIModelButton);
    
    // Tempo Slider
    tempoSlider.setRange(60, 200, 1);
    tempoSlider.setValue(140);
    tempoSlider.setSliderStyle(juce::Slider::RotaryHorizontalVerticalDrag);
    tempoSlider.addListener(this);
    addAndMakeVisible(tempoSlider);
    
    tempoLabel.setText("Tempo", juce::dontSendNotification);
    tempoLabel.attachToComponent(&tempoSlider, false);
    addAndMakeVisible(tempoLabel);
    
    // Complexity Slider
    complexitySlider.setRange(0.0, 1.0, 0.01);
    complexitySlider.setValue(0.5);
    complexitySlider.setSliderStyle(juce::Slider::RotaryHorizontalVerticalDrag);
    complexitySlider.addListener(this);
    addAndMakeVisible(complexitySlider);
    
    complexityLabel.setText("Complexity", juce::dontSendNotification);
    complexityLabel.attachToComponent(&complexitySlider, false);
    addAndMakeVisible(complexityLabel);
    
    // Key Slider
    keySlider.setRange(0, 11, 1);
    keySlider.setValue(0); // C
    keySlider.setSliderStyle(juce::Slider::RotaryHorizontalVerticalDrag);
    keySlider.addListener(this);
    addAndMakeVisible(keySlider);
    
    keyLabel.setText("Key", juce::dontSendNotification);
    keyLabel.attachToComponent(&keySlider, false);
    addAndMakeVisible(keyLabel);
    
    // Scale Selector
    scaleSelector.addItem("Major", 1);
    scaleSelector.addItem("Minor", 2);
    scaleSelector.addItem("Dorian", 3);
    scaleSelector.addItem("Mixolydian", 4);
    scaleSelector.setSelectedId(1);
    addAndMakeVisible(scaleSelector);
    
    // Genre Selector
    genreSelector.addItem("DNB", 1);
    genreSelector.addItem("Jungle", 2);
    genreSelector.addItem("Liquid DNB", 3);
    genreSelector.addItem("Neurofunk", 4);
    genreSelector.setSelectedId(1);
    addAndMakeVisible(genreSelector);
    
    // Status Label
    statusLabel.setText("Ready to compose...", juce::dontSendNotification);
    statusLabel.setJustificationType(juce::Justification::centred);
    addAndMakeVisible(statusLabel);
}

void DSGNRGAudioProcessorEditor::paint(juce::Graphics& g)
{
    // Background
    g.fillAll(getLookAndFeel().findColour(juce::ResizableWindow::backgroundColourId));
    
    // Title
    g.setColour(juce::Colours::white);
    g.setFont(24.0f);
    g.drawFittedText("DSGNRG DNB MIDI Composer", getLocalBounds().removeFromTop(50), 
                     juce::Justification::centred, 1);
    
    // Visualization Area Background
    g.setColour(juce::Colours::darkgrey);
    g.fillRect(visualizationArea);
    
    // Draw active notes visualization
    g.setColour(juce::Colours::cyan);
    for (int note : activeNotes)
    {
        int x = visualizationArea.getX() + (note % 12) * (visualizationArea.getWidth() / 12);
        int y = visualizationArea.getY() + (127 - note) * visualizationArea.getHeight() / 128;
        g.fillRect(x, y, 10, 5);
    }
}

void DSGNRGAudioProcessorEditor::resized()
{
    auto bounds = getLocalBounds();
    bounds.removeFromTop(50); // Title space
    
    // Top row - buttons
    auto buttonArea = bounds.removeFromTop(60);
    generateButton.setBounds(buttonArea.removeFromLeft(200).reduced(5));
    connectReaperButton.setBounds(buttonArea.removeFromLeft(200).reduced(5));
    loadAIModelButton.setBounds(buttonArea.removeFromLeft(200).reduced(5));
    
    // Second row - selectors
    auto selectorArea = bounds.removeFromTop(40);
    scaleSelector.setBounds(selectorArea.removeFromLeft(150).reduced(5));
    genreSelector.setBounds(selectorArea.removeFromLeft(150).reduced(5));
    
    // Third row - sliders
    auto sliderArea = bounds.removeFromTop(100);
    tempoSlider.setBounds(sliderArea.removeFromLeft(150).reduced(10));
    complexitySlider.setBounds(sliderArea.removeFromLeft(150).reduced(10));
    keySlider.setBounds(sliderArea.removeFromLeft(150).reduced(10));
    
    // Visualization area
    visualizationArea = bounds.removeFromTop(300).reduced(10);
    
    // Status at bottom
    statusLabel.setBounds(bounds.removeFromBottom(30));
}

void DSGNRGAudioProcessorEditor::timerCallback()
{
    updateVisualization();
    repaint();
}

void DSGNRGAudioProcessorEditor::updateVisualization()
{
    // Get current active notes from the composer module
    activeNotes.clear();
    if (auto* composer = audioProcessor.getComposerModule())
    {
        if (composer->isComposing())
        {
            activeNotes = composer->getCurrentNotes();
        }
    }
}

void DSGNRGAudioProcessorEditor::buttonClicked(juce::Button* button)
{
    if (button == &generateButton)
    {
        statusLabel.setText("Generating composition...", juce::dontSendNotification);
        audioProcessor.triggerComposition();
        statusLabel.setText("Composition generated!", juce::dontSendNotification);
    }
    else if (button == &connectReaperButton)
    {
        statusLabel.setText("Connecting to Reaper...", juce::dontSendNotification);
        audioProcessor.sendToReaper();
        statusLabel.setText("Connected to Reaper!", juce::dontSendNotification);
    }
    else if (button == &loadAIModelButton)
    {
        statusLabel.setText("Loading AI model...", juce::dontSendNotification);
        audioProcessor.loadAIModel("models/dnb_generator.py");
        statusLabel.setText("AI model loaded!", juce::dontSendNotification);
    }
}

void DSGNRGAudioProcessorEditor::sliderValueChanged(juce::Slider* slider)
{
    if (auto* composer = audioProcessor.getComposerModule())
    {
        if (slider == &tempoSlider)
        {
            composer->setTempo(tempoSlider.getValue());
        }
        else if (slider == &complexitySlider)
        {
            composer->setComplexity(complexitySlider.getValue());
        }
        else if (slider == &keySlider)
        {
            composer->setKey(static_cast<int>(keySlider.getValue()));
        }
    }
}