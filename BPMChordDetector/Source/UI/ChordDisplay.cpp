/*
  ==============================================================================

    Chord Display Component Implementation
    
    DSGNRG Spectral BPM Detector VST3
    Copyright (c) 2025 DSGNRG/NeuroMod
    
    Licensed under BSD-3-Clause License

  ==============================================================================
*/

#include "ChordDisplay.h"
#include <array>
#include <map>

//==============================================================================
ChordDisplay::ChordDisplay()
{
    currentChordInfo = ChordInfo("No Chord");
    targetChordInfo = ChordInfo("No Chord");
    
    // Start animation timer
    startTimerHz(60);
}

ChordDisplay::~ChordDisplay()
{
    stopTimer();
}

//==============================================================================
void ChordDisplay::paint(juce::Graphics& g)
{
    auto bounds = getLocalBounds().toFloat();
    
    // Fill background
    g.setColour(Colors::background);
    g.fillRoundedRectangle(bounds, 6.0f);
    
    // Draw border
    g.setColour(Colors::border);
    g.drawRoundedRectangle(bounds, 6.0f, 1.0f);
    
    // Draw components
    drawLabel(g, labelArea);
    drawChordName(g, chordNameArea);
    drawChordNotes(g, chordNotesArea);
}

void ChordDisplay::resized()
{
    auto bounds = getLocalBounds().toFloat().reduced(8.0f);
    
    // Layout areas
    labelArea = bounds.removeFromTop(20.0f);
    chordNotesArea = bounds.removeFromBottom(bounds.getHeight() * 0.4f);
    chordNameArea = bounds.reduced(0.0f, 5.0f);
}

void ChordDisplay::timerCallback()
{
    bool needsRepaint = false;
    
    // Handle chord transition
    if (isTransitioning)
    {
        transitionProgress += transitionSpeed;
        if (transitionProgress >= 1.0f)
        {
            transitionProgress = 1.0f;
            isTransitioning = false;
            currentChordInfo = targetChordInfo;
            currentChord = targetChord;
        }
        needsRepaint = true;
    }
    
    // Smooth confidence animation
    float confidenceDiff = targetConfidence - currentConfidence;
    if (std::abs(confidenceDiff) > 0.001f)
    {
        currentConfidence += confidenceDiff * 0.2f;
        needsRepaint = true;
    }
    
    if (needsRepaint)
        repaint();
}

//==============================================================================
void ChordDisplay::setChord(const juce::String& newChord)
{
    if (newChord != targetChord)
    {
        targetChord = newChord;
        targetChordInfo = ChordInfo(newChord);
        
        // Start transition if chord actually changed
        if (newChord != currentChord)
        {
            isTransitioning = true;
            transitionProgress = 0.0f;
        }
    }
}

void ChordDisplay::setConfidence(float newConfidence)
{
    targetConfidence = juce::jlimit(0.0f, 1.0f, newConfidence);
}

//==============================================================================
void ChordDisplay::drawLabel(juce::Graphics& g, const juce::Rectangle<float>& area)
{
    g.setColour(Colors::textSecondary);
        g.setFont(juce::Font(juce::FontOptions(12.0f, juce::Font::bold)));
    g.drawText("CHORD", area, juce::Justification::centred);
}

