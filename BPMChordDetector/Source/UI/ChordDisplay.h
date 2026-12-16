/*
  ==============================================================================

    Chord Display Component
    
    DSGNRG Spectral BPM Detector VST3
    Copyright (c) 2025 DSGNRG/NeuroMod
    
    Licensed under BSD-3-Clause License

  ==============================================================================
*/

#pragma once

#include <JuceHeader.h>
#include <vector>

//==============================================================================
/**
 * Animated chord display component with musical notation visualization.
 * 
 * Features:
 * - Large chord name display
 * - Visual chord diagram/notes representation
 * - Smooth transitions between chords
 * - Confidence-based styling
 */
class ChordDisplay : public juce::Component,
                     public juce::Timer
{
public:
    ChordDisplay();
    ~ChordDisplay() override;

    //==============================================================================
    void paint(juce::Graphics& g) override;
    void resized() override;
    void timerCallback() override;

    //==============================================================================
    void setChord(const juce::String& newChord);
    void setConfidence(float newConfidence);

private:
    //==============================================================================
    // Current values
    juce::String currentChord { "No Chord" };
    juce::String targetChord { "No Chord" };
    float currentConfidence { 0.0f };
    float targetConfidence { 0.0f };
    
    // Animation state
    bool isTransitioning { false };
    float transitionProgress { 0.0f };
    static constexpr float transitionSpeed = 0.15f;
    
    // Visual elements
    juce::Rectangle<float> chordNameArea;
    juce::Rectangle<float> chordNotesArea;
    juce::Rectangle<float> labelArea;
    
    // Colors matching plugin theme - Turquoise scheme
    struct Colors
    {
        static inline const juce::Colour background { 0xff1a1a1a };
        static inline const juce::Colour text { 0xff00CED1 }; // Turquoise
        static inline const juce::Colour textSecondary { 0xff00CED1 }; // Turquoise
        static inline const juce::Colour accent { 0xff00CED1 }; // Turquoise
        static inline const juce::Colour accentDim { 0x8800CED1 }; // Turquoise with alpha
        static inline const juce::Colour border { 0xff404040 };
        static inline const juce::Colour noteActive { 0xff00CED1 }; // Turquoise
        static inline const juce::Colour noteInactive { 0x4000CED1 }; // Turquoise with alpha
    };
    
    // Chord analysis
    struct ChordInfo
    {
        juce::String name;
        juce::String rootNote;
        juce::String chordType;
        std::vector<int> notes; // MIDI note numbers relative to root
        
        ChordInfo(const juce::String& chordName = "No Chord")
        {
            parseChord(chordName);
        }
        
        void parseChord(const juce::String& chordName);
    };
    
    ChordInfo currentChordInfo;
    ChordInfo targetChordInfo;
    
    // Helper methods
    void drawLabel(juce::Graphics& g, const juce::Rectangle<float>& area);
    void drawChordName(juce::Graphics& g, const juce::Rectangle<float>& area);
    void drawChordNotes(juce::Graphics& g, const juce::Rectangle<float>& area);
    void drawNoteCircle(juce::Graphics& g, const juce::Rectangle<float>& area, 
                       int noteIndex, bool isActive, float alpha = 1.0f);
    
    juce::Colour getChordColor(float confidence) const;
    int noteNameToSemitone(const juce::String& noteName) const;
    juce::String semitoneToNoteName(int semitone) const;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(ChordDisplay)
};