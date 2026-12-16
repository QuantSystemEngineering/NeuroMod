#pragma once

#include <JuceHeader.h>
#include "MusicTheory.h"
#include "../DSP/EuclideanGenerator.h"
#include <vector>
#include <random>

struct MidiNote
{
    int pitch;
    int velocity;
    int startTime;  // In samples
    int duration;   // In samples
    int channel = 1;
};

struct DrumHit
{
    int pitch;      // MIDI note number
    int velocity;
    int startTime;  // In samples
    int duration;   // In samples
    int channel = 10;
};

class PatternGenerator
{
public:
    enum GenreType
    {
        DNB = 0,
        Jungle,
        LiquidDNB,
        Neurofunk,
        Breakbeat
    };
    
    PatternGenerator();
    ~PatternGenerator();
    
    // Configuration
    void setComplexity(double complexity); // 0.0 - 1.0
    void setGenre(GenreType genre);
    void setSampleRate(double sampleRate);
    void setTempo(double bpm);
    double getTempo() const { return currentTempo; }
    
    // Pattern generation
    std::vector<DrumHit> generateDrumPattern(int barNumber);
    std::vector<MidiNote> generateBassline(int barNumber, const MusicTheory& theory);
    std::vector<MidiNote> generateMelody(int barNumber, const MusicTheory& theory);
    std::vector<MidiNote> generateArpeggio(const std::vector<int>& chord, int barNumber);
    
    // Rhythm patterns
    std::vector<bool> generateKickPattern();
    std::vector<bool> generateSnarePattern();
    std::vector<bool> generateHiHatPattern();
    
    // Variation and evolution
    void evolveDrumPattern();
    void addFills(std::vector<DrumHit>& pattern, int barNumber);
    
    // Futuristic DNB Modules (Phase 2)
    std::vector<DrumHit> generateBreakMutator(int barNumber, double funkEntropy, bool polyrhythmic);
    std::vector<MidiNote> generateReeseMorph(int barNumber, int rootPitch, double glideTension, int stutterDiv);
    std::vector<MidiNote> generateSubLockedBass(const std::vector<DrumHit>& kickHits, int rootPitch);

private:
    double complexity = 0.5;
    GenreType currentGenre = DNB;
    double sampleRate = 44100.0;
    double currentTempo = 174.0;
    
    std::random_device rd;
    std::mt19937 gen;
    
    // Drum mapping
    static const int KICK = 36;
    static const int SNARE = 38;
    static const int HIHAT_CLOSED = 42;
    static const int HIHAT_OPEN = 46;
    static const int CRASH = 49;
    static const int RIDE = 51;
    
    // Pattern templates for different genres
    struct DrumTemplate
    {
        std::vector<bool> kick;
        std::vector<bool> snare;
        std::vector<bool> hihat;
        int subdivision; // 16th notes = 16, 32nd = 32
    };
    
    static const std::map<GenreType, DrumTemplate> drumTemplates;
    
    // Helper functions
    int samplesToBeats(int samples) const;
    int beatsToSamples(int beats) const;
    bool shouldTrigger(double probability) const;
    int getRandomVelocity(int baseVelocity, int variation) const;
    
    // Genre-specific generators
    std::vector<DrumHit> generateDNBDrums(int barNumber);
    std::vector<DrumHit> generateJungleDrums(int barNumber);
    std::vector<MidiNote> generateDNBBass(const MusicTheory& theory, int barNumber);
    std::vector<MidiNote> generateLiquidMelody(const MusicTheory& theory, int barNumber);
};