#pragma once

#include "../Core/IModule.h"
#include "../Core/LockFreeEventBus.h"
#include <JuceHeader.h>

namespace DSGNRG {
namespace Core {

struct ModuleEvent;

/**
 * @brief Base implementation for all DSGNRG modules
 *
 * Provides common functionality that most modules need, reducing boilerplate code
 */
class ModuleBase : public virtual IModule
{
public:
    ModuleBase(const std::string& id, const std::string& name, const std::string& version = "1.0.0");
    virtual ~ModuleBase();

    // IModule interface - basic implementations
    bool initialize() override;
    void shutdown() override;
    bool isInitialized() const override { return initialized; }

    std::string getModuleId() const override { return moduleId; }
    std::string getModuleName() const override { return moduleName; }
    std::string getVersion() const override { return version; }

    std::vector<std::string> getDependencies() const override { return dependencies; }
    bool checkDependencies() const override;

    void configure(const juce::var& config) override;
    juce::var getConfiguration() const override { return configuration; }

    void saveState(juce::MemoryBlock& block) const override;
    void loadState(const juce::MemoryBlock& block) override;

    bool supportsRealTimeProcessing() const override { return realTimeCapable; }
    bool supportsMidi() const override { return false; }
    bool supportsAudio() const override { return false; }
    uint32_t getCapabilities() const override;
    void prepareToPlay(double /*sampleRate*/, int /*blockSize*/) override {}
    void releaseResources() override {}
    void onGraphChanged() override {}

protected:
    // Override these in derived classes
    virtual bool onInitialize() { return true; }
    virtual void onShutdown() {}
    virtual void onPrepareToPlay(double sampleRate, int blockSize) {}
    virtual void onReleaseResources() {}
    virtual void onConfigure(const juce::var& config) {}
    virtual void onSaveState(juce::MemoryOutputStream& stream) const {}
    virtual void onLoadState(juce::MemoryInputStream& stream) {}

    // Helper methods for derived classes
    void setDependencies(const std::vector<std::string>& deps) { dependencies = deps; }
    void setRealTimeCapable(bool capable) { realTimeCapable = capable; }
    void setConfigValue(const std::string& key, const juce::var& value)
    {
        if (auto* obj = configuration.getDynamicObject())
            obj->setProperty(juce::Identifier(key), value);
        else
        {
            auto* newObj = new juce::DynamicObject();
            newObj->setProperty(juce::Identifier(key), value);
            configuration = juce::var(newObj);
        }
    }
    juce::var getConfigValue(const std::string& key, const juce::var& defaultValue = juce::var()) const
    {
        if (auto* obj = configuration.getDynamicObject())
            return obj->getProperty(juce::Identifier(key));
        return defaultValue;
    }

    void subscribeToEvent(const std::string& eventType, std::function<void(const ModuleEvent&)> callback);
    void unsubscribeFromEvent(const std::string& eventType);
    void publishEvent(const std::string& eventType, const juce::var& data, const std::string& target = "");
    void enqueueEvent(const std::string& eventType, const juce::var& data, const std::string& target = "");
    bool postRealtimeEvent(const RealtimeEvent& event) noexcept;
    void handleEvent(const ModuleEvent& event);

    // Parameter system
    struct Parameter {
        std::string id;
        std::string name;
        float value;
        float minValue;
        float maxValue;
        float defaultValue;
        std::function<void(float)> onChange;

        Parameter(const std::string& paramId, const std::string& paramName,
                 float defaultVal, float minVal = 0.0f, float maxVal = 1.0f)
            : id(paramId), name(paramName), value(defaultVal),
              minValue(minVal), maxValue(maxVal), defaultValue(defaultVal) {}
    };

    void addParameter(const Parameter& param);
    void setParameter(const std::string& paramId, float value);
    float getParameter(const std::string& paramId) const;
    std::vector<Parameter> getAllParameters() const { return parameters; }

    // State
    bool initialized = false;
    bool realTimeCapable = false;
    double currentSampleRate = 44100.0;
    int currentBlockSize = 512;

private:
    std::string moduleId;
    std::string moduleName;
    std::string version;
    std::vector<std::string> dependencies;
    juce::var configuration;
    std::vector<Parameter> parameters;
    std::map<std::string, std::function<void(const ModuleEvent&)>> eventCallbacks;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(ModuleBase)
};

/**
 * @brief Base class for MIDI processing modules
 */
class MidiModuleBase : public ModuleBase, public IMidiModule
{
public:
    MidiModuleBase(const std::string& id, const std::string& name, const std::string& version = "1.0.0");

