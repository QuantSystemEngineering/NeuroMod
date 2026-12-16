#include "PatternGenerator.h"
#include <algorithm>
#include <cmath>

// Drum pattern templates for different DNB styles
const std::map<PatternGenerator::GenreType, PatternGenerator::DrumTemplate> PatternGenerator::drumTemplates = {
    {DNB, {
        {1,0,0,0, 0,0,1,0, 0,0,0,0, 0,0,1,0}, // Kick: on 1, 7, 15
        {0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0}, // Snare: on 5, 13
        {1,0,1,0, 1,0,1,0, 1,0,1,0, 1,0,1,0}, // Hi-hat: 8th notes
        16
    }},
    {Jungle, {
        {1,0,0,1, 0,1,0,0, 1,0,1,0, 0,1,0,1}, // More complex kick
        {0,0,1,0, 0,0,1,0, 0,0,1,0, 0,0,1,0}, // Snare: on 3, 7, 11, 15
        {1,1,0,1, 1,0,1,1, 1,1,0,1, 1,0,1,1}, // Complex hi-hat
        16
    }},
    {LiquidDNB, {
        {1,0,0,0, 0,0,0,0, 1,0,0,0, 0,0,0,0}, // Simple kick
        {0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0}, // Simple snare
        {1,0,1,1, 0,1,0,1, 1,0,1,1, 0,1,0,1}, // Flowing hi-hat
        16
    }}
};

PatternGenerator::PatternGenerator() : gen(rd())
{
}

PatternGenerator::~PatternGenerator()
{
}

void PatternGenerator::setComplexity(double comp)
{
    complexity = juce::jlimit(0.0, 1.0, comp);
}

void PatternGenerator::setGenre(GenreType genre)
{
    currentGenre = genre;
}

void PatternGenerator::setSampleRate(double sr)
{
    sampleRate = (sr > 0.0) ? sr : 44100.0;
}

void PatternGenerator::setTempo(double bpm)
{
    currentTempo = juce::jlimit(60.0, 220.0, bpm);
}

std::vector<DrumHit> PatternGenerator::generateDrumPattern(int barNumber)
{
    switch (currentGenre)
    {
        case DNB:
            return generateDNBDrums(barNumber);
        case Jungle:
            return generateJungleDrums(barNumber);
        default:
            return generateDNBDrums(barNumber);
    }
}

std::vector<MidiNote> PatternGenerator::generateBassline(int barNumber, const MusicTheory& theory)
{
    switch (currentGenre)
    {
        case DNB:
        case Neurofunk:
            return generateDNBBass(theory, barNumber);
        default:
            return generateDNBBass(theory, barNumber);
    }
}

std::vector<MidiNote> PatternGenerator::generateMelody(int barNumber, const MusicTheory& theory)
{
    switch (currentGenre)
    {
        case LiquidDNB:
            return generateLiquidMelody(theory, barNumber);
        default:
            return {};
    }
}

std::vector<MidiNote> PatternGenerator::generateArpeggio(const std::vector<int>& chord, int barNumber)
{
    juce::ignoreUnused(barNumber);
    std::vector<MidiNote> arpeggio;
    if (chord.empty()) return arpeggio;
    
    int notesPerBar = 16;
    int samplesPerNote = beatsToSamples(4) / notesPerBar;
    
    for (int i = 0; i < notesPerBar; ++i)
    {
        if (shouldTrigger(0.7))
        {
            MidiNote note;
            note.pitch = chord[static_cast<size_t>(i % chord.size())] + 60;
            note.velocity = getRandomVelocity(80, 20);
            note.startTime = i * samplesPerNote;
            note.duration = samplesPerNote / 2;
            note.channel = 4;
            arpeggio.push_back(note);
        }
    }
    return arpeggio;
}

std::vector<bool> PatternGenerator::generateKickPattern()
{
    auto it = drumTemplates.find(currentGenre);
    auto pattern = (it != drumTemplates.end()) ? it->second.kick : drumTemplates.at(DNB).kick;
    
    if (complexity > 0.5)
    {
        const int eucHits = juce::jlimit(2, 6, 2 + static_cast<int>(complexity * 4.0));
        const auto eucPat = DSGNRG::DSP::EuclideanGenerator::generateBjorklund(eucHits, 16, 0);
        for (size_t i = 0; i < pattern.size() && i < 16; ++i)
        {
            if (eucPat.isHit(static_cast<int>(i)) && shouldTrigger(complexity * 0.45))
                pattern[i] = true;
        }
    }
    return pattern;
}

