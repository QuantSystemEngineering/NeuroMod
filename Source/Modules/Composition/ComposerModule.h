#pragma once

#include "../../Core/ModuleBase.h"
#include "../../MidiComposer/MusicTheory.h"
#include "../../MidiComposer/PatternGenerator.h"
#include <memory>

namespace DSGNRG {
namespace Modules {

/**
 * @brief Modular composition engine for MIDI generation
 * 
 * Handles algorithmic composition, pattern generation, and music theory
 * in a modular, event-driven architecture.
 */
class ComposerModule : public Core::MidiModuleBase
{
public:
    ComposerModule();
    virtual ~ComposerModule();

    // Composition control
    void startComposition();
    void stopComposition();
    void pauseComposition();
    bool isComposing() const { return compositionActive; }

    // Generation parameters
    void setTempo(double bpm);
    void setComplexity(double complexity); // 0.0 - 1.0
    void setKey(int key); // 0-11 (C-B)
    void setScale(MusicTheory::ScaleType scale);
    void setGenre(PatternGenerator::GenreType genre);

    // Multi-track 8-channel DNB arrangement sequence generator
    juce::MidiMessageSequence generateMultiTrackSequence(int bars = 4);

    // Real-time info
    std::vector<int> getCurrentNotes() const;
    double getCurrentTempo() const { return tempo; }
    int getCurrentKey() const { return currentKey; }
    double getComplexity() const { return complexity; }
    PatternGenerator& getPatternGenerator() { return *patternGenerator; }
    MusicTheory& getMusicTheory() { return *musicTheory; }

    // Explicitly resolve IModule virtual overrides to eliminate vtable / diamond lookup issues
    std::string getModuleId() const override { return MidiModuleBase::getModuleId(); }
    std::string getModuleName() const override { return MidiModuleBase::getModuleName(); }
    std::string getVersion() const override { return MidiModuleBase::getVersion(); }
    bool initialize() override { return MidiModuleBase::initialize(); }
    void shutdown() override { return MidiModuleBase::shutdown(); }
    bool isInitialized() const override { return MidiModuleBase::isInitialized(); }
    std::vector<std::string> getDependencies() const override { return {}; }

protected:
    bool onInitialize() override;
    void onShutdown() override;
    void onPrepareToPlay(double sampleRate, int blockSize) override;
    void onProcessMidi(juce::MidiBuffer& midiBuffer, int numSamples) override;
    void onConfigure(const juce::var& config) override;
    void onSaveState(juce::MemoryOutputStream& stream) const override;
    void onLoadState(juce::MemoryInputStream& stream) override;

private:
    std::unique_ptr<MusicTheory> musicTheory;
    std::unique_ptr<PatternGenerator> patternGenerator;
    
    // Composition state
    bool compositionActive = false;
    double tempo = 140.0;
    double complexity = 0.5;
    int currentKey = 0; // C major
    MusicTheory::ScaleType currentScale = MusicTheory::ScaleType::Major;
    PatternGenerator::GenreType currentGenre = PatternGenerator::GenreType::DNB;
    
    // Timing
    int currentBar = 0;
    int samplesPerBar = 0;
    int sampleCounter = 0;
    
    std::vector<int> activeNotes;
    juce::MidiBuffer pendingMidi;
    
    // Internal methods
    void updateSamplesPerBar();
    void generateNextBar();
    void addNoteToBuffer(juce::MidiBuffer& buffer, int note, int velocity, int startSample, int length, int channel = 1);
    void handleParameterChange(const std::string& paramId, float value);
    void handleCompositionEvent(const Core::ModuleEvent& event);
    
    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(ComposerModule)
};

} // namespace Modules
} // namespace DSGNRG