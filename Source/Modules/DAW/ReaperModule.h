#pragma once

#include "../../Core/ModuleBase.h"
#include "../../ReaperIntegration/ReaperInterface.h"
#include <memory>

namespace DSGNRG {
namespace Modules {

/**
 * @brief Reaper DAW integration module
 * 
 * Handles communication with Reaper DAW including transport control,
 * project synchronization, and real-time MIDI streaming.
 */
class ReaperModule : public Core::MidiModuleBase
{
public:
    ReaperModule();
    virtual ~ReaperModule();

    // Connection management
    bool connectToReaper();
    void disconnectFromReaper();
    bool isConnectedToReaper() const { return connected; }

    // Transport control
    void play();
    void stop();
    void pause();
    void record(bool enable);
    bool isPlaying() const;
    bool isRecording() const;

    // Project sync
    void syncProjectInfo();
    double getProjectTempo() const { return projectTempo; }
    int getProjectTimeSignature() const { return timeSignature; }
    double getPlayPosition() const { return playPosition; }

    // MIDI streaming
    void enableMidiStreaming(bool enable) { midiStreamingEnabled = enable; }
    bool isMidiStreamingEnabled() const { return midiStreamingEnabled; }
    void setTargetTrack(int trackNumber) { targetTrack = trackNumber; }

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
    std::unique_ptr<ReaperInterface> reaperInterface;
    
    bool connected = false;
    bool midiStreamingEnabled = true;
    int targetTrack = 1;
    
    // Project state
    double projectTempo = 120.0;
    int timeSignature = 4;
    double playPosition = 0.0;
    
    // Connection settings
    std::string reaperHost = "127.0.0.1";
    int reaperPort = 8080;
    int connectionTimeout = 5000;
    
    // Streaming buffers
    juce::MidiBuffer streamBuffer;
    
    // Internal methods
    void updateProjectState();
    void streamMidiToReaper(const juce::MidiBuffer& midiBuffer);
    void handleTransportEvent(const Core::ModuleEvent& event);
    void handleConnectionEvent(const Core::ModuleEvent& event);
    
    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(ReaperModule)
};

} // namespace Modules
} // namespace DSGNRG