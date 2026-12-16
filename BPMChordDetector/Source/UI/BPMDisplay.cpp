/*
  ==============================================================================

    BPM Display Component Implementation
    
    DSGNRG Spectral BPM Detector VST3
    Copyright (c) 2025 DSGNRG/NeuroMod
    
    Licensed under BSD-3-Clause License

  ==============================================================================
*/

#include "BPMDisplay.h"
#include <cmath>

//==============================================================================
BPMDisplay::BPMDisplay()
{
    // Start animation timer (60 FPS for smooth animations)
    startTimerHz(60);
}

BPMDisplay::~BPMDisplay()
{
    stopTimer();
}

//==============================================================================
void BPMDisplay::paint(juce::Graphics& g)
{
    auto bounds = getLocalBounds().toFloat();
    
    // Fill background
    g.setColour(Colors::background);
    g.fillRoundedRectangle(bounds, 6.0f);
    
    // Draw border
    g.setColour(Colors::border);
    g.drawRoundedRectangle(bounds, 6.0f, 1.0f);
    
    // Draw components
    drawLabel(g, currentLabelArea, "Current BPM");
    drawBPMNumber(g, bpmDisplayArea);
    drawLabel(g, runningLabelArea, "Running BPM");
    drawRunningBPM(g, runningBpmArea);
    drawConfidenceMeter(g, confidenceMeterArea);
}

void BPMDisplay::resized()
{
    auto bounds = getLocalBounds().toFloat().reduced(8.0f);

    confidenceMeterArea = bounds.removeFromBottom(15.0f);
    bounds.removeFromBottom(6.0f);

    auto runningSection = bounds.removeFromBottom(bounds.getHeight() * 0.4f);
    runningLabelArea = runningSection.removeFromTop(16.0f);
    runningBpmArea = runningSection;

    bounds.removeFromBottom(6.0f);

    currentLabelArea = bounds.removeFromTop(18.0f);
    bpmDisplayArea = bounds.reduced(0.0f, 4.0f);
}

void BPMDisplay::timerCallback()
{
    // Smooth animation towards target values
    float bpmDiff = targetBPM - currentBPM;
    if (std::abs(bpmDiff) > 0.01f)
    {
        currentBPM += bpmDiff * bpmSmoothingFactor;
        repaint();
    }

    float runningDiff = targetRunningBPM - currentRunningBPM;
    if (std::abs(runningDiff) > 0.01f)
    {
        currentRunningBPM += runningDiff * runningSmoothingFactor;
        repaint();
    }
    
    updateConfidenceDisplay();
}

//==============================================================================
void BPMDisplay::setBPM(float newBPM)
{
    if (newBPM > 0.0f)
    {
        targetBPM = juce::jlimit(30.0f, 400.0f, newBPM);
    }
    else
    {
        targetBPM = 0.0f;
    }
}

void BPMDisplay::setConfidence(float newConfidence)
{
    targetConfidence = juce::jlimit(0.0f, 1.0f, newConfidence);
}

void BPMDisplay::setRunningBPM(float newRunningBPM)
{
    if (newRunningBPM > 0.0f)
    {
        targetRunningBPM = juce::jlimit(30.0f, 400.0f, newRunningBPM);
    }
    else
    {
        targetRunningBPM = 0.0f;
    }
}

//==============================================================================
void BPMDisplay::drawLabel(juce::Graphics& g, const juce::Rectangle<float>& area, const juce::String& text)
{
    g.setColour(Colors::text.withAlpha(0.8f));
    g.setFont(juce::Font(juce::FontOptions(12.0f, juce::Font::bold)));
    g.drawText(text, area, juce::Justification::centred);
}