void ChordDisplay::drawChordName(juce::Graphics& g, const juce::Rectangle<float>& area)
{
    // Choose color based on confidence
    juce::Colour textColor = getChordColor(currentConfidence);
    
    // Handle transition between chords
    if (isTransitioning && transitionProgress < 1.0f)
    {
        // Draw fading out old chord
        g.setColour(textColor.withAlpha(1.0f - transitionProgress));
        float fontSize1 = juce::jmin(area.getHeight() * 0.6f, area.getWidth() * 0.2f);
            g.setFont(juce::Font(juce::FontOptions(fontSize1, juce::Font::bold)));
        g.drawText(currentChord, area, juce::Justification::centred);
        
        // Draw fading in new chord
        g.setColour(textColor.withAlpha(transitionProgress));
        float fontSize2 = juce::jmin(area.getHeight() * 0.6f, area.getWidth() * 0.2f);
            g.setFont(juce::Font(juce::FontOptions(fontSize2, juce::Font::bold)));
        
        // Slightly offset new chord for smooth transition
        auto newChordArea = area.translated(0.0f, (1.0f - transitionProgress) * 10.0f);
        g.drawText(targetChord, newChordArea, juce::Justification::centred);
    }
    else
    {
        // Draw stable chord
        g.setColour(textColor);
        float fontSize = juce::jmin(area.getHeight() * 0.6f, area.getWidth() * 0.2f);
            g.setFont(juce::Font(juce::FontOptions(fontSize, juce::Font::bold)));
        g.drawText(currentChord, area, juce::Justification::centred);
        
        // Add glow effect for high confidence
        if (currentConfidence > 0.8f && currentChord != "No Chord")
        {
            g.setColour(Colors::accent.withAlpha(0.3f));
            auto glowArea = area.expanded(2.0f);
                g.setFont(juce::Font(juce::FontOptions(fontSize, juce::Font::bold)));
            g.drawText(currentChord, glowArea, juce::Justification::centred);
        }
    }
}

void ChordDisplay::drawChordNotes(juce::Graphics& g, const juce::Rectangle<float>& area)
{
    if (currentChord == "No Chord")
        return;
    
    // Draw chord notes as circles arranged in a row
    const int numNotes = 12; // Chromatic scale
    float noteWidth = area.getWidth() / static_cast<float>(numNotes);
    float noteHeight = juce::jmin(noteWidth, area.getHeight());
    
    // Center the notes vertically
    float startY = area.getY() + (area.getHeight() - noteHeight) * 0.5f;
    
    for (int i = 0; i < numNotes; ++i)
    {
        juce::Rectangle<float> noteArea(
            area.getX() + i * noteWidth + noteWidth * 0.1f,
            startY,
            noteWidth * 0.8f,
            noteHeight
        );
        
        // Check if this note is in the current chord
        bool isActive = false;
        
        for (int note : currentChordInfo.notes)
        {
            if (note % 12 == i)
            {
                isActive = true;
                break;
            }
        }
        
        // Handle transition between chords
        float alpha = 1.0f;
        if (isTransitioning)
        {
            // Check if note is in target chord too
            bool isActiveInTarget = false;
            for (int note : targetChordInfo.notes)
            {
                if (note % 12 == i)
                {
                    isActiveInTarget = true;
                    break;
                }
            }
            
            // Adjust alpha for transition
            if (isActive && !isActiveInTarget)
                alpha = 1.0f - transitionProgress; // Fading out
            else if (!isActive && isActiveInTarget)
                alpha = transitionProgress; // Fading in
        }
        
        drawNoteCircle(g, noteArea, i, isActive || (isTransitioning && alpha > 0.0f), alpha);
    }
    
    // Draw note names below
    g.setColour(Colors::textSecondary.withAlpha(0.7f));
        g.setFont(juce::Font(juce::FontOptions(8.0f)));
    
    for (int i = 0; i < numNotes; ++i)
    {
        juce::String noteName = semitoneToNoteName(i);
        
        // Use sharp names for black keys for consistency
        if (noteName.contains("#"))
            g.setColour(Colors::textSecondary.withAlpha(0.5f));
        else
            g.setColour(Colors::textSecondary.withAlpha(0.7f));
        
        juce::Rectangle<float> noteLabelArea(
            area.getX() + i * noteWidth,
            area.getBottom() - 12.0f,
            noteWidth,
            10.0f
        );
        
        g.drawText(noteName, noteLabelArea, juce::Justification::centred);
    }
}

void ChordDisplay::drawNoteCircle(juce::Graphics& g, const juce::Rectangle<float>& area, 
                                 int noteIndex, bool isActive, float alpha)
{
    juce::ignoreUnused(noteIndex);

    auto circleArea = area.reduced(2.0f);
    
    if (isActive)
    {
        // Active note
        g.setColour(Colors::noteActive.withAlpha(alpha * currentConfidence));
        g.fillEllipse(circleArea);
        
        // Add inner glow
        g.setColour(Colors::accent.withAlpha(alpha * 0.8f));
        g.fillEllipse(circleArea.reduced(1.0f));
        
        // Border
        g.setColour(Colors::accent.withAlpha(alpha));
        g.drawEllipse(circleArea, 1.5f);
    }
    else
    {
        // Inactive note
        g.setColour(Colors::noteInactive.withAlpha(alpha * 0.3f));
        g.fillEllipse(circleArea);
        
        g.setColour(Colors::border.withAlpha(alpha * 0.5f));
        g.drawEllipse(circleArea, 1.0f);
    }
}

