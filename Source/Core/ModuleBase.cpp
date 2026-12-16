#include "ModuleBase.h"
#include "ModuleManager.h"

namespace DSGNRG {
namespace Core {

// ModuleBase Implementation
ModuleBase::ModuleBase(const std::string& id, const std::string& name, const std::string& ver)
    : moduleId(id), moduleName(name), version(ver)
{
}

ModuleBase::~ModuleBase()
{
    if (!eventCallbacks.empty())
    {
        ModuleManager::getInstance().unsubscribeModuleFromAllEvents(moduleId);
        eventCallbacks.clear();
    }
}

bool ModuleBase::initialize()
{
    initialized = onInitialize();
    return initialized;
}

void ModuleBase::shutdown()
{
    onShutdown();
    if (!eventCallbacks.empty())
    {
        ModuleManager::getInstance().unsubscribeModuleFromAllEvents(moduleId);
        eventCallbacks.clear();
    }
    initialized = false;
}

bool ModuleBase::checkDependencies() const
{
    // Real dependency check - verify dependencies are registered and initialized
    auto& mgr = ModuleManager::getInstance();
    for (const auto& dep : dependencies) {
        auto* depMod = mgr.getModule(dep);
        if (depMod == nullptr || !depMod->isInitialized()) {
            return false;
        }
    }
    return true;
}

void ModuleBase::configure(const juce::var& config)
{
    configuration = config;
    onConfigure(config);
}

void ModuleBase::saveState(juce::MemoryBlock& block) const
{
    juce::MemoryOutputStream stream(block, false);
    onSaveState(stream);
}

void ModuleBase::loadState(const juce::MemoryBlock& block)
{
    juce::MemoryInputStream stream(block, false);
    onLoadState(stream);
}

void ModuleBase::subscribeToEvent(const std::string& eventType, std::function<void(const ModuleEvent&)> callback)
{
    eventCallbacks[eventType] = callback;
    ModuleManager::getInstance().subscribeToEvent(eventType, getModuleId(), [this](const ModuleEvent& evt) {
        handleEvent(evt);
    });
}
void ModuleBase::unsubscribeFromEvent(const std::string& eventType)
{
    eventCallbacks.erase(eventType);
    ModuleManager::getInstance().unsubscribeFromEvent(eventType, getModuleId());
}
void ModuleBase::publishEvent(const std::string& eventType, const juce::var& data, const std::string& target)
{
    ModuleEvent evt(eventType, getModuleId(), data, target);
    ModuleManager::getInstance().publishEvent(evt);
}
void ModuleBase::enqueueEvent(const std::string& eventType, const juce::var& data, const std::string& target)
{
    ModuleEvent evt(eventType, getModuleId(), data, target);
    ModuleManager::getInstance().enqueueEvent(evt);
}
bool ModuleBase::postRealtimeEvent(const RealtimeEvent& event) noexcept
{
    return ModuleManager::getInstance().postRealtimeEvent(event);
}
void ModuleBase::handleEvent(const ModuleEvent& event)
{
    auto it = eventCallbacks.find(event.eventType);
    if (it != eventCallbacks.end() && it->second) {
        it->second(event);
    }
}


void ModuleBase::addParameter(const Parameter& param)
{
    parameters.push_back(param);
}

void ModuleBase::setParameter(const std::string& paramId, float value)
{
    for (auto& param : parameters)
    {
        if (param.id == paramId)
        {
            param.value = value;
            if (param.onChange)
                param.onChange(value);
            break;
        }
    }
}

float ModuleBase::getParameter(const std::string& paramId) const
{
    for (const auto& param : parameters)
    {
        if (param.id == paramId)
            return param.value;
    }
    return 0.0f;
}

uint32_t ModuleBase::getCapabilities() const
{
    uint32_t caps = 0;
    if (supportsRealTimeProcessing()) caps |= (1 << 0); // RT capable
    if (supportsMidi()) caps |= (1 << 1);
    if (supportsAudio()) caps |= (1 << 2);
    return caps;
}

void MidiModuleBase::processMidi(juce::MidiBuffer& midiBuffer, int numSamples)
{
    onProcessMidi(midiBuffer, numSamples);
}

void MidiModuleBase::addMidiNote(juce::MidiBuffer& buffer, int note, int velocity, int startSample, int lengthSamples)
{
    buffer.addEvent(juce::MidiMessage::noteOn(midiOutputChannel, note, (juce::uint8)velocity), startSample);
    if (lengthSamples > 0)
    {
        buffer.addEvent(juce::MidiMessage::noteOff(midiOutputChannel, note), startSample + lengthSamples);
    }
}

void MidiModuleBase::addMidiCC(juce::MidiBuffer& buffer, int controller, int value, int sample)
{
    buffer.addEvent(juce::MidiMessage::controllerEvent(midiOutputChannel, controller, value), sample);
}

// AudioModuleBase Implementation
MidiModuleBase::MidiModuleBase(const std::string& id, const std::string& name, const std::string& ver)
    : ModuleBase(id, name, ver)
{
}

AudioModuleBase::AudioModuleBase(const std::string& id, const std::string& name, const std::string& ver)
    : ModuleBase(id, name, ver)
{
}

void AudioModuleBase::processAudio(juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midiBuffer)
{
    onProcessAudio(buffer, midiBuffer);
}

} // namespace Core
} // namespace DSGNRG
