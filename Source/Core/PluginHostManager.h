#pragma once

#include <juce_core/juce_core.h>
#include <juce_events/juce_events.h>
#include <juce_data_structures/juce_data_structures.h>
#include <juce_audio_basics/juce_audio_basics.h>
#include <juce_audio_processors/juce_audio_processors.h>

#if defined(JUCE_MODULE_AVAILABLE_juce_gui_basics) && JUCE_MODULE_AVAILABLE_juce_gui_basics
#include <juce_gui_basics/juce_gui_basics.h>
#endif

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <functional>
#include <memory>
#include <mutex>
#include <set>
#include <string>
#include <thread>
#include <utility>
#include <vector>

namespace DSGNRG::Host
{

/**
 * Lightweight descriptor representing an installed or scanned VST3/LV2/VST2/AU plugin.
 */
struct PluginInfo
{
    std::string name;
    std::string manufacturer;
    std::string category;
    std::string format;
    std::string identifier;
    std::string fileOrIdentifier;
    bool isInstrument{false};
};

struct HostedPluginSummary
{
    int trackIndex{0};
    int slotIndex{0};
    int midiChannel{0};
    std::string identifier;
    std::string name;
    std::string manufacturer;
    std::string format;
    bool isInstrument{false};
    bool bypassed{false};
    bool faulted{false};
};

struct HostedPluginParamInfo
{
    int trackIndex{0};
    int slotIndex{0};
    std::string pluginName;
    int paramIndex{0};
    std::string paramId;
    std::string name;
    std::string label;
    float defaultValue{0.5f};
    float currentValue{0.5f};
    bool isAutomatable{true};
};

struct ScanProgress
{
    bool scanning{false};
    int currentIndex{0};
    int totalFiles{0};
    int foundCount{0};
    int failedCount{0};
    std::string currentFile;
    bool cancelled{false};
    bool completed{false};
};

struct ScanSummary
{
    int foundCount{0};
    int failedCount{0};
    int blacklistedCount{0};
    bool cancelled{false};
    std::vector<PluginInfo> plugins;
};

/**
 * Native Plugin Host Manager utilizing JUCE AudioPluginFormatManager.
 * Provides isolated out-of-process scanning, XML persistence, crash blacklisting,
 * lock-free real-time multi-bus processing, and floating native GUI windows.
 */
class PluginHostManager
{
public:
    PluginHostManager()
    {
        formatManager.addDefaultFormats();
#if NEUROMOD_ENABLE_CLAP
        // Future CLAP AudioPluginFormat adapter registration hook (STD-002)
#endif
        loadPersistedState();
        checkCrashSentinelOnStartup();
        scanClapDirectoryFiles();

        juce::StringArray fmtNames;
        for (int i = 0; i < formatManager.getNumFormats(); ++i)
        {
            if (auto* f = formatManager.getFormat(i))
                fmtNames.add(f->getName());
        }
        logHost("Initialized PluginHostManager. Formats: " + fmtNames.joinIntoString(", ")
                + " | Cached plugins: " + juce::String(knownPluginList.getNumTypes())
                + " | Blacklisted: " + juce::String(knownPluginList.getBlacklistedFiles().size()));
    }

    ~PluginHostManager()
    {
        cancelScan();
        joinScanThread();
        closeAllWindowsSync();

        std::vector<std::shared_ptr<HostedPluginSlot>> orphans;
        {
            const std::lock_guard<std::mutex> lock(slotsMutex);
            orphans = std::move(hostedSlots);
            hostedSlots.clear();
            hasActivePlugins.store(false, std::memory_order_release);
            for (auto& snap : rtSnapshots)
                snap.clear();
        }
        orphans.clear();
    }

    juce::AudioPluginFormatManager& getFormatManager() noexcept { return formatManager; }
    juce::KnownPluginList& getKnownPluginList() noexcept { return knownPluginList; }

    /**
     * Returns names of all audio plugin formats compiled into this host (e.g. VST3, LV2, VST).
     */
    std::vector<std::string> getSupportedFormats()
    {
        const std::lock_guard<std::mutex> lock(knownListMutex);
        std::vector<std::string> formats;
        for (int i = 0; i < formatManager.getNumFormats(); ++i)
        {
            if (auto* f = formatManager.getFormat(i))
                formats.push_back(f->getName().toStdString());
        }
        formats.push_back("CLAP (Discovery)");
        return formats;
    }

    /**
     * STD-002: Scan standard CLAP plugin directories (*.clap bundles) for discovery and diagnostics.
     */
    int scanClapDirectoryFiles()
    {
        const std::lock_guard<std::mutex> lock(knownListMutex);
        discoveredClapPaths.clear();

        juce::Array<juce::File> searchDirs;
        searchDirs.add(juce::File("C:/Program Files/Common Files/CLAP"));
        const auto localAppData = juce::SystemStats::getEnvironmentVariable("LOCALAPPDATA", "");
        if (localAppData.isNotEmpty())
            searchDirs.add(juce::File(localAppData).getChildFile("Programs/Common/CLAP"));

        for (const auto& dir : searchDirs)
        {
            if (!dir.isDirectory())
                continue;
            const auto found = dir.findChildFiles(juce::File::findFilesAndDirectories, true, "*.clap");
            for (const auto& f : found)
                discoveredClapPaths.push_back(f.getFullPathName().toStdString());
        }
        return static_cast<int>(discoveredClapPaths.size());
    }

    std::vector<std::string> getDiscoveredClapPlugins()
    {
        const std::lock_guard<std::mutex> lock(knownListMutex);
        return discoveredClapPaths;
    }

    /**
     * OPT-006: Crash-quarantine watchdog queries & management.
     */
    bool isPluginQuarantined(const std::string& identifier)
    {
        const std::lock_guard<std::mutex> lock(knownListMutex);
        return std::find(quarantinedPlugins.begin(), quarantinedPlugins.end(), identifier) != quarantinedPlugins.end();
    }

    std::vector<std::string> getQuarantinedPlugins()
    {
        const std::lock_guard<std::mutex> lock(knownListMutex);
        return quarantinedPlugins;
    }

    void clearQuarantine()
    {
        const std::lock_guard<std::mutex> lock(knownListMutex);
        quarantinedPlugins.clear();
        getCrashBlacklistFile().deleteFile();
    }

    std::vector<std::string> getScanPaths()
    {
        const std::lock_guard<std::mutex> lock(knownListMutex);
        std::vector<std::string> paths;
        auto addUnique = [&paths](const std::string& p)
        {
            if (p.empty()) return;
            if (std::find(paths.begin(), paths.end(), p) == paths.end())
                paths.push_back(p);
        };

        for (int i = 0; i < formatManager.getNumFormats(); ++i)
        {
            if (auto* fmt = formatManager.getFormat(i))
            {
                for (const auto& defPath : getDefaultScanPathsForFormat(fmt->getName()))
                    addUnique(defPath);
            }
        }
        for (const auto& customPath : customScanPaths)
            addUnique(customPath);

        return paths;
    }

    bool addCustomScanPath(const std::string& path)
    {
        juce::String trimmed = juce::String(path).trim();
        if (trimmed.isEmpty()) return false;
        const std::lock_guard<std::mutex> lock(knownListMutex);
        const std::string norm = trimmed.toStdString();
        if (std::find(customScanPaths.begin(), customScanPaths.end(), norm) == customScanPaths.end())
        {
            customScanPaths.push_back(norm);
            saveCustomScanPathsLocked();
        }
        return true;
    }

    bool removeCustomScanPath(const std::string& path)
    {
        const std::lock_guard<std::mutex> lock(knownListMutex);
        auto it = std::remove(customScanPaths.begin(), customScanPaths.end(), path);
        if (it == customScanPaths.end()) return false;
        customScanPaths.erase(it, customScanPaths.end());
        saveCustomScanPathsLocked();
        return true;
    }

    std::vector<std::string> getBlacklistedPlugins()
    {
        const std::lock_guard<std::mutex> lock(knownListMutex);
        std::vector<std::string> out;
        for (const auto& f : knownPluginList.getBlacklistedFiles())
            out.push_back(f.toStdString());
        return out;
    }

    bool clearBlacklist()
    {
        const std::lock_guard<std::mutex> lock(knownListMutex);
        knownPluginList.clearBlacklistedFiles();
        getDeadMansPedalFile().deleteFile();
        saveKnownPluginsXmlLocked();
        logHost("Cleared plugin blacklist.");
        return true;
    }

    bool isScanning() const noexcept { return scanInProgress.load(std::memory_order_acquire); }

    void cancelScan() noexcept
    {
        scanCancelRequested.store(true, std::memory_order_release);
    }

    /**
     * Launches an asynchronous background scan owned by PluginHostManager (safely joined on shutdown).
     * Never blocks the JUCE Message Thread and emits live progress updates.
     */
    bool startAsyncScan(
        bool forceRescan,
        std::function<void(const ScanProgress&)> progressCallback,
        std::function<void(const ScanSummary&)> completionCallback)
    {
        std::lock_guard<std::mutex> tLock(scanThreadMutex);
        if (scanInProgress.load(std::memory_order_acquire))
            return false;

        if (scanWorkerThread.joinable())
            scanWorkerThread.join();

        scanWorkerThread = std::thread([this, forceRescan,
                                        progressCb = std::move(progressCallback),
                                        completionCb = std::move(completionCallback)]()
        {
            auto summary = scanPlugins(forceRescan, progressCb);
            if (completionCb)
                completionCb(summary);
        });
        return true;
    }

