#pragma once

#include <string>
#include <vector>
#include <functional>
#include <atomic>
#include <memory>
#include <cstdint>

#include <JuceHeader.h>

class DSGNRGAudioProcessor;

namespace DSGNRG::Export
{

/**
 * Configuration parameters for offline project rendering.
 */
struct RenderConfig
{
    std::string outputDirectory;           // Target folder for exports
    std::string filenamePrefix{"session"}; // Base name (e.g. "my_song" -> "my_song_Master.wav")
    std::string masterOutputFilePath;      // Optional explicit path for master WAV
    double sampleRate{44100.0};            // 44100, 48000, 88200, 96000
    int bitDepth{24};                      // 16, 24, 32 (32 = float)
    int blockSize{512};                    // 256, 512, 1024
    int64_t startSample{0};                // Render start position
    int64_t endSample{0};                  // Render end position (0 = auto-calculate)
    double tailSeconds{1.5};               // Decay tail duration after arrangement end
    bool renderDiscreteStems{false};       // Export 8 separate stem files
    bool applyLimiter{true};               // Apply master brickwall ceiling (-0.1 dBFS)
};

/**
 * Result details returned upon render completion.
 */
struct RenderResult
{
    bool success{false};
    std::string errorMessage;
    double renderDurationSeconds{0.0};
    double audioDurationSeconds{0.0};
    double realTimeSpeedRatio{0.0};
    int64_t totalSamplesRendered{0};
    std::vector<std::string> generatedFiles;
};

/**
 * Headless, multi-threaded fast-bounce audio renderer.
 * Bounces arrangement and discrete stems in a single processing pass at 15x–44x real-time speed.
 */
class OfflineRenderer
{
public:
    using ProgressCallback = std::function<void(float progress, const std::string& status)>;

    OfflineRenderer() = delete;

    /**
     * Renders arrangement to disk at maximum CPU speed.
     *
     * @param processor Audio processor containing DSP synths and timeline sequence.
     * @param config Render configuration parameters.
     * @param cancelToken Atomic cancellation flag (checked per block).
     * @param onProgress Callback invoked periodically with progress (0.0 to 1.0) and status.
     * @return RenderResult with timing statistics and file list.
     */
    static RenderResult render(DSGNRGAudioProcessor& processor,
                               const RenderConfig& config,
                               std::atomic<bool>* cancelToken = nullptr,
                               ProgressCallback onProgress = nullptr);
};

} // namespace DSGNRG::Export