    // Explicitly resolve IModule virtual overrides to eliminate vtable / diamond lookup issues
    std::string getModuleId() const override { return ModuleBase::getModuleId(); }
    std::string getModuleName() const override { return ModuleBase::getModuleName(); }
    std::string getVersion() const override { return ModuleBase::getVersion(); }
    bool initialize() override { return ModuleBase::initialize(); }
    void shutdown() override { ModuleBase::shutdown(); }
    bool isInitialized() const override { return ModuleBase::isInitialized(); }
    std::vector<std::string> getDependencies() const override { return ModuleBase::getDependencies(); }
    bool checkDependencies() const override { return ModuleBase::checkDependencies(); }
    void configure(const juce::var& config) override { ModuleBase::configure(config); }
    juce::var getConfiguration() const override { return ModuleBase::getConfiguration(); }
    void saveState(juce::MemoryBlock& block) const override { ModuleBase::saveState(block); }
    void loadState(const juce::MemoryBlock& block) override { ModuleBase::loadState(block); }
    bool supportsMidi() const override { return true; }
    bool supportsAudio() const override { return false; }
    uint32_t getCapabilities() const override { return ModuleBase::getCapabilities(); }

    // IMidiModule interface
    void processMidi(juce::MidiBuffer& midiBuffer, int numSamples) override;
    bool acceptsMidi() const override { return acceptsMidiInput; }
    bool producesMidi() const override { return producesMidiOutput; }

    void setMidiInputChannel(int channel) override { midiInputChannel = channel; }
    void setMidiOutputChannel(int channel) override { midiOutputChannel = channel; }
    int getMidiInputChannel() const override { return midiInputChannel; }
    int getMidiOutputChannel() const override { return midiOutputChannel; }

protected:
    virtual void onProcessMidi(juce::MidiBuffer& midiBuffer, int numSamples) {}

    void setAcceptsMidi(bool accepts) { acceptsMidiInput = accepts; }
    void setProducesMidi(bool produces) { producesMidiOutput = produces; }

    // MIDI utility methods
    void addMidiNote(juce::MidiBuffer& buffer, int note, int velocity, int startSample, int lengthSamples = 0);
    void addMidiCC(juce::MidiBuffer& buffer, int controller, int value, int sample);

private:
    bool acceptsMidiInput = true;
    bool producesMidiOutput = true;
    int midiInputChannel = 1;
    int midiOutputChannel = 1;
};

/**
 * @brief Base class for audio processing modules
 */
class AudioModuleBase : public ModuleBase, public IAudioModule
{
public:
    AudioModuleBase(const std::string& id, const std::string& name, const std::string& version = "1.0.0");

    // Explicitly resolve IModule virtual overrides
    std::string getModuleId() const override { return ModuleBase::getModuleId(); }
    std::string getModuleName() const override { return ModuleBase::getModuleName(); }
    std::string getVersion() const override { return ModuleBase::getVersion(); }
    bool initialize() override { return ModuleBase::initialize(); }
    void shutdown() override { ModuleBase::shutdown(); }
    bool isInitialized() const override { return ModuleBase::isInitialized(); }
    std::vector<std::string> getDependencies() const override { return ModuleBase::getDependencies(); }
    bool checkDependencies() const override { return ModuleBase::checkDependencies(); }
    void configure(const juce::var& config) override { ModuleBase::configure(config); }
    juce::var getConfiguration() const override { return ModuleBase::getConfiguration(); }
    void saveState(juce::MemoryBlock& block) const override { ModuleBase::saveState(block); }
    void loadState(const juce::MemoryBlock& block) override { ModuleBase::loadState(block); }
    bool supportsMidi() const override { return false; }
    bool supportsAudio() const override { return true; }
    uint32_t getCapabilities() const override { return ModuleBase::getCapabilities(); }
    void prepareToPlay(double sampleRate, int blockSize) override { ModuleBase::prepareToPlay(sampleRate, blockSize); }
    void releaseResources() override { ModuleBase::releaseResources(); }
    void onGraphChanged() override { ModuleBase::onGraphChanged(); }

    // IAudioModule interface
    void processAudio(juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midiBuffer) override;
    bool acceptsAudio() const override { return acceptsAudioInput; }
    bool producesAudio() const override { return producesAudioOutput; }

    int getNumInputChannels() const override { return numInputChannels; }
    int getNumOutputChannels() const override { return numOutputChannels; }

protected:
    virtual void onProcessAudio(juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midiBuffer) {}

    void setAcceptsAudio(bool accepts) { acceptsAudioInput = accepts; }
    void setProducesAudio(bool produces) { producesAudioOutput = produces; }
    void setChannelConfiguration(int inputs, int outputs) {
        numInputChannels = inputs;
        numOutputChannels = outputs;
    }

private:
    bool acceptsAudioInput = true;
    bool producesAudioOutput = true;
    int numInputChannels = 2;
    int numOutputChannels = 2;
};

} // namespace Core
} // namespace DSGNRG