    /**
     * Scans format-matched 64-bit system directories + custom folders using the isolated
     * out-of-process scanner executable when available, with dead-man's-pedal fallback.
     * NEVER holds any mutex across scanning or subprocess execution.
     */
    ScanSummary scanPlugins(
        bool forceRescan = false,
        std::function<void(const ScanProgress&)> progressCallback = nullptr)
    {
        ScanSummary summary;
        bool expected = false;
        if (!scanInProgress.compare_exchange_strong(expected, true, std::memory_order_acq_rel))
        {
            summary.plugins = getAvailablePlugins();
            summary.foundCount = static_cast<int>(summary.plugins.size());
            return summary;
        }

        struct ScanActiveGuard
        {
            std::atomic<bool>& flag;
            ~ScanActiveGuard() { flag.store(false, std::memory_order_release); }
        } guard{scanInProgress};

        scanCancelRequested.store(false, std::memory_order_release);

        if (forceRescan)
        {
            const std::lock_guard<std::mutex> lock(knownListMutex);
            knownPluginList.clear();
            knownPluginList.clearBlacklistedFiles();
            getDeadMansPedalFile().deleteFile();
            saveKnownPluginsXmlLocked();
        }

        struct CandidateFile
        {
            juce::AudioPluginFormat* format{nullptr};
            juce::String formatName;
            juce::String fileOrIdentifier;
        };

        std::vector<CandidateFile> candidates;
        std::vector<std::string> customCopy;
        {
            const std::lock_guard<std::mutex> lock(knownListMutex);
            customCopy = customScanPaths;
        }

        std::set<juce::String> seenKeys;
        for (int i = 0; i < formatManager.getNumFormats(); ++i)
        {
            auto* format = formatManager.getFormat(i);
            if (format == nullptr) continue;

            juce::FileSearchPath searchPath;
            for (const auto& defPath : getDefaultScanPathsForFormat(format->getName()))
            {
                juce::File dir(defPath);
                if (dir.isDirectory())
                    searchPath.addIfNotAlreadyThere(dir);
            }
            for (const auto& customPath : customCopy)
            {
                juce::File dir(customPath);
                if (dir.isDirectory())
                    searchPath.addIfNotAlreadyThere(dir);
            }

            if (searchPath.getNumPaths() == 0)
                continue;

            const auto foundIds = format->searchPathsForPlugins(searchPath, true, false);
            for (const auto& fileId : foundIds)
            {
                if (isSelfPluginFile(fileId))
                {
                    logHost("Skipping self plugin bundle during scan: " + fileId);
                    continue;
                }

                const juce::String uniqueKey = format->getName() + "::" + fileId;
                if (seenKeys.insert(uniqueKey).second)
                    candidates.push_back({ format, format->getName(), fileId });
            }
        }

        const juce::File scannerExe = findScannerExecutable();
        const int totalFiles = static_cast<int>(candidates.size());
        int failedCount = 0;
        bool cancelled = false;

        logHost("Starting plugin scan. Candidates: " + juce::String(totalFiles)
                + " | Out-of-process scanner: "
                + (scannerExe.existsAsFile() ? scannerExe.getFullPathName() : juce::String("NOT FOUND (in-proc fallback)")));

        for (int idx = 0; idx < totalFiles; ++idx)
        {
            if (scanCancelRequested.load(std::memory_order_acquire))
            {
                cancelled = true;
                logHost("Plugin scan cancelled by user at index " + juce::String(idx));
                break;
            }

            const auto& cand = candidates[static_cast<size_t>(idx)];
            const juce::String shortName = juce::File(cand.fileOrIdentifier).getFileName();

            bool skipBlacklisted = false;
            bool skipUpToDate = false;
            int currentFoundCount = 0;
            {
                const std::lock_guard<std::mutex> lock(knownListMutex);
                currentFoundCount = knownPluginList.getNumTypes();
                skipBlacklisted = (!forceRescan && knownPluginList.getBlacklistedFiles().contains(cand.fileOrIdentifier));
                skipUpToDate = (!forceRescan && isAlreadyCachedLocked(cand.fileOrIdentifier, *cand.format));
            }

            if (progressCallback)
            {
                ScanProgress prog;
                prog.scanning = true;
                prog.currentIndex = idx + 1;
                prog.totalFiles = totalFiles;
                prog.foundCount = currentFoundCount;
                prog.failedCount = failedCount;
                prog.currentFile = shortName.toStdString();
                progressCallback(prog);
            }

            if (skipBlacklisted || skipUpToDate)
                continue;

            juce::OwnedArray<juce::PluginDescription> discovered;
            juce::String scanStatus;

            if (scannerExe.existsAsFile())
            {
                const bool ok = scanSingleFileOutOfProcess(
                    scannerExe,
                    cand.formatName,
                    cand.fileOrIdentifier,
                    discovered,
                    scanStatus,
                    15000);

                if (scanStatus == "cancelled")
                {
                    cancelled = true;
                    break;
                }

                if (!ok)
                {
                    ++failedCount;
                    const std::lock_guard<std::mutex> lock(knownListMutex);
                    knownPluginList.addToBlacklist(cand.fileOrIdentifier);
                    saveKnownPluginsXmlLocked();
                    logHost("Blacklisted plugin (" + scanStatus + "): " + cand.fileOrIdentifier);
                    continue;
                }
            }
            else
            {
                // Fallback when standalone scanner executable is unavailable:
                // protect with dead-man's-pedal file and run on JUCE Message Thread safely.
                const juce::File deadMan = getDeadMansPedalFile();
                deadMan.replaceWithText(cand.fileOrIdentifier, false, false, "\n");

                auto scanInProc = [&]()
                {
                    cand.format->findAllTypesForFile(discovered, cand.fileOrIdentifier);
                };

                if (juce::MessageManager::getInstanceWithoutCreating() != nullptr
                    && !juce::MessageManager::getInstance()->isThisTheMessageThread())
                {
                    juce::MessageManager::callSync(scanInProc);
                }
                else
                {
                    scanInProc();
                }

                deadMan.deleteFile();
            }

            if (discovered.size() > 0)
            {
                const std::lock_guard<std::mutex> lock(knownListMutex);
                for (auto* d : discovered)
                {
                    if (d != nullptr)
                        knownPluginList.addType(*d);
                }
                saveKnownPluginsXmlLocked();
                logHost("Discovered " + juce::String(discovered.size()) + " type(s) in " + shortName);
            }
            else
            {
                ++failedCount;
                logHost("No compatible plugin types found in " + cand.fileOrIdentifier + " (" + scanStatus + ")");
            }
        }

        {
            const std::lock_guard<std::mutex> lock(knownListMutex);
            saveKnownPluginsXmlLocked();
            summary.blacklistedCount = knownPluginList.getBlacklistedFiles().size();
        }

        summary.plugins = getAvailablePlugins();
        summary.foundCount = static_cast<int>(summary.plugins.size());
        summary.failedCount = failedCount;
        summary.cancelled = cancelled;

        if (progressCallback)
        {
            ScanProgress doneProg;
            doneProg.scanning = false;
            doneProg.currentIndex = cancelled ? summary.foundCount : totalFiles;
            doneProg.totalFiles = totalFiles;
            doneProg.foundCount = summary.foundCount;
            doneProg.failedCount = failedCount;
            doneProg.currentFile = cancelled ? "Scan cancelled" : "Scan complete";
            doneProg.cancelled = cancelled;
            doneProg.completed = true;
            progressCallback(doneProg);
        }

        logHost("Scan finished. Found: " + juce::String(summary.foundCount)
                + ", Failed: " + juce::String(summary.failedCount)
                + ", Blacklisted: " + juce::String(summary.blacklistedCount)
                + ", Cancelled: " + juce::String(cancelled ? "true" : "false"));
        return summary;
    }

    /**
     * Returns list of all scanned and cached plugins.
     */
    std::vector<PluginInfo> getAvailablePlugins()
    {
        const std::lock_guard<std::mutex> lock(knownListMutex);
        std::vector<PluginInfo> result;

        const auto types = knownPluginList.getTypes();
        result.reserve(static_cast<size_t>(types.size()));
        for (const auto& desc : types)
            result.push_back(toPluginInfo(desc));

        return result;
    }

