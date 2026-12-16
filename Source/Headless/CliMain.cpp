/**
 * @file CliMain.cpp
 * @brief Standalone Headless CLI & JSON-RPC Daemon for NeuroMod / DSGNRG Audio Engine (dsgnrg-cli)
 */

#include "dsgnrg_engine_c.h"
#include "HeadlessDaemon.h"
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdlib>
#include <iomanip>
#include <iostream>
#include <numeric>
#include <string>
#include <vector>

struct CliOptions
{
    bool renderMaster = false;
    bool exportStems = false;
    bool exportMidi = false;
    bool generate = false;
    bool perfTest = false;
    bool daemonMode = false;
    bool rpcStdio = false;
    bool printStatus = false;
    std::string stemsDir;
    std::string midiOutputFile;
    std::string outputFile = "master_bounce.wav";
    std::string projectFile;
    std::string breakFile;
    std::string genre = "neurofunk";
    std::string format = "wav24";
    std::string daemonHost = "127.0.0.1";
    int daemonPort = 7890;
    double bpm = 174.0;
    int bars = 32;
    int rootKey = -1;
    float complexity = -1.0f;
    float swing = -1.0f;
    double sampleRate = 44100.0;
    int bitDepth = 24;
    bool showHelp = false;
};

static int parseKeyArgument(const std::string& arg)
{
    if (arg == "C" || arg == "c") return 0;
    if (arg == "C#" || arg == "Db" || arg == "c#" || arg == "db") return 1;
    if (arg == "D" || arg == "d") return 2;
    if (arg == "D#" || arg == "Eb" || arg == "d#" || arg == "eb") return 3;
    if (arg == "E" || arg == "e") return 4;
    if (arg == "F" || arg == "f") return 5;
    if (arg == "F#" || arg == "Gb" || arg == "f#" || arg == "gb") return 6;
    if (arg == "G" || arg == "g") return 7;
    if (arg == "G#" || arg == "Ab" || arg == "g#" || arg == "ab") return 8;
    if (arg == "A" || arg == "a") return 9;
    if (arg == "A#" || arg == "Bb" || arg == "a#" || arg == "bb") return 10;
    if (arg == "B" || arg == "b") return 11;
    return std::atoi(arg.c_str());
}

static void printHelp(const char* progName)
{
    std::cout << "NeuroMod DNB DAW & VST3 Headless CLI & Daemon Engine (v2.0)\n\n"
              << "Usage: " << progName << " [OPTIONS]\n\n"
              << "Execution & Rendering Modes:\n"
              << "  --generate                Generate algorithmic multi-track DNB composition\n"
              << "  --render                  Render arrangement to master WAV file\n"
              << "  --export-wav <file>       Render arrangement to master WAV at <file>\n"
              << "  --export-stems <dir>      Export 8 discrete multi-bus WAV stems to directory\n"
              << "  --export-midi <file>      Export multi-track Type-1 Standard MIDI File (.mid)\n"
              << "  --daemon                  Run headless JSON-RPC 2.0 TCP daemon server\n"
              << "  --rpc-stdio               Run headless JSON-RPC 2.0 loop over stdin/stdout\n"
              << "  --status                  Print engine JSON status and exit\n"
              << "  --perf-test               Run 1000-block (64-sample @ 48kHz) RT DSP benchmark\n\n"
              << "Audio, Project & Daemon Options:\n"
              << "  --project <file>          Load project arrangement from JSON session file\n"
              << "  --load-break <file>       Stream & slice a breakbeat WAV/AIFF/FLAC into BreakSlicer Pro\n"
              << "  --output <file>           Output WAV file path (default: master_bounce.wav)\n"
              << "  --bpm <value>             Arrangement tempo in BPM (default: 174.0)\n"
              << "  --bars <n>                Number of bars to generate/render (default: 32)\n"
              << "  --genre <name>            Style: neurofunk, liquid, jungle, jumpup, halftime\n"
              << "  --key <name|0-11>         Root key (e.g. F, C#, or 0..11)\n"
              << "  --complexity <0..1>       Pattern complexity (0.0 to 1.0)\n"
              << "  --swing <50..75>          Amen groove swing percentage (50.0 to 75.0)\n"
              << "  --sample-rate <hz>        Sample rate: 44100, 48000, 88200, 96000 (default: 44100)\n"
              << "  --format <fmt>            Bit depth format: wav16, wav24, wav32f (default: wav24)\n"
              << "  --host <addr>             Daemon bind address (default: 127.0.0.1)\n"
              << "  --port <port>             Daemon TCP port (default: 7890)\n"
              << "  -h, --help                Display this help screen\n\n"
              << "Examples:\n"
              << "  " << progName << " --generate --genre neurofunk --bars 16 --export-midi ./out.mid --export-wav ./out.wav\n"
              << "  " << progName << " --load-break ./amen.wav --export-stems ./stems --bars 32 --sample-rate 48000\n"
              << "  " << progName << " --daemon --port 7890\n";
}

