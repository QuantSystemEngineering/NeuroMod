#include "OfflineRenderer.h"
#include "../PluginProcessor.h"
#include "../Core/TransportController.h"

#include <chrono>
#include <cmath>
#include <iomanip>
#include <sstream>

namespace DSGNRG::Export
{

namespace
{

struct StemWriterEntry
{
    std::string name;
    int busIndex;
    int channelOffset;
    juce::File targetFile;
    std::unique_ptr<juce::AudioFormatWriter> writer;
};

void applyMasterLimiter(juce::AudioBuffer<float>& buffer, int numSamples)
{
    if (buffer.getNumChannels() < 2) return;
    float* left = buffer.getWritePointer(0);
    float* right = buffer.getWritePointer(1);

    constexpr float ceiling = 0.988553f; // -0.1 dBFS
    for (int i = 0; i < numSamples; ++i)
    {
        const float l = left[i];
        const float r = right[i];

        if (std::abs(l) > ceiling)
            left[i] = std::copysign(ceiling + (1.0f - ceiling) * std::tanh((std::abs(l) - ceiling) / (1.0f - ceiling)), l);
        if (std::abs(r) > ceiling)
            right[i] = std::copysign(ceiling + (1.0f - ceiling) * std::tanh((std::abs(r) - ceiling) / (1.0f - ceiling)), r);
    }
}

} // anonymous namespace

RenderResult OfflineRenderer::render(DSGNRGAudioProcessor& processor,
                                     const RenderConfig& config,
                                     std::atomic<bool>* cancelToken,
                                     ProgressCallback onProgress)
{
    const auto startTime = std::chrono::high_resolution_clock::now();
    RenderResult result;

    // 1. Parameter Validation
    const double sampleRate = (config.sampleRate > 0.0) ? config.sampleRate : 44100.0;
    const int blockSize = (config.blockSize > 0) ? config.blockSize : 512;
    const int bitDepth = (config.bitDepth == 16 || config.bitDepth == 32) ? config.bitDepth : 24;

    juce::File outDir(config.outputDirectory.empty() ? juce::File::getCurrentWorkingDirectory().getFullPathName() 
                                                    : juce::String(config.outputDirectory));
    if (!outDir.exists() && !outDir.createDirectory())
    {
        result.success = false;
        result.errorMessage = "Failed to create output directory: " + outDir.getFullPathName().toStdString();
        return result;
    }

    // 2. Determine Timeline Bounds
    const int64_t startSample = std::max<int64_t>(0, config.startSample);
    int64_t endSample = config.endSample;

    if (endSample <= startSample)
    {
        // Automatic determination: default 64 bars of DNB at current BPM
        float currentBpm = 174.0f;
        if (auto* param = processor.getAPVTS().getRawParameterValue("tempo"))
            currentBpm = param->load();
        if (currentBpm <= 0.0f) currentBpm = 174.0f;

        const double secondsPerBar = (60.0 / currentBpm) * 4.0;
        endSample = startSample + static_cast<int64_t>(64.0 * secondsPerBar * sampleRate);
    }

    const int64_t tailSamples = static_cast<int64_t>(std::max(0.0, config.tailSeconds) * sampleRate);
    const int64_t totalRenderSamples = (endSample - startSample) + tailSamples;

    if (totalRenderSamples <= 0)
    {
        result.success = false;
        result.errorMessage = "Render sample count is zero or negative.";
        return result;
    }

    // 3. Configure Isolated Headless Clone Processor (never mutates live audio-thread processor!)
    DSGNRGAudioProcessor renderProc(true);
    juce::MemoryBlock stateSnapshot;
    processor.getStateInformation(stateSnapshot);
    if (stateSnapshot.getSize() > 0)
        renderProc.setStateInformation(stateSnapshot.getData(), static_cast<int>(stateSnapshot.getSize()));
    processor.copyTimelineDataTo(renderProc);
    for (int ch = 1; ch <= 16; ++ch)
    {
        renderProc.setChannelMute(ch, processor.isChannelMuted(ch));
        renderProc.setChannelSolo(ch, processor.isChannelSoloed(ch));
    }

    auto renderLayout = processor.getBusesLayout();
    renderLayout.outputBuses.getReference(0) = juce::AudioChannelSet::stereo(); // Master Out
    for (int b = 1; b < renderLayout.outputBuses.size(); ++b)
    {
        renderLayout.outputBuses.getReference(b) = config.renderDiscreteStems ? juce::AudioChannelSet::stereo()
                                                                              : juce::AudioChannelSet::disabled();
    }
    renderProc.setBusesLayout(renderLayout);
    renderProc.setMasterSendEnabled(true);
    renderProc.setUseHostTransport(false); // Autonomous TransportController drives rendering
    renderProc.prepareToPlay(sampleRate, blockSize);

    // Setup Autonomous Transport on isolated clone (including PRO-DAW-005 TempoMap)
    auto& transport = renderProc.getTransportController();
    transport.prepare(sampleRate);
    processor.getTransportController().copyTempoMapTo(transport);
    transport.setLoopRange(0, 0, false); // Linear bounce (no loop wrap)
    transport.setPositionSamples(startSample);
    transport.play();

    // 4. Create Broadcast WAV Writers
    juce::WavAudioFormat wavFormat;
    juce::StringPairArray bwfMetadata;
    bwfMetadata.set("BWF:Description", "DSGNRG DNB Render");
    bwfMetadata.set("BWF:Originator", "DSGNRG Headless DAW Engine");
    bwfMetadata.set("BWF:TimeReference", juce::String(startSample));

    std::unordered_map<juce::String, juce::String> metadataMap;
    for (int i = 0; i < bwfMetadata.size(); ++i)
        metadataMap[bwfMetadata.getAllKeys()[i]] = bwfMetadata.getAllValues()[i];

    juce::AudioFormatWriterOptions writerOptions;
    writerOptions = writerOptions.withSampleRate(sampleRate)
                                 .withNumChannels(2)
                                 .withBitsPerSample(bitDepth)
                                 .withMetadataValues(metadataMap);

    std::vector<StemWriterEntry> writers;
    writers.reserve(config.renderDiscreteStems ? 8 : 1);

    // Master Output File
    juce::File masterFile = config.masterOutputFilePath.empty() 
        ? outDir.getChildFile(config.filenamePrefix + "_Master.wav")
        : juce::File(config.masterOutputFilePath);

    masterFile.deleteFile();
    auto masterStream = masterFile.createOutputStream();
    if (!masterStream)
    {
        result.success = false;
        result.errorMessage = "Cannot open master output stream for writing: " + masterFile.getFullPathName().toStdString();
        renderProc.releaseResources();
        return result;
    }

    std::unique_ptr<juce::OutputStream> masterStreamPtr(masterStream.release());
    auto masterWriter = wavFormat.createWriterFor(masterStreamPtr, writerOptions);
    if (!masterWriter)
    {
        result.success = false;
        result.errorMessage = "Failed to construct WAV writer for master output.";
        renderProc.releaseResources();
        return result;
    }
    writers.push_back({ "Master", 0, 0, masterFile, std::move(masterWriter) });
    result.generatedFiles.push_back(masterFile.getFullPathName().toStdString());

    // Stem Output Files (if requested)
    if (config.renderDiscreteStems)
    {
        struct StemDef { const char* name; int busIndex; int channelOffset; };
        const std::array<StemDef, 7> stems = {{
            { "Kick",     1, 2  },
            { "Snare",    2, 4  },
            { "Breaks",   3, 6  },
            { "Sub_Bass", 4, 8  },
            { "Reese",    5, 10 },
            { "Pads",     6, 12 },
            { "Leads_FX", 7, 14 }
        }};

        for (const auto& s : stems)
        {
            juce::File stemFile = outDir.getChildFile(config.filenamePrefix + "_" + s.name + ".wav");
            stemFile.deleteFile();
            auto stemStream = stemFile.createOutputStream();
            if (stemStream)
            {
                std::unique_ptr<juce::OutputStream> stemStreamPtr(stemStream.release());
                auto sWriter = wavFormat.createWriterFor(stemStreamPtr, writerOptions);
                if (sWriter)
                {
                    writers.push_back({ s.name, s.busIndex, s.channelOffset, stemFile, std::move(sWriter) });
                    result.generatedFiles.push_back(stemFile.getFullPathName().toStdString());
                }
            }
        }
    }

    // 5. Pre-allocate Processing Buffers (Zero Allocation Loop)
    const int totalChannels = renderProc.getTotalNumOutputChannels();
    juce::AudioBuffer<float> blockBuffer(totalChannels, blockSize);
    juce::MidiBuffer midiBuffer;
    midiBuffer.ensureSize(4096);

    int64_t samplesRendered = 0;
    int blockCounter = 0;

    // 6. Fast-Bounce Audio Processing Loop (Max CPU Throughput)
    while (samplesRendered < totalRenderSamples)
    {
        // Cancellation check
        if (cancelToken != nullptr && cancelToken->load(std::memory_order_relaxed))
        {
            writers.clear();
            for (const auto& path : result.generatedFiles)
            {
                juce::File(path).deleteFile();
            }
            result.success = false;
            result.errorMessage = "Render cancelled by user token.";
            renderProc.releaseResources();
            if (onProgress) onProgress(1.0f, "Render cancelled.");
            return result;
        }

        const int currentBlockSize = static_cast<int>(std::min<int64_t>(blockSize, totalRenderSamples - samplesRendered));
        juce::AudioBuffer<float> blockView(blockBuffer.getArrayOfWritePointers(), totalChannels, 0, currentBlockSize);
        blockView.clear();
        midiBuffer.clear();

        // Process exact currentBlockSize audio slice through isolated engine
        renderProc.processBlock(blockView, midiBuffer);

        // Optional Master Bus Limiting
        if (config.applyLimiter)
        {
            applyMasterLimiter(blockView, currentBlockSize);
        }

        // Write Master & Stems
        for (auto& entry : writers)
        {
            if (entry.channelOffset + 1 < blockView.getNumChannels())
            {
                const float* const* channelData = blockView.getArrayOfReadPointers() + entry.channelOffset;
                entry.writer->writeFromFloatArrays(channelData, 2, currentBlockSize);
            }
        }

        samplesRendered += currentBlockSize;
        blockCounter++;

        // Rate-Throttled Progress Update (every 32 blocks)
        if (onProgress && (blockCounter % 32 == 0 || samplesRendered >= totalRenderSamples))
        {
            const float progress = static_cast<float>(samplesRendered) / static_cast<float>(totalRenderSamples);
            onProgress(progress, "Rendering stems...");
        }
    }

    // 7. Flush Streams and Collect Metrics
    writers.clear(); // Flushes and closes all WAV file headers
    transport.stop();
    renderProc.releaseResources();

    const auto endTime = std::chrono::high_resolution_clock::now();
    const double elapsedSec = std::chrono::duration<double>(endTime - startTime).count();
    const double audioSec = static_cast<double>(totalRenderSamples) / sampleRate;
    const double speedRatio = audioSec / (elapsedSec > 0.00001 ? elapsedSec : 0.00001);

    result.success = true;
    result.renderDurationSeconds = elapsedSec;
    result.audioDurationSeconds = audioSec;
    result.realTimeSpeedRatio = speedRatio;
    result.totalSamplesRendered = samplesRendered;

    if (onProgress)
    {
        std::ostringstream ss;
        ss << "Render complete: " << std::fixed << std::setprecision(1) << speedRatio << "x real-time speed.";
        onProgress(1.0f, ss.str());
    }

    return result;
}

} // namespace DSGNRG::Export
