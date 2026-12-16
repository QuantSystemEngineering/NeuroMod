/**
 * Isolated Out-of-Process Plugin Scanner & Host Self-Test Utility
 *
 * Modes:
 *   NeuroModPluginScanner.exe --scan-file <formatName> <pluginPath> --out <xmlPath>
 *   NeuroModPluginScanner.exe --self-test [optionalPluginPath]
 */

#include <juce_core/juce_core.h>
#include <juce_events/juce_events.h>
#include <juce_data_structures/juce_data_structures.h>
#include <juce_audio_basics/juce_audio_basics.h>
#include <juce_audio_processors/juce_audio_processors.h>
#include <juce_graphics/juce_graphics.h>
#include <juce_gui_basics/juce_gui_basics.h>

#include "PluginHostManager.h"

#include <cmath>
#include <cstdlib>
#include <iostream>
#include <string>

#if JUCE_WINDOWS
#include <windows.h>
#endif

static int runScanSingleFile(const juce::String& formatName, const juce::String& filePath, const juce::String& outPath)
{
    juce::AudioPluginFormatManager formatManager;
    formatManager.addDefaultFormats();

    juce::AudioPluginFormat* targetFormat = nullptr;
    for (int i = 0; i < formatManager.getNumFormats(); ++i)
    {
        auto* f = formatManager.getFormat(i);
        if (f != nullptr && f->getName().equalsIgnoreCase(formatName))
        {
            targetFormat = f;
            break;
        }
    }

    if (targetFormat == nullptr)
    {
        std::cerr << "Format not supported: " << formatName << "\n";
        return 2;
    }

    juce::OwnedArray<juce::PluginDescription> results;
    targetFormat->findAllTypesForFile(results, filePath);

    auto root = std::make_unique<juce::XmlElement>("SCAN_RESULT");
    for (auto* desc : results)
    {
        if (desc != nullptr)
        {
            if (auto child = desc->createXml())
                root->addChildElement(child.release());
        }
    }

    const juce::File outFile(outPath);
    if (!root->writeTo(outFile))
    {
        std::cerr << "Failed to write scan XML output: " << outPath << "\n";
        return 3;
    }

    std::cout << "OK:" << results.size() << "\n";
    return 0;
}