    /**
     * Directly scans and loads a plugin bundle or file (.vst3 / .lv2 / .dll) into a track slot
     * without requiring a full system folder scan first.
     */
    bool loadPluginFromFile(
        int trackIndex,
        int slotIndex,
        int midiChannel,
        const std::string& filePath,
        double sampleRate,
        int blockSize,
        HostedPluginSummary& outSummary,
        juce::String& errorMessage)
    {
        juce::File targetFile(juce::String(filePath).trim());
        if (!targetFile.exists())
        {
            errorMessage = "Selected plugin file does not exist: " + targetFile.getFullPathName();
            logHost("loadPluginFromFile error: " + errorMessage);
            return false;
        }

        // Normalize Windows VST3 bundle inner binary path (e.g. X.vst3/Contents/x86_64-win/X.vst3 -> X.vst3)
        if (targetFile.getParentDirectory().getFileName().equalsIgnoreCase("x86_64-win")
            && targetFile.getParentDirectory().getParentDirectory().getFileName().equalsIgnoreCase("Contents"))
        {
            auto bundleRoot = targetFile.getParentDirectory().getParentDirectory().getParentDirectory();
            if (bundleRoot.hasFileExtension(".vst3") && bundleRoot.exists())
                targetFile = bundleRoot;
        }

        if (isSelfPluginFile(targetFile.getFullPathName()))
        {
            errorMessage = "Cannot load NeuroMod inside itself (recursive self-hosting is blocked).";
            return false;
        }

        const juce::String resolvedPath = targetFile.getFullPathName();
        juce::AudioPluginFormat* matchedFormat = nullptr;
        for (int i = 0; i < formatManager.getNumFormats(); ++i)
        {
            auto* f = formatManager.getFormat(i);
            if (f != nullptr && f->fileMightContainThisPluginType(resolvedPath))
            {
                matchedFormat = f;
                break;
            }
        }

        if (matchedFormat == nullptr)
        {
            errorMessage = "Unsupported plugin format or extension for file: " + resolvedPath
                + ". Supported 64-bit formats: " + juce::String([&]() {
                    std::string s;
                    for (const auto& fmt : getSupportedFormats())
                    {
                        if (!s.empty()) s += ", ";
                        s += fmt;
                    }
                    return s;
                }());
            logHost("loadPluginFromFile rejected: " + errorMessage);
            return false;
        }

        juce::OwnedArray<juce::PluginDescription> discovered;
        juce::String scanStatus;
        const juce::File scannerExe = findScannerExecutable();

        if (scannerExe.existsAsFile())
        {
            const bool scannedOk = scanSingleFileOutOfProcess(
                scannerExe, matchedFormat->getName(), resolvedPath, discovered, scanStatus, 15000);
            if (!scannedOk && discovered.isEmpty())
            {
                errorMessage = "Plugin validation failed (" + scanStatus + ") for " + targetFile.getFileName()
                    + ". Ensure it is a valid 64-bit plugin.";
                logHost("loadPluginFromFile failed out-of-process check: " + errorMessage);
                return false;
            }
        }
        else
        {
            matchedFormat->findAllTypesForFile(discovered, resolvedPath);
        }

        if (discovered.isEmpty())
        {
            errorMessage = "No 64-bit " + matchedFormat->getName() + " plugins found inside " + targetFile.getFileName()
                + " (it may be 32-bit or missing exports).";
            logHost("loadPluginFromFile empty descriptions: " + errorMessage);
            return false;
        }

        std::string firstIdentifier;
        {
            const std::lock_guard<std::mutex> lock(knownListMutex);
            knownPluginList.removeFromBlacklist(resolvedPath);
            for (auto* d : discovered)
            {
                if (d != nullptr)
                {
                    knownPluginList.addType(*d);
                    if (firstIdentifier.empty())
                        firstIdentifier = d->createIdentifierString().toStdString();
                }
            }
            saveKnownPluginsXmlLocked();
        }

        return loadPluginToSlot(trackIndex, slotIndex, midiChannel, firstIdentifier, sampleRate, blockSize, outSummary, errorMessage);
    }

    /**
     * Loads a scanned plugin by identifier into a specific track & insert slot.
     * Configures buses cleanly, allocates RT scratch buffers, and swaps atomically.
     */
    bool loadPluginToSlot(
        int trackIndex,
        int slotIndex,
        int midiChannel,
        const std::string& identifier,
        double sampleRate,
        int blockSize,
        HostedPluginSummary& outSummary,
        juce::String& errorMessage)
    {
        if (trackIndex < 0 || trackIndex >= 16 || slotIndex < 0 || slotIndex >= 8)
        {
            errorMessage = "Track index (0-15) or slot index (0-7) out of range.";
            return false;
        }

        if (sampleRate <= 0.0) sampleRate = 44100.0;
        if (blockSize <= 0) blockSize = 512;

        std::unique_ptr<juce::PluginDescription> targetDesc;
        {
            const std::lock_guard<std::mutex> lock(knownListMutex);
            targetDesc = knownPluginList.getTypeForIdentifierString(juce::String(identifier));
            if (!targetDesc)
            {
                for (const auto& desc : knownPluginList.getTypes())
                {
                    if (desc.createIdentifierString().toStdString() == identifier
                        || desc.fileOrIdentifier.toStdString() == identifier)
                    {
                        targetDesc = std::make_unique<juce::PluginDescription>(desc);
                        break;
                    }
                }
            }
        }

        if (!targetDesc)
        {
            errorMessage = "Plugin identifier not found in scanned list. Click 'Scan Plugins' or use 'Browse .vst3...'.";
            logHost("loadPluginToSlot error: " + errorMessage + " (id=" + juce::String(identifier) + ")");
            return false;
        }

        if (isSelfPluginFile(targetDesc->fileOrIdentifier))
        {
            errorMessage = "Cannot load NeuroMod inside itself.";
            return false;
        }

        if (isPluginQuarantined(targetDesc->createIdentifierString().toStdString()))
        {
            errorMessage = "Plugin '" + targetDesc->name + "' is quarantined after a previous crash. Clear quarantine to retry.";
            logHost("Blocked quarantined plugin: " + targetDesc->name);
            return false;
        }

        logHost("Loading plugin '" + targetDesc->name + "' (" + targetDesc->pluginFormatName
                + ") into Track " + juce::String(trackIndex) + " Slot " + juce::String(slotIndex));

        writeLoadSentinel(targetDesc->createIdentifierString().toStdString());
        std::unique_ptr<juce::AudioPluginInstance> createdInstance;
        auto createFn = [&]()
        {
            createdInstance = formatManager.createPluginInstance(
                *targetDesc,
                sampleRate,
                blockSize,
                errorMessage);

            if (createdInstance != nullptr)
            {
                createdInstance->setPlayHead(&defaultPlayHead);

                const int initIn = createdInstance->getTotalNumInputChannels();
                const int initOut = createdInstance->getTotalNumOutputChannels();
                if (initIn == 0 && initOut == 0)
                {
                    createdInstance->enableAllBuses();
                }
                else if (!targetDesc->isInstrument && initIn > 0 && initOut > 0)
                {
                    auto layout = createdInstance->getBusesLayout();
                    if (layout.inputBuses.size() > 0)
                        layout.inputBuses.getReference(0) = juce::AudioChannelSet::stereo();
                    if (layout.outputBuses.size() > 0)
                        layout.outputBuses.getReference(0) = juce::AudioChannelSet::stereo();
                    if (createdInstance->checkBusesLayoutSupported(layout))
                        createdInstance->setBusesLayout(layout);
                }

                createdInstance->prepareToPlay(sampleRate, blockSize);
            }
        };

        if (juce::MessageManager::getInstanceWithoutCreating() != nullptr
            && !juce::MessageManager::getInstance()->isThisTheMessageThread())
        {
            juce::MessageManager::callSync(createFn);
        }
        else
        {
            createFn();
        }
        clearLoadSentinel();

        if (createdInstance == nullptr)
        {
            if (errorMessage.isEmpty())
                errorMessage = "Failed to instantiate plugin '" + targetDesc->name + "'.";
            logHost("Failed to instantiate plugin '" + targetDesc->name + "': " + errorMessage);
            return false;
        }

        std::shared_ptr<juce::AudioPluginInstance> sharedInst(createdInstance.release());
        const int reqChannels = juce::jlimit(2, 31,
            std::max({ 2, sharedInst->getTotalNumInputChannels(), sharedInst->getTotalNumOutputChannels() }));
        const int allocSamples = std::max(blockSize, 4096);

        auto newSlot = std::make_shared<HostedPluginSlot>();
        newSlot->trackIndex = trackIndex;
        newSlot->slotIndex = slotIndex;
        newSlot->midiChannel = midiChannel;
        newSlot->identifier = targetDesc->createIdentifierString().toStdString();
        newSlot->name = sharedInst->getName().isNotEmpty()
            ? sharedInst->getName().toStdString()
            : targetDesc->name.toStdString();
        newSlot->manufacturer = targetDesc->manufacturerName.toStdString();
        newSlot->format = targetDesc->pluginFormatName.toStdString();
        newSlot->isInstrument = targetDesc->isInstrument;
        newSlot->bypassed.store(false, std::memory_order_relaxed);
        newSlot->faulted.store(false, std::memory_order_relaxed);
        newSlot->scratchBuffer.setSize(reqChannels, allocSamples, false, true, false);
        newSlot->slotMidi.ensureSize(8192);
        newSlot->instance = sharedInst;

        outSummary.trackIndex = newSlot->trackIndex;
        outSummary.slotIndex = newSlot->slotIndex;
        outSummary.midiChannel = newSlot->midiChannel;
        outSummary.identifier = newSlot->identifier;
        outSummary.name = newSlot->name;
        outSummary.manufacturer = newSlot->manufacturer;
        outSummary.format = newSlot->format;
        outSummary.isInstrument = newSlot->isInstrument;
        outSummary.bypassed = false;

        // If replacing an existing plugin in the same slot, close its editor window synchronously BEFORE
        // dropping the instance outside any lock.
        juce::AudioPluginInstance* oldRaw = nullptr;
        {
            const std::lock_guard<std::mutex> lock(slotsMutex);
            for (const auto& existing : hostedSlots)
            {
                if (existing && existing->trackIndex == trackIndex && existing->slotIndex == slotIndex && existing->instance != nullptr)
                {
                    oldRaw = existing->instance.get();
                    break;
                }
            }
        }
        if (oldRaw != nullptr)
            closePluginWindowForInstanceSync(oldRaw);

        std::shared_ptr<HostedPluginSlot> displacedSlot;
        {
            const std::lock_guard<std::mutex> lock(slotsMutex);
            bool replaced = false;
            for (auto& existing : hostedSlots)
            {
                if (existing && existing->trackIndex == trackIndex && existing->slotIndex == slotIndex)
                {
                    displacedSlot = std::move(existing);
                    existing = newSlot;
                    replaced = true;
                    break;
                }
            }
            if (!replaced)
                hostedSlots.push_back(newSlot);

            publishRtSnapshotLocked();
        }

        // Release any displaced instance synchronously on Message Thread outside slotsMutex
        if (displacedSlot != nullptr && displacedSlot->instance != nullptr)
        {
            auto displacedInstance = std::move(displacedSlot->instance);
            if (juce::MessageManager::getInstanceWithoutCreating() != nullptr
                && !juce::MessageManager::getInstance()->isThisTheMessageThread())
            {
                juce::MessageManager::callSync([inst = std::move(displacedInstance)]() mutable { inst.reset(); });
            }
            else
            {
                displacedInstance.reset();
            }
        }

        logHost("Loaded '" + juce::String(outSummary.name) + "' (in=" + juce::String(sharedInst->getTotalNumInputChannels())
                + ", out=" + juce::String(sharedInst->getTotalNumOutputChannels())
                + ", midiCh=" + juce::String(midiChannel) + ")");
        return true;
    }