//==============================================================================
juce::Colour ChordDisplay::getChordColor(float confidence) const
{
    if (currentChord == "No Chord")
        return Colors::textSecondary;
    
    if (confidence > 0.7f)
        return Colors::accent;
    else if (confidence > 0.4f)
        return Colors::text;
    else
        return Colors::text.withAlpha(0.6f);
}

int ChordDisplay::noteNameToSemitone(const juce::String& noteName) const
{
    static const std::map<juce::String, int> noteMap = {
        {"C", 0}, {"C#", 1}, {"Db", 1}, {"D", 2}, {"D#", 3}, {"Eb", 3},
        {"E", 4}, {"F", 5}, {"F#", 6}, {"Gb", 6}, {"G", 7}, {"G#", 8},
        {"Ab", 8}, {"A", 9}, {"A#", 10}, {"Bb", 10}, {"B", 11}
    };
    
    auto it = noteMap.find(noteName);
    return (it != noteMap.end()) ? it->second : 0;
}

juce::String ChordDisplay::semitoneToNoteName(int semitone) const
{
    static const std::array<juce::String, 12> noteNames = {
        "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"
    };
    
    return noteNames[semitone % 12];
}

//==============================================================================
void ChordDisplay::ChordInfo::parseChord(const juce::String& chordName)
{
    name = chordName;
    notes.clear();
    
    if (chordName == "No Chord" || chordName.isEmpty())
    {
        rootNote = "";
        chordType = "";
        return;
    }
    
    // Simple chord parsing - extract root note and chord type
    rootNote = chordName.substring(0, 1);
    if (chordName.length() > 1 && (chordName[1] == '#' || chordName[1] == 'b'))
    {
        rootNote += chordName.substring(1, 2);
        chordType = chordName.substring(2);
    }
    else
    {
        chordType = chordName.substring(1);
    }
    
    // Get root semitone
    std::map<juce::String, int> noteMap = {
        {"C", 0}, {"C#", 1}, {"Db", 1}, {"D", 2}, {"D#", 3}, {"Eb", 3},
        {"E", 4}, {"F", 5}, {"F#", 6}, {"Gb", 6}, {"G", 7}, {"G#", 8},
        {"Ab", 8}, {"A", 9}, {"A#", 10}, {"Bb", 10}, {"B", 11}
    };
    
    int root = 0;
    auto it = noteMap.find(rootNote);
    if (it != noteMap.end())
        root = it->second;
    
    // Build chord notes based on chord type
    if (chordType.isEmpty() || chordType == "maj")
    {
        // Major chord: root, major third, fifth
        notes = {root, root + 4, root + 7};
    }
    else if (chordType == "m" || chordType == "min")
    {
        // Minor chord: root, minor third, fifth
        notes = {root, root + 3, root + 7};
    }
    else if (chordType == "7")
    {
        // Dominant 7th: root, major third, fifth, minor seventh
        notes = {root, root + 4, root + 7, root + 10};
    }
    else if (chordType == "m7")
    {
        // Minor 7th: root, minor third, fifth, minor seventh
        notes = {root, root + 3, root + 7, root + 10};
    }
    else if (chordType == "dim")
    {
        // Diminished: root, minor third, diminished fifth
        notes = {root, root + 3, root + 6};
    }
    else if (chordType == "aug")
    {
        // Augmented: root, major third, augmented fifth
        notes = {root, root + 4, root + 8};
    }
    else
    {
        // Default to major if unknown
        notes = {root, root + 4, root + 7};
    }
    
    // Normalize notes to 0-11 range
    for (int& note : notes)
    {
        note = note % 12;
        if (note < 0) note += 12;
    }
}