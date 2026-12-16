#pragma once

#include <JuceHeader.h>
#include "MusicTheory.h"
#include "PatternGenerator.h"
#include <memory>
#include <vector>

class ComposerEngine
{
public:
    ComposerEngine();
    ~ComposerEngine();
    
    // Setup
    void setSampleRate(double sampleRate);
    void setBlockSize(int blockSize);
    
    // Composition control
    void startComposition();
    void stopComposition();
    void pauseComposition();
    bool isActive() const { return isComposing; }
    
    // Generation
    juce::MidiBuffer generateMidi();
    bool shouldGenerate() const;
    
    // Parameters
    void setTempo(double bpm);
    void setComplexity(double complexity); // 0.0 - 1.0
    void setKey(int key); // 0-11 (C-B)
    void setScale(MusicTheory::ScaleType scale);
    void setGenre(PatternGenerator::GenreType genre);
    
    // Real-time info
    std::vector<int> getCurrentNotes() const;
    double getCurrentTempo() const { return tempo; }
    
private:
    std::unique_ptr<MusicTheory> musicTheory;
    std::unique_ptr<PatternGenerator> patternGenerator;
    
    bool isComposing = false;
    double sampleRate = 44100.0;
    int blockSize = 512;
    double tempo = 140.0;
    double complexity = 0.5;
    
    // Composition state
    int currentBar = 0;
    int samplesPerBar = 0;
    int sampleCounter = 0;
    
    std::vector<int> activeNotes;
    juce::MidiBuffer pendingMidi;
    
    void updateSamplesPerBar();
    void generateNextBar();
    void addNoteToBuffer(int note, int velocity, int startSample, int length, int channel = 1);
};