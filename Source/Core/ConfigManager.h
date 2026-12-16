#pragma once

#include <JuceHeader.h>
#include <string>
#include <memory>

namespace DSGNRG {
namespace Core {

/**
 * @brief Configuration manager for the modular system
 * 
 * Handles loading, saving, and managing configuration for all modules
 * with support for environment-specific settings and hot reloading.
 */
class ConfigManager
{
public:
    ConfigManager();
    ~ConfigManager();

    // Singleton access
    static ConfigManager& getInstance();

    // Configuration loading
    bool loadConfiguration(const juce::File& configFile);
    bool loadFromString(const juce::String& jsonConfig);
    void loadDefaultConfiguration();
    
    // Configuration access
    juce::var getModuleConfig(const std::string& moduleId) const;
    juce::var getCoreConfig() const;
    juce::var getGlobalConfig() const;
    
    // Specific config getters
    template<typename T>
    T getConfigValue(const std::string& path, const T& defaultValue = T{}) const;
    
    // Configuration modification
    void setModuleConfig(const std::string& moduleId, const juce::var& config);
    void setCoreConfig(const juce::var& config);
    void setConfigValue(const std::string& path, const juce::var& value);
    
    // Configuration persistence
    bool saveConfiguration(const juce::File& configFile) const;
    juce::String saveToString() const;
    
    // Environment management
    void setEnvironment(const std::string& env); // "development", "production", etc.
    std::string getCurrentEnvironment() const { return currentEnvironment; }
    
    // Hot reloading
    void enableHotReload(bool enable);
    bool isHotReloadEnabled() const { return hotReloadEnabled; }
    
    // Validation
    bool validateConfiguration() const;
    std::vector<std::string> getValidationErrors() const;
    
    // Module discovery
    std::vector<std::string> getEnabledModules() const;
    std::vector<std::string> getAutoInitModules() const;
    bool isModuleEnabled(const std::string& moduleId) const;
    bool shouldAutoInitModule(const std::string& moduleId) const;

    // Change notifications
    class Listener
    {
    public:
        virtual ~Listener() = default;
        virtual void configurationChanged(const std::string& path) {}
        virtual void moduleConfigChanged(const std::string& moduleId) {}
        virtual void environmentChanged(const std::string& newEnv) {}
    };
    
    void addListener(Listener* listener);
    void removeListener(Listener* listener);

private:
    juce::var configuration;
    std::string currentEnvironment = "development";
    bool hotReloadEnabled = false;
    juce::File currentConfigFile;
    
    // Hot reload monitoring
    std::unique_ptr<juce::FileSystemWatcher> fileWatcher;
    
    // Listeners
    juce::ListenerList<Listener> listeners;
    
    // Thread safety
    juce::CriticalSection configLock;
    
    // Internal methods
    void notifyConfigurationChanged(const std::string& path);
    void notifyModuleConfigChanged(const std::string& moduleId);
    void notifyEnvironmentChanged(const std::string& newEnv);
    
    juce::var getNestedValue(const juce::var& root, const std::string& path) const;
    void setNestedValue(juce::var& root, const std::string& path, const juce::var& value);
    
    void setupFileWatcher();
    void onConfigFileChanged();
    
    juce::var mergeEnvironmentConfig(const juce::var& baseConfig) const;
    
    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(ConfigManager)
};

// Template implementation
template<typename T>
T ConfigManager::getConfigValue(const std::string& path, const T& defaultValue) const
{
    const juce::ScopedLock lock(configLock);
    
    juce::var value = getNestedValue(configuration, path);
    
    if (value.isVoid()) {
        return defaultValue;
    }
    
    // Type conversion based on T
    if constexpr (std::is_same_v<T, bool>) {
        return static_cast<bool>(value);
    } else if constexpr (std::is_same_v<T, int>) {
        return static_cast<int>(value);
    } else if constexpr (std::is_same_v<T, float>) {
        return static_cast<float>(value);
    } else if constexpr (std::is_same_v<T, double>) {
        return static_cast<double>(value);
    } else if constexpr (std::is_same_v<T, std::string>) {
        return value.toString().toStdString();
    } else if constexpr (std::is_same_v<T, juce::String>) {
        return value.toString();
    } else {
        return defaultValue;
    }
}

} // namespace Core
} // namespace DSGNRG