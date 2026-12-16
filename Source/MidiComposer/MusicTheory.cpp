#include "MusicTheory.h"
#include <algorithm>
#include <random>

// Scale intervals from root note
const std::map<MusicTheory::ScaleType, std::vector<int>> MusicTheory::scaleIntervals = {
    {Major, {0, 2, 4, 5, 7, 9, 11}},
    {Minor, {0, 2, 3, 5, 7, 8, 10}},
    {Dorian, {0, 2, 3, 5, 7, 9, 10}},
    {Mixolydian, {0, 2, 4, 5, 7, 9, 10}},
    {Pentatonic, {0, 2, 4, 7, 9}},
    {Blues, {0, 3, 5, 6, 7, 10}}
};

// Common DNB chord progressions (Roman numeral degrees)
const std::vector<std::vector<int>> MusicTheory::dnbProgressions = {
    {1, 6, 4, 5},    // I-vi-IV-V (classic)
    {1, 5, 6, 4},    // I-V-vi-IV  
    {6, 4, 1, 5},    // vi-IV-I-V (pop progression)
    {1, 7, 4, 1},    // I-VII-IV-I (modal)
    {1, 3, 6, 4},    // I-iii-vi-IV
    {2, 5, 1, 4}     // ii-V-I-IV (jazz influenced)
};

MusicTheory::MusicTheory()
{
}

MusicTheory::~MusicTheory()
{
}

void MusicTheory::setKey(int root)
{
    rootNote = root % 12;
}

void MusicTheory::setScale(ScaleType scale)
{
    currentScale = scale;
}

std::vector<int> MusicTheory::getScaleNotes() const
{
    return generateScale();
}

std::vector<int> MusicTheory::getScaleNotesInOctave(int octave) const
{
    auto scaleNotes = generateScale();
    std::vector<int> octaveNotes;
    
    for (int note : scaleNotes)
    {
        octaveNotes.push_back(note + (octave * 12));
    }
    
    return octaveNotes;
}

bool MusicTheory::isNoteInScale(int midiNote) const
{
    int noteClass = midiNote % 12;
    auto scaleNotes = generateScale();
    
    return std::find(scaleNotes.begin(), scaleNotes.end(), noteClass) != scaleNotes.end();
}

std::vector<int> MusicTheory::getChord(int degree, int inversion) const
{
    auto scaleNotes = generateScale();
    std::vector<int> chord;
    
    if (degree < 1 || degree > static_cast<int>(scaleNotes.size()))
        return chord;
    
    // Build triad (root, third, fifth)
    int root = scaleNotes[(degree - 1) % scaleNotes.size()];
    int third = scaleNotes[(degree - 1 + 2) % scaleNotes.size()];
    int fifth = scaleNotes[(degree - 1 + 4) % scaleNotes.size()];
    
    chord.push_back(root);
    chord.push_back(third);
    chord.push_back(fifth);
    
    // Apply inversion
    for (int i = 0; i < inversion && !chord.empty(); ++i)
    {
        int note = chord.front();
        chord.erase(chord.begin());
        chord.push_back(note + 12); // Move to next octave
    }
    
    return chord;
}

std::vector<int> MusicTheory::getChordProgression(const std::vector<int>& degrees) const
{
    std::vector<int> progression;
    
    for (int degree : degrees)
    {
        auto chord = getChord(degree);
        if (!chord.empty())
        {
            progression.push_back(chord[0]); // Just the root for now
        }
    }
    
    return progression;
}

int MusicTheory::getInterval(int semitones) const
{
    return semitones;
}

int MusicTheory::transposeNote(int note, int semitones) const
{
    return note + semitones;
}

std::vector<std::vector<int>> MusicTheory::getDNBProgressions() const
{
    return dnbProgressions;
}

std::vector<int> MusicTheory::getRandomProgression() const
{
    static std::random_device rd;
    static std::mt19937 gen(rd());
    static std::uniform_int_distribution<> dis(0, static_cast<int>(dnbProgressions.size() - 1));
    
    return dnbProgressions[dis(gen)];
}

int MusicTheory::getBassNote(int chordRoot) const
{
    // Return bass note (usually root, sometimes fifth)
    static std::random_device rd;
    static std::mt19937 gen(rd());
    static std::uniform_int_distribution<> dis(0, 9);
    
    if (dis(gen) < 8) // 80% chance for root
    {
        return chordRoot;
    }
    else // 20% chance for fifth
    {
        return chordRoot + 7; // Perfect fifth
    }
}

std::vector<int> MusicTheory::getBassLine(const std::vector<int>& chordRoots) const
{
    std::vector<int> bassLine;
    
    for (int root : chordRoots)
    {
        bassLine.push_back(getBassNote(root));
    }
    
    return bassLine;
}

std::vector<int> MusicTheory::generateScale() const
{
    std::vector<int> scale;
    auto intervals = scaleIntervals.at(currentScale);
    
    for (int interval : intervals)
    {
        scale.push_back((rootNote + interval) % 12);
    }
    
    return scale;
}