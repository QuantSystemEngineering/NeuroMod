#include "ComposerEngine.h"

ComposerEngine::ComposerEngine()
{
    musicTheory = std::make_unique<MusicTheory>();
    patternGenerator = std::make_unique<PatternGenerator>();
    updateSamplesPerBar();
}

ComposerEngine::~ComposerEngine()
{
}

void ComposerEngine::setSampleRate(double sr)
{
    sampleRate = sr;
    patternGenerator->setSampleRate(sr);
    updateSamplesPerBar();
}

void ComposerEngine::setBlockSize(int bs)
{
    blockSize = bs;
}

void ComposerEngine::startComposition()
{
    isComposing = true;
    currentBar = 0;
    sampleCounter = 0;
    activeNotes.clear();
    
    // Initialize first bar
    generateNextBar();
}

void ComposerEngine::stopComposition()
{
    isComposing = false;
    activeNotes.clear();
    pendingMidi.clear();
}

void ComposerEngine::pauseComposition()
{
    isComposing = false;
}

juce::MidiBuffer ComposerEngine::generateMidi()
{
    juce::MidiBuffer outputBuffer;
    
    if (!isComposing)
        return outputBuffer;
    
    // Check if we need to generate next bar
    if (sampleCounter >= samplesPerBar)
    {
        sampleCounter = 0;
        currentBar++;
        generateNextBar();
    }
    
    // Extract MIDI events for this block into outputBuffer and keep future events
    juce::MidiBuffer remainingMidi;
    for (const auto metadata : pendingMidi)
    {
        int samplePosition = metadata.samplePosition;
        
        if (samplePosition >= sampleCounter && samplePosition < sampleCounter + blockSize)
        {
            outputBuffer.addEvent(metadata.getMessage(), samplePosition - sampleCounter);
        }
        else if (samplePosition >= sampleCounter + blockSize)
        {
            remainingMidi.addEvent(metadata.getMessage(), samplePosition);
        }
    }
    pendingMidi.swapWith(remainingMidi);
    
    sampleCounter += blockSize;
    return outputBuffer;
}

bool ComposerEngine::shouldGenerate() const
{
    return isComposing;
}

void ComposerEngine::setTempo(double bpm)
{
    tempo = juce::jlimit(60.0, 200.0, bpm);
    patternGenerator->setTempo(tempo);
    updateSamplesPerBar();
}

void ComposerEngine::setComplexity(double comp)
{
    complexity = juce::jlimit(0.0, 1.0, comp);
    patternGenerator->setComplexity(complexity);
}

void ComposerEngine::setKey(int key)
{
    musicTheory->setKey(key % 12);
}

void ComposerEngine::setScale(MusicTheory::ScaleType scale)
{
    musicTheory->setScale(scale);
}

void ComposerEngine::setGenre(PatternGenerator::GenreType genre)
{
    patternGenerator->setGenre(genre);
}

std::vector<int> ComposerEngine::getCurrentNotes() const
{
    return activeNotes;
}

void ComposerEngine::updateSamplesPerBar()
{
    // 4/4 time signature, 4 beats per bar
    double beatsPerSecond = tempo / 60.0;
    double secondsPerBar = 4.0 / beatsPerSecond;
    samplesPerBar = static_cast<int>(secondsPerBar * sampleRate);
}

void ComposerEngine::generateNextBar()
{
    // Generate drum pattern
    auto drumPattern = patternGenerator->generateDrumPattern(currentBar);
    
    // Generate bass line
    auto bassline = patternGenerator->generateBassline(currentBar, *musicTheory);
    
    // Generate melody (occasionally)
    if (currentBar % 4 == 0) // Every 4 bars
    {
        auto melody = patternGenerator->generateMelody(currentBar, *musicTheory);
        
        // Add melody notes to buffer
        for (const auto& note : melody)
        {
            addNoteToBuffer(note.pitch, note.velocity, note.startTime, note.duration, note.channel);
        }
    }
    
    // Add drum pattern to buffer
    for (const auto& hit : drumPattern)
    {
        addNoteToBuffer(hit.pitch, hit.velocity, hit.startTime, hit.duration, hit.channel);
    }
    
    // Add bassline to buffer
    for (const auto& note : bassline)
    {
        addNoteToBuffer(note.pitch, note.velocity, note.startTime, note.duration, note.channel);
    }
}

void ComposerEngine::addNoteToBuffer(int note, int velocity, int startSample, int length, int channel)
{
    const int safeCh = juce::jlimit(1, 16, channel);
    // Note on
    juce::MidiMessage noteOn = juce::MidiMessage::noteOn(safeCh, note, static_cast<juce::uint8>(velocity));
    pendingMidi.addEvent(noteOn, startSample + sampleCounter);
    
    // Note off
    juce::MidiMessage noteOff = juce::MidiMessage::noteOff(safeCh, note);
    pendingMidi.addEvent(noteOff, startSample + sampleCounter + length);
    
    // Track active notes for visualization
    activeNotes.push_back(note);
    if (activeNotes.size() > 20) // Limit size
    {
        activeNotes.erase(activeNotes.begin());
    }
}