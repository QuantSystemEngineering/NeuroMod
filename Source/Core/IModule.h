#pragma once

#include <JuceHeader.h>
#include <memory>
#include <string>
#include <map>

namespace DSGNRG {
namespace Core {

/**
 * @brief Base interface for all modular components in the DSGNRG system
 * 
 * This interface defines the contract that all modules must implement
 * to participate in the modular architecture system.
 */
class IModule
{
public:
    virtual ~IModule() = default;

    // Module lifecycle
    virtual bool initialize() = 0;
    virtual void shutdown() = 0;
    virtual bool isInitialized() const = 0;

    // Module identification
    virtual std::string getModuleId() const = 0;
    virtual std::string getModuleName() const = 0;
    virtual std::string getVersion() const = 0;
    
    // Dependency management
    virtual std::vector<std::string> getDependencies() const = 0;
    virtual bool checkDependencies() const = 0;

    // Configuration
    virtual void configure(const juce::var& config) = 0;
    virtual juce::var getConfiguration() const = 0;

    // State management
    virtual void saveState(juce::MemoryBlock& block) const = 0;
    virtual void loadState(const juce::MemoryBlock& block) = 0;

    // Real-time processing capability
    virtual bool supportsRealTimeProcessing() const = 0;
    virtual bool supportsMidi() const = 0;
    virtual bool supportsAudio() const = 0;
    virtual uint32_t getCapabilities() const = 0;
    virtual void prepareToPlay(double sampleRate, int blockSize) = 0;
    virtual void releaseResources() = 0;
    virtual void onGraphChanged() = 0;
};

/**
 * @brief Interface for modules that process MIDI data
 */
class IMidiModule : public virtual IModule
{
public:
    virtual ~IMidiModule() = default;

    // MIDI processing
    virtual void processMidi(juce::MidiBuffer& midiBuffer, int numSamples) = 0;
    virtual bool acceptsMidi() const = 0;
    virtual bool producesMidi() const = 0;

    // MIDI routing
    virtual void setMidiInputChannel(int channel) = 0;
    virtual void setMidiOutputChannel(int channel) = 0;
    virtual int getMidiInputChannel() const = 0;
    virtual int getMidiOutputChannel() const = 0;
};

/**
 * @brief Interface for modules that generate or modify audio
 */
class IAudioModule : public virtual IModule
{
public:
    virtual ~IAudioModule() = default;

    // Audio processing
    virtual void processAudio(juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midiBuffer) = 0;
    virtual bool acceptsAudio() const = 0;
    virtual bool producesAudio() const = 0;

    // Channel configuration
    virtual int getNumInputChannels() const = 0;
    virtual int getNumOutputChannels() const = 0;
};

#if JUCE_MODULE_AVAILABLE_juce_gui_basics
/**
 * @brief Interface for modules with graphical user interfaces
 */
class IUIModule : public virtual IModule
{
public:
    virtual ~IUIModule() = default;

    // UI lifecycle
    virtual std::unique_ptr<juce::Component> createEditor() = 0;
    virtual void destroyEditor() = 0;
    virtual bool hasEditor() const = 0;

    // UI state synchronization
    virtual void updateUIFromState() = 0;
    virtual void updateStateFromUI() = 0;

    // UI events
    virtual void onParameterChanged(const std::string& paramId, float value) = 0;
    virtual void onUIEvent(const std::string& eventType, const juce::var& data) = 0;
};
#endif

} // namespace Core
} // namespace DSGNRG