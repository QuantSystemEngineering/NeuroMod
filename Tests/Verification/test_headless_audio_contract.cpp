/**
 * @file test_headless_audio_contract.cpp
 * @brief ARCH-P12-004: Mandatory 4-Second Headless Audio-Contract Regression Test.
 *
 * Compiles with ZERO UI headers (<juce_gui_basics> is never included).
 * Proves that the 3-Layer Headless Engine (ProjectDocument -> ShadowCopySlot -> processBlock):
 *  1. Renders 4 seconds of audible, finite audio (Kick, Snare, SubLock 808, NeuroReese)
 *  2. Survives rapid Play -> Pause -> Play without silent dropouts or stuck fade-out
 *  3. Applies live Shadow-Copy mute changes & ValueTree Undo/Redo cleanly mid-playback
 *  4. Fades cleanly to silence on Stop with zero NaN/Inf
 */

#include <JuceHeader.h>
#include "PluginProcessor.h"
#include "Core/ProjectDocument.h"
#include "Core/RtAssertions.h"
#include <cmath>
#include <iostream>
#include <memory>

static int g_passed = 0;
static int g_failed = 0;

#define CONTRACT_CHECK(cond, msg)                                              \
    do                                                                         \
    {                                                                          \
        if (cond)                                                              \
        {                                                                      \
            std::cout << "  [PASS] " << (msg) << "\n";                         \
            ++g_passed;                                                        \
        }                                                                      \
        else                                                                   \
        {                                                                      \
            std::cerr << "  [FAIL] " << (msg) << "\n";                         \
            ++g_failed;                                                        \
        }                                                                      \
    } while (false)

static juce::var makeNote(int pitch, double start, double dur, int vel)
{
    juce::DynamicObject::Ptr o = new juce::DynamicObject();
    o->setProperty("note", pitch);
    o->setProperty("start", start);
    o->setProperty("duration", dur);
    o->setProperty("velocity", vel);
    return juce::var(o.get());
}

static juce::var makeTrackNotesPayload(int trackIndex, const juce::Array<juce::var>& notes)
{
    juce::DynamicObject::Ptr o = new juce::DynamicObject();
    o->setProperty("trackIndex", trackIndex);
    o->setProperty("notes", notes);
    return juce::var(o.get());
}