std::vector<bool> PatternGenerator::generateSnarePattern()
{
    auto it = drumTemplates.find(currentGenre);
    return (it != drumTemplates.end()) ? it->second.snare : drumTemplates.at(DNB).snare;
}

std::vector<bool> PatternGenerator::generateHiHatPattern()
{
    auto it = drumTemplates.find(currentGenre);
    auto pattern = (it != drumTemplates.end()) ? it->second.hihat : drumTemplates.at(DNB).hihat;
    
    const int eucHits = juce::jlimit(4, 13, 5 + static_cast<int>(complexity * 8.0));
    const auto eucPat = DSGNRG::DSP::EuclideanGenerator::generateBjorklund(eucHits, 16, 1);
    for (size_t i = 0; i < pattern.size() && i < 16; ++i)
    {
        if (complexity >= 0.5 && eucPat.isHit(static_cast<int>(i)))
            pattern[i] = true;
        else if (complexity < 0.5 && pattern[i] && !eucPat.isHit(static_cast<int>(i)) && shouldTrigger(0.3))
            pattern[i] = false;
    }
    return pattern;
}

void PatternGenerator::evolveDrumPattern()
{
    complexity += (shouldTrigger(0.5) ? 0.1 : -0.1);
    complexity = juce::jlimit(0.0, 1.0, complexity);
}

void PatternGenerator::addFills(std::vector<DrumHit>& pattern, int barNumber)
{
    if (barNumber % 8 == 7)
    {
        int samplesPerBeat = beatsToSamples(1);
        int fillStart = samplesPerBeat * 3;
        
        for (int i = 0; i < 4; ++i)
        {
            DrumHit fill;
            fill.pitch = SNARE;
            fill.velocity = getRandomVelocity(90, 15);
            fill.startTime = fillStart + (i * samplesPerBeat / 4);
            fill.duration = samplesPerBeat / 8;
            fill.channel = 11;
            pattern.push_back(fill);
        }
    }
}

int PatternGenerator::samplesToBeats(int samples) const
{
    double safeTempo = (currentTempo > 0.0) ? currentTempo : 174.0;
    double beatsPerSecond = safeTempo / 60.0;
    return static_cast<int>(samples / (sampleRate / beatsPerSecond));
}

int PatternGenerator::beatsToSamples(int beats) const
{
    double safeTempo = (currentTempo > 0.0) ? currentTempo : 174.0;
    double beatsPerSecond = safeTempo / 60.0;
    return static_cast<int>(beats * (sampleRate / beatsPerSecond));
}

bool PatternGenerator::shouldTrigger(double probability) const
{
    std::uniform_real_distribution<> dis(0.0, 1.0);
    return const_cast<std::mt19937&>(gen)() / static_cast<double>(gen.max()) < probability;
}

int PatternGenerator::getRandomVelocity(int baseVelocity, int variation) const
{
    std::uniform_int_distribution<> dis(-variation, variation);
    int offset = static_cast<int>(const_cast<std::mt19937&>(gen)() % static_cast<unsigned int>(variation * 2 + 1)) - variation;
    return juce::jlimit(1, 127, baseVelocity + offset);
}

std::vector<DrumHit> PatternGenerator::generateDNBDrums(int barNumber)
{
    std::vector<DrumHit> drums;
    auto kickPattern = generateKickPattern();
    auto snarePattern = generateSnarePattern();
    auto hihatPattern = generateHiHatPattern();
    
    int samplesPerStep = beatsToSamples(4) / 16;
    
    for (int i = 0; i < 16; ++i)
    {
        int samplePos = i * samplesPerStep;
        
        if (kickPattern[i])
        {
            DrumHit kick;
            kick.pitch = KICK;
            kick.velocity = getRandomVelocity(100, 10);
            kick.startTime = samplePos;
            kick.duration = samplesPerStep;
            kick.channel = 10;
            drums.push_back(kick);
        }
        
        if (snarePattern[i])
        {
            DrumHit snare;
            snare.pitch = SNARE;
            snare.velocity = getRandomVelocity(95, 15);
            snare.startTime = samplePos;
            snare.duration = samplesPerStep;
            snare.channel = 11;
            drums.push_back(snare);
        }
        
        if (hihatPattern[i])
        {
            DrumHit hihat;
            hihat.pitch = shouldTrigger(0.3) ? HIHAT_OPEN : HIHAT_CLOSED;
            hihat.velocity = getRandomVelocity(70, 20);
            hihat.startTime = samplePos;
            hihat.duration = samplesPerStep / 2;
            hihat.channel = 11;
            drums.push_back(hihat);
        }
    }
    
    addFills(drums, barNumber);
    return drums;
}

