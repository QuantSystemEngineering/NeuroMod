#include "MidiUtilities.h"
#include <map>
#include <random>
#include <cmath>

namespace MidiUtilities
{
    static const std::map<std::string, int> noteMap = {
        {"C", 0}, {"C#", 1}, {"Db", 1}, {"D", 2}, {"D#", 3}, {"Eb", 3},
        {"E", 4}, {"F", 5}, {"F#", 6}, {"Gb", 6}, {"G", 7}, {"G#", 8},
        {"Ab", 8}, {"A", 9}, {"A#", 10}, {"Bb", 10}, {"B", 11}
    };
    
    static const std::vector<std::string> noteNames = {
        "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"
    };
    
    int noteNameToNumber(const std::string& noteName)
    {
        if (noteName.length() < 1)
            return -1;
            
        std::string note = noteName.substr(0, noteName.length() - 1);
        int octave = 4; // Default octave
        
        if (noteName.back() >= '0' && noteName.back() <= '9')
        {
            octave = noteName.back() - '0';
        }
        
        auto it = noteMap.find(note);
        if (it != noteMap.end())
        {
            return (octave + 1) * 12 + it->second;
        }
        
        return -1;
    }
    
    std::string noteNumberToName(int noteNumber)
    {
        if (noteNumber < 0 || noteNumber > 127)
            return "Invalid";
            
        int octave = (noteNumber / 12) - 1;
        int noteIndex = noteNumber % 12;
        
        return noteNames[noteIndex] + std::to_string(octave);
    }
    
    int getOctave(int noteNumber)
    {
        return (noteNumber / 12) - 1;
    }
    
    int getNoteInOctave(int noteNumber)
    {
        return noteNumber % 12;
    }
    
    std::vector<int> transposeChord(const std::vector<int>& chord, int semitones)
    {
        std::vector<int> transposed;
        for (int note : chord)
        {
            transposed.push_back(note + semitones);
        }
        return transposed;
    }
    
    std::vector<int> invertChord(const std::vector<int>& chord, int inversion)
    {
        if (chord.empty() || inversion <= 0)
            return chord;
            
        std::vector<int> inverted = chord;
        
        for (int i = 0; i < inversion && !inverted.empty(); ++i)
        {
            int note = inverted.front();
            inverted.erase(inverted.begin());
            inverted.push_back(note + 12); // Move to next octave
        }
        
        return inverted;
    }
    
    bool isNoteInChord(int note, const std::vector<int>& chord)
    {
        int noteClass = note % 12;
        for (int chordNote : chord)
        {
            if (chordNote % 12 == noteClass)
                return true;
        }
        return false;
    }
    
    int beatsToSamples(double beats, double bpm, double sampleRate)
    {
        double beatsPerSecond = bpm / 60.0;
        double seconds = beats / beatsPerSecond;
        return static_cast<int>(seconds * sampleRate);
    }
    
    double samplesToBeats(int samples, double bpm, double sampleRate)
    {
        double seconds = samples / sampleRate;
        double beatsPerSecond = bpm / 60.0;
        return seconds * beatsPerSecond;
    }
    
    std::vector<double> subdivideBar(int subdivisions)
    {
        std::vector<double> positions;
        for (int i = 0; i < subdivisions; ++i)
        {
            positions.push_back(static_cast<double>(i) / subdivisions * 4.0); // 4 beats per bar
        }
        return positions;
    }
    
    juce::MidiMessage createNoteOn(int channel, int note, int velocity)
    {
        return juce::MidiMessage::noteOn(channel, note, static_cast<juce::uint8>(velocity));
    }
    
    juce::MidiMessage createNoteOff(int channel, int note)
    {
        return juce::MidiMessage::noteOff(channel, note);
    }
    
    juce::MidiMessage createControlChange(int channel, int controller, int value)
    {
        return juce::MidiMessage::controllerEvent(channel, controller, value);
    }
    
    juce::MidiMessage createPitchBend(int channel, int value)
    {
        return juce::MidiMessage::pitchWheel(channel, value);
    }
    
    void addNoteToBuffer(juce::MidiBuffer& buffer, int note, int velocity, 
                         int startSample, int lengthSamples, int channel)
    {
        // Note on
        auto noteOn = createNoteOn(channel, note, velocity);
        buffer.addEvent(noteOn, startSample);
        
        // Note off
        auto noteOff = createNoteOff(channel, note);
        buffer.addEvent(noteOff, startSample + lengthSamples);
    }
    
