/**
 * @file CliMain.cpp
 * @brief Standalone Headless CLI for DSGNRG Audio Engine (dsgnrg-cli)
 */

#include "dsgnrg_engine_c.h"
#include <iostream>
#include <string>
#include <vector>
#include <iomanip>
#include <chrono>
#include <cstdlib>

struct CliOptions {
    bool renderMaster = false;
    bool exportStems = false;
    std::string stemsDir = "";
    std::string outputFile = "master_bounce.wav";
    std::string projectFile = "";
    std::string genre = "neurofunk";
    std::string format = "wav24";
    double bpm = 174.0;
    int bars = 32;
    double sampleRate = 44100.0;
    int bitDepth = 24;
    bool showHelp = false;
};

static void printHelp(const char* progName) {
    std::cout << "DSGNRG DNB DAW & VST3 Headless CLI Engine (v2.0)\n\n"
              << "Usage: " << progName << " [OPTIONS]\n\n"
              << "Rendering Modes:\n"
              << "  --render                  Render arrangement to master WAV file\n"
              << "  --export-stems <dir>      Export 8 discrete multi-bus stems to directory\n\n"
              << "Audio & Project Options:\n"
              << "  --project <file>          Load project arrangement from JSON session file\n"
              << "  --output <file>           Output WAV file path (default: master_bounce.wav)\n"
              << "  --bpm <value>             Override arrangement tempo in BPM (default: 174.0)\n"
              << "  --bars <n>                Number of bars to render (default: 32)\n"
              << "  --genre <name>            Algorithmic style: neurofunk, liquid, jungle, jumpup (default: neurofunk)\n"
              << "  --sample-rate <hz>        Sample rate: 44100 or 48000 (default: 44100)\n"
              << "  --format <fmt>            Bit depth format: wav16, wav24, wav32f (default: wav24)\n"
              << "  -h, --help                Display this help screen\n\n"
              << "Examples:\n"
              << "  " << progName << " --render --bars 64 --bpm 174 --output ./bounce.wav\n"
              << "  " << progName << " --export-stems ./stems --bars 32 --sample-rate 48000\n";
}

static void cliProgressCallback(float progress, const char* message, void* userData) {
    (void)userData;
    const int barWidth = 40;
    int pos = static_cast<int>(barWidth * progress);
    pos = std::max(0, std::min(barWidth, pos));

    std::cout << "\r[";
    for (int i = 0; i < barWidth; ++i) {
        if (i < pos) std::cout << "=";
        else if (i == pos) std::cout << ">";
        else std::cout << " ";
    }
    std::cout << "] " << std::setw(3) << static_cast<int>(progress * 100.0f) << "% "
              << (message ? message : "") << std::flush;
}

