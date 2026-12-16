#pragma once

#include "../../Core/ModuleBase.h"
#include <JuceHeader.h>
#include <memory>

namespace DSGNRG {
namespace Modules {

/**
 * @brief User interface module for plugin editor
 * 
 * Manages the plugin's graphical interface, parameter controls,
 * and real-time visualization components.
 */
class UIModule : public Core::ModuleBase, public Core::IUIModule
{
public:
    UIModule();
    virtual ~UIModule();

    // Explicitly resolve IModule virtual overrides
    std::string getModuleId() const override { return ModuleBase::getModuleId(); }
    std::string getModuleName() const override { return ModuleBase::getModuleName(); }
    std::string getVersion() const override { return ModuleBase::getVersion(); }
    bool initialize() override { return ModuleBase::initialize(); }
    void shutdown() override { ModuleBase::shutdown(); }
    bool isInitialized() const override { return ModuleBase::isInitialized(); }
    std::vector<std::string> getDependencies() const override;
    bool checkDependencies() const override { return ModuleBase::checkDependencies(); }
    void configure(const juce::var& config) override { ModuleBase::configure(config); }
    juce::var getConfiguration() const override { return ModuleBase::getConfiguration(); }
    void saveState(juce::MemoryBlock& block) const override { ModuleBase::saveState(block); }
    void loadState(const juce::MemoryBlock& block) override { ModuleBase::loadState(block); }
    bool supportsRealTimeProcessing() const override { return ModuleBase::supportsRealTimeProcessing(); }
    void prepareToPlay(double sampleRate, int blockSize) override { ModuleBase::prepareToPlay(sampleRate, blockSize); }
    void releaseResources() override { ModuleBase::releaseResources(); }

    // IUIModule interface
    std::unique_ptr<juce::Component> createEditor() override;
    void destroyEditor() override;
    bool hasEditor() const override { return true; }
    
    void updateUIFromState() override;
    void updateStateFromUI() override;
    void onParameterChanged(const std::string& paramId, float value) override;
    void onUIEvent(const std::string& eventType, const juce::var& data) override;

    // UI-specific methods
    void setVisualizationData(const std::vector<float>& data);
    void updatePatternDisplay(const juce::MidiBuffer& pattern);
    void setConnectionStatus(const std::string& module, bool connected);
    void showNotification(const std::string& message, int duration = 3000);

protected:
    bool onInitialize() override;
    void onShutdown() override;
    void onConfigure(const juce::var& config) override;
    void onSaveState(juce::MemoryOutputStream& stream) const override;
    void onLoadState(juce::MemoryInputStream& stream) override;

private:
    class DSGNRGEditor; // Forward declaration
    std::unique_ptr<DSGNRGEditor> editor;
    
    // UI state
    std::map<std::string, float> parameterValues;
    std::vector<float> visualizationData;
    std::map<std::string, bool> connectionStatus;
    
    // UI settings
    int editorWidth = 800;
    int editorHeight = 600;
    std::string colorScheme = "dark";
    bool showAdvancedControls = false;
    
    // Internal methods
    void handleModuleEvent(const Core::ModuleEvent& event);
    void updateParameter(const std::string& paramId, float value);
    void broadcastParameterChange(const std::string& paramId, float value);
    
    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(UIModule)
};

/**
 * @brief Main editor component for the DSGNRG plugin
 */
class UIModule::DSGNRGEditor : public juce::Component
{
public:
    DSGNRGEditor(UIModule& owner);
    virtual ~DSGNRGEditor();
    
    void paint(juce::Graphics& g) override;
    void resized() override;
    
    // UI updates
    void updateVisualization(const std::vector<float>& data);
    void updateParameterDisplay(const std::string& paramId, float value);
    void updateConnectionIndicator(const std::string& module, bool connected);
    void showMessage(const std::string& message);
    
private:
    UIModule& moduleOwner;
    
    // UI components
    std::unique_ptr<juce::TabbedComponent> mainTabs;
    std::unique_ptr<juce::Component> composerTab;
    std::unique_ptr<juce::Component> aiTab; 
    std::unique_ptr<juce::Component> reaperTab;
    std::unique_ptr<juce::Component> settingsTab;
    
    // Parameter controls
    std::map<std::string, std::unique_ptr<juce::Slider>> sliders;
    std::map<std::string, std::unique_ptr<juce::Button>> buttons;
    std::map<std::string, std::unique_ptr<juce::ComboBox>> comboBoxes;
    
    // Visualization
    std::unique_ptr<juce::Component> patternVisualizer;
    std::unique_ptr<juce::Component> spectrumAnalyzer;
    
    // Status indicators
    std::map<std::string, std::unique_ptr<juce::Component>> statusIndicators;
    
    void createComposerTab();
    void createAITab();
    void createReaperTab();
    void createSettingsTab();
    
    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(DSGNRGEditor)
};

} // namespace Modules
} // namespace DSGNRG