    /** Backwards-compatible overload without midiChannel / outSummary. */
    bool loadPluginToSlot(
        int trackIndex,
        int slotIndex,
        const std::string& identifier,
        double sampleRate,
        int blockSize,
        juce::String& errorMessage)
    {
        HostedPluginSummary ignored;
        return loadPluginToSlot(trackIndex, slotIndex, 0, identifier, sampleRate, blockSize, ignored, errorMessage);
    }

    bool swapPluginSlots(int trackIndex, int fromSlot, int toSlot)
    {
        if (fromSlot == toSlot || fromSlot < 0 || toSlot < 0 || fromSlot >= 8 || toSlot >= 8)
            return false;

        const std::lock_guard<std::mutex> lock(slotsMutex);
        bool touched = false;
        for (auto& s : hostedSlots)
        {
            if (!s || s->trackIndex != trackIndex)
                continue;
            if (s->slotIndex == fromSlot)
            {
                s->slotIndex = toSlot;
                touched = true;
            }
            else if (s->slotIndex == toSlot)
            {
                s->slotIndex = fromSlot;
                touched = true;
            }
        }
        if (touched)
        {
            std::sort(hostedSlots.begin(), hostedSlots.end(), [](const auto& a, const auto& b) {
                if (!a || !b) return static_cast<bool>(a);
                if (a->trackIndex != b->trackIndex) return a->trackIndex < b->trackIndex;
                return a->slotIndex < b->slotIndex;
            });
            publishRtSnapshotLocked();
        }
        return touched;
    }

    bool unloadPluginFromSlot(int trackIndex, int slotIndex)
    {
        juce::AudioPluginInstance* targetRaw = nullptr;
        {
            const std::lock_guard<std::mutex> lock(slotsMutex);
            for (const auto& s : hostedSlots)
            {
                if (s && s->trackIndex == trackIndex && s->slotIndex == slotIndex && s->instance != nullptr)
                {
                    targetRaw = s->instance.get();
                    break;
                }
            }
        }

        if (targetRaw == nullptr)
            return false;

        // MUST destroy any editor window BEFORE releasing the AudioPluginInstance
        closePluginWindowForInstanceSync(targetRaw);

        std::shared_ptr<HostedPluginSlot> doomedSlot;
        {
            const std::lock_guard<std::mutex> lock(slotsMutex);
            for (auto it = hostedSlots.begin(); it != hostedSlots.end(); ++it)
            {
                if (*it && (*it)->trackIndex == trackIndex && (*it)->slotIndex == slotIndex)
                {
                    doomedSlot = std::move(*it);
                    hostedSlots.erase(it);
                    publishRtSnapshotLocked();
                    break;
                }
            }
        }

        if (doomedSlot != nullptr && doomedSlot->instance != nullptr)
        {
            auto doomedInstance = std::move(doomedSlot->instance);
            if (juce::MessageManager::getInstanceWithoutCreating() != nullptr
                && !juce::MessageManager::getInstance()->isThisTheMessageThread())
            {
                juce::MessageManager::callSync([inst = std::move(doomedInstance)]() mutable { inst.reset(); });
            }
            else
            {
                doomedInstance.reset();
            }
        }

        logHost("Unloaded Track " + juce::String(trackIndex) + " Slot " + juce::String(slotIndex));
        return true;
    }

    bool setPluginBypass(int trackIndex, int slotIndex, bool bypassed)
    {
        const std::lock_guard<std::mutex> lock(slotsMutex);
        for (auto& slot : hostedSlots)
        {
            if (slot && slot->trackIndex == trackIndex && slot->slotIndex == slotIndex)
            {
                slot->bypassed.store(bypassed, std::memory_order_release);
                return true;
            }
        }
        return false;
    }

    /**
     * PRO-DAW-004: Snapshots each hosted plugin's pre-freeze bypass state on trackIndex,
     * then bypasses all hosted plugins on that track so CPU is reclaimed while frozen.
     */
    int freezeTrackPlugins(int trackIndex)
    {
        const std::lock_guard<std::mutex> lock(slotsMutex);
        std::vector<std::pair<int, bool>> snapshot;
        int bypassedCount = 0;
        for (auto& slot : hostedSlots)
        {
            if (slot && slot->trackIndex == trackIndex)
            {
                const bool wasBypassed = slot->bypassed.load(std::memory_order_acquire);
                snapshot.emplace_back(slot->slotIndex, wasBypassed);
                slot->bypassed.store(true, std::memory_order_release);
                if (!wasBypassed)
                    ++bypassedCount;
            }
        }
        preFreezeBypassSnapshots[trackIndex] = std::move(snapshot);
        return bypassedCount;
    }

    /**
     * PRO-DAW-004: Restores exact per-slot pre-freeze bypass states on trackIndex.
     * Slots that were already bypassed before freezing remain bypassed.
     */
    int unfreezeTrackPlugins(int trackIndex)
    {
        const std::lock_guard<std::mutex> lock(slotsMutex);
        int restoredCount = 0;
        auto it = preFreezeBypassSnapshots.find(trackIndex);
        if (it != preFreezeBypassSnapshots.end())
        {
            for (const auto& [slotIndex, wasBypassed] : it->second)
            {
                for (auto& slot : hostedSlots)
                {
                    if (slot && slot->trackIndex == trackIndex && slot->slotIndex == slotIndex)
                    {
                        slot->bypassed.store(wasBypassed, std::memory_order_release);
                        ++restoredCount;
                        break;
                    }
                }
            }
            preFreezeBypassSnapshots.erase(it);
        }
        else
        {
            for (auto& slot : hostedSlots)
            {
                if (slot && slot->trackIndex == trackIndex)
                {
                    slot->bypassed.store(false, std::memory_order_release);
                    ++restoredCount;
                }
            }
        }
        return restoredCount;
    }

    /**
     * Enumerates automatable parameters on loaded VST3/LV2 plugin instances.
     * Pass trackIndex < 0 to inspect all tracks.
     */
    std::vector<HostedPluginParamInfo> getPluginParameters(int trackIndex = -1, int maxParamsPerSlot = 64)
    {
        std::vector<HostedPluginParamInfo> result;
        const std::lock_guard<std::mutex> lock(slotsMutex);
        for (const auto& slot : hostedSlots)
        {
            if (!slot || slot->instance == nullptr)
                continue;
            if (trackIndex >= 0 && slot->trackIndex != trackIndex)
                continue;

            const auto& params = slot->instance->getParameters();
            const int limit = std::min(maxParamsPerSlot, params.size());
            result.reserve(result.size() + static_cast<size_t>(limit));
            for (int pIdx = 0; pIdx < limit; ++pIdx)
            {
                if (auto* p = params[pIdx])
                {
                    if (!p->isAutomatable())
                        continue;
                    HostedPluginParamInfo info;
                    info.trackIndex = slot->trackIndex;
                    info.slotIndex = slot->slotIndex;
                    info.pluginName = slot->name;
                    info.paramIndex = pIdx;
                    info.paramId = "vst:" + std::to_string(slot->slotIndex) + ":" + std::to_string(pIdx);
                    info.name = p->getName(64).toStdString();
                    info.label = p->getLabel().toStdString();
                    info.defaultValue = p->getDefaultValue();
                    info.currentValue = p->getValue();
                    info.isAutomatable = p->isAutomatable();
                    result.push_back(std::move(info));
                }
            }
        }
        return result;
    }

    /** Message-thread parameter setter (notifies plugin host/UI). */
    bool setPluginParameter(int trackIndex, int slotIndex, int paramIndex, float normalizedValue)
    {
        const std::lock_guard<std::mutex> lock(slotsMutex);
        for (const auto& slot : hostedSlots)
        {
            if (slot && slot->trackIndex == trackIndex && slot->slotIndex == slotIndex && slot->instance != nullptr)
            {
                const auto& params = slot->instance->getParameters();
                if (paramIndex >= 0 && paramIndex < params.size())
                {
                    if (auto* p = params[paramIndex])
                    {
                        p->setValueNotifyingHost(juce::jlimit(0.0f, 1.0f, normalizedValue));
                        return true;
                    }
                }
            }
        }
        return false;
    }