int main(int argc, char* argv[]) {
    CliOptions opts;

    for (int i = 1; i < argc; ++i) {
        std::string arg = argv[i];
        if (arg == "--help" || arg == "-h") {
            opts.showHelp = true;
        } else if (arg == "--render") {
            opts.renderMaster = true;
        } else if (arg == "--export-stems") {
            opts.exportStems = true;
            if (i + 1 < argc && argv[i + 1][0] != '-') {
                opts.stemsDir = argv[++i];
            } else {
                std::cerr << "Error: --export-stems requires an output directory argument.\n";
                return 1;
            }
        } else if (arg == "--output") {
            if (i + 1 < argc) opts.outputFile = argv[++i];
        } else if (arg == "--project") {
            if (i + 1 < argc) opts.projectFile = argv[++i];
        } else if (arg == "--bpm") {
            if (i + 1 < argc) opts.bpm = std::atof(argv[++i]);
        } else if (arg == "--bars") {
            if (i + 1 < argc) opts.bars = std::atoi(argv[++i]);
        } else if (arg == "--genre") {
            if (i + 1 < argc) opts.genre = argv[++i];
        } else if (arg == "--sample-rate") {
            if (i + 1 < argc) opts.sampleRate = std::atof(argv[++i]);
        } else if (arg == "--format") {
            if (i + 1 < argc) {
                opts.format = argv[++i];
                if (opts.format == "wav16") opts.bitDepth = 16;
                else if (opts.format == "wav24") opts.bitDepth = 24;
                else if (opts.format == "wav32" || opts.format == "wav32f") opts.bitDepth = 32;
            }
        } else {
            std::cerr << "Unknown option: " << arg << "\n";
            printHelp(argv[0]);
            return 1;
        }
    }

    if (opts.showHelp || argc <= 1) {
        printHelp(argv[0]);
        return 0;
    }

    if (!opts.renderMaster && !opts.exportStems) {
        std::cerr << "Error: Please specify either --render or --export-stems.\n";
        return 1;
    }

    std::cout << ">>> Initializing DSGNRG Headless Audio Engine...\n";
    dsgnrg_engine_t* engine = dsgnrg_engine_create();
    if (!engine) {
        std::cerr << "Fatal Error: Failed to allocate DSGNRG engine instance.\n";
        return 2;
    }

    dsgnrg_status_t status = dsgnrg_engine_init(engine, opts.sampleRate, 512);
    if (status != DSGNRG_OK) {
        std::cerr << "Fatal Error: Engine initialization failed (" << dsgnrg_status_to_string(status) << ")\n";
        dsgnrg_engine_destroy(engine);
        return 2;
    }

    dsgnrg_engine_set_bpm(engine, opts.bpm);

    if (!opts.projectFile.empty()) {
        std::cout << ">>> Loading project file: " << opts.projectFile << "\n";
        status = dsgnrg_engine_load_project_file(engine, opts.projectFile.c_str());
        if (status != DSGNRG_OK) {
            std::cerr << "Warning: Could not load project (" << dsgnrg_status_to_string(status) << "), using algorithmic defaults.\n";
        }
    }

    // Calculate sample length from bars and BPM
    // 4 beats per bar, 60.0 / bpm seconds per beat
    double seconds = (opts.bars * 4.0 * (60.0 / opts.bpm));
    int64_t totalSamples = static_cast<int64_t>(seconds * opts.sampleRate);

    std::cout << ">>> Configuration: " << opts.bars << " bars @ " << opts.bpm << " BPM (" 
              << std::fixed << std::setprecision(2) << seconds << "s, " 
              << totalSamples << " samples, " << opts.sampleRate << " Hz, " << opts.bitDepth << "-bit)\n";

    auto startTime = std::chrono::high_resolution_clock::now();

    if (opts.renderMaster) {
        std::cout << ">>> Bouncing Master WAV -> " << opts.outputFile << "\n";
        status = dsgnrg_engine_export_wav(engine, opts.outputFile.c_str(), 
                                         opts.sampleRate, opts.bitDepth, 
                                         totalSamples, cliProgressCallback, nullptr);
        std::cout << "\n";
        if (status != DSGNRG_OK) {
            std::cerr << "Error: Master WAV bounce failed (" << dsgnrg_status_to_string(status) << ")\n";
            dsgnrg_engine_destroy(engine);
            return 3;
        }
    }

    if (opts.exportStems) {
        std::cout << ">>> Exporting 8 Multi-Bus Stems -> " << opts.stemsDir << "\n";
        status = dsgnrg_engine_export_stems(engine, opts.stemsDir.c_str(), 
                                           opts.sampleRate, opts.bitDepth, 
                                           totalSamples, cliProgressCallback, nullptr);
        std::cout << "\n";
        if (status != DSGNRG_OK) {
            std::cerr << "Error: Stem export failed (" << dsgnrg_status_to_string(status) << ")\n";
            dsgnrg_engine_destroy(engine);
            return 3;
        }
    }

    auto endTime = std::chrono::high_resolution_clock::now();
    double elapsedSec = std::chrono::duration<double>(endTime - startTime).count();
    double speedMultiplier = (elapsedSec > 0.0) ? (seconds / elapsedSec) : 0.0;

    std::cout << ">>> Export Completed Successfully in " << std::fixed << std::setprecision(2) 
              << elapsedSec << "s (" << speedMultiplier << "x real-time speed).\n";

    dsgnrg_engine_destroy(engine);
    return 0;
}