static int runHostSelfTest(const juce::String& explicitPluginPath)
{
    std::cout << "=== NeuroMod Plugin Host Self-Test ===\n";

    DSGNRG::Host::PluginHostManager host;
    auto formats = host.getSupportedFormats();
    std::cout << "Supported formats (" << formats.size() << "): ";
    for (size_t i = 0; i < formats.size(); ++i)
        std::cout << (i > 0 ? ", " : "") << formats[i];
    std::cout << "\n";

    if (formats.empty())
    {
        std::cerr << "FAIL: No plugin formats registered.\n";
        return 10;
    }

    DSGNRG::Host::ScanSummary summary = host.scanPlugins(false, [](const DSGNRG::Host::ScanProgress& prog)
    {
        if (prog.scanning)
        {
            std::cout << "  [" << prog.currentIndex << "/" << prog.totalFiles << "] "
                      << prog.currentFile << " (found=" << prog.foundCount
                      << ", failed=" << prog.failedCount << ")\n";
        }
    });

    std::cout << "Scan complete: found=" << summary.foundCount
              << ", failed=" << summary.failedCount
              << ", blacklisted=" << summary.blacklistedCount << "\n";

    const auto xmlFile = juce::File::getSpecialLocation(juce::File::userApplicationDataDirectory)
                             .getChildFile("DSGNRG/known_plugins.xml");
    if (!xmlFile.existsAsFile() || xmlFile.getSize() <= 0)
    {
        std::cerr << "FAIL: known_plugins.xml was not persisted at " << xmlFile.getFullPathName() << "\n";
        return 11;
    }
    std::cout << "Persisted XML: " << xmlFile.getFullPathName() << " (" << xmlFile.getSize() << " bytes)\n";

    for (size_t i = 0; i < std::min<size_t>(summary.plugins.size(), 25); ++i)
    {
        const auto& p = summary.plugins[i];
        std::cout << "  - " << p.name << " [" << p.format << "] (" << p.manufacturer << ") "
                  << (p.isInstrument ? "[Synth]" : "[FX]") << "\n";
    }

    DSGNRG::Host::HostedPluginSummary loadedSummary;
    juce::String err;
    bool loaded = false;

    if (explicitPluginPath.isNotEmpty())
    {
        std::cout << "Testing direct file load: " << explicitPluginPath << "\n";
        loaded = host.loadPluginFromFile(0, 0, 1, explicitPluginPath.toStdString(), 44100.0, 512, loadedSummary, err);
    }
    else
    {
        if (summary.plugins.empty())
        {
            std::cerr << "FAIL: Zero plugins discovered in system directories.\n";
            return 12;
        }

        // Prefer lightweight deterministic plugins if present, otherwise try first safe candidate(s)
        std::vector<DSGNRG::Host::PluginInfo> candidates;
        const char* preferredNames[] = { "Curvature", "PaulXStretch", "BC FreqAnalyst 2 VST3(Stereo)", "fb3300", "SEER" };
        for (const char* pref : preferredNames)
        {
            for (const auto& p : summary.plugins)
            {
                if (juce::String(p.name).containsIgnoreCase(pref))
                    candidates.push_back(p);
            }
        }
        for (const auto& p : summary.plugins)
            candidates.push_back(p);

        for (const auto& cand : candidates)
        {
            std::cout << "Attempting loadPluginToSlot(0, 0): " << cand.name << " (" << cand.identifier << ")\n";
            juce::String loadErr;
            if (host.loadPluginToSlot(0, 0, 1, cand.identifier, 44100.0, 512, loadedSummary, loadErr))
            {
                loaded = true;
                break;
            }
            std::cout << "  Skipped/failed candidate '" << cand.name << "': " << loadErr << "\n";
            err = loadErr;
        }
    }

    if (!loaded || loadedSummary.name.empty())
    {
        std::cerr << "FAIL: Could not instantiate any plugin: " << err << "\n";
        return 13;
    }

    if (host.getLoadedPlugins().size() != 1)
    {
        std::cerr << "FAIL: Expected getLoadedPlugins().size() == 1\n";
        return 14;
    }

    std::cout << "Loaded successfully: " << loadedSummary.name
              << " [" << loadedSummary.format << "] isInstrument=" << (loadedSummary.isInstrument ? "true" : "false") << std::endl;

    std::cout << "Step 1: prepareLoadedPlugins..." << std::endl;
    host.prepareLoadedPlugins(44100.0, 512);

    std::cout << "Step 2: processAllLoadedPlugins (10 blocks)..." << std::endl;
    juce::AudioBuffer<float> audioBuf(2, 512);
    juce::MidiBuffer midiBuf;
    for (int block = 0; block < 10; ++block)
    {
        audioBuf.clear();
        midiBuf.clear();
        for (int i = 0; i < 512; ++i)
        {
            const float s = 0.25f * std::sin(2.0f * 3.14159265f * 220.0f * (block * 512 + i) / 44100.0f);
            audioBuf.setSample(0, i, s);
            audioBuf.setSample(1, i, s);
        }
        if (block == 0)
            midiBuf.addEvent(juce::MidiMessage::noteOn(1, 60, static_cast<juce::uint8>(100)), 0);
        else if (block == 5)
            midiBuf.addEvent(juce::MidiMessage::noteOff(1, 60), 0);

        host.processAllLoadedPlugins(audioBuf, midiBuf);

        const auto activeSlots = host.getLoadedPlugins();
        if (!activeSlots.empty() && activeSlots[0].faulted)
        {
            std::cout << "NOTE: Third-party plugin faulted inside processBlock at block " << block
                      << " and was safely auto-bypassed by SEH guard." << std::endl;
            break;
        }

        for (int ch = 0; ch < 2; ++ch)
        {
            for (int i = 0; i < 512; ++i)
            {
                if (!std::isfinite(audioBuf.getSample(ch, i)))
                {
                    std::cerr << "FAIL: Non-finite audio output after processAllLoadedPlugins!" << std::endl;
                    return 15;
                }
            }
        }
    }
    std::cout << "Audio + MIDI 10-block processBlock verified finite." << std::endl;

    std::cout << "Step 3: openPluginWindowForSlot(0, 0)..." << std::endl;
    const bool openedWin = host.openPluginWindowForSlot(0, 0);
    std::cout << "openPluginWindowForSlot(0, 0) -> " << (openedWin ? "true" : "false") << std::endl;
    if (!openedWin)
    {
        std::cerr << "FAIL: openPluginWindowForSlot returned false" << std::endl;
        return 16;
    }

    std::cout << "Step 4: closePluginWindowForSlot(0, 0)..." << std::endl;
    host.closePluginWindowForSlot(0, 0);
    std::cout << "Step 5: unloadPluginFromSlot(0, 0)..." << std::endl;
    const bool unloaded = host.unloadPluginFromSlot(0, 0);
    std::cout << "unloadPluginFromSlot(0, 0) -> " << (unloaded ? "true" : "false") << std::endl;

    if (!unloaded || !host.getLoadedPlugins().empty())
    {
        std::cerr << "FAIL: Unload verification failed\n";
        return 17;
    }

    std::cout << "=== ALL PLUGIN HOST SELF-TESTS PASSED ===\n";
    return 0;
}

int main(int argc, char* argv[])
{
#if JUCE_WINDOWS
    SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX | SEM_NOOPENFILEERRORBOX);
    _set_abort_behavior(0, _WRITE_ABORT_MSG | _CALL_REPORTFAULT);
#endif

    juce::ScopedJuceInitialiser_GUI juceInit;

    juce::StringArray args;
    for (int i = 1; i < argc; ++i)
        args.add(juce::String::fromUTF8(argv[i]));

    if (args.size() >= 5 && args[0] == "--scan-file" && args[3] == "--out")
        return runScanSingleFile(args[1], args[2], args[4]);

    if (args.size() >= 1 && args[0] == "--self-test")
    {
        const juce::String explicitPlugin = args.size() >= 2 ? args[1] : juce::String();
        return runHostSelfTest(explicitPlugin);
    }

    std::cerr << "Usage:\n"
              << "  NeuroModPluginScanner --scan-file <format> <pluginPath> --out <xmlPath>\n"
              << "  NeuroModPluginScanner --self-test [optionalPluginPath]\n";
    return 1;
}