    /**
     * Wait-free, lock-free audio-thread parameter setter operating on triple-buffered slot snapshot.
     */
    void setPluginParameterRT(int trackIndex, int slotIndex, int paramIndex, float normalizedValue) noexcept
    {
        syncRtSnapshotOnAudioThread();
        const auto& slots = rtSnapshots[rtReaderSlot];
        for (const auto& slot : slots)
        {
            if (slot && (trackIndex < 0 || slot->trackIndex == trackIndex)
                && slot->slotIndex == slotIndex
                && slot->instance != nullptr
                && !slot->faulted.load(std::memory_order_relaxed))
            {
                const auto& params = slot->instance->getParameters();
                if (paramIndex >= 0 && paramIndex < params.size())
                {
                    if (auto* p = params[paramIndex])
                        p->setValue(juce::jlimit(0.0f, 1.0f, normalizedValue));
                }
                return;
            }
        }
    }

    bool openPluginWindowForSlot(int trackIndex, int slotIndex)
    {
        std::shared_ptr<juce::AudioPluginInstance> target;
        {
            const std::lock_guard<std::mutex> lock(slotsMutex);
            for (const auto& slot : hostedSlots)
            {
                if (slot && slot->trackIndex == trackIndex && slot->slotIndex == slotIndex && slot->instance != nullptr)
                {
                    target = slot->instance;
                    break;
                }
            }
        }
        if (target == nullptr)
            return false;

#if defined(JUCE_MODULE_AVAILABLE_juce_gui_basics) && JUCE_MODULE_AVAILABLE_juce_gui_basics
        bool opened = false;
        if (juce::MessageManager::getInstanceWithoutCreating() == nullptr
            || juce::MessageManager::getInstance()->isThisTheMessageThread())
        {
            opened = openPluginWindowSync(target.get());
        }
        else
        {
            juce::MessageManager::callSync([this, target, &opened]()
            {
                opened = openPluginWindowSync(target.get());
            });
        }
        return opened;
#else
        return false;
#endif
    }

    bool closePluginWindowForSlot(int trackIndex, int slotIndex)
    {
        juce::AudioPluginInstance* target = nullptr;
        {
            const std::lock_guard<std::mutex> lock(slotsMutex);
            for (const auto& slot : hostedSlots)
            {
                if (slot && slot->trackIndex == trackIndex && slot->slotIndex == slotIndex && slot->instance != nullptr)
                {
                    target = slot->instance.get();
                    break;
                }
            }
        }
        if (target == nullptr)
            return false;

        closePluginWindowForInstanceSync(target);
        return true;
    }

    std::vector<HostedPluginSummary> getLoadedPlugins()
    {
        const std::lock_guard<std::mutex> lock(slotsMutex);
        std::vector<HostedPluginSummary> result;
        result.reserve(hostedSlots.size());
        for (const auto& s : hostedSlots)
        {
            if (!s) continue;
            HostedPluginSummary sum;
            sum.trackIndex = s->trackIndex;
            sum.slotIndex = s->slotIndex;
            sum.midiChannel = s->midiChannel;
            sum.identifier = s->identifier;
            sum.name = s->name;
            sum.manufacturer = s->manufacturer;
            sum.format = s->format;
            sum.isInstrument = s->isInstrument;
            sum.bypassed = s->bypassed.load(std::memory_order_relaxed);
            sum.faulted = s->faulted.load(std::memory_order_relaxed);
            result.push_back(std::move(sum));
        }
        return result;
    }

    void updateTransportState(double bpm, bool isPlaying, int64_t samplePos, double sampleRate) noexcept
    {
        defaultPlayHead.update(bpm, isPlaying, samplePos, sampleRate);
    }

    void prepareLoadedPlugins(double sampleRate, int blockSize)
    {
        if (sampleRate <= 0.0) sampleRate = 44100.0;
        if (blockSize <= 0) blockSize = 512;

        defaultPlayHead.update(defaultPlayHead.getBpmValue(), false, 0, sampleRate);

        const std::lock_guard<std::mutex> lock(slotsMutex);
        if (hostedSlots.empty())
            return;

        // Temporarily silence RT hosted processing cleanly before re-preparing instances on caller thread
        hasActivePlugins.store(false, std::memory_order_release);

        const int allocSamples = std::max(blockSize, 4096);
        for (auto& slot : hostedSlots)
        {
            if (slot && slot->instance != nullptr)
            {
                const int reqCh = juce::jlimit(2, 31,
                    std::max({ 2, slot->instance->getTotalNumInputChannels(), slot->instance->getTotalNumOutputChannels() }));
                if (slot->scratchBuffer.getNumChannels() < reqCh || slot->scratchBuffer.getNumSamples() < allocSamples)
                    slot->scratchBuffer.setSize(reqCh, allocSamples, false, true, false);
                slot->slotMidi.ensureSize(8192);
                slot->instance->setPlayHead(&defaultPlayHead);
                slot->instance->prepareToPlay(sampleRate, blockSize);
            }
        }

        publishRtSnapshotLocked();
    }

    /**
     * Wait-free real-time audio thread processing for active hosted VST3/LV2 plugins.
     * Zero mutexes, zero heap allocations (procCh capped at 31 < JUCE 32-channel alloc threshold).
     */
    void processAllLoadedPlugins(juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midiMessages)
    {
        processPluginsFiltered(buffer, midiMessages, -1);
    }

    /**
     * Wait-free real-time processing for plugins assigned to a specific track index (0..6).
     */
    void processTrackPlugins(int trackIndex, juce::AudioBuffer<float>& trackBuffer, juce::MidiBuffer& midiMessages)
    {
        if (trackIndex >= 0)
            processPluginsFiltered(trackBuffer, midiMessages, trackIndex);
    }

    /**
     * Wait-free real-time processing for master-bus / unassigned plugins (trackIndex < 0 or >= 7).
     */
    void processMasterPlugins(juce::AudioBuffer<float>& masterBuffer, juce::MidiBuffer& midiMessages)
    {
        processPluginsFiltered(masterBuffer, midiMessages, -2);
    }

    /**
     * Returns summed plugin latency in samples for a specific track (PDC).
     */
    int getTrackLatencySamples(int trackIndex) const
    {
        const std::lock_guard<std::mutex> lock(slotsMutex);
        int sum = 0;
        for (const auto& slot : hostedSlots)
        {
            if (slot && slot->instance != nullptr && !slot->bypassed.load(std::memory_order_relaxed)
                && slot->trackIndex == trackIndex)
            {
                sum += std::max(0, slot->instance->getLatencySamples());
            }
        }
        return sum;
    }

    /**
     * Returns total host latency in samples across parallel tracks (max track latency + master chain).
     */
    int getTotalLatencySamples() const
    {
        const std::lock_guard<std::mutex> lock(slotsMutex);
        std::array<int, 8> trackLatencies{};
        int masterLatency = 0;
        for (const auto& slot : hostedSlots)
        {
            if (!slot || slot->instance == nullptr || slot->bypassed.load(std::memory_order_relaxed))
                continue;
            const int lat = std::max(0, slot->instance->getLatencySamples());
            if (slot->trackIndex >= 0 && slot->trackIndex < 7)
                trackLatencies[static_cast<size_t>(slot->trackIndex)] += lat;
            else
                masterLatency += lat;
        }
        int maxTrack = 0;
        for (int lat : trackLatencies)
            maxTrack = std::max(maxTrack, lat);
        return maxTrack + masterLatency;
    }

    /**
     * Serializes all hosted plugin slot metadata and binary VST3 state chunks to a ValueTree.
     */
    juce::ValueTree exportHostedStatesToValueTree() const
    {
        const std::lock_guard<std::mutex> lock(slotsMutex);
        juce::ValueTree root("HostedPlugins");
        for (const auto& slot : hostedSlots)
        {
            if (!slot || slot->instance == nullptr)
                continue;

            juce::ValueTree node("HostedSlot");
            node.setProperty("trackIndex", slot->trackIndex, nullptr);
            node.setProperty("slotIndex", slot->slotIndex, nullptr);
            node.setProperty("midiChannel", slot->midiChannel, nullptr);
            node.setProperty("identifier", juce::String(slot->identifier), nullptr);
            node.setProperty("bypassed", slot->bypassed.load(std::memory_order_relaxed), nullptr);

            juce::MemoryBlock stateBlock;
            slot->instance->getStateInformation(stateBlock);
            if (stateBlock.getSize() > 0)
                node.setProperty("stateBase64", stateBlock.toBase64Encoding(), nullptr);

            root.addChild(node, -1, nullptr);
        }
        return root;
    }

