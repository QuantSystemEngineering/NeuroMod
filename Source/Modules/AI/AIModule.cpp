#include "AIModule.h"
#include "../../DSP/EuclideanGenerator.h"
#include <algorithm>
#include <cmath>
#include <numeric>

namespace DSGNRG {
namespace Modules {

static void writeDebugAI(const juce::String& text)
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

AIModule::AIModule()
    : Core::MidiModuleBase("ai", "AI Module", "2.0.0"),
      pythonBridge(std::make_unique<PythonBridge>())
{
    writeDebugAI("AIModule constructor executed.");
}

AIModule::~AIModule() = default;

bool AIModule::loadModel(const std::string& modelPath)
{
    currentModelPath = modelPath;
    modelLoaded = !modelPath.empty();
    return modelLoaded;
}

void AIModule::unloadModel()
{
    modelLoaded = false;
    currentModelPath.clear();
}

std::string AIModule::getLoadedModelInfo() const
{
    return modelLoaded ? currentModelPath : "Procedural Neuro/Liquid DNB Engine v2.0";
}

std::vector<int> AIModule::generateMelody(const std::vector<int>& seedNotes, int length)
{
    const int targetLen = std::max(1, length);
    std::vector<int> out;
    out.reserve(static_cast<size_t>(targetLen));

    // Natural minor / Phrygian dark DNB intervals relative to root
    static constexpr int kDnbScaleOffsets[7] = { 0, 2, 3, 5, 7, 8, 10 };
    const int baseRoot = seedNotes.empty() ? 53 : seedNotes.front(); // Default F3 (53)

    for (int i = 0; i < targetLen; ++i)
    {
        if (i < static_cast<int>(seedNotes.size()))
        {
            out.push_back(juce::jlimit(24, 96, seedNotes[static_cast<size_t>(i)]));
        }
        else
        {
            // Markov-like deterministic step progression across DNB minor intervals
            const int prev = out.back();
            const int degreeIdx = (i * 3 + (prev % 5)) % 7;
            const int octaveShift = ((i % 8) == 7) ? 12 : 0;
            const int candidate = (baseRoot - (baseRoot % 12)) + (baseRoot % 12) + kDnbScaleOffsets[degreeIdx] + octaveShift;
            out.push_back(juce::jlimit(24, 96, candidate));
        }
    }
    return out;
}

std::vector<std::pair<int, int>> AIModule::generateRhythm(int bars, double complexity)
{
    const int numBars = std::max(1, bars);
    const double clampedComp = std::clamp(complexity, 0.0, 1.0);
    const int hitsPerBar = std::clamp(3 + static_cast<int>( std::round(clampedComp * 9.0)), 2, 14);

    std::vector<std::pair<int, int>> rhythmEvents;
    for (int b = 0; b < numBars; ++b)
    {
        const auto pattern = DSGNRG::DSP::EuclideanGenerator::generateBjorklund(hitsPerBar, 16, b % 4);
        for (int step = 0; step < 16; ++step)
        {
            if (pattern.isHit(step))
            {
                const int globalStep = b * 16 + step;
                const bool isAccent = (step == 0 || step == 4 || step == 10 || step == 12);
                const int velocity = isAccent ? 115 : static_cast<int>(75 + (step * 3) % 30);
                rhythmEvents.emplace_back(globalStep, juce::jlimit(1, 127, velocity));
            }
        }
    }
    return rhythmEvents;
}

std::vector<int> AIModule::harmonizeProgression(const std::vector<int>& melody)
{
    std::vector<int> harmonized;
    harmonized.reserve(melody.size() * 3);

    for (int note : melody)
    {
        const int root = juce::jlimit(24, 96, note);
        const int minorThird = juce::jlimit(24, 108, root + 3);
        const int fifth = juce::jlimit(24, 108, root + 7);
        harmonized.push_back(root);
        harmonized.push_back(minorThird);
        harmonized.push_back(fifth);
    }
    return harmonized;
}

double AIModule::analyzeComplexity(const std::vector<int>& pattern)
{
    if (pattern.size() <= 1)
        return 0.0;

    // Compute normalized interval entropy + pitch range diversity
    double intervalSum = 0.0;
    int uniqueNotes = 0;
    std::vector<int> sorted = pattern;
    std::sort(sorted.begin(), sorted.end());
    uniqueNotes = static_cast<int>(std::unique(sorted.begin(), sorted.end()) - sorted.begin());

    for (size_t i = 1; i < pattern.size(); ++i)
        intervalSum += std::abs(pattern[i] - pattern[i - 1]);

    const double avgJump = intervalSum / static_cast<double>(pattern.size() - 1);
    const double uniquenessRatio = static_cast<double>(uniqueNotes) / static_cast<double>(pattern.size());
    const double score = 0.55 * std::clamp(avgJump / 12.0, 0.0, 1.0) + 0.45 * std::clamp(uniquenessRatio, 0.0, 1.0);
    return std::clamp(score, 0.05, 1.0);
}

std::string AIModule::detectGenre(const juce::MidiBuffer& midiData)
{
    int noteCount = 0;
    int lowBassNotes = 0;
    int breakSliceNotes = 0;

    for (const auto metadata : midiData)
    {
        const auto msg = metadata.getMessage();
        if (msg.isNoteOn())
        {
            ++noteCount;
            if (msg.getChannel() == 12)
                ++breakSliceNotes;
            if (msg.getNoteNumber() < 45)
                ++lowBassNotes;
        }
    }

    if (breakSliceNotes > 6)
        return "Jungle / Amen Breakcore";
    if (lowBassNotes > noteCount / 2 && noteCount > 0)
        return "Neurofunk";
    return "Drum & Bass";
}

std::vector<float> AIModule::extractFeatures(const juce::MidiBuffer& midiData)
{
    float noteCount = 0.0f;
    float velocitySum = 0.0f;
    float pitchSum = 0.0f;
    float breakRatio = 0.0f;

    for (const auto metadata : midiData)
    {
        const auto msg = metadata.getMessage();
        if (msg.isNoteOn())
        {
            noteCount += 1.0f;
            velocitySum += msg.getFloatVelocity();
            pitchSum += static_cast<float>(msg.getNoteNumber());
            if (msg.getChannel() == 10 || msg.getChannel() == 11 || msg.getChannel() == 12)
                breakRatio += 1.0f;
        }
    }

    if (noteCount <= 0.0f)
        return { 0.0f, 0.0f, 0.0f, 0.0f };

    return {
        noteCount,
        velocitySum / noteCount,
        (pitchSum / noteCount) / 127.0f,
        breakRatio / noteCount
    };
}


bool AIModule::onInitialize()
{
    analysisBuffer.ensureSize(4096);
    return true;
}

void AIModule::onShutdown()
{
    unloadModel();
}

void AIModule::onProcessMidi(juce::MidiBuffer& midiBuffer, int /*numSamples*/)
{
    if (!realTimeMode.load(std::memory_order_relaxed))
        return;
    processAIEnhancement(midiBuffer);
}

void AIModule::processAIEnhancement(juce::MidiBuffer& midiBuffer)
{
    const float hum = humanizeAmount.load(std::memory_order_relaxed);
    const bool harmOn = harmonizeCh3.load(std::memory_order_relaxed);
    analysisBuffer.clear();
    uint64_t transformed = 0;

    for (const auto metadata : midiBuffer)
    {
        auto msg = metadata.getMessage();

        if (msg.isNoteOn() && hum > 0.01f)
        {
            rtLcgState = rtLcgState * 1664525u + 1013904223u;
            const float jitter = (static_cast<float>((rtLcgState >> 16) & 0xFFFFu) / 32768.0f) - 1.0f; // -1..+1
            const float nextVel = juce::jlimit(0.08f, 1.0f, msg.getFloatVelocity() + jitter * hum * 0.14f);
            msg = juce::MidiMessage::noteOn(msg.getChannel(), msg.getNoteNumber(), nextVel);
            ++transformed;
        }
        analysisBuffer.addEvent(msg, metadata.samplePosition);

        // Add subtle harmonic upper fifth on Ch 3 (Pads) when enabled
        if (harmOn && msg.isNoteOn() && msg.getChannel() == 3 && msg.getNoteNumber() + 7 <= 108)
        {
            const auto harm = juce::MidiMessage::noteOn(3, msg.getNoteNumber() + 7,
                                                        static_cast<juce::uint8>(juce::jlimit(1, 100, static_cast<int>(msg.getFloatVelocity() * 80.0f))));
            analysisBuffer.addEvent(harm, metadata.samplePosition);
            ++transformed;
        }
    }

    if (transformed > 0)
        transformedNotesCount.fetch_add(transformed, std::memory_order_relaxed);

    midiBuffer.swapWith(analysisBuffer);
}

void AIModule::onConfigure(const juce::var& /*config*/)
{
}

void AIModule::onSaveState(juce::MemoryOutputStream& /*stream*/) const
{
}

void AIModule::onLoadState(juce::MemoryInputStream& /*stream*/)
{
}

} // namespace Modules
} // namespace DSGNRG