std::vector<DrumHit> PatternGenerator::generateJungleDrums(int barNumber)
{
    auto drums = generateDNBDrums(barNumber);
    int samplesPerStep = beatsToSamples(4) / 32;
    
    for (int i = 1; i < 32; i += 3)
    {
        if (shouldTrigger(complexity * 0.4))
        {
            DrumHit ghost;
            ghost.pitch = SNARE;
            ghost.velocity = getRandomVelocity(40, 10);
            ghost.startTime = i * samplesPerStep;
            ghost.duration = samplesPerStep;
            ghost.channel = 11;
            drums.push_back(ghost);
        }
    }
    return drums;
}

std::vector<MidiNote> PatternGenerator::generateDNBBass(const MusicTheory& theory, int barNumber)
{
    juce::ignoreUnused(barNumber);
    std::vector<MidiNote> bassline;
    auto progression = theory.getRandomProgression();
    auto chordRoots = theory.getChordProgression(progression);
    
    int notesPerBar = 8;
    int samplesPerNote = beatsToSamples(4) / notesPerBar;
    
    for (int i = 0; i < notesPerBar; ++i)
    {
        if (shouldTrigger(0.8))
        {
            MidiNote note;
            note.pitch = chordRoots[static_cast<size_t>(i % chordRoots.size())] + 24;
            note.velocity = getRandomVelocity(100, 15);
            note.startTime = i * samplesPerNote;
            note.duration = samplesPerNote * (shouldTrigger(0.3) ? 2 : 1);
            note.channel = 2;
            bassline.push_back(note);
        }
    }
    return bassline;
}

std::vector<MidiNote> PatternGenerator::generateLiquidMelody(const MusicTheory& theory, int barNumber)
{
    juce::ignoreUnused(barNumber);
    std::vector<MidiNote> melody;
    auto scaleNotes = theory.getScaleNotesInOctave(5);
    
    int notesPerBar = 16;
    int samplesPerNote = beatsToSamples(4) / notesPerBar;
    
    for (int i = 0; i < notesPerBar; ++i)
    {
        if (shouldTrigger(0.4))
        {
            MidiNote note;
            note.pitch = scaleNotes[static_cast<size_t>(i % scaleNotes.size())];
            note.velocity = getRandomVelocity(70, 10);
            note.startTime = i * samplesPerNote;
            note.duration = samplesPerNote * 2;
            note.channel = 4;
            melody.push_back(note);
        }
    }
    return melody;
}

// ============================================================================
// Phase 2: Futuristic DNB Modules
// ============================================================================