    /**
     * Restores hosted plugins and their binary VST3 state chunks from a ValueTree.
     */
    int importHostedStatesFromValueTree(const juce::ValueTree& root, double sampleRate, int blockSize)
    {
        if (!root.isValid() || !root.hasType("HostedPlugins"))
            return 0;

        int restored = 0;
        for (int i = 0; i < root.getNumChildren(); ++i)
        {
            const auto node = root.getChild(i);
            if (!node.hasType("HostedSlot"))
                continue;

            const int trackIdx = node.getProperty("trackIndex", 0);
            const int slotIdx = node.getProperty("slotIndex", 0);
            const int midiCh = node.getProperty("midiChannel", 0);
            const juce::String identifier = node.getProperty("identifier", "");
            const bool bypassed = node.getProperty("bypassed", false);
            const juce::String stateBase64 = node.getProperty("stateBase64", "");

            if (identifier.isEmpty())
                continue;

            HostedPluginSummary summary;
            juce::String err;
            if (loadPluginToSlot(trackIdx, slotIdx, midiCh, identifier.toStdString(), sampleRate, blockSize, summary, err))
            {
                const std::lock_guard<std::mutex> lock(slotsMutex);
                for (const auto& slot : hostedSlots)
                {
                    if (slot && slot->trackIndex == trackIdx && slot->slotIndex == slotIdx && slot->instance != nullptr)
                    {
                        if (stateBase64.isNotEmpty())
                        {
                            juce::MemoryBlock stateBlock;
                            if (stateBlock.fromBase64Encoding(stateBase64) && stateBlock.getSize() > 0)
                                slot->instance->setStateInformation(stateBlock.getData(), static_cast<int>(stateBlock.getSize()));
                        }
                        slot->bypassed.store(bypassed, std::memory_order_release);
                        ++restored;
                        break;
                    }
                }
            }
        }
        return restored;
    }

private:
    void processPluginsFiltered(juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midiMessages, int filterTrackIndex)
    {
        if (!hasActivePlugins.load(std::memory_order_acquire)
            && !(rtMiddleAndDirty.load(std::memory_order_acquire) & 0x80))
            return;

        syncRtSnapshotOnAudioThread();
        const auto& slots = rtSnapshots[rtReaderSlot];
        if (slots.empty())
            return;

        const int hostCh = buffer.getNumChannels();
        const int totalSamples = buffer.getNumSamples();
        if (hostCh <= 0 || totalSamples <= 0)
            return;

        for (const auto& slot : slots)
        {
            if (!slot || slot->bypassed.load(std::memory_order_relaxed) || slot->instance == nullptr)
                continue;

            if (filterTrackIndex >= 0)
            {
                if (slot->trackIndex != filterTrackIndex)
                    continue;
            }
            else if (filterTrackIndex == -2)
            {
                if (slot->trackIndex >= 0 && slot->trackIndex < 7)
                    continue;
            }

            const int instInCh = slot->instance->getTotalNumInputChannels();
            const int instOutCh = slot->instance->getTotalNumOutputChannels();
            const int procCh = juce::jlimit(1, 31, std::max(instInCh, instOutCh));
            const int scratchCap = slot->scratchBuffer.getNumSamples();
            if (scratchCap <= 0 || slot->scratchBuffer.getNumChannels() < procCh)
                continue;

            float* const* scratchPtrs = slot->scratchBuffer.getArrayOfWritePointers();

            for (int offset = 0; offset < totalSamples; offset += scratchCap)
            {
                const int chunkSamples = std::min(scratchCap, totalSamples - offset);

                // procCh <= 31 strictly satisfies JUCE numChannels < 32 inline pointer array (zero malloc)
                juce::AudioBuffer<float> scratchView(scratchPtrs, procCh, 0, chunkSamples);

                // Route audio in: FX plugins receive main stereo bus; avoid clearing channels immediately overwritten
                if (!slot->isInstrument && instInCh > 0)
                {
                    if (instInCh == 1 && hostCh >= 2)
                    {
                        float* dst0 = scratchView.getWritePointer(0);
                        juce::FloatVectorOperations::copy(dst0, buffer.getReadPointer(0, offset), chunkSamples);
                        juce::FloatVectorOperations::add(dst0, buffer.getReadPointer(1, offset), chunkSamples);
                        juce::FloatVectorOperations::multiply(dst0, 0.5f, chunkSamples);
                        for (int ch = 1; ch < procCh; ++ch)
                            scratchView.clear(ch, 0, chunkSamples);
                    }
                    else
                    {
                        const int copyInCh = std::min(hostCh, std::min(instInCh, procCh));
                        for (int ch = 0; ch < copyInCh; ++ch)
                            scratchView.copyFrom(ch, 0, buffer, ch, offset, chunkSamples);
                        for (int ch = copyInCh; ch < procCh; ++ch)
                            scratchView.clear(ch, 0, chunkSamples);
                    }
                }
                else
                {
                    scratchView.clear();
                }

                // Filter / slice MIDI events into pre-reserved slot->slotMidi
                slot->slotMidi.clear();
                const int chunkEnd = offset + chunkSamples;
                for (const auto meta : midiMessages)
                {
                    if (meta.samplePosition >= chunkEnd)
                        break;
                    if (meta.samplePosition < offset)
                        continue;

                    auto msg = meta.getMessage();
                    const int relPos = meta.samplePosition - offset;
                    if (slot->isInstrument)
                    {
                        const int evCh = msg.getChannel();
                        if (slot->midiChannel <= 0 || evCh == 0 || evCh == slot->midiChannel)
                        {
                            if (evCh >= 1)
                                msg.setChannel(1);
                            slot->slotMidi.addEvent(msg, relPos);
                        }
                    }
                    else
                    {
                        slot->slotMidi.addEvent(msg, relPos);
                    }
                }

                if (!invokePluginProcessBlockSafe(slot->instance.get(), scratchView, slot->slotMidi))
                {
                    slot->bypassed.store(true, std::memory_order_release);
                    slot->faulted.store(true, std::memory_order_release);
                    break;
                }

                // Route audio out: instruments add; insert FX replace
                if (instOutCh > 0)
                {
                    if (slot->isInstrument)
                    {
                        if (hostCh >= 2 && instOutCh >= 2)
                        {
                            buffer.addFrom(0, offset, scratchView, 0, 0, chunkSamples);
                            buffer.addFrom(1, offset, scratchView, 1, 0, chunkSamples);
                        }
                        else if (hostCh >= 2 && instOutCh == 1)
                        {
                            buffer.addFrom(0, offset, scratchView, 0, 0, chunkSamples);
                            buffer.addFrom(1, offset, scratchView, 0, 0, chunkSamples);
                        }
                        else
                        {
                            buffer.addFrom(0, offset, scratchView, 0, 0, chunkSamples);
                        }
                    }
                    else
                    {
                        if (hostCh >= 2 && instOutCh >= 2)
                        {
                            buffer.copyFrom(0, offset, scratchView, 0, 0, chunkSamples);
                            buffer.copyFrom(1, offset, scratchView, 1, 0, chunkSamples);
                        }
                        else if (hostCh >= 2 && instOutCh == 1)
                        {
                            buffer.copyFrom(0, offset, scratchView, 0, 0, chunkSamples);
                            buffer.copyFrom(1, offset, scratchView, 0, 0, chunkSamples);
                        }
                        else
                        {
                            buffer.copyFrom(0, offset, scratchView, 0, 0, chunkSamples);
                        }
                    }
                }
            }
        }
    }

public:
    bool setPluginWindowAlwaysOnTop(int trackIndex, int slotIndex, bool pinned)
    {
        std::shared_ptr<juce::AudioPluginInstance> target;
        {
            const std::lock_guard<std::mutex> lock(slotsMutex);
            for (const auto& s : hostedSlots)
            {
                if (s && s->trackIndex == trackIndex && s->slotIndex == slotIndex && s->instance != nullptr)
                {
                    target = s->instance;
                    break;
                }
            }
        }
        if (!target)
            return false;

        auto applyFn = [this, target, pinned]()
        {
            for (auto& win : activeWindows)
            {
                if (win != nullptr && win->getPluginInstance() == target.get())
                {
                    win->setAlwaysOnTop(pinned);
                    if (pinned)
                        win->toFront(true);
                }
            }
        };

        if (juce::MessageManager::getInstance()->isThisTheMessageThread())
            applyFn();
        else
            juce::MessageManager::callAsync(applyFn);
        return true;
    }

    /**
     * Opens floating native GUI window for a loaded AudioPluginInstance on the Message Thread.
     */
    void openPluginWindow(juce::AudioPluginInstance* instance)
    {
        if (instance == nullptr) return;
#if defined(JUCE_MODULE_AVAILABLE_juce_gui_basics) && JUCE_MODULE_AVAILABLE_juce_gui_basics
        if (juce::MessageManager::getInstanceWithoutCreating() == nullptr
            || juce::MessageManager::getInstance()->isThisTheMessageThread())
        {
            openPluginWindowSync(instance);
        }
        else
        {
            juce::MessageManager::callAsync([this, instance]()
            {
                openPluginWindowSync(instance);
            });
        }
#endif
    }

    void closeAllWindows()
    {
        closeAllWindowsSync();
    }

private:
#if defined(JUCE_MODULE_AVAILABLE_juce_gui_basics) && JUCE_MODULE_AVAILABLE_juce_gui_basics
    class PluginWindow : public juce::DocumentWindow
    {
    public:
        PluginWindow(juce::AudioPluginInstance* inst, juce::AudioProcessorEditor* editor)
            : DocumentWindow(inst->getName().isNotEmpty() ? inst->getName() : "Plugin Editor",
                             juce::Colour(0xff141622),
                             DocumentWindow::allButtons),
              pluginInstance(inst)
        {
            setUsingNativeTitleBar(true);
            setContentOwned(editor, true);
            setResizable(editor->isResizable(), false);
            const int w = std::max(320, getWidth());
            const int h = std::max(200, getHeight());
            centreWithSize(w, h);
        }

        ~PluginWindow() override
        {
            clearContentComponent();
        }

        void closeButtonPressed() override
        {
            setVisible(false);
        }

        juce::AudioPluginInstance* getPluginInstance() const noexcept { return pluginInstance; }

    private:
        juce::AudioPluginInstance* pluginInstance;
        JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(PluginWindow)
    };

    bool openPluginWindowSync(juce::AudioPluginInstance* instance)
    {
        if (instance == nullptr)
            return false;

        for (auto& win : activeWindows)
        {
            if (win != nullptr && win->getPluginInstance() == instance)
            {
                win->setVisible(true);
                win->setMinimised(false);
                win->toFront(true);
                return true;
            }
        }

        juce::AudioProcessorEditor* editor = nullptr;
        if (instance->hasEditor())
            editor = instance->createEditorIfNeeded();
        if (editor == nullptr)
            editor = new juce::GenericAudioProcessorEditor(*instance);

        auto newWin = std::make_unique<PluginWindow>(instance, editor);
        newWin->setAlwaysOnTop(true);
        newWin->setVisible(true);
        newWin->toFront(true);
        activeWindows.push_back(std::move(newWin));
        return true;
    }

