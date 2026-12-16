#pragma once

#include <JuceHeader.h>
#include <string>
#include <vector>

namespace MidiUtilities
{
    // MIDI note utilities
    int noteNameToNumber(const std::string& noteName);
    std::string noteNumberToName(int noteNumber);
    int getOctave(int noteNumber);
    int getNoteInOctave(int noteNumber);
    
    // Scale and chord utilities
    std::vector<int> transposeChord(const std::vector<int>& chord, int semitones);
    std::vector<int> invertChord(const std::vector<int>& chord, int inversion);
    bool isNoteInChord(int note, const std::vector<int>& chord);
    
    // Rhythm utilities
    int beatsToSamples(double beats, double bpm, double sampleRate);
    double samplesToBeats(int samples, double bpm, double sampleRate);
    std::vector<double> subdivideBar(int subdivisions);
    
    // MIDI message utilities
    juce::MidiMessage createNoteOn(int channel, int note, int velocity);
    juce::MidiMessage createNoteOff(int channel, int note);
    juce::MidiMessage createControlChange(int channel, int controller, int value);
    juce::MidiMessage createPitchBend(int channel, int value);
    
    // Buffer utilities
    void addNoteToBuffer(juce::MidiBuffer& buffer, int note, int velocity, 
                         int startSample, int lengthSamples, int channel = 1);
    void quantizeBuffer(juce::MidiBuffer& buffer, int quantizeValue);
    void transposeBuffer(juce::MidiBuffer& buffer, int semitones);
    
    // Velocity and timing humanization
    void humanizeVelocity(juce::MidiBuffer& buffer, double amount = 0.1);
    void humanizeTiming(juce::MidiBuffer& buffer, double amount = 0.05, double sampleRate = 44100.0);
    
    // Pattern analysis
    double calculateComplexity(const juce::MidiBuffer& buffer);
    std::vector<int> extractNotes(const juce::MidiBuffer& buffer);
    std::vector<double> extractTimings(const juce::MidiBuffer& buffer, double sampleRate);
}