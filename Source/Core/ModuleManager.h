#pragma once

#include "IModule.h"
#include "LockFreeEventBus.h"
#include <JuceHeader.h>
#include <array>
#include <atomic>
#include <functional>
#include <memory>
#include <queue>
#include <string>
#include <unordered_map>
#include <vector>

namespace DSGNRG {
namespace Core {

/**
 * @brief Event system for non-real-time inter-module communication
 */
struct ModuleEvent
{
    std::string eventType;
    std::string sourceModule;
    std::string targetModule; // empty = broadcast
    juce::var data;
    juce::int64 timestamp;

    ModuleEvent(const std::string& type, const std::string& source,
                const juce::var& eventData = juce::var(),
                const std::string& target = "")
        : eventType(type), sourceModule(source), targetModule(target),
          data(eventData), timestamp(juce::Time::currentTimeMillis()) {}
};

using EventCallback = std::function<void(const ModuleEvent&)>;

/**
 * @brief Central module manager for the DSGNRG system
 *
 * Threading & RT-Safety Contract:
 * - Audio thread (`processModules`, `postRealtimeEvent`): strictly lock-free,
 *   zero heap allocations, zero `dynamic_cast`, wait-free immutable execution plan.
 * - Control/Message thread (`registerModule`, `unregisterModule`, `initialize*`,
 *   `shutdown*`, `prepareToPlay`, `releaseResources`, `publishEvent`,
 *   `dispatchQueuedEvents`): never holds `modulesLock` or `eventsLock` while
 *   invoking user/module virtual callbacks, eliminating nested-lock deadlocks.
 */
class ModuleManager
{
public:
    ModuleManager();
    ~ModuleManager();

    // Singleton access
    static ModuleManager& getInstance();

    // Module registration and management
    bool registerModule(std::unique_ptr<IModule> module);
    bool unregisterModule(const std::string& moduleId);
    IModule* getModule(const std::string& moduleId);
    const IModule* getModule(const std::string& moduleId) const;
    std::shared_ptr<IModule> getModuleShared(const std::string& moduleId) const;
    template<typename T> T* getModule(const std::string& moduleId);
    template<typename T> const T* getModule(const std::string& moduleId) const;

    // Module lifecycle
    bool initializeModule(const std::string& moduleId);
    bool initializeAllModules();
    void shutdownModule(const std::string& moduleId);
    void shutdownAllModules();

    // Dependency resolution & validation
    std::vector<std::string> resolveDependencyOrder();
    bool validateDependencies() const;
    bool checkDependencies() const;
    bool hasCircularDependency() const;
    std::string getLastDependencyError() const;

    // Non-RT Event system (safe to invoke from control/message threads)
    void subscribeToEvent(const std::string& eventType, const std::string& moduleId, EventCallback callback);
    void unsubscribeFromEvent(const std::string& eventType, const std::string& moduleId);
    void unsubscribeModuleFromAllEvents(const std::string& moduleId);
    void publishEvent(const ModuleEvent& event);
    void broadcastEvent(const std::string& eventType, const std::string& sourceModule, const juce::var& data);
    void enqueueEvent(const ModuleEvent& event);
    size_t dispatchQueuedEvents();

    // Real-Time Lock-Free Event Bus (zero allocations, zero locks)
    bool postRealtimeEvent(const RealtimeEvent& event) noexcept { return rtEventBus.push(event); }
    template <typename Fn>
    size_t drainRealtimeEvents(Fn&& consumer, size_t maxEvents = 1024) noexcept
    {
        return rtEventBus.drain(std::forward<Fn>(consumer), maxEvents);
    }
    LockFreeEventBus<RealtimeEvent, 1024>& getRealtimeEventBus() noexcept { return rtEventBus; }
    const LockFreeEventBus<RealtimeEvent, 1024>& getRealtimeEventBus() const noexcept { return rtEventBus; }

    // Configuration management
    void setModuleConfiguration(const std::string& moduleId, const juce::var& config);
    juce::var getModuleConfiguration(const std::string& moduleId) const;
    void loadConfiguration(const juce::File& configFile);
    void saveConfiguration(const juce::File& configFile) const;