    void quantizeBuffer(juce::MidiBuffer& buffer, int quantizeValue)
    {
        juce::MidiBuffer quantized;
        
        for (auto it : buffer)
        {
            auto message = it.getMessage();
            int samplePos = it.samplePosition;
            
            // Quantize to nearest grid position
            int quantizedPos = (samplePos / quantizeValue) * quantizeValue;
            
            quantized.addEvent(message, quantizedPos);
        }
        
        buffer = quantized;
    }
    
    void transposeBuffer(juce::MidiBuffer& buffer, int semitones)
    {
        juce::MidiBuffer transposed;
        
        for (auto it : buffer)
        {
            auto message = it.getMessage();
            
            if (message.isNoteOnOrOff())
            {
                int newNote = juce::jlimit(0, 127, message.getNoteNumber() + semitones);
                
                if (message.isNoteOn())
                {
                    message = juce::MidiMessage::noteOn(message.getChannel(), newNote, message.getVelocity());
                }
                else
                {
                    message = juce::MidiMessage::noteOff(message.getChannel(), newNote);
                }
            }
            
            transposed.addEvent(message, it.samplePosition);
        }
        
        buffer = transposed;
    }
    
    void humanizeVelocity(juce::MidiBuffer& buffer, double amount)
    {
        static std::random_device rd;
        static std::mt19937 gen(rd());
        
        juce::MidiBuffer humanized;
        
        for (auto it : buffer)
        {
            auto message = it.getMessage();
            
            if (message.isNoteOn())
            {
                int velocity = message.getVelocity();
                std::uniform_real_distribution<> dis(-amount, amount);
                
                double variation = dis(gen);
                int newVelocity = juce::jlimit(1, 127, 
                    static_cast<int>(velocity * (1.0 + variation)));
                
                message = juce::MidiMessage::noteOn(message.getChannel(), 
                                                  message.getNoteNumber(), 
                                                  static_cast<juce::uint8>(newVelocity));
            }
            
            humanized.addEvent(message, it.samplePosition);
        }
        
        buffer = humanized;
    }
    
    void humanizeTiming(juce::MidiBuffer& buffer, double amount, double sampleRate)
    {
        static std::random_device rd;
        static std::mt19937 gen(rd());
        
        juce::MidiBuffer humanized;
        int maxOffset = static_cast<int>(amount * sampleRate * 0.1); // Max 100ms offset
        
        for (auto it : buffer)
        {
            auto message = it.getMessage();
            
            std::uniform_int_distribution<> dis(-maxOffset, maxOffset);
            int offset = dis(gen);
            int newPos = juce::jmax(0, it.samplePosition + offset);
            
            humanized.addEvent(message, newPos);
        }
        
        buffer = humanized;
    }
    
    double calculateComplexity(const juce::MidiBuffer& buffer)
    {
        int noteCount = 0;
        std::vector<int> intervals;
        int lastNote = -1;
        
        for (auto it : buffer)
        {
            auto message = it.getMessage();
            
            if (message.isNoteOn())
            {
                noteCount++;
                int note = message.getNoteNumber();
                
                if (lastNote >= 0)
                {
                    intervals.push_back(std::abs(note - lastNote));
                }
                
                lastNote = note;
            }
        }
        
        if (intervals.empty())
            return 0.0;
            
        // Calculate average interval size as complexity measure
        double avgInterval = 0.0;
        for (int interval : intervals)
        {
            avgInterval += interval;
        }
        avgInterval /= intervals.size();
        
        // Normalize to 0-1 range
        return juce::jlimit(0.0, 1.0, avgInterval / 12.0);
    }
    
    std::vector<int> extractNotes(const juce::MidiBuffer& buffer)
    {
        std::vector<int> notes;
        
        for (auto it : buffer)
        {
            auto message = it.getMessage();
            
            if (message.isNoteOn())
            {
                notes.push_back(message.getNoteNumber());
            }
        }
        
        return notes;
    }
    
    std::vector<double> extractTimings(const juce::MidiBuffer& buffer, double sampleRate)
    {
        std::vector<double> timings;
        
        for (auto it : buffer)
        {
            auto message = it.getMessage();
            
            if (message.isNoteOn())
            {
                double time = it.samplePosition / sampleRate;
                timings.push_back(time);
            }
        }
        
        return timings;
    }
}