void BPMDisplay::drawBPMNumber(juce::Graphics& g, const juce::Rectangle<float>& area)
{
    const bool hasBpm = currentBPM > 0.0f;

    // Choose color based on confidence
    juce::Colour textColor = Colors::text;
    if (currentConfidence > 0.7f)
        textColor = Colors::accent;
    else if (currentConfidence > 0.4f)
        textColor = Colors::text;
    else
        textColor = Colors::text.withAlpha(0.6f);
    
    if (!hasBpm)
        textColor = Colors::text.withAlpha(0.4f);

    g.setColour(textColor);
    
    // Calculate font size based on area
    float fontSize = juce::jmin(area.getHeight() * 0.8f, area.getWidth() * 0.3f);
    g.setFont(juce::Font(juce::FontOptions(fontSize, juce::Font::bold)));
    
    // Format BPM with one decimal place
    juce::String bpmText = hasBpm ? juce::String(currentBPM, 1) : juce::String("---");
    
    g.drawText(bpmText, area, juce::Justification::centred);
    
    // Draw subtle glow effect for high confidence
    if (currentConfidence > 0.8f)
    {
        g.setColour(Colors::accent.withAlpha(0.3f));
        auto glowArea = area.expanded(2.0f);
    g.setFont(juce::Font(juce::FontOptions(fontSize, juce::Font::bold)));
        g.drawText(bpmText, glowArea, juce::Justification::centred);
    }
}

void BPMDisplay::drawRunningBPM(juce::Graphics& g, const juce::Rectangle<float>& area)
{
    const bool hasRunning = currentRunningBPM > 0.0f;
    float delta = std::abs(currentBPM - currentRunningBPM);
    auto colour = delta > 1.5f ? Colors::accentDim : Colors::text.withAlpha(0.75f);
    if (!hasRunning)
        colour = Colors::text.withAlpha(0.4f);
    g.setColour(colour);
    float fontSize = juce::jmin(area.getHeight() * 0.7f, area.getWidth() * 0.25f);
    g.setFont(juce::Font(juce::FontOptions(fontSize, juce::Font::bold)));
    juce::String bpmText = hasRunning ? juce::String(currentRunningBPM, 1) : juce::String("---");
    g.drawText(bpmText, area, juce::Justification::centred);
}

void BPMDisplay::drawConfidenceMeter(juce::Graphics& g, const juce::Rectangle<float>& area)
{
    // Background
    g.setColour(Colors::border);
    g.fillRoundedRectangle(area, 3.0f);
    
    // Confidence bar
    if (currentConfidence > 0.0f)
    {
        auto fillArea = area;
        fillArea.setWidth(area.getWidth() * currentConfidence);
        
        g.setColour(getConfidenceColor(currentConfidence));
        g.fillRoundedRectangle(fillArea, 3.0f);
        
        // Add subtle gradient
        juce::ColourGradient gradient(
            getConfidenceColor(currentConfidence).withAlpha(0.8f),
            fillArea.getX(), fillArea.getY(),
            getConfidenceColor(currentConfidence).withAlpha(1.0f),
            fillArea.getX(), fillArea.getBottom(),
            false
        );
        
        g.setGradientFill(gradient);
        g.fillRoundedRectangle(fillArea, 3.0f);
    }
    
    // Border
    g.setColour(Colors::border.brighter(0.2f));
    g.drawRoundedRectangle(area, 3.0f, 1.0f);
    
    // Confidence percentage text
    if (area.getWidth() > 60.0f) // Only show text if there's enough space
    {
        g.setColour(Colors::text.withAlpha(0.7f));
    g.setFont(juce::Font(juce::FontOptions(9.0f)));
        
        juce::String confidenceText = juce::String(static_cast<int>(currentConfidence * 100)) + "%";
        g.drawText(confidenceText, area, juce::Justification::centred);
    }
}

juce::Colour BPMDisplay::getConfidenceColor(float confidence) const
{
    if (confidence < 0.3f)
        return Colors::confidenceLow;
    else if (confidence < 0.7f)
        return Colors::confidenceMid;
    else
        return Colors::confidenceHigh;
}

void BPMDisplay::updateConfidenceDisplay() {
    float confidenceDiff = targetConfidence - currentConfidence;
    if (std::abs(confidenceDiff) > 0.001f) {
        currentConfidence += confidenceDiff * confidenceSmoothingFactor;
    }
    repaint(confidenceMeterArea);
}