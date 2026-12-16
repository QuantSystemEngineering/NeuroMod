#include "ModuleManager.h"
#include <algorithm>
#include <chrono>
#include <thread>

namespace DSGNRG {
namespace Core {

ModuleManager::ModuleManager() = default;

ModuleManager::~ModuleManager()
{
    shutdownAllModules();
}

ModuleManager& ModuleManager::getInstance()
{
    static ModuleManager instance;
    return instance;
}

static void writeDebugMM(const juce::String& text)
{
#ifdef DSGNRG_DEBUG_LOG
    auto logDir = juce::File::getSpecialLocation(juce::File::userApplicationDataDirectory)
        .getChildFile("DSGNRG");
    if (!logDir.exists())
        logDir.createDirectory();
    juce::File f = logDir.getChildFile("standalone_debug.log");
    f.appendText(text + "\n");
#else
    juce::ignoreUnused(text);
#endif
}

bool ModuleManager::registerModule(std::unique_ptr<IModule> module)
{
    if (!module)
        return false;

    const std::string moduleId = module->getModuleId();
    if (moduleId.empty())
        return false;

    const auto deps = module->getDependencies();
    std::shared_ptr<IModule> sharedMod(std::move(module));

    {
        const juce::ScopedLock lock(modulesLock);
        if (modules.find(moduleId) != modules.end())
        {
            writeDebugMM("Module " + juce::String(moduleId) + " already registered");
            return false;
        }

        dependencyGraph[moduleId] = deps;
        modules[moduleId] = std::move(sharedMod);
        invalidateProcessOrderUnlocked();
        // Eagerly compute dependency order off the RT thread and surface cycle errors
        resolveDependencyOrderUnlocked();
    }

    rebuildRtExecutionPlan(false);
    writeDebugMM("Registered module successfully: " + juce::String(moduleId));
    return true;
}

bool ModuleManager::unregisterModule(const std::string& moduleId)
{
    std::shared_ptr<IModule> removed;
    {
        const juce::ScopedLock lock(modulesLock);
        auto it = modules.find(moduleId);
        if (it == modules.end())
            return false;

        removed = std::move(it->second);
        modules.erase(it);
        dependencyGraph.erase(moduleId);
        invalidateProcessOrderUnlocked();
        resolveDependencyOrderUnlocked();
    }

    // Remove from RT execution plan and wait for any active audio callback to exit
    // before shutting down or dropping the last shared_ptr reference.
    rebuildRtExecutionPlan(true);

    // Unsubscribe from all events without nesting modulesLock & eventsLock
    unsubscribeModuleFromAllEvents(moduleId);

    {
        const juce::ScopedLock lock(statsLock);
        moduleStats.erase(moduleId);
    }

    if (removed && removed->isInitialized())
    {
        removed->shutdown();
    }

    writeDebugMM("Unregistered module: " + juce::String(moduleId));
    return true;
}

IModule* ModuleManager::getModule(const std::string& moduleId)
{
    const juce::ScopedLock lock(modulesLock);
    auto it = modules.find(moduleId);
    return (it != modules.end()) ? it->second.get() : nullptr;
}

const IModule* ModuleManager::getModule(const std::string& moduleId) const
{
    const juce::ScopedLock lock(modulesLock);
    auto it = modules.find(moduleId);
    return (it != modules.end()) ? it->second.get() : nullptr;
}

std::shared_ptr<IModule> ModuleManager::getModuleShared(const std::string& moduleId) const
{
    const juce::ScopedLock lock(modulesLock);
    auto it = modules.find(moduleId);
    return (it != modules.end()) ? it->second : nullptr;
}

bool ModuleManager::initializeModule(const std::string& moduleId)
{
    std::shared_ptr<IModule> module;
    double sr = 44100.0;
    int bs = 512;

    {
        const juce::ScopedLock lock(modulesLock);
        auto it = modules.find(moduleId);
        if (it == modules.end() || !it->second)
            return false;

        module = it->second;
        if (module->isInitialized())
            return true;

        // Check declared dependencies under modulesLock without calling back into module code
        auto depIt = dependencyGraph.find(moduleId);
        if (depIt != dependencyGraph.end())
        {
            for (const auto& depId : depIt->second)
            {
                if (depId == moduleId)
                {
                    lastDependencyError = "Self dependency detected on module: " + moduleId;
                    return false;
                }
                auto targetIt = modules.find(depId);
                if (targetIt == modules.end() || !targetIt->second || !targetIt->second->isInitialized())
                {
                    lastDependencyError = "Unsatisfied dependency '" + depId + "' for module '" + moduleId + "'";
                    return false;
                }
            }
        }

        sr = currentSampleRate;
        bs = currentBlockSize;
    }

    // Invoke module lifecycle callbacks strictly outside modulesLock
    const bool success = module->initialize();
    if (!success)
    {
        writeDebugMM("Failed to initialize module: " + juce::String(moduleId));
        return false;
    }

    if (prepared.load(std::memory_order_acquire) && module->supportsRealTimeProcessing())
    {
        module->prepareToPlay(sr, bs);
    }

    {
        const juce::ScopedLock lock(modulesLock);
        invalidateProcessOrderUnlocked();
        resolveDependencyOrderUnlocked();
    }
    rebuildRtExecutionPlan(false);

    writeDebugMM("Initialized module: " + juce::String(moduleId));
    return true;
}

bool ModuleManager::initializeAllModules()
{
    std::vector<std::string> initOrder;
    {
        const juce::ScopedLock lock(modulesLock);
        if (modules.empty())
        {
            lastDependencyError.clear();
            return true;
        }
        initOrder = resolveDependencyOrderUnlocked();
        if (initOrder.empty())
            return false; // Circular dependency detected
    }

    bool allSucceeded = true;
    for (const auto& moduleId : initOrder)
    {
        if (!initializeModule(moduleId))
            allSucceeded = false;
    }

    return allSucceeded;
}

void ModuleManager::shutdownModule(const std::string& moduleId)
{
    std::shared_ptr<IModule> module = getModuleShared(moduleId);
    if (!module || !module->isInitialized())
        return;

    // Exclude this module from the RT plan before shutting it down
    {
        RtExecutionPlan filteredPlan;
        {
            const juce::ScopedLock lock(modulesLock);
            for (const auto& id : cachedProcessOrder)
            {
                if (id == moduleId)
                    continue;
                auto it = modules.find(id);
                if (it == modules.end() || !it->second)
                    continue;
                auto& mod = it->second;
                if (!mod->isInitialized() || !mod->supportsRealTimeProcessing())
                    continue;

                RtModuleEntry entry;
                entry.owner = mod;
                if (mod->supportsMidi())
                    entry.midiModule = dynamic_cast<IMidiModule*>(mod.get());
                if (mod->supportsAudio())
                    entry.audioModule = dynamic_cast<IAudioModule*>(mod.get());
                if (entry.midiModule != nullptr || entry.audioModule != nullptr)
                    filteredPlan.entries.push_back(std::move(entry));
            }
        }
        publishRtPlan(std::move(filteredPlan), true);
    }

    module->shutdown();

    {
        const juce::ScopedLock lock(modulesLock);
        invalidateProcessOrderUnlocked();
        resolveDependencyOrderUnlocked();
    }
    rebuildRtExecutionPlan(false);

    writeDebugMM("Shutdown module: " + juce::String(moduleId));
}

void ModuleManager::shutdownAllModules()
{
    prepared.store(false, std::memory_order_release);

    // Publish empty RT plan and wait for any active audio callback to finish
    publishRtPlan(RtExecutionPlan{}, true);

    std::vector<std::shared_ptr<IModule>> shutdownOrder;
    {
        const juce::ScopedLock lock(modulesLock);
        auto order = resolveDependencyOrderUnlocked();
        if (order.empty())
        {
            for (const auto& pair : modules)
                shutdownOrder.push_back(pair.second);
        }
        else
        {
            // Reverse topological order: shut down dependents before dependencies
            for (auto it = order.rbegin(); it != order.rend(); ++it)
            {
                auto modIt = modules.find(*it);
                if (modIt != modules.end() && modIt->second)
                    shutdownOrder.push_back(modIt->second);
            }
        }
        invalidateProcessOrderUnlocked();
    }

    for (auto& mod : shutdownOrder)
    {
        if (mod && mod->isInitialized())
            mod->shutdown();
    }

    writeDebugMM("Shutdown all modules");
}

bool ModuleManager::detectCycleDfsUnlocked(const std::string& moduleId,
                                           std::unordered_map<std::string, uint8_t>& color,
                                           std::string& cycleNode) const
{
    auto& state = color[moduleId];
    if (state == 1)
    {
        cycleNode = moduleId;
        return true; // Back-edge => cycle
    }
    if (state == 2)
        return false;

    state = 1; // Visiting
    auto depIt = dependencyGraph.find(moduleId);
    if (depIt != dependencyGraph.end())
    {
        for (const auto& dep : depIt->second)
        {
            if (modules.find(dep) != modules.end())
            {
                if (detectCycleDfsUnlocked(dep, color, cycleNode))
                    return true;
            }
        }
    }
    state = 2; // Visited
    return false;
}

void ModuleManager::topologicalSortDfsUnlocked(const std::string& moduleId,
                                               std::unordered_map<std::string, uint8_t>& visited,
                                               std::vector<std::string>& order) const
{
    if (visited[moduleId] != 0)
        return;

    visited[moduleId] = 1;

    auto depIt = dependencyGraph.find(moduleId);
    if (depIt != dependencyGraph.end())
    {
        for (const auto& dep : depIt->second)
        {
            if (modules.find(dep) != modules.end())
                topologicalSortDfsUnlocked(dep, visited, order);
        }
    }

    order.push_back(moduleId);
}

std::vector<std::string> ModuleManager::resolveDependencyOrderUnlocked()
{
    if (processOrderValid)
        return cachedProcessOrder;

    cachedProcessOrder.clear();
    lastDependencyError.clear();

    if (modules.empty())
    {
        processOrderValid = true;
        return cachedProcessOrder;
    }

    // Sort module IDs for deterministic topological ordering across platforms
    std::vector<std::string> sortedIds;
    sortedIds.reserve(modules.size());
    for (const auto& pair : modules)
        sortedIds.push_back(pair.first);
    std::sort(sortedIds.begin(), sortedIds.end());

    // 3-color cycle detection
    std::unordered_map<std::string, uint8_t> color;
    std::string cycleNode;
    for (const auto& id : sortedIds)
    {
        if (color[id] == 0 && detectCycleDfsUnlocked(id, color, cycleNode))
        {
            lastDependencyError = "Circular dependency detected involving module: " + cycleNode;
            writeDebugMM(juce::String(lastDependencyError));
            cachedProcessOrder.clear();
            processOrderValid = false;
            return {};
        }
    }

    // Topological sort
    std::unordered_map<std::string, uint8_t> visited;
    std::vector<std::string> order;
    order.reserve(sortedIds.size());
    for (const auto& id : sortedIds)
    {
        topologicalSortDfsUnlocked(id, visited, order);
    }

    cachedProcessOrder = std::move(order);
    processOrderValid = true;
    return cachedProcessOrder;
}

std::vector<std::string> ModuleManager::resolveDependencyOrder()
{
    const juce::ScopedLock lock(modulesLock);
    return resolveDependencyOrderUnlocked();
}

bool ModuleManager::hasCircularDependency() const
{
    const juce::ScopedLock lock(modulesLock);
    std::unordered_map<std::string, uint8_t> color;
    std::string cycleNode;
    for (const auto& pair : modules)
    {
        if (color[pair.first] == 0 && detectCycleDfsUnlocked(pair.first, color, cycleNode))
            return true;
    }
    return false;
}

std::string ModuleManager::getLastDependencyError() const
{
    const juce::ScopedLock lock(modulesLock);
    return lastDependencyError;
}

bool ModuleManager::validateDependencies() const
{
    const juce::ScopedLock lock(modulesLock);
    lastDependencyError.clear();

    if (modules.empty())
        return true;

    // 1. Check for circular dependencies
    std::unordered_map<std::string, uint8_t> color;
    std::string cycleNode;
    for (const auto& pair : modules)
    {
        if (color[pair.first] == 0 && detectCycleDfsUnlocked(pair.first, color, cycleNode))
        {
            lastDependencyError = "Circular dependency detected involving module: " + cycleNode;
            return false;
        }
    }

    // 2. Check all declared dependencies exist; if dependent is initialized, dependency must be initialized
    for (const auto& pair : modules)
    {
        const bool modInit = pair.second && pair.second->isInitialized();
        auto depIt = dependencyGraph.find(pair.first);
        if (depIt == dependencyGraph.end())
            continue;

        for (const auto& dep : depIt->second)
        {
            if (dep == pair.first)
            {
                lastDependencyError = "Self dependency detected on module: " + pair.first;
                return false;
            }
            auto targetIt = modules.find(dep);
            if (targetIt == modules.end() || !targetIt->second)
            {
                lastDependencyError = "Missing dependency '" + dep + "' required by module '" + pair.first + "'";
                return false;
            }
            if (modInit && !targetIt->second->isInitialized())
            {
                lastDependencyError = "Dependency '" + dep + "' is not initialized for initialized module '" + pair.first + "'";
                return false;
            }
        }
    }

    return true;
}

bool ModuleManager::checkDependencies() const
{
    return validateDependencies();
}

void ModuleManager::subscribeToEvent(const std::string& eventType, const std::string& moduleId, EventCallback callback)
{
    if (eventType.empty() || moduleId.empty() || !callback)
        return;

    const juce::ScopedLock lock(eventsLock);
    eventSubscribers[eventType][moduleId] = std::move(callback);
}

void ModuleManager::unsubscribeFromEvent(const std::string& eventType, const std::string& moduleId)
{
    const juce::ScopedLock lock(eventsLock);
    auto it = eventSubscribers.find(eventType);
    if (it != eventSubscribers.end())
    {
        it->second.erase(moduleId);
        if (it->second.empty())
            eventSubscribers.erase(it);
    }
}

void ModuleManager::unsubscribeModuleFromAllEvents(const std::string& moduleId)
{
    const juce::ScopedLock lock(eventsLock);
    for (auto it = eventSubscribers.begin(); it != eventSubscribers.end(); )
    {
        it->second.erase(moduleId);
        if (it->second.empty())
            it = eventSubscribers.erase(it);
        else
            ++it;
    }
}

void ModuleManager::publishEvent(const ModuleEvent& event)
{
    // Snapshot callbacks under eventsLock, then invoke outside lock to prevent deadlocks
    std::vector<EventCallback> targets;
    {
        const juce::ScopedLock lock(eventsLock);
        auto eventTypeIt = eventSubscribers.find(event.eventType);
        if (eventTypeIt == eventSubscribers.end())
            return;

        if (event.targetModule.empty())
        {
            targets.reserve(eventTypeIt->second.size());
            for (const auto& subscriber : eventTypeIt->second)
            {
                if (subscriber.first != event.sourceModule && subscriber.second)
                    targets.push_back(subscriber.second);
            }
        }
        else
        {
            auto targetIt = eventTypeIt->second.find(event.targetModule);
            if (targetIt != eventTypeIt->second.end() && targetIt->second)
                targets.push_back(targetIt->second);
        }
    }

    for (const auto& cb : targets)
        cb(event);
}

void ModuleManager::broadcastEvent(const std::string& eventType, const std::string& sourceModule, const juce::var& data)
{
    publishEvent(ModuleEvent(eventType, sourceModule, data));
}

void ModuleManager::enqueueEvent(const ModuleEvent& event)
{
    const juce::ScopedLock lock(eventsLock);
    eventQueue.push(event);
}

size_t ModuleManager::dispatchQueuedEvents()
{
    std::queue<ModuleEvent> pending;
    {
        const juce::ScopedLock lock(eventsLock);
        std::swap(pending, eventQueue);
    }

    size_t dispatched = 0;
    while (!pending.empty())
    {
        publishEvent(pending.front());
        pending.pop();
        ++dispatched;
    }
    return dispatched;
}

void ModuleManager::prepareToPlay(double sampleRate, int blockSize)
{
    std::vector<std::shared_ptr<IModule>> preparedModules;
    {
        const juce::ScopedLock lock(modulesLock);
        currentSampleRate = sampleRate > 0.0 ? sampleRate : 44100.0;
        currentBlockSize = blockSize > 0 ? blockSize : 512;

        auto order = resolveDependencyOrderUnlocked();
        preparedModules.reserve(order.size());
        for (const auto& id : order)
        {
            auto it = modules.find(id);
            if (it != modules.end() && it->second &&
                it->second->isInitialized() && it->second->supportsRealTimeProcessing())
            {
                preparedModules.push_back(it->second);
            }
        }
    }

    // Call module prepareToPlay strictly outside modulesLock
    for (auto& mod : preparedModules)
        mod->prepareToPlay(sampleRate, blockSize);

    // Pre-build immutable RT execution plan before enabling audio processing
    rebuildRtExecutionPlan(false);
    prepared.store(true, std::memory_order_release);

    writeDebugMM("ModuleManager prepared for playback");
}

void ModuleManager::releaseResources()
{
    // Stop audio-thread module execution and wait for any in-flight block to exit
    prepared.store(false, std::memory_order_release);
    publishRtPlan(RtExecutionPlan{}, true);

    std::vector<std::shared_ptr<IModule>> releaseModules;
    {
        const juce::ScopedLock lock(modulesLock);
        for (auto& pair : modules)
        {
            if (pair.second && pair.second->isInitialized() && pair.second->supportsRealTimeProcessing())
                releaseModules.push_back(pair.second);
        }
    }

    // Call module releaseResources strictly outside modulesLock (zero nested locks)
    for (auto& mod : releaseModules)
        mod->releaseResources();

    writeDebugMM("ModuleManager released resources");
}

void ModuleManager::processModules(juce::AudioBuffer<float>& audioBuffer, juce::MidiBuffer& midiBuffer) noexcept
{
    if (!prepared.load(std::memory_order_acquire))
        return;

    activeAudioBlockCount.fetch_add(1, std::memory_order_acq_rel);

    const uint8_t planIdx = activeRtPlanIndex.load(std::memory_order_acquire);
    const auto& entries = rtPlanSlots[planIdx].entries;
    const int numSamples = audioBuffer.getNumSamples();

    for (const auto& entry : entries)
    {
        if (entry.midiModule != nullptr)
            entry.midiModule->processMidi(midiBuffer, numSamples);
        if (entry.audioModule != nullptr)
            entry.audioModule->processAudio(audioBuffer, midiBuffer);
    }

    activeAudioBlockCount.fetch_sub(1, std::memory_order_release);
}

void ModuleManager::invalidateProcessOrderUnlocked()
{
    processOrderValid = false;
    cachedProcessOrder.clear();
}

void ModuleManager::rebuildRtExecutionPlan(bool waitForQuiescence)
{
    RtExecutionPlan plan;
    {
        const juce::ScopedLock lock(modulesLock);
        const auto order = resolveDependencyOrderUnlocked();
        plan.entries.reserve(order.size());

        for (const auto& moduleId : order)
        {
            auto it = modules.find(moduleId);
            if (it == modules.end() || !it->second)
                continue;

            auto& mod = it->second;
            if (!mod->isInitialized() || !mod->supportsRealTimeProcessing())
                continue;

            // Pre-cast typed interfaces ONCE off the audio thread
            RtModuleEntry entry;
            entry.owner = mod;
            if (mod->supportsMidi())
                entry.midiModule = dynamic_cast<IMidiModule*>(mod.get());
            if (mod->supportsAudio())
                entry.audioModule = dynamic_cast<IAudioModule*>(mod.get());

            if (entry.midiModule != nullptr || entry.audioModule != nullptr)
                plan.entries.push_back(std::move(entry));
        }
    }

    publishRtPlan(std::move(plan), waitForQuiescence);
}

void ModuleManager::publishRtPlan(RtExecutionPlan&& newPlan, bool waitForQuiescence)
{
    const juce::ScopedLock writeLock(rtPlanWriteLock);

    const uint8_t currentActive = activeRtPlanIndex.load(std::memory_order_acquire);
    uint8_t targetSlot = static_cast<uint8_t>((currentActive + 1u) % 3u);
    if (targetSlot == currentActive)
        targetSlot = static_cast<uint8_t>((currentActive + 2u) % 3u);

    // Wait for audio quiescence if needed before reusing targetSlot
    waitForAudioQuiescence();
    rtPlanSlots[targetSlot] = std::move(newPlan);
    activeRtPlanIndex.store(targetSlot, std::memory_order_release);
    nextRtPlanSlot = static_cast<uint8_t>((targetSlot + 1u) % 3u);

    if (waitForQuiescence)
    {
        waitForAudioQuiescence();
        // Release old slot shared_ptrs so unregistered modules can destruct cleanly
        for (uint8_t s = 0; s < 3u; ++s)
        {
            if (s != targetSlot)
                rtPlanSlots[s].entries.clear();
        }
    }
}

void ModuleManager::waitForAudioQuiescence() const noexcept
{
    while (activeAudioBlockCount.load(std::memory_order_acquire) > 0)
    {
        std::this_thread::yield();
    }
}

size_t ModuleManager::getRtPlanModuleCount() const noexcept
{
    const uint8_t idx = activeRtPlanIndex.load(std::memory_order_acquire);
    return rtPlanSlots[idx].entries.size();
}

void ModuleManager::updateModuleStats(const std::string& moduleId, double processTime)
{
    const juce::ScopedLock lock(statsLock);
    auto& stats = moduleStats[moduleId];
    stats.processCallCount++;

    stats.averageProcessTime = ((stats.averageProcessTime * (stats.processCallCount - 1)) + processTime) /
                               static_cast<double>(stats.processCallCount);
    stats.maxProcessTime = std::max(stats.maxProcessTime, processTime);

    const double blockTimeMs = (currentSampleRate > 0.0)
                                   ? (static_cast<double>(currentBlockSize) / currentSampleRate) * 1000.0
                                   : 0.0;
    if (blockTimeMs > 0.0)
        stats.cpuUsage = (processTime / blockTimeMs) * 100.0;
}

std::vector<std::string> ModuleManager::getAvailableModules() const
{
    const juce::ScopedLock lock(modulesLock);
    std::vector<std::string> moduleIds;
    moduleIds.reserve(modules.size());
    for (const auto& pair : modules)
        moduleIds.push_back(pair.first);
    return moduleIds;
}

std::vector<std::string> ModuleManager::getInitializedModules() const
{
    const juce::ScopedLock lock(modulesLock);
    std::vector<std::string> moduleIds;
    moduleIds.reserve(modules.size());
    for (const auto& pair : modules)
    {
        if (pair.second && pair.second->isInitialized())
            moduleIds.push_back(pair.first);
    }
    return moduleIds;
}

bool ModuleManager::isModuleLoaded(const std::string& moduleId) const
{
    const juce::ScopedLock lock(modulesLock);
    return modules.find(moduleId) != modules.end();
}

ModuleManager::ModuleStats ModuleManager::getModuleStats(const std::string& moduleId) const
{
    const juce::ScopedLock lock(statsLock);
    auto it = moduleStats.find(moduleId);
    return (it != moduleStats.end()) ? it->second : ModuleStats{};
}

void ModuleManager::setModuleConfiguration(const std::string& moduleId, const juce::var& config)
{
    auto module = getModuleShared(moduleId);
    if (module)
    {
        module->configure(config);
        module->onGraphChanged();
        {
            const juce::ScopedLock lock(modulesLock);
            invalidateProcessOrderUnlocked();
            resolveDependencyOrderUnlocked();
        }
        rebuildRtExecutionPlan(false);
    }
}

juce::var ModuleManager::getModuleConfiguration(const std::string& moduleId) const
{
    auto module = getModuleShared(moduleId);
    return module ? module->getConfiguration() : juce::var();
}

void ModuleManager::saveState(juce::MemoryBlock& block) const
{
    std::vector<std::pair<std::string, std::shared_ptr<IModule>>> snapshot;
    {
        const juce::ScopedLock lock(modulesLock);
        snapshot.reserve(modules.size());
        for (const auto& pair : modules)
        {
            if (pair.second && pair.second->isInitialized())
                snapshot.emplace_back(pair.first, pair.second);
        }
    }

    juce::MemoryOutputStream stream(block, true);
    stream.writeInt(static_cast<int>(snapshot.size()));

    for (const auto& item : snapshot)
    {
        stream.writeString(item.first);

        juce::MemoryBlock moduleBlock;
        item.second->saveState(moduleBlock);

        stream.writeInt(static_cast<int>(moduleBlock.getSize()));
        stream.write(moduleBlock.getData(), moduleBlock.getSize());
    }
}

void ModuleManager::loadState(const juce::MemoryBlock& block)
{
    juce::MemoryInputStream stream(block, false);
    const int numModules = stream.readInt();

    for (int i = 0; i < numModules; ++i)
    {
        const juce::String moduleId = stream.readString();
        const int blockSize = stream.readInt();

        if (blockSize > 0)
        {
            juce::MemoryBlock moduleBlock;
            moduleBlock.setSize(static_cast<size_t>(blockSize));
            stream.read(moduleBlock.getData(), blockSize);

            auto module = getModuleShared(moduleId.toStdString());
            if (module && module->isInitialized())
                module->loadState(moduleBlock);
        }
    }
}

} // namespace Core
} // namespace DSGNRG
