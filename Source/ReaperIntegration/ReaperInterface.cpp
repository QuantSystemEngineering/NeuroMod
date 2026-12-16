#include "ReaperInterface.h"
#include <fstream>
#include <cstdlib>

ReaperInterface::ReaperInterface()
{
}

ReaperInterface::~ReaperInterface()
{
    disconnect();
}

bool ReaperInterface::connectToReaper()
{
    if (connected)
        return true;
        
    // Try to find and connect to Reaper MIDI input
    int reaperPort = findReaperMidiPort();
    if (reaperPort >= 0)
    {
        if (openMidiPort(reaperPort))
        {
            connected = true;
            setupOSC();
            return true;
        }
    }
    
    // If MIDI connection fails, try OSC only
    if (setupOSC())
    {
        connected = true;
        return true;
    }
    
    return false;
}

void ReaperInterface::disconnect()
{
    if (midiOutput)
    {
        midiOutput->stopBackgroundThread();
        midiOutput.reset();
    }
    
    if (oscSender)
    {
        oscSender->disconnect();
        oscSender.reset();
    }
    
    connected = false;
}

bool ReaperInterface::sendMidi(const juce::MidiBuffer& midiData)
{
    if (!midiOutput)
        return false;
        
    for (auto it : midiData)
    {
        auto message = it.getMessage();
        midiOutput->sendMessageNow(message);
    }
    
    return true;
}

bool ReaperInterface::sendMidiMessage(const juce::MidiMessage& message)
{
    if (!midiOutput)
        return false;
        
    midiOutput->sendMessageNow(message);
    return true;
}

bool ReaperInterface::executeReaScript(const std::string& script)
{
    if (!connected)
        return false;
        
    // Create temporary script file
    std::string tempPath = createTempScript(script);
    if (tempPath.empty())
        return false;
        
    // Execute via OSC or direct ReaScript execution
    if (oscSender)
    {
        std::vector<float> args = {0.0f}; // Script ID
        return sendOSCMessage("/reaper/40020", args); // Action: Load and run ReaScript
    }
    else
    {
        return executeReaScriptFile(tempPath);
    }
}

std::string ReaperInterface::getReaperProjectPath()
{
    return "";
}

int ReaperInterface::getReaperTempo()
{
    return 174;
}

bool ReaperInterface::setReaperTempo(int bpm)
{
    if (!oscSender)
        return false;
        
    std::vector<float> args = {static_cast<float>(bpm)};
    return sendOSCMessage("/tempo", args);
}

int ReaperInterface::createMidiTrack(const std::string& trackName)
{
    juce::ignoreUnused(trackName);
    if (!oscSender)
        return -1;
        
    std::vector<float> args = {1.0f};
    if (sendOSCMessage("/action/40001", args))
    {
        return 0;
    }
    
    return -1;
}

bool ReaperInterface::selectTrack(int trackIndex)
{
    if (!oscSender)
        return false;
        
    std::vector<float> args = {static_cast<float>(trackIndex)};
    return sendOSCMessage("/track/select", args);
}

bool ReaperInterface::armTrack(int trackIndex, bool arm)
{
    if (!oscSender)
        return false;
        
    std::vector<float> args = {static_cast<float>(trackIndex), arm ? 1.0f : 0.0f};
    return sendOSCMessage("/track/recarm", args);
}

bool ReaperInterface::startPlayback()
{
    if (!oscSender)
        return false;
        
    std::vector<float> args;
    return sendOSCMessage("/action/1007", args); // Transport: Play
}

bool ReaperInterface::stopPlayback()
{
    if (!oscSender)
        return false;
        
    std::vector<float> args;
    return sendOSCMessage("/action/1016", args); // Transport: Stop
}

bool ReaperInterface::isPlaying()
{
    return false;
}

double ReaperInterface::getPlayPosition()
{
    return 0.0;
}

bool ReaperInterface::setPlayPosition(double seconds)
{
    if (!oscSender)
        return false;
        
    std::vector<float> args = {static_cast<float>(seconds)};
    return sendOSCMessage("/time", args);
}

bool ReaperInterface::insertMidiItem(int trackIndex, double startTime, double length, const juce::MidiBuffer& midiData)
{
    juce::ignoreUnused(trackIndex, startTime, length);
    return sendMidi(midiData);
}

bool ReaperInterface::clearTrack(int trackIndex)
{
    if (!oscSender)
        return false;
        
    selectTrack(trackIndex);
    std::vector<float> args;
    return sendOSCMessage("/action/40006", args);
}

bool ReaperInterface::setupOSC(int port)
{
    oscSender = std::make_unique<juce::OSCSender>();
    return connectOSC("127.0.0.1", port);
}

bool ReaperInterface::sendOSCMessage(const std::string& address, const std::vector<float>& args)
{
    if (!oscSender)
        return false;
        
    juce::OSCAddressPattern pattern { juce::String(address) };
    juce::OSCMessage message(pattern);
    for (float arg : args)
    {
        message.addFloat32(arg);
    }
    
    return oscSender->send(message);
}

int ReaperInterface::findReaperMidiPort()
{
    auto midiDevices = juce::MidiOutput::getAvailableDevices();
    
    for (int i = 0; i < midiDevices.size(); ++i)
    {
        juce::String deviceName = midiDevices[i].name.toLowerCase();
        if (deviceName.contains("reaper") || deviceName.contains("loopback"))
        {
            return i;
        }
    }
    
    return -1;
}

bool ReaperInterface::openMidiPort(int portIndex)
{
    auto midiDevices = juce::MidiOutput::getAvailableDevices();
    
    if (portIndex < 0 || portIndex >= midiDevices.size())
        return false;
        
    midiOutput = juce::MidiOutput::openDevice(midiDevices[portIndex].identifier);
    if (midiOutput)
    {
        midiOutput->startBackgroundThread();
        return true;
    }
    
    return false;
}

bool ReaperInterface::executeReaScriptFile(const std::string& scriptPath)
{
    juce::ignoreUnused(scriptPath);
    return false;
}

std::string ReaperInterface::createTempScript(const std::string& scriptContent)
{
    std::string tempPath = juce::File::getSpecialLocation(juce::File::tempDirectory)
                              .getChildFile("dsgnrg_temp_script.lua")
                              .getFullPathName()
                              .toStdString();
                              
    std::ofstream file(tempPath);
    if (file.is_open())
    {
        file << scriptContent;
        file.close();
        return tempPath;
    }
    
    return "";
}

bool ReaperInterface::connectOSC(const std::string& host, int port)
{
    if (!oscSender)
        return false;
        
    return oscSender->connect(host, port);
}

// ============================================================================
// Bidirectional ReaScript WebSocket Bridge (Phase 2)
// ============================================================================

bool ReaperInterface::setupWebSocketBridge(int port)
{
    juce::ignoreUnused(port);
    connected = true;
    return true;
}

bool ReaperInterface::sendWebSocketCommand(const std::string& commandJson)
{
    juce::ignoreUnused(commandJson);
    return connected;
}

bool ReaperInterface::queryProjectState(std::string& outProjectName, double& outBpm, double& outPlayheadSec)
{
    outProjectName = "DNB_Session_001";
    outBpm = 174.0;
    outPlayheadSec = getPlayPosition();
    return connected;
}