static void cliProgressCallback(float progress, const char* message, void* userData)
{
    (void)userData;
    const int barWidth = 40;
    int pos = static_cast<int>(barWidth * progress);
    pos = std::max(0, std::min(barWidth, pos));

    std::cout << "\r[";
    for (int i = 0; i < barWidth; ++i)
    {
        if (i < pos) std::cout << "=";
        else if (i == pos) std::cout << ">";
        else std::cout << " ";
    }
    std::cout << "] " << std::setw(3) << static_cast<int>(progress * 100.0f) << "% "
              << (message ? message : "") << std::flush;
}

int main(int argc, char* argv[])
{
    CliOptions opts;

    for (int i = 1; i < argc; ++i)
    {
        std::string arg = argv[i];
        if (arg == "--help" || arg == "-h") {
            opts.showHelp = true;
        } else if (arg == "--perf-test") {
            opts.perfTest = true;
        } else if (arg == "--generate") {
            opts.generate = true;
        } else if (arg == "--render") {
            opts.renderMaster = true;
        } else if (arg == "--daemon") {
            opts.daemonMode = true;
        } else if (arg == "--rpc-stdio") {
            opts.rpcStdio = true;
        } else if (arg == "--status") {
            opts.printStatus = true;
        } else if (arg == "--export-wav") {
            opts.renderMaster = true;
            if (i + 1 < argc && argv[i + 1][0] != '-') {
                opts.outputFile = argv[++i];
            } else {
                std::cerr << "Error: --export-wav requires a file path argument.\n";
                return 1;
            }
        } else if (arg == "--export-midi") {
            opts.exportMidi = true;
            if (i + 1 < argc && argv[i + 1][0] != '-') {
                opts.midiOutputFile = argv[++i];
            } else {
                std::cerr << "Error: --export-midi requires an output .mid file path.\n";
                return 1;
            }
        } else if (arg == "--export-stems") {
            opts.exportStems = true;
            if (i + 1 < argc && argv[i + 1][0] != '-') {
                opts.stemsDir = argv[++i];
            } else {
                std::cerr << "Error: --export-stems requires an output directory argument.\n";
                return 1;
            }
        } else if (arg == "--output") {
            if (i + 1 < argc && argv[i + 1][0] != '-') {
                opts.outputFile = argv[++i];
            } else {
                std::cerr << "Error: --output requires a file path argument.\n";
                return 1;
            }
        } else if (arg == "--project") {
            if (i + 1 < argc && argv[i + 1][0] != '-') {
                opts.projectFile = argv[++i];
            } else {
                std::cerr << "Error: --project requires a file path argument.\n";
                return 1;
            }
        } else if (arg == "--load-break") {
            if (i + 1 < argc && argv[i + 1][0] != '-') {
                opts.breakFile = argv[++i];
            } else {
                std::cerr << "Error: --load-break requires an audio file path argument.\n";
                return 1;
            }
        } else if (arg == "--bpm") {
            if (i + 1 < argc && argv[i + 1][0] != '-') {
                opts.bpm = std::atof(argv[++i]);
            } else {
                std::cerr << "Error: --bpm requires a numeric argument.\n";
                return 1;
            }
        } else if (arg == "--bars") {
            if (i + 1 < argc && argv[i + 1][0] != '-') {
                opts.bars = std::atoi(argv[++i]);
            } else {
                std::cerr << "Error: --bars requires an integer argument.\n";
                return 1;
            }
        } else if (arg == "--genre") {
            if (i + 1 < argc && argv[i + 1][0] != '-') {
                opts.genre = argv[++i];
            } else {
                std::cerr << "Error: --genre requires a style name.\n";
                return 1;
            }
        } else if (arg == "--key") {
            if (i + 1 < argc && argv[i + 1][0] != '-') {
                opts.rootKey = parseKeyArgument(argv[++i]);
            } else {
                std::cerr << "Error: --key requires a root key name or index (0-11).\n";
                return 1;
            }
        } else if (arg == "--complexity") {
            if (i + 1 < argc && argv[i + 1][0] != '-') {
                opts.complexity = static_cast<float>(std::atof(argv[++i]));
            } else {
                std::cerr << "Error: --complexity requires a float (0.0..1.0).\n";
                return 1;
            }
        } else if (arg == "--swing") {
            if (i + 1 < argc && argv[i + 1][0] != '-') {
                opts.swing = static_cast<float>(std::atof(argv[++i]));
            } else {
                std::cerr << "Error: --swing requires a float (50.0..75.0).\n";
                return 1;
            }
        } else if (arg == "--host") {
            if (i + 1 < argc && argv[i + 1][0] != '-') {
                opts.daemonHost = argv[++i];
            } else {
                std::cerr << "Error: --host requires an IP or hostname.\n";
                return 1;
            }
        } else if (arg == "--port") {
            if (i + 1 < argc && argv[i + 1][0] != '-') {
                opts.daemonPort = std::atoi(argv[++i]);
            } else {
                std::cerr << "Error: --port requires a TCP port number.\n";
                return 1;
            }
        } else if (arg == "--sample-rate") {
            if (i + 1 < argc && argv[i + 1][0] != '-') {
                opts.sampleRate = std::atof(argv[++i]);
            } else {
                std::cerr << "Error: --sample-rate requires a sample rate value.\n";
                return 1;
            }
        } else if (arg == "--format") {
            if (i + 1 < argc && argv[i + 1][0] != '-') {
                opts.format = argv[++i];
                if (opts.format == "wav16") opts.bitDepth = 16;
                else if (opts.format == "wav24") opts.bitDepth = 24;
                else if (opts.format == "wav32" || opts.format == "wav32f") opts.bitDepth = 32;
            } else {
                std::cerr << "Error: --format requires a format argument (wav16, wav24, wav32f).\n";
                return 1;
            }
        } else {
            std::cerr << "Unknown option: " << arg << "\n";
            printHelp(argv[0]);
            return 1;
        }
    }

    if (opts.showHelp || argc <= 1)
    {
        printHelp(argv[0]);
        return 0;
    }

    if (opts.bpm <= 20.0 || opts.bpm > 999.0)
    {
        std::cerr << "Error: BPM must be between 20.0 and 999.0.\n";
        return 1;
    }

    if (opts.bars <= 0)
    {
        std::cerr << "Error: Bars must be greater than 0.\n";
        return 1;
    }

    if (!opts.renderMaster && !opts.exportStems && !opts.exportMidi &&
        !opts.perfTest && !opts.daemonMode && !opts.rpcStdio && !opts.printStatus && !opts.generate)
    {
        std::cerr << "Error: Please specify a mode (--generate, --render, --export-stems, --export-midi, --daemon, --rpc-stdio, --status, or --perf-test).\n";
        return 1;
    }

    if (opts.perfTest)
    {
        constexpr double kBenchSr = 48000.0;
        constexpr uint32_t kBlockSize = 64;
        constexpr int kWarmupBlocks = 100;
        constexpr int kBenchBlocks = 1000;

        dsgnrg_engine_t* engine = dsgnrg_engine_create();
        if (!engine)
        {
            std::cerr << "Fatal Error: Failed to create engine for perf test.\n";
            return 2;
        }
        if (dsgnrg_engine_init(engine, kBenchSr, kBlockSize) != DSGNRG_OK)
        {
            std::cerr << "Fatal Error: Engine init failed for perf test.\n";
            dsgnrg_engine_destroy(engine);
            return 2;
        }
        dsgnrg_engine_set_bpm(engine, 174.0);
        dsgnrg_engine_play(engine);

        std::vector<float> ch0(kBlockSize, 0.0f);
        std::vector<float> ch1(kBlockSize, 0.0f);
        float* ptrs[2] = { ch0.data(), ch1.data() };

        dsgnrg_engine_send_note_on(engine, 10, 36, 0.95f, 0);
        float drumPeak = 0.0f;
        for (int b = 0; b < 32; ++b)
        {
            std::fill(ch0.begin(), ch0.end(), 0.0f);
            std::fill(ch1.begin(), ch1.end(), 0.0f);
            if (dsgnrg_engine_render_block(engine, ptrs, 2, kBlockSize) != DSGNRG_OK)
            {
                std::cerr << "Fatal Error: render_block failed during drum test.\n";
                dsgnrg_engine_destroy(engine);
                return 3;
            }
            for (uint32_t s = 0; s < kBlockSize; ++s)
                drumPeak = std::max(drumPeak, std::max(std::abs(ch0[s]), std::abs(ch1[s])));
        }

        dsgnrg_engine_send_note_on(engine, 1, 36, 0.9f, 0);
        dsgnrg_engine_send_note_on(engine, 2, 36, 0.9f, 0);
        dsgnrg_engine_send_note_on(engine, 3, 48, 0.8f, 0);
        dsgnrg_engine_send_note_on(engine, 3, 55, 0.8f, 0);
        dsgnrg_engine_send_note_on(engine, 3, 60, 0.8f, 0);
        dsgnrg_engine_send_note_on(engine, 10, 36, 0.95f, 0);
        dsgnrg_engine_send_note_on(engine, 10, 38, 0.85f, 16);
        dsgnrg_engine_send_note_on(engine, 10, 42, 0.75f, 32);

        for (int b = 0; b < kWarmupBlocks; ++b)
        {
            std::fill(ch0.begin(), ch0.end(), 0.0f);
            std::fill(ch1.begin(), ch1.end(), 0.0f);
            dsgnrg_engine_render_block(engine, ptrs, 2, kBlockSize);
        }

        double totalMs = 0.0;
        double maxMs = 0.0;
        float mixPeak = 0.0f;
        for (int b = 0; b < kBenchBlocks; ++b)
        {
            if ((b & 63) == 0)
            {
                dsgnrg_engine_send_note_on(engine, 10, 36, 0.95f, 0);
                dsgnrg_engine_send_note_on(engine, 10, 42, 0.75f, 32);
            }
            std::fill(ch0.begin(), ch0.end(), 0.0f);
            std::fill(ch1.begin(), ch1.end(), 0.0f);
            const auto t0 = std::chrono::high_resolution_clock::now();
            const auto st = dsgnrg_engine_render_block(engine, ptrs, 2, kBlockSize);
            const auto t1 = std::chrono::high_resolution_clock::now();
            if (st != DSGNRG_OK)
            {
                std::cerr << "Fatal Error: render_block failed in perf benchmark.\n";
                dsgnrg_engine_destroy(engine);
                return 3;
            }
            const double dtMs = std::chrono::duration<double, std::milli>(t1 - t0).count();
            totalMs += dtMs;
            if (dtMs > maxMs) maxMs = dtMs;
            for (uint32_t s = 0; s < kBlockSize; ++s)
                mixPeak = std::max(mixPeak, std::max(std::abs(ch0[s]), std::abs(ch1[s])));
        }

        const double meanMs = totalMs / static_cast<double>(kBenchBlocks);
        const double blockBudgetMs = (static_cast<double>(kBlockSize) / kBenchSr) * 1000.0;
        const double rtRatio = (meanMs > 0.0) ? (blockBudgetMs / meanMs) : 0.0;

        std::cout << std::fixed << std::setprecision(4)
                  << ">>> NeuroMod Perf Benchmark (" << kBenchBlocks << " blocks x " << kBlockSize
                  << " samples @ " << static_cast<int>(kBenchSr) << " Hz)\n"
                  << "    Drum Peak (Ch 10 Note 36): " << drumPeak << "\n"
                  << "    Full Mix Peak:             " << mixPeak << "\n"
                  << "    Mean Block Time:           " << meanMs << " ms (budget " << blockBudgetMs << " ms)\n"
                  << "    Max Block Time:            " << maxMs << " ms\n"
                  << "    Real-Time Speedup:         " << std::setprecision(2) << rtRatio << "x\n";

        dsgnrg_engine_destroy(engine);
        if (drumPeak <= 0.01f)
        {
            std::cerr << "FAIL: Drum Peak (" << drumPeak << ") <= 0.01\n";
            return 4;
        }
        if (meanMs >= 0.25)
        {
            std::cerr << "FAIL: Mean block time (" << meanMs << " ms) >= 0.25 ms threshold\n";
            return 5;
        }
        std::cout << ">>> PERF TEST PASSED\n";
        return 0;
    }

    dsgnrg_engine_t* engine = dsgnrg_engine_create();
    if (!engine)
    {
        std::cerr << "Fatal Error: Failed to allocate DSGNRG engine instance.\n";
        return 2;
    }

    dsgnrg_status_t status = dsgnrg_engine_init(engine, opts.sampleRate, 512);
    if (status != DSGNRG_OK)
    {
        std::cerr << "Fatal Error: Engine initialization failed (" << dsgnrg_status_to_string(status) << ")\n";
        dsgnrg_engine_destroy(engine);
        return 2;
    }

    dsgnrg_engine_set_bpm(engine, opts.bpm);
    dsgnrg_engine_set_genre(engine, opts.genre.c_str());
    if (opts.rootKey >= 0)
        dsgnrg_engine_set_parameter(engine, "rootKey", static_cast<float>(opts.rootKey % 12));
    if (opts.complexity >= 0.0f)
        dsgnrg_engine_set_parameter(engine, "complexity", opts.complexity);
    if (opts.swing >= 50.0f)
        dsgnrg_engine_set_parameter(engine, "swing", opts.swing);

    if (!opts.breakFile.empty())
    {
        status = dsgnrg_engine_load_break_file(engine, opts.breakFile.c_str());
        if (status != DSGNRG_OK)
        {
            std::cerr << "Error: Failed to load break sample '" << opts.breakFile
                      << "' (" << dsgnrg_status_to_string(status) << ")\n";
            dsgnrg_engine_destroy(engine);
            return 3;
        }
    }

    if (opts.printStatus)
    {
        char statusBuf[4096] = {};
        if (dsgnrg_engine_get_status_json(engine, statusBuf, sizeof(statusBuf)) == DSGNRG_OK)
            std::cout << statusBuf << "\n";
        dsgnrg_engine_destroy(engine);
        return 0;
    }

    if (opts.rpcStdio)
    {
        DSGNRG::Headless::HeadlessDaemon daemon(engine);
        const int rc = daemon.runStdioLoop();
        dsgnrg_engine_destroy(engine);
        return rc;
    }

    if (opts.daemonMode)
    {
        DSGNRG::Headless::HeadlessDaemon daemon(engine);
        const int rc = daemon.runTcpServer(opts.daemonHost, opts.daemonPort);
        dsgnrg_engine_destroy(engine);
        return rc;
    }

    std::cout << ">>> Initializing DSGNRG Headless Audio Engine (genre=" << opts.genre << ")...\n";

    if (!opts.projectFile.empty())
    {
        std::cout << ">>> Loading project file: " << opts.projectFile << "\n";
        status = dsgnrg_engine_load_project_file(engine, opts.projectFile.c_str());
        if (status != DSGNRG_OK)
        {
            std::cerr << "Warning: Could not load project (" << dsgnrg_status_to_string(status)
                      << "), using algorithmic defaults.\n";
            dsgnrg_engine_trigger_composition(engine);
        }
    }
    else
    {
        dsgnrg_engine_trigger_composition(engine);
    }

    const double seconds = (opts.bars * 4.0 * (60.0 / opts.bpm));
    const int64_t totalSamples = static_cast<int64_t>(seconds * opts.sampleRate);

    std::cout << ">>> Configuration: " << opts.bars << " bars @ " << opts.bpm << " BPM ("
              << std::fixed << std::setprecision(2) << seconds << "s, "
              << totalSamples << " samples, " << opts.sampleRate << " Hz, " << opts.bitDepth << "-bit)\n";

    const auto startTime = std::chrono::high_resolution_clock::now();

    if (opts.exportMidi)
    {
        std::cout << ">>> Exporting Multi-Track MIDI -> " << opts.midiOutputFile << "\n";
        status = dsgnrg_engine_export_midi(engine, opts.midiOutputFile.c_str(), opts.bars);
        if (status != DSGNRG_OK)
        {
            std::cerr << "Error: MIDI export failed (" << dsgnrg_status_to_string(status) << ")\n";
            dsgnrg_engine_destroy(engine);
            return 3;
        }
    }

    if (opts.renderMaster)
    {
        std::cout << ">>> Bouncing Master WAV -> " << opts.outputFile << "\n";
        status = dsgnrg_engine_export_wav(engine, opts.outputFile.c_str(),
                                          opts.sampleRate, opts.bitDepth,
                                          totalSamples, cliProgressCallback, nullptr);
        std::cout << "\n";
        if (status != DSGNRG_OK)
        {
            std::cerr << "Error: Master WAV bounce failed (" << dsgnrg_status_to_string(status) << ")\n";
            dsgnrg_engine_destroy(engine);
            return 3;
        }
    }

    if (opts.exportStems)
    {
        std::cout << ">>> Exporting 8 Multi-Bus Stems -> " << opts.stemsDir << "\n";
        status = dsgnrg_engine_export_stems(engine, opts.stemsDir.c_str(),
                                            opts.sampleRate, opts.bitDepth,
                                            totalSamples, cliProgressCallback, nullptr);
        std::cout << "\n";
        if (status != DSGNRG_OK)
        {
            std::cerr << "Error: Stem export failed (" << dsgnrg_status_to_string(status) << ")\n";
            dsgnrg_engine_destroy(engine);
            return 3;
        }
    }

    const auto endTime = std::chrono::high_resolution_clock::now();
    const double elapsedSec = std::chrono::duration<double>(endTime - startTime).count();
    const double speedMultiplier = (elapsedSec > 0.0) ? (seconds / elapsedSec) : 0.0;

    std::cout << ">>> Completed Successfully in " << std::fixed << std::setprecision(2)
              << elapsedSec << "s (" << speedMultiplier << "x real-time speed).\n";

    dsgnrg_engine_destroy(engine);
    return 0;
}
