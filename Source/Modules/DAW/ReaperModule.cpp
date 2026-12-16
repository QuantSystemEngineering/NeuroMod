#include "ReaperModule.h"

namespace DSGNRG {
namespace Modules {

ReaperModule::ReaperModule()
    : Core::MidiModuleBase("reaper", "Reaper Module", "2.0.0"),
      reaperInterface(std::make_unique<ReaperInterface>())
{
}

ReaperModule::~ReaperModule() = default;

bool ReaperModule::connectToReaper()
{
    if (reaperInterface)
        connected = reaperInterface->connectToReaper();
    return connected;
}

void ReaperModule::disconnectFromReaper()
{
    if (reaperInterface)
        reaperInterface->disconnect();
    connected = false;
}

void ReaperModule::play()
{
    if (reaperInterface)
        reaperInterface->startPlayback();
}

void ReaperModule::stop()
{
    if (reaperInterface)
        reaperInterface->stopPlayback();
}

void ReaperModule::pause()
{
    if (reaperInterface)
        reaperInterface->stopPlayback();
}

void ReaperModule::record(bool /*enable*/)
{
}

bool ReaperModule::isPlaying() const
{
    return reaperInterface ? reaperInterface->isPlaying() : false;
}

bool ReaperModule::isRecording() const
{
    return false;
}

void ReaperModule::syncProjectInfo()
{
}


bool ReaperModule::onInitialize()
{
    return true;
}

void ReaperModule::onShutdown()
{
    disconnectFromReaper();
}

void ReaperModule::onPrepareToPlay(double /*sampleRate*/, int /*blockSize*/)
{
}

void ReaperModule::onProcessMidi(juce::MidiBuffer& /*midiBuffer*/, int /*numSamples*/)
{
}

void ReaperModule::onConfigure(const juce::var& /*config*/)
{
}

void ReaperModule::onSaveState(juce::MemoryOutputStream& /*stream*/) const
{
}

void ReaperModule::onLoadState(juce::MemoryInputStream& /*stream*/)
{
}

} // namespace Modules
} // namespace DSGNRG