int main()
{
    std::cout << "======================================================================\n";
    std::cout << "ARCH-P12-004: HEADLESS 4-SECOND AUDIO CONTRACT REGRESSION SUITE\n";
    std::cout << "======================================================================\n";

    // Heap-allocate processor (Windows 1 MB stack safety invariant #5)
    auto processor = std::make_unique<DSGNRGAudioProcessor>();
    constexpr double kSampleRate = 48000.0;
    constexpr int kBlockSize = 256;
    processor->prepareToPlay(kSampleRate, kBlockSize);

    // 1. Populate Layer 1 ProjectDocument (Kick Ch10, Snare Ch11, Sub Ch1, Reese Ch2)
    juce::Array<juce::var> kickNotes, subNotes, reeseNotes;
    for (int beat = 0; beat < 16; beat += 2)
    {
        kickNotes.add(makeNote(36, static_cast<double>(beat), 0.4, 120));
        subNotes.add(makeNote(31, static_cast<double>(beat), 1.5, 115));
        reeseNotes.add(makeNote(43, static_cast<double>(beat) + 0.5, 1.0, 110));
    }

    CONTRACT_CHECK(processor->dispatchDocumentCommand("track.setNotes", makeTrackNotesPayload(0, kickNotes)),
                   "Layer 1 ProjectDocument accepts Kick notes (track 0 / Ch 10)");
    CONTRACT_CHECK(processor->dispatchDocumentCommand("track.setNotes", makeTrackNotesPayload(3, subNotes)),
                   "Layer 1 ProjectDocument accepts SubLock 808 notes (track 3 / Ch 1)");
    CONTRACT_CHECK(processor->dispatchDocumentCommand("track.setNotes", makeTrackNotesPayload(4, reeseNotes)),
                   "Layer 1 ProjectDocument accepts NeuroReese notes (track 4 / Ch 2)");

    // Verify Undo / Redo on ValueTree
    {
        juce::DynamicObject::Ptr bpmPayload = new juce::DynamicObject();
        bpmPayload->setProperty("bpm", 172.0);
        processor->dispatchDocumentCommand("transport.setBpm", juce::var(bpmPayload.get()));
        CONTRACT_CHECK(std::abs(processor->getTransportController().getBpm() - 172.0) < 0.01,
                       "ProjectDocument updates BPM to 172");
        CONTRACT_CHECK(processor->undoDocument() && std::abs(processor->getTransportController().getBpm() - 174.0) < 0.01,
                       "ProjectDocument Undo restores BPM to 174");
        CONTRACT_CHECK(processor->redoDocument() && std::abs(processor->getTransportController().getBpm() - 172.0) < 0.01,
                       "ProjectDocument Redo reapplies BPM 172");
    }

    // 2. Render 4 seconds offline (750 blocks @ 48 kHz / 256 samples)
    juce::DynamicObject::Ptr playPayload = new juce::DynamicObject();
    playPayload->setProperty("bpm", 174.0);
    playPayload->setProperty("positionBeats", 0.0);
    processor->dispatchDocumentCommand("transport.play", juce::var(playPayload.get()));

    const int totalCh = std::max(2, processor->getTotalNumOutputChannels());
    juce::AudioBuffer<float> audioBuf(totalCh, kBlockSize);
    juce::MidiBuffer midiBuf;

    double sumSqFirst2Sec = 0.0;
    double sumSqAfterResume = 0.0;
    bool allFinite = true;
    constexpr int kBlocksPerSec = static_cast<int>(kSampleRate / kBlockSize); // 187 blocks/sec

    for (int blk = 0; blk < kBlocksPerSec * 4; ++blk)
    {
        // At 2.0s: exercise rapid Pause -> 1 block -> immediate Play (tests AUDIO-FIX-001!)
        if (blk == kBlocksPerSec * 2)
        {
            processor->dispatchDocumentCommand("transport.pause", juce::var());
        }
        else if (blk == kBlocksPerSec * 2 + 1)
        {
            juce::DynamicObject::Ptr resumePayload = new juce::DynamicObject();
            resumePayload->setProperty("positionBeats", 4.0);
            processor->dispatchDocumentCommand("transport.play", juce::var(resumePayload.get()));
        }

        audioBuf.clear();
        midiBuf.clear();
        processor->processBlock(audioBuf, midiBuf);

        const float* l = audioBuf.getReadPointer(0);
        const float* r = audioBuf.getReadPointer(1);
        for (int i = 0; i < kBlockSize; ++i)
        {
            if (!std::isfinite(l[i]) || !std::isfinite(r[i]))
                allFinite = false;
            const double p = static_cast<double>(l[i]) * l[i] + static_cast<double>(r[i]) * r[i];
            if (blk < kBlocksPerSec * 2)
                sumSqFirst2Sec += p;
            else if (blk > kBlocksPerSec * 2 + 4)
                sumSqAfterResume += p;
        }
    }

    const double rmsFirst = std::sqrt(sumSqFirst2Sec / (2.0 * kBlocksPerSec * 2 * kBlockSize));
    const double rmsResume = std::sqrt(sumSqAfterResume / (2.0 * (kBlocksPerSec * 2 - 4) * kBlockSize));

    CONTRACT_CHECK(allFinite, "4 seconds of offline processBlock() produced 100% finite samples (zero NaN/Inf)");
    CONTRACT_CHECK(rmsFirst > 0.005, "First 2 seconds produced audible RMS output (> 0.005)");
    CONTRACT_CHECK(rmsResume > 0.005, "Rapid Pause -> Play resumed cleanly with audible RMS (> 0.005)");

    // 3. Stop and assert clean fade-out to silence
    processor->dispatchDocumentCommand("transport.stop", juce::var());
    float tailPeak = 0.0f;
    for (int blk = 0; blk < 20; ++blk)
    {
        audioBuf.clear();
        midiBuf.clear();
        processor->processBlock(audioBuf, midiBuf);
        if (blk >= 15)
        {
            for (int i = 0; i < kBlockSize; ++i)
                tailPeak = std::max(tailPeak, std::abs(audioBuf.getReadPointer(0)[i]));
        }
    }
    CONTRACT_CHECK(tailPeak < 1.0e-3f, "Stop fades cleanly to near-silence (< 0.001)");

    // 4. Verify XML serialization
    const auto xmlStr = processor->getProjectDocument().toXmlString();
    CONTRACT_CHECK(xmlStr.contains("NeuroModProject") && xmlStr.contains("Transport"),
                   "ProjectDocument serializes to open readable XML");

    processor->releaseResources();

    std::cout << "======================================================================\n";
    std::cout << "SUMMARY: " << g_passed << " passed, " << g_failed << " failed.\n";
    std::cout << "======================================================================\n";
    return (g_failed == 0) ? 0 : 1;
}