    // Real-time processing
    void prepareToPlay(double sampleRate, int blockSize);
    void releaseResources();
    void processModules(juce::AudioBuffer<float>& audioBuffer, juce::MidiBuffer& midiBuffer) noexcept;

    // State management
    void saveState(juce::MemoryBlock& block) const;
    void loadState(const juce::MemoryBlock& block);

    // Module discovery
    std::vector<std::string> getAvailableModules() const;
    std::vector<std::string> getInitializedModules() const;
    bool isModuleLoaded(const std::string& moduleId) const;
    size_t getRtPlanModuleCount() const noexcept;

    // Performance monitoring
    struct ModuleStats {
        double averageProcessTime = 0.0;
        double maxProcessTime = 0.0;
        int processCallCount = 0;
        double cpuUsage = 0.0;
    };
    ModuleStats getModuleStats(const std::string& moduleId) const;

private:
    struct RtModuleEntry
    {
        std::shared_ptr<IModule> owner;
        IMidiModule* midiModule = nullptr;
        IAudioModule* audioModule = nullptr;
    };

    struct RtExecutionPlan
    {
        std::vector<RtModuleEntry> entries;
    };

    std::unordered_map<std::string, std::shared_ptr<IModule>> modules;
    std::unordered_map<std::string, std::vector<std::string>> dependencyGraph;
    std::unordered_map<std::string, std::unordered_map<std::string, EventCallback>> eventSubscribers;
    std::queue<ModuleEvent> eventQueue;
    std::unordered_map<std::string, ModuleStats> moduleStats;

    // Lock-free SPSC RT event bus for audio-thread safe event posting
    LockFreeEventBus<RealtimeEvent, 1024> rtEventBus;

    // Cached dependency order (mutated only under modulesLock, off RT thread)
    std::vector<std::string> cachedProcessOrder;
    bool processOrderValid = false;
    mutable std::string lastDependencyError;

    // Wait-free triple-buffered immutable RT execution plan
    std::array<RtExecutionPlan, 3> rtPlanSlots;
    alignas(64) std::atomic<uint8_t> activeRtPlanIndex{0};
    alignas(64) std::atomic<int> activeAudioBlockCount{0};
    uint8_t nextRtPlanSlot{1};

    // Processing state
    double currentSampleRate = 44100.0;
    int currentBlockSize = 512;
    std::atomic<bool> prepared{false};

    // Thread safety (strict non-nested lock hierarchy; never held on audio thread)
    mutable juce::CriticalSection modulesLock;
    mutable juce::CriticalSection eventsLock;
    mutable juce::CriticalSection statsLock;
    juce::CriticalSection rtPlanWriteLock;

    // Internal methods
    void updateModuleStats(const std::string& moduleId, double processTime);
    bool detectCycleDfsUnlocked(const std::string& moduleId,
                                std::unordered_map<std::string, uint8_t>& color,
                                std::string& cycleNode) const;
    void topologicalSortDfsUnlocked(const std::string& moduleId,
                                    std::unordered_map<std::string, uint8_t>& visited,
                                    std::vector<std::string>& order) const;
    void invalidateProcessOrderUnlocked();
    std::vector<std::string> resolveDependencyOrderUnlocked();
    void rebuildRtExecutionPlan(bool waitForQuiescence = false);
    void publishRtPlan(RtExecutionPlan&& newPlan, bool waitForQuiescence);
    void waitForAudioQuiescence() const noexcept;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(ModuleManager)
};

// Template implementation
template<typename T>
T* ModuleManager::getModule(const std::string& moduleId)
{
    auto* module = getModule(moduleId);
    return dynamic_cast<T*>(module);
}

template<typename T>
const T* ModuleManager::getModule(const std::string& moduleId) const
{
    const auto* module = getModule(moduleId);
    return dynamic_cast<const T*>(module);
}

} // namespace Core
} // namespace DSGNRG
