#include "ComposerModule.h"

namespace DSGNRG {
namespace Modules {

ComposerModule::ComposerModule()
    : Core::MidiModuleBase("composer", "Composer Module", "2.0.0"),
      musicTheory(std::make_unique<MusicTheory>()),
      patternGenerator(std::make_unique<PatternGenerator>())
{
    tempo = 174.0;
    complexity = 0.75;
    currentKey = 5; // F minor (43.65 Hz DNB sub sweet spot)
    currentScale = MusicTheory::ScaleType::Minor;
    currentGenre = PatternGenerator::GenreType::Neurofunk;

    musicTheory->setKey(currentKey);
    musicTheory->setScale(currentScale);
    patternGenerator->setTempo(tempo);
    patternGenerator->setComplexity(complexity);
    patternGenerator->setGenre(currentGenre);
    updateSamplesPerBar();
}

ComposerModule::~ComposerModule() = default;

void ComposerModule::startComposition()
{
    compositionActive = true;
    currentBar = 0;
    sampleCounter = 0;
    activeNotes.clear();
    pendingMidi.clear();
    updateSamplesPerBar();
    generateNextBar();
}

void ComposerModule::stopComposition()
{
    compositionActive = false;
    activeNotes.clear();
    pendingMidi.clear();
}

void ComposerModule::pauseComposition()
{
    compositionActive = !compositionActive;
}

void ComposerModule::setTempo(double bpm)
{
    tempo = juce::jlimit(60.0, 220.0, bpm);
    if (patternGenerator)
        patternGenerator->setTempo(tempo);
    updateSamplesPerBar();
}

void ComposerModule::setComplexity(double comp)
{
    complexity = juce::jlimit(0.0, 1.0, comp);
    if (patternGenerator)
        patternGenerator->setComplexity(complexity);
}

void ComposerModule::setKey(int key)
{
    currentKey = ((key % 12) + 12) % 12;
    if (musicTheory)
        musicTheory->setKey(currentKey);
}

void ComposerModule::setScale(MusicTheory::ScaleType scale)
{
    currentScale = scale;
    if (musicTheory)
        musicTheory->setScale(scale);
}

void ComposerModule::setGenre(PatternGenerator::GenreType genre)
{
    currentGenre = genre;
    if (patternGenerator)
        patternGenerator->setGenre(genre);
}

std::vector<int> ComposerModule::getCurrentNotes() const
{
    return activeNotes;
}

juce::MidiMessageSequence ComposerModule::generateMultiTrackSequence(int bars)
{
    juce::MidiMessageSequence seq;
    const int numBars = std::max(1, bars);
    updateSamplesPerBar();
    const int barLenSamples = std::max(1024, samplesPerBar);

    const int rootMidiSub = 24 + currentKey;   // Octave 1 sub root (e.g. F1 = 29)
    const int rootMidiReese = 36 + currentKey; // Octave 2 Reese root (e.g. F2 = 41)

    for (int bar = 0; bar < numBars; ++bar)
    {
        const int barOffset = bar * barLenSamples;

        // 1. Drums & Euclidean Break Slicer (Ch 10 Kick, Ch 11 Snare/Hat, Ch 12 Break Slices 36..51)
        auto breakHits = patternGenerator->generateBreakMutator(bar, complexity, true);
        std::vector<DrumHit> kickOnly;
        for (const auto& hit : breakHits)
        {
            if (hit.channel == 10 && hit.pitch == 36)
                kickOnly.push_back(hit);

            const double startSamp = static_cast<double>(barOffset + hit.startTime);
            const double endSamp = static_cast<double>(barOffset + hit.startTime + std::max(64, hit.duration));

            auto onMsg = juce::MidiMessage::noteOn(hit.channel, hit.pitch, static_cast<juce::uint8>(juce::jlimit(1, 127, hit.velocity)));
            onMsg.setTimeStamp(startSamp);
            seq.addEvent(onMsg);

            auto offMsg = juce::MidiMessage::noteOff(hit.channel, hit.pitch);
            offMsg.setTimeStamp(endSamp);
            seq.addEvent(offMsg);
        }

        // 2. SubLock 808 Bass on Channel 1 (locked to kick hits)
        auto subNotes = patternGenerator->generateSubLockedBass(kickOnly, rootMidiSub);
        for (const auto& n : subNotes)
        {
            const double startSamp = static_cast<double>(barOffset + n.startTime);
            const double endSamp = static_cast<double>(barOffset + n.startTime + std::max(128, n.duration));

            auto onMsg = juce::MidiMessage::noteOn(1, n.pitch, static_cast<juce::uint8>(juce::jlimit(1, 127, n.velocity)));
            onMsg.setTimeStamp(startSamp);
            seq.addEvent(onMsg);

            auto offMsg = juce::MidiMessage::noteOff(1, n.pitch);
            offMsg.setTimeStamp(endSamp);
            seq.addEvent(offMsg);
        }

        // 3. NeuroReese Bass Morph on Channel 2
        auto reeseNotes = patternGenerator->generateReeseMorph(bar, rootMidiReese, complexity, (complexity > 0.6) ? 1 : 0);
        for (const auto& n : reeseNotes)
        {
            const double startSamp = static_cast<double>(barOffset + n.startTime);
            const double endSamp = static_cast<double>(barOffset + n.startTime + std::max(128, n.duration));

            auto onMsg = juce::MidiMessage::noteOn(2, n.pitch, static_cast<juce::uint8>(juce::jlimit(1, 127, n.velocity)));
            onMsg.setTimeStamp(startSamp);
            seq.addEvent(onMsg);

            auto offMsg = juce::MidiMessage::noteOff(2, n.pitch);
            offMsg.setTimeStamp(endSamp);
            seq.addEvent(offMsg);
        }

        // 4. LiquidVerve Pad Chords on Channel 3 & Arpeggio on Channel 4
        const int degree = (bar % 4 == 0) ? 1 : ((bar % 4 == 1) ? 6 : ((bar % 4 == 2) ? 4 : 5));
        auto chordToneClasses = musicTheory->getChord(degree, 0);
        for (int noteClass : chordToneClasses)
        {
            const int padPitch = 60 + noteClass; // Octave 4 pad chord
            const double startSamp = static_cast<double>(barOffset);
            const double endSamp = static_cast<double>(barOffset + static_cast<int>(barLenSamples * 0.92));

            auto onMsg = juce::MidiMessage::noteOn(3, padPitch, static_cast<juce::uint8>(78));
            onMsg.setTimeStamp(startSamp);
            seq.addEvent(onMsg);

            auto offMsg = juce::MidiMessage::noteOff(3, padPitch);
            offMsg.setTimeStamp(endSamp);
            seq.addEvent(offMsg);
        }

        auto arpNotes = patternGenerator->generateArpeggio(chordToneClasses, bar);
        for (const auto& n : arpNotes)
        {
            const double startSamp = static_cast<double>(barOffset + n.startTime);
            const double endSamp = static_cast<double>(barOffset + n.startTime + std::max(64, n.duration));

            auto onMsg = juce::MidiMessage::noteOn(4, n.pitch, static_cast<juce::uint8>(juce::jlimit(1, 127, n.velocity)));
            onMsg.setTimeStamp(startSamp);
            seq.addEvent(onMsg);

            auto offMsg = juce::MidiMessage::noteOff(4, n.pitch);
            offMsg.setTimeStamp(endSamp);
            seq.addEvent(offMsg);
        }
    }

    seq.updateMatchedPairs();
    return seq;
}

bool ComposerModule::onInitialize()
{
    updateSamplesPerBar();
    return true;
}

void ComposerModule::onShutdown()
{
    stopComposition();
}

void ComposerModule::onPrepareToPlay(double sampleRate, int blockSize)
{
    currentSampleRate = (sampleRate > 0.0) ? sampleRate : 44100.0;
    currentBlockSize = (blockSize > 0) ? blockSize : 512;
    if (patternGenerator)
        patternGenerator->setSampleRate(currentSampleRate);
    updateSamplesPerBar();
}

void ComposerModule::onProcessMidi(juce::MidiBuffer& midiBuffer, int numSamples)
{
    if (!compositionActive)
        return;

    if (sampleCounter >= samplesPerBar)
    {
        sampleCounter = 0;
        currentBar++;
        generateNextBar();
    }

    juce::MidiBuffer remainingMidi;
    for (const auto metadata : pendingMidi)
    {
        const int pos = metadata.samplePosition;
        if (pos >= sampleCounter && pos < sampleCounter + numSamples)
        {
            midiBuffer.addEvent(metadata.getMessage(), pos - sampleCounter);
        }
        else if (pos >= sampleCounter + numSamples)
        {
            remainingMidi.addEvent(metadata.getMessage(), pos);
        }
    }
    pendingMidi.swapWith(remainingMidi);
    sampleCounter += numSamples;
}

void ComposerModule::onConfigure(const juce::var& /*config*/)
{
}

void ComposerModule::onSaveState(juce::MemoryOutputStream& /*stream*/) const
{
}

void ComposerModule::onLoadState(juce::MemoryInputStream& /*stream*/)
{
}

void ComposerModule::updateSamplesPerBar()
{
    const double safeSr = (currentSampleRate > 0.0) ? currentSampleRate : 44100.0;
    const double safeTempo = (tempo > 0.0) ? tempo : 174.0;
    const double beatsPerSec = safeTempo / 60.0;
    samplesPerBar = static_cast<int>((4.0 / beatsPerSec) * safeSr);
}

void ComposerModule::generateNextBar()
{
    const int rootMidiSub = 24 + currentKey;
    const int rootMidiReese = 36 + currentKey;

    auto breakHits = patternGenerator->generateBreakMutator(currentBar, complexity, true);
    std::vector<DrumHit> kickOnly;
    for (const auto& hit : breakHits)
    {
        if (hit.channel == 10 && hit.pitch == 36)
            kickOnly.push_back(hit);
        addNoteToBuffer(pendingMidi, hit.pitch, hit.velocity, hit.startTime, hit.duration, hit.channel);
    }

    auto subNotes = patternGenerator->generateSubLockedBass(kickOnly, rootMidiSub);
    for (const auto& n : subNotes)
        addNoteToBuffer(pendingMidi, n.pitch, n.velocity, n.startTime, n.duration, 1);

    auto reeseNotes = patternGenerator->generateReeseMorph(currentBar, rootMidiReese, complexity, 1);
    for (const auto& n : reeseNotes)
        addNoteToBuffer(pendingMidi, n.pitch, n.velocity, n.startTime, n.duration, 2);
}

void ComposerModule::addNoteToBuffer(juce::MidiBuffer& buffer, int note, int velocity, int startSample, int length, int channel)
{
    const int safeCh = juce::jlimit(1, 16, channel);
    const int safeVel = juce::jlimit(1, 127, velocity);
    buffer.addEvent(juce::MidiMessage::noteOn(safeCh, note, static_cast<juce::uint8>(safeVel)), startSample + sampleCounter);
    buffer.addEvent(juce::MidiMessage::noteOff(safeCh, note), startSample + sampleCounter + std::max(1, length));

    activeNotes.push_back(note);
    if (activeNotes.size() > 32)
        activeNotes.erase(activeNotes.begin());
}

} // namespace Modules
} // namespace DSGNRG
