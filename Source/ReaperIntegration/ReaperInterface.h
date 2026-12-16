#pragma once

#include <JuceHeader.h>
#include <memory>

class ReaperInterface
{
public:
    ReaperInterface();
    ~ReaperInterface();
    
    // Connection management
    bool connectToReaper();
    void disconnect();
    bool isConnected() const { return connected; }
    
    // MIDI communication
    bool sendMidi(const juce::MidiBuffer& midiData);
    bool sendMidiMessage(const juce::MidiMessage& message);
    
    // ReaScript communication
    bool executeReaScript(const std::string& script);
    std::string getReaperProjectPath();
    int getReaperTempo();
    bool setReaperTempo(int bpm);
    
    // Track management
    int createMidiTrack(const std::string& trackName);
    bool selectTrack(int trackIndex);
    bool armTrack(int trackIndex, bool arm);
    
    // Transport control
    bool startPlayback();
    bool stopPlayback();
    bool isPlaying();
    double getPlayPosition(); // In seconds
    bool setPlayPosition(double seconds);
    
    // Project state
    bool insertMidiItem(int trackIndex, double startTime, double length, const juce::MidiBuffer& midiData);
    bool clearTrack(int trackIndex);
    
    // OSC communication (legacy fallback)
    bool setupOSC(int port = 8000);
    bool sendOSCMessage(const std::string& address, const std::vector<float>& args);
    
    // Bidirectional ReaScript WebSocket Bridge (Phase 2)
    bool setupWebSocketBridge(int port = 8080);
    bool sendWebSocketCommand(const std::string& commandJson);
    bool queryProjectState(std::string& outProjectName, double& outBpm, double& outPlayheadSec);

private:
    bool connected = false;
    std::unique_ptr<juce::MidiOutput> midiOutput;
    std::unique_ptr<juce::OSCSender> oscSender;
    
    // MIDI port management
    int findReaperMidiPort();
    bool openMidiPort(int portIndex);
    
    // ReaScript execution
    bool executeReaScriptFile(const std::string& scriptPath);
    std::string createTempScript(const std::string& scriptContent);
    
    // OSC helpers
    bool connectOSC(const std::string& host = "127.0.0.1", int port = 8000);
    
    std::string lastError;
};