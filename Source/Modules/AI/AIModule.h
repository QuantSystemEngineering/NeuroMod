#pragma once

#include "../../Core/ModuleBase.h"
#include "../../AI/PythonBridge.h"
#include <memory>
#include <future>

namespace DSGNRG {
namespace Modules {

/**
 * @brief AI-powered composition enhancement module
 * 
 * Integrates machine learning models for intelligent pattern generation,
 * style adaptation, and musical analysis.
 */
class AIModule : public Core::MidiModuleBase
{
public:
    AIModule();
    virtual ~AIModule();

    // AI model management
    bool loadModel(const std::string& modelPath);
    void unloadModel();
    bool isModelLoaded() const { return modelLoaded; }
    std::string getLoadedModelInfo() const;

    // Generation methods
    std::vector<int> generateMelody(const std::vector<int>& seedNotes, int length);
    std::vector<std::pair<int, int>> generateRhythm(int bars, double complexity);
    std::vector<int> harmonizeProgression(const std::vector<int>& melody);
    
    // Style analysis
    double analyzeComplexity(const std::vector<int>& pattern);
    std::string detectGenre(const juce::MidiBuffer& midiData);
    std::vector<float> extractFeatures(const juce::MidiBuffer& midiData);

    // Real-time enhancement (RT-safe lock-free atomics)
    void enableRealTimeEnhancement(bool enable) noexcept { realTimeMode.store(enable, std::memory_order_relaxed); }
    bool isRealTimeEnabled() const noexcept { return realTimeMode.load(std::memory_order_relaxed); }
    void setHumanizeAmount(float amt) noexcept { humanizeAmount.store(juce::jlimit(0.0f, 1.0f, amt), std::memory_order_relaxed); }
    float getHumanizeAmount() const noexcept { return humanizeAmount.load(std::memory_order_relaxed); }
    void setHarmonizeCh3(bool on) noexcept { harmonizeCh3.store(on, std::memory_order_relaxed); }
    bool isHarmonizeCh3Enabled() const noexcept { return harmonizeCh3.load(std::memory_order_relaxed); }
    uint64_t getTransformedNotesCount() const noexcept { return transformedNotesCount.load(std::memory_order_relaxed); }
    void resetTransformedNotesCount() noexcept { transformedNotesCount.store(0, std::memory_order_relaxed); }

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
    void onProcessMidi(juce::MidiBuffer& midiBuffer, int numSamples) override;
    void onConfigure(const juce::var& config) override;
    void onSaveState(juce::MemoryOutputStream& stream) const override;
    void onLoadState(juce::MemoryInputStream& stream) override;

private:
    std::unique_ptr<PythonBridge> pythonBridge;
    
    bool modelLoaded = false;
    std::atomic<bool> realTimeMode{false};
    std::atomic<float> humanizeAmount{0.35f};
    std::atomic<bool> harmonizeCh3{true};
    std::atomic<uint64_t> transformedNotesCount{0};
    uint32_t rtLcgState{0x12345678u};
    std::string currentModelPath;
    
    // Async processing
    std::future<std::vector<int>> pendingGeneration;
    bool hasGenerationRequest = false;
    
    // Processing buffers
    juce::MidiBuffer analysisBuffer;
    std::vector<float> featureBuffer;
    
    // Internal methods
    void processAIEnhancement(juce::MidiBuffer& midiBuffer);
    void handleAIRequest(const Core::ModuleEvent& event);
    std::vector<int> runInference(const std::vector<float>& input);
    void updateModelConfiguration(const juce::var& config);
    
    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(AIModule)
};

} // namespace Modules
} // namespace DSGNRG