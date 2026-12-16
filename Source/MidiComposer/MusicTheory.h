#pragma once

#include <vector>
#include <map>

class MusicTheory
{
public:
    enum ScaleType
    {
        Major = 0,
        Minor,
        Dorian,
        Mixolydian,
        Pentatonic,
        Blues
    };
    
    MusicTheory();
    ~MusicTheory();
    
    // Key and scale management
    void setKey(int rootNote); // 0-11 (C-B)
    void setScale(ScaleType scale);
    
    // Scale operations
    std::vector<int> getScaleNotes() const;
    std::vector<int> getScaleNotesInOctave(int octave) const;
    bool isNoteInScale(int midiNote) const;
    
    // Chord operations
    std::vector<int> getChord(int degree, int inversion = 0) const; // I-VII
    std::vector<int> getChordProgression(const std::vector<int>& degrees) const;
    
    // Interval operations
    int getInterval(int semitones) const;
    int transposeNote(int note, int semitones) const;
    
    // Common DNB progressions
    std::vector<std::vector<int>> getDNBProgressions() const;
    std::vector<int> getRandomProgression() const;
    
    // Bass note suggestions
    int getBassNote(int chordRoot) const;
    std::vector<int> getBassLine(const std::vector<int>& chordRoots) const;
    
private:
    int rootNote = 0; // C
    ScaleType currentScale = Major;
    
    // Scale definitions (intervals from root)
    static const std::map<ScaleType, std::vector<int>> scaleIntervals;
    
    // Common chord progressions for DNB
    static const std::vector<std::vector<int>> dnbProgressions;
    
    std::vector<int> generateScale() const;
};