std::vector<DrumHit> PatternGenerator::generateBreakMutator(int barNumber, double funkEntropy, bool polyrhythmic)
{
    std::vector<DrumHit> hits;
    int samplesPerStep = beatsToSamples(4) / 16;
    
    // Amen DNA micro-offsets (fraction of step)
    const double amenSwing[16] = {
        0.0, 0.04, -0.02, 0.06, 0.01, 0.05, -0.03, 0.08,
        0.0, 0.03, -0.01, 0.07, 0.02, 0.04, -0.02, 0.05
    };

    // Every 8 bars: auto-fill / polyrhythmic burst
    if (barNumber % 8 == 7)
    {
        int fillStart = beatsToSamples(2);
        int hitsCount = polyrhythmic ? 12 : 8;
        int step = (beatsToSamples(4) - fillStart) / hitsCount;
        for (int i = 0; i < hitsCount; ++i)
        {
            DrumHit roll;
            roll.pitch = polyrhythmic ? (36 + (i % 16)) : SNARE;
            roll.velocity = juce::jlimit(20, 127, 65 + i * 7);
            roll.startTime = fillStart + i * step;
            roll.duration = step / 2;
            roll.channel = polyrhythmic ? 12 : 11;
            hits.push_back(roll);
        }
        return hits;
    }

    // Euclidean break slice patterns on Channel 12 (notes 36..51)
    const auto euc5_8 = DSGNRG::DSP::EuclideanGenerator::generateBjorklund(5, 8, barNumber % 3);
    const auto euc7_16 = DSGNRG::DSP::EuclideanGenerator::generateBjorklund(7, 16, barNumber % 5);

    for (int i = 0; i < 16; ++i)
    {
        int offset = static_cast<int>(amenSwing[i] * samplesPerStep);
        int pos = std::max(0, static_cast<int>(DSGNRG::DSP::EuclideanGenerator::applyGrooveSwing(
                                   i, static_cast<double>(samplesPerStep), 54.0f, static_cast<double>(offset))));

        // Kicks on 0 & 10 (Channel 10)
        if (i == 0 || i == 10)
        {
            DrumHit k;
            k.pitch = KICK;
            k.velocity = getRandomVelocity(112, 8);
            k.startTime = pos;
            k.duration = samplesPerStep;
            k.channel = 10;
            hits.push_back(k);
        }

        // Snares on 4 & 12 (Channel 11)
        if (i == 4 || i == 12)
        {
            DrumHit s;
            s.pitch = SNARE;
            s.velocity = getRandomVelocity(118, 5);
            s.startTime = pos;
            s.duration = samplesPerStep;
            s.channel = 11;
            hits.push_back(s);
        }

        // Polyrhythmic Euclidean Break Slicer triggers on Channel 12 (Notes 36..51)
        if (polyrhythmic)
        {
            const bool triggerSlice = euc7_16.isHit(i) || (funkEntropy > 0.5 && euc5_8.isHit(i % 8));
            if (triggerSlice)
            {
                DrumHit sliceHit;
                sliceHit.pitch = 36 + ((i + barNumber * 2) % 16);
                sliceHit.velocity = getRandomVelocity(96, 14);
                sliceHit.startTime = pos;
                sliceHit.duration = samplesPerStep;
                sliceHit.channel = 12;
                hits.push_back(sliceHit);
            }
        }
        else if (i != 0 && i != 4 && i != 10 && i != 12)
        {
            // Procedural Funk Entropy Ghost Snares / Slice Chop
            if (shouldTrigger(funkEntropy * 0.65))
            {
                DrumHit ghost;
                ghost.pitch = SNARE;
                ghost.velocity = getRandomVelocity(38, 12);
                ghost.startTime = pos;
                ghost.duration = samplesPerStep / 2;
                ghost.channel = 11;
                hits.push_back(ghost);
            }
        }
    }
    return hits;
}

std::vector<MidiNote> PatternGenerator::generateReeseMorph(int barNumber, int rootPitch, double glideTension, int stutterDiv)
{
    juce::ignoreUnused(glideTension);
    std::vector<MidiNote> notes;
    int samplesPerBar = beatsToSamples(4);

    // Stutter division
    if (stutterDiv == 1 && (barNumber % 4 == 3)) // 1/32T
    {
        int stutterCount = 12;
        int step = samplesPerBar / 2 / stutterCount;
        for (int i = 0; i < stutterCount; ++i)
        {
            MidiNote n;
            n.pitch = rootPitch;
            n.velocity = juce::jlimit(20, 127, static_cast<int>(115 * std::pow(0.9, i)));
            n.startTime = (samplesPerBar / 2) + i * step;
            n.duration = step * 3 / 4;
            n.channel = 2; // Mid Bass
            notes.push_back(n);
        }
    }
    else
    {
        MidiNote n;
        n.pitch = rootPitch;
        n.velocity = 115;
        n.startTime = 0;
        n.duration = static_cast<int>(samplesPerBar * 0.95);
        n.channel = 2;
        notes.push_back(n);
    }
    return notes;
}

std::vector<MidiNote> PatternGenerator::generateSubLockedBass(const std::vector<DrumHit>& kickHits, int rootPitch)
{
    std::vector<MidiNote> subNotes;
    
    // Clamp root pitch to 40-55Hz fundamental (approx MIDI 26-34)
    int clampedPitch = rootPitch;
    while (clampedPitch > 34) clampedPitch -= 12;
    while (clampedPitch < 26) clampedPitch += 12;

    int samplesPerBar = beatsToSamples(4);
    
    // Sustained sub note
    MidiNote sub;
    sub.pitch = clampedPitch;
    sub.velocity = 110;
    sub.startTime = 0;
    sub.duration = static_cast<int>(samplesPerBar * 0.95);
    sub.channel = 1; // Sub Bass Channel
    
    // Cross-track kick ducking awareness
    if (!kickHits.empty())
    {
        // When kick triggers, dip or segment the note
        sub.velocity = 95; // Slightly lower velocity for headroom
    }
    
    subNotes.push_back(sub);
    return subNotes;
}