    void closePluginWindowForInstanceSync(juce::AudioPluginInstance* instance)
    {
        if (instance == nullptr)
            return;

        auto closeFn = [this, instance]()
        {
            activeWindows.erase(
                std::remove_if(activeWindows.begin(), activeWindows.end(),
                    [instance](const std::unique_ptr<PluginWindow>& w) {
                        return w == nullptr || w->getPluginInstance() == instance;
                    }),
                activeWindows.end());
        };

        if (juce::MessageManager::getInstanceWithoutCreating() == nullptr
            || juce::MessageManager::getInstance()->isThisTheMessageThread())
        {
            closeFn();
        }
        else
        {
            juce::MessageManager::callSync(closeFn);
        }
    }

    void closeAllWindowsSync()
    {
        auto closeFn = [this]() { activeWindows.clear(); };
        if (juce::MessageManager::getInstanceWithoutCreating() == nullptr
            || juce::MessageManager::getInstance()->isThisTheMessageThread())
        {
            closeFn();
        }
        else
        {
            juce::MessageManager::callSync(closeFn);
        }
    }

    std::vector<std::unique_ptr<PluginWindow>> activeWindows;
#else
    void closePluginWindowForInstanceSync(juce::AudioPluginInstance*) {}
    void closeAllWindowsSync() {}
#endif

    struct HostedPluginSlot
    {
        int trackIndex{0};
        int slotIndex{0};
        int midiChannel{0};
        std::string identifier;
        std::string name;
        std::string manufacturer;
        std::string format;
        bool isInstrument{false};
        std::atomic<bool> bypassed{false};
        std::atomic<bool> faulted{false};
        juce::AudioBuffer<float> scratchBuffer;
        juce::MidiBuffer slotMidi;
        std::shared_ptr<juce::AudioPluginInstance> instance;
    };

    void publishRtSnapshotLocked()
    {
        rtSnapshots[rtWriterSlot] = hostedSlots;
        hasActivePlugins.store(!hostedSlots.empty(), std::memory_order_release);
        rtWriterSlot = rtMiddleAndDirty.exchange(static_cast<uint8_t>(rtWriterSlot | 0x80), std::memory_order_acq_rel) & 0x7F;
    }

    void syncRtSnapshotOnAudioThread() noexcept
    {
        if (rtMiddleAndDirty.load(std::memory_order_acquire) & 0x80)
        {
            rtReaderSlot = rtMiddleAndDirty.exchange(rtReaderSlot, std::memory_order_acq_rel) & 0x7F;
        }
    }

    class DefaultHostPlayHead final : public juce::AudioPlayHead
    {
    public:
        void update(double newBpm, bool isPlayingNow, int64_t newSamplePos, double newSampleRate) noexcept
        {
            bpm.store(newBpm > 0.0 ? newBpm : 174.0, std::memory_order_relaxed);
            playing.store(isPlayingNow, std::memory_order_relaxed);
            samplePosition.store(std::max<int64_t>(0, newSamplePos), std::memory_order_relaxed);
            sampleRate.store(newSampleRate > 0.0 ? newSampleRate : 44100.0, std::memory_order_relaxed);
        }

        double getBpmValue() const noexcept { return bpm.load(std::memory_order_relaxed); }

        juce::Optional<PositionInfo> getPosition() const override
        {
            const double curBpm = bpm.load(std::memory_order_relaxed);
            const double sr = sampleRate.load(std::memory_order_relaxed);
            const int64_t samples = samplePosition.load(std::memory_order_relaxed);
            const double timeSec = (sr > 0.0) ? static_cast<double>(samples) / sr : 0.0;
            const double ppq = timeSec * (curBpm / 60.0);

            PositionInfo info;
            info.setBpm(curBpm);
            info.setTimeSignature(TimeSignature{ 4, 4 });
            info.setIsPlaying(playing.load(std::memory_order_relaxed));
            info.setTimeInSamples(samples);
            info.setTimeInSeconds(timeSec);
            info.setPpqPosition(ppq);
            info.setPpqPositionOfLastBarStart(std::floor(ppq / 4.0) * 4.0);
            info.setBarCount(static_cast<int64_t>(std::floor(ppq / 4.0)));
            return info;
        }

    private:
        std::atomic<double> bpm{174.0};
        std::atomic<bool> playing{false};
        std::atomic<int64_t> samplePosition{0};
        std::atomic<double> sampleRate{44100.0};
    };

#if defined(_MSC_VER)
    __declspec(noinline) static bool invokePluginProcessBlockSafe(
        juce::AudioPluginInstance* instance,
        juce::AudioBuffer<float>& buffer,
        juce::MidiBuffer& midi) noexcept
    {
        __try
        {
            instance->processBlock(buffer, midi);
            return true;
        }
        __except (1)
        {
            return false;
        }
    }
#else
    static bool invokePluginProcessBlockSafe(
        juce::AudioPluginInstance* instance,
        juce::AudioBuffer<float>& buffer,
        juce::MidiBuffer& midi) noexcept
    {
        try
        {
            instance->processBlock(buffer, midi);
            return true;
        }
        catch (...)
        {
            return false;
        }
    }
#endif

    bool isAlreadyCachedLocked(const juce::String& fileOrId, juce::AudioPluginFormat& fmt) const
    {
        if (knownPluginList.isListingUpToDate(fileOrId, fmt))
            return true;

        const juce::String prefixBack = fileOrId + "\\";
        const juce::String prefixFwd  = fileOrId + "/";
        for (const auto& desc : knownPluginList.getTypes())
        {
            if (desc.pluginFormatName != fmt.getName())
                continue;
            if (desc.fileOrIdentifier == fileOrId
                || desc.fileOrIdentifier.startsWithIgnoreCase(prefixBack)
                || desc.fileOrIdentifier.startsWithIgnoreCase(prefixFwd))
            {
                const juce::File f(desc.fileOrIdentifier);
                if (f.exists() && f.getLastModificationTime() == desc.lastFileModTime)
                    return true;
            }
        }
        return false;
    }

    void joinScanThread()
    {
        std::lock_guard<std::mutex> tLock(scanThreadMutex);
        if (scanWorkerThread.joinable())
            scanWorkerThread.join();
    }

    static PluginInfo toPluginInfo(const juce::PluginDescription& desc)
    {
        PluginInfo info;
        info.name = desc.name.toStdString();
        info.manufacturer = desc.manufacturerName.toStdString();
        info.category = desc.category.toStdString();
        info.format = desc.pluginFormatName.toStdString();
        info.identifier = desc.createIdentifierString().toStdString();
        info.fileOrIdentifier = desc.fileOrIdentifier.toStdString();
        info.isInstrument = desc.isInstrument;
        return info;
    }

    static juce::File getDataDir()
    {
        auto dir = juce::File::getSpecialLocation(juce::File::userApplicationDataDirectory)
                       .getChildFile("DSGNRG");
        if (!dir.exists())
            dir.createDirectory();
        return dir;
    }

    static juce::File getKnownPluginsXmlFile()
    {
        return getDataDir().getChildFile("known_plugins.xml");
    }

    static juce::File getCustomScanPathsFile()
    {
        return getDataDir().getChildFile("plugin_scan_paths.txt");
    }

    static juce::File getDeadMansPedalFile()
    {
        return getDataDir().getChildFile("vst_scan_deadman.txt");
    }

    static void logHost(const juce::String& message)
    {
#ifdef DSGNRG_DEBUG_LOG
        const auto ts = juce::Time::getCurrentTime().formatted("%Y-%m-%d %H:%M:%S");
        getDataDir().getChildFile("plugin_host.log").appendText("[" + ts + "] [PluginHost] " + message + "\n");
#else
        juce::ignoreUnused(message);
#endif
    }

    static bool isSelfPluginFile(const juce::String& filePath)
    {
        const juce::String fname = juce::File(filePath).getFileName().toLowerCase();
        return fname == "neuromod.vst3" || fname == "dsgnrg dnb composer v2.0.vst3";
    }

    static std::vector<std::string> getDefaultScanPathsForFormat(const juce::String& formatName)
    {
        std::vector<std::string> paths;
        const juce::String fmt = formatName.toUpperCase();

#if JUCE_WINDOWS
        if (fmt == "VST3")
        {
            paths.push_back("C:/Program Files/Common Files/VST3");
            const auto localVst3 = juce::File::getSpecialLocation(juce::File::windowsLocalAppData)
                                       .getChildFile("Programs/Common/VST3");
            if (localVst3.isDirectory())
                paths.push_back(localVst3.getFullPathName().replaceCharacter('\\', '/').toStdString());
        }
        else if (fmt == "LV2")
        {
            paths.push_back("C:/Program Files/Common Files/LV2");
        }
        else if (fmt.startsWith("VST"))
        {
            paths.push_back("C:/Program Files/VstPlugins");
            paths.push_back("C:/Program Files/Steinberg/VstPlugins");
            paths.push_back("C:/Program Files/Common Files/VST2");
        }
#elif JUCE_MAC
        if (fmt == "VST3")
        {
            paths.push_back("/Library/Audio/Plug-Ins/VST3");
            paths.push_back("~/Library/Audio/Plug-Ins/VST3");
        }
        else if (fmt == "AUDIOUNIT")
        {
            paths.push_back("/Library/Audio/Plug-Ins/Components");
            paths.push_back("~/Library/Audio/Plug-Ins/Components");
        }
        else if (fmt == "LV2")
        {
            paths.push_back("/Library/Audio/Plug-Ins/LV2");
            paths.push_back("~/Library/Audio/Plug-Ins/LV2");
        }
        else if (fmt.startsWith("VST"))
        {
            paths.push_back("/Library/Audio/Plug-Ins/VST");
            paths.push_back("~/Library/Audio/Plug-Ins/VST");
        }
#else
        if (fmt == "VST3")
        {
            paths.push_back("~/.vst3");
            paths.push_back("/usr/lib/vst3");
            paths.push_back("/usr/local/lib/vst3");
        }
        else if (fmt == "LV2")
        {
            paths.push_back("~/.lv2");
            paths.push_back("/usr/lib/lv2");
            paths.push_back("/usr/local/lib/lv2");
        }
#endif
        return paths;
    }

    static juce::File findScannerExecutable()
    {
#if JUCE_WINDOWS
        const juce::String exeName = "NeuroModPluginScanner.exe";
#else
        const juce::String exeName = "NeuroModPluginScanner";
#endif
        const auto curExe = juce::File::getSpecialLocation(juce::File::currentExecutableFile);
        const auto curApp = juce::File::getSpecialLocation(juce::File::currentApplicationFile);

        std::vector<juce::File> candidates;
        candidates.push_back(curExe.getParentDirectory().getChildFile(exeName));
        candidates.push_back(curApp.getParentDirectory().getChildFile(exeName));
        candidates.push_back(curApp.getChildFile("Contents/x86_64-win").getChildFile(exeName));
        candidates.push_back(curApp.getParentDirectory().getParentDirectory().getChildFile(exeName));
        candidates.push_back(curExe.getParentDirectory().getParentDirectory().getChildFile(exeName));

        // Walk up up to 4 levels to find Release/Debug sibling build artefact if hosted inside a third-party DAW
        juce::File dir = curApp.getParentDirectory();
        for (int depth = 0; depth < 4; ++depth)
        {
            candidates.push_back(dir.getChildFile("Release").getChildFile(exeName));
            candidates.push_back(dir.getChildFile("Standalone").getChildFile(exeName));
            dir = dir.getParentDirectory();
        }

        for (const auto& c : candidates)
        {
            if (c.existsAsFile())
                return c;
        }
        return {};
    }

    bool scanSingleFileOutOfProcess(
        const juce::File& scannerExe,
        const juce::String& formatName,
        const juce::String& filePath,
        juce::OwnedArray<juce::PluginDescription>& outDescs,
        juce::String& outStatus,
        int timeoutMs) const
    {
        const auto tempOut = juce::File::getSpecialLocation(juce::File::tempDirectory)
                                 .getChildFile("neuromod_scan_" + juce::Uuid().toString() + ".xml");
        tempOut.deleteFile();

        juce::StringArray args;
        args.add(scannerExe.getFullPathName());
        args.add("--scan-file");
        args.add(formatName);
        args.add(filePath);
        args.add("--out");
        args.add(tempOut.getFullPathName());

        juce::ChildProcess child;
        if (!child.start(args))
        {
            outStatus = "launch_failed";
            tempOut.deleteFile();
            return false;
        }

        const auto deadline = juce::Time::getMillisecondCounter() + static_cast<juce::uint32>(timeoutMs);
        while (child.isRunning())
        {
            if (scanCancelRequested.load(std::memory_order_acquire))
            {
                child.kill();
                tempOut.deleteFile();
                outStatus = "cancelled";
                return false;
            }
            if (juce::Time::getMillisecondCounter() > deadline)
            {
                child.kill();
                tempOut.deleteFile();
                outStatus = "timeout";
                return false;
            }
            std::this_thread::sleep_for(std::chrono::milliseconds(20));
        }

        const int exitCode = child.getExitCode();
        if (exitCode != 0)
        {
            tempOut.deleteFile();
            outStatus = "exit_" + juce::String(exitCode);
            return false;
        }

        if (!tempOut.existsAsFile())
        {
            outStatus = "missing_output";
            return false;
        }

        auto xml = juce::parseXML(tempOut);
        tempOut.deleteFile();
        if (xml == nullptr)
        {
            outStatus = "invalid_xml";
            return false;
        }

        for (auto* childEl : xml->getChildIterator())
        {
            auto desc = std::make_unique<juce::PluginDescription>();
            if (desc->loadFromXml(*childEl))
                outDescs.add(desc.release());
        }

        outStatus = "ok";
        return true;
    }

    void loadPersistedState()
    {
        const std::lock_guard<std::mutex> lock(knownListMutex);

        if (auto xml = juce::parseXML(getKnownPluginsXmlFile()))
            knownPluginList.recreateFromXml(*xml);

        const auto deadMan = getDeadMansPedalFile();
        if (deadMan.existsAsFile())
        {
            juce::StringArray lines;
            deadMan.readLines(lines);
            lines.removeEmptyStrings();
            for (const auto& badFile : lines)
            {
                knownPluginList.addToBlacklist(badFile);
                logHost("Moved prior crashed plugin to blacklist from dead-man file: " + badFile);
            }
            deadMan.deleteFile();
            saveKnownPluginsXmlLocked();
        }

        const auto pathsFile = getCustomScanPathsFile();
        if (pathsFile.existsAsFile())
        {
            juce::StringArray lines;
            pathsFile.readLines(lines);
            lines.removeEmptyStrings();
            for (const auto& p : lines)
            {
                const std::string s = p.trim().toStdString();
                if (!s.empty() && std::find(customScanPaths.begin(), customScanPaths.end(), s) == customScanPaths.end())
                    customScanPaths.push_back(s);
            }
        }
    }

    void saveKnownPluginsXmlLocked() const
    {
        if (auto xml = knownPluginList.createXml())
            xml->writeTo(getKnownPluginsXmlFile());
    }

    void saveCustomScanPathsLocked() const
    {
        juce::StringArray lines;
        for (const auto& p : customScanPaths)
            lines.add(juce::String(p));
        getCustomScanPathsFile().replaceWithText(lines.joinIntoString("\n"), false, false, "\n");
    }

    juce::File getLoadSentinelFile() const
    {
        return getDeadMansPedalFile().getParentDirectory().getChildFile("plugin_loading_sentinel.txt");
    }

    juce::File getCrashBlacklistFile() const
    {
        return getDeadMansPedalFile().getParentDirectory().getChildFile("plugin_crash_blacklist.txt");
    }

    void writeLoadSentinel(const std::string& pluginId) const
    {
        getLoadSentinelFile().replaceWithText(juce::String(pluginId), false, false, "\n");
    }

    void clearLoadSentinel() const
    {
        getLoadSentinelFile().deleteFile();
    }

    void checkCrashSentinelOnStartup()
    {
        const std::lock_guard<std::mutex> lock(knownListMutex);

        // Load existing crash blacklist
        const auto blFile = getCrashBlacklistFile();
        if (blFile.existsAsFile())
        {
            juce::StringArray lines;
            blFile.readLines(lines);
            lines.removeEmptyStrings();
            for (const auto& line : lines)
            {
                const std::string id = line.trim().toStdString();
                if (!id.empty() && std::find(quarantinedPlugins.begin(), quarantinedPlugins.end(), id) == quarantinedPlugins.end())
                    quarantinedPlugins.push_back(id);
            }
        }

        // If a prior session crashed mid-load, sentinel file will still exist
        const auto sentinel = getLoadSentinelFile();
        if (sentinel.existsAsFile())
        {
            const std::string crashedId = sentinel.loadFileAsString().trim().toStdString();
            sentinel.deleteFile();
            if (!crashedId.empty()
                && std::find(quarantinedPlugins.begin(), quarantinedPlugins.end(), crashedId) == quarantinedPlugins.end())
            {
                quarantinedPlugins.push_back(crashedId);
                juce::StringArray outLines;
                for (const auto& q : quarantinedPlugins)
                    outLines.add(juce::String(q));
                blFile.replaceWithText(outLines.joinIntoString("\n"), false, false, "\n");
                logHost("OPT-006 Watchdog quarantined crashed plugin: " + juce::String(crashedId));
            }
        }
    }

    juce::AudioPluginFormatManager formatManager;
    juce::KnownPluginList knownPluginList;
    DefaultHostPlayHead defaultPlayHead;
    std::vector<std::shared_ptr<HostedPluginSlot>> hostedSlots;
    std::array<std::vector<std::shared_ptr<HostedPluginSlot>>, 3> rtSnapshots;
    alignas(64) std::atomic<uint8_t> rtMiddleAndDirty{1};
    uint8_t rtWriterSlot{2};
    uint8_t rtReaderSlot{0};
    std::atomic<bool> hasActivePlugins{false};
    std::vector<std::string> customScanPaths;
    std::vector<std::string> discoveredClapPaths;
    std::vector<std::string> quarantinedPlugins;
    std::unordered_map<int, std::vector<std::pair<int, bool>>> preFreezeBypassSnapshots;

    std::mutex knownListMutex;
    mutable std::mutex slotsMutex;
    std::mutex scanThreadMutex;
    std::thread scanWorkerThread;
    std::atomic<bool> scanInProgress{false};
    std::atomic<bool> scanCancelRequested{false};

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(PluginHostManager)
};

} // namespace DSGNRG::Host
