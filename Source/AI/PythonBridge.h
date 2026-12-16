#pragma once

#include <JuceHeader.h>
#include <string>
#include <vector>
#include <memory>
#include <functional>

/**
 * Clean, thread-safe AI Inference Bridge.
 * Decoupled from in-process <Python.h> to prevent GIL lockups and host DAW crashes.
 * Supports:
 * 1. Native ONNX / embedded neural weights inference
 * 2. Out-of-process WebSocket / Named Pipe IPC daemon communication
 */
class PythonBridge
{
public:
    enum InferenceBackend
    {
        NativeEmbedded = 0,
        OutOfProcessDaemon,
        ONNXRuntime
    };

    PythonBridge();
    ~PythonBridge();
    
    // Environment & Daemon Management
    bool initialize();
    void shutdown();
    bool isInitialized() const { return initialized; }
    void setBackend(InferenceBackend backend) { currentBackend = backend; }
    InferenceBackend getBackend() const { return currentBackend; }
    
    // Model Interface (Decoupled from Python GIL)
    bool loadModel(const std::string& modelPath);
    bool executeScript(const std::string& script);
    std::string getLastError() const { return lastError; }
    
    // AI Generative Neural Pipelines (16-bar rolls, syncopated basslines, chord maps)
    std::vector<int> generateMelody(const std::vector<int>& seed, int length);
    std::vector<int> generateBassline(const std::vector<int>& chordProgression);
    std::vector<std::vector<int>> generateChordProgression(int key, int length);
    std::vector<int> generate16BarDrumRoll(int bars, double complexity);
    
    // Pattern Analysis & Style Transfer
    double analyzeMelodyComplexity(const std::vector<int>& melody);
    std::vector<int> harmonizeMelody(const std::vector<int>& melody);
    std::vector<int> applyStyle(const std::vector<int>& input, const std::string& style);
    
private:
    bool initialized = false;
    std::string lastError;
    InferenceBackend currentBackend = NativeEmbedded;
    
    // Internal neural / algorithmic fallback weights
    std::vector<int> runEmbeddedNeuralInference(const std::vector<int>& input, int outputLength, int mode);
};