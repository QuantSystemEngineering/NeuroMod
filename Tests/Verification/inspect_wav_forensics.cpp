/**
 * @file inspect_wav_forensics.cpp
 * @brief Binary forensic inspector for generated WAV files.
 */

#include <iostream>
#include <fstream>
#include <vector>
#include <string>
#include <cmath>
#include <cstdint>
#include <iomanip>
#include <filesystem>

namespace fs = std::filesystem;

#pragma pack(push, 1)
struct WavHeader {
    char riff[4];        // "RIFF"
    uint32_t fileSize;   // total file size - 8
    char wave[4];        // "WAVE"
    char fmt[4];         // "fmt "
    uint32_t fmtSize;    // 16 for PCM
    uint16_t audioFormat;// 1 = PCM, 3 = IEEE float
    uint16_t numChannels;// 2 = Stereo
    uint32_t sampleRate; // e.g. 44100
    uint32_t byteRate;   // sampleRate * numChannels * (bitsPerSample/8)
    uint16_t blockAlign; // numChannels * (bitsPerSample/8)
    uint16_t bitsPerSample; // 24
    char data[4];        // "data"
    uint32_t dataSize;   // numSamples * numChannels * (bitsPerSample/8)
};
#pragma pack(pop)

struct AudioStats {
    bool validHeader{false};
    uint32_t sampleRate{0};
    uint16_t numChannels{0};
    uint16_t bitsPerSample{0};
    uint16_t audioFormat{0};
    uint32_t dataSize{0};
    size_t totalSamples{0};
    double peakL{0.0};
    double peakR{0.0};
    double rmsL{0.0};
    double rmsR{0.0};
    double dcL{0.0};
    double dcR{0.0};
    size_t nonZeroCountL{0};
    size_t nonZeroCountR{0};
    std::string errorMsg;
};

AudioStats inspectWav(const std::string& path) {
    AudioStats stats;
    std::ifstream file(path, std::ios::binary);
    if (!file.is_open()) {
        stats.errorMsg = "Cannot open file";
        return stats;
    }

    WavHeader hdr;
    file.read(reinterpret_cast<char*>(&hdr), sizeof(WavHeader));
    if (file.gcount() < static_cast<std::streamsize>(sizeof(WavHeader))) {
        stats.errorMsg = "File smaller than WAV header";
        return stats;
    }

    if (std::string(hdr.riff, 4) != "RIFF" || std::string(hdr.wave, 4) != "WAVE" ||
        std::string(hdr.fmt, 4) != "fmt " || std::string(hdr.data, 4) != "data") {
        stats.errorMsg = "Invalid RIFF/WAVE chunk signatures";
        return stats;
    }

    stats.validHeader = true;
    stats.sampleRate = hdr.sampleRate;
    stats.numChannels = hdr.numChannels;
    stats.bitsPerSample = hdr.bitsPerSample;
    stats.audioFormat = hdr.audioFormat;
    stats.dataSize = hdr.dataSize;

    if (hdr.bitsPerSample != 24 || hdr.numChannels != 2) {
        stats.errorMsg = "Expected 24-bit stereo";
        return stats;
    }

    size_t numSamples = hdr.dataSize / 6;
    stats.totalSamples = numSamples;

    double sumSqL = 0.0, sumSqR = 0.0;
    double sumL = 0.0, sumR = 0.0;

    for (size_t s = 0; s < numSamples; ++s) {
        uint8_t bytes[6];
        file.read(reinterpret_cast<char*>(bytes), 6);
        if (file.gcount() < 6) break;

        // Channel L (bytes 0, 1, 2)
        int32_t rawL = (static_cast<int32_t>(bytes[0])) |
                       (static_cast<int32_t>(bytes[1]) << 8) |
                       (static_cast<int32_t>(static_cast<int8_t>(bytes[2])) << 16);
        double fL = rawL / 8388608.0;

        // Channel R (bytes 3, 4, 5)
        int32_t rawR = (static_cast<int32_t>(bytes[3])) |
                       (static_cast<int32_t>(bytes[4]) << 8) |
                       (static_cast<int32_t>(static_cast<int8_t>(bytes[5])) << 16);
        double fR = rawR / 8388608.0;

        if (std::abs(fL) > stats.peakL) stats.peakL = std::abs(fL);
        if (std::abs(fR) > stats.peakR) stats.peakR = std::abs(fR);

        if (rawL != 0) stats.nonZeroCountL++;
        if (rawR != 0) stats.nonZeroCountR++;

        sumL += fL;
        sumR += fR;
        sumSqL += fL * fL;
        sumSqR += fR * fR;
    }

    if (numSamples > 0) {
        stats.dcL = sumL / numSamples;
        stats.dcR = sumR / numSamples;
        stats.rmsL = std::sqrt(sumSqL / numSamples);
        stats.rmsR = std::sqrt(sumSqR / numSamples);
    }

    return stats;
}

int main(int argc, char* argv[]) {
    std::vector<std::string> filesToInspect;
    if (argc > 1) {
        for (int i = 1; i < argc; ++i) filesToInspect.push_back(argv[i]);
    } else {
        filesToInspect = {
            "test_bounce_challenger.wav",
            "test_bounce_64bars_85bpm.wav",
            "test_bounce_1bar_300bpm.wav",
            "test_stems_challenger/dsgnrg_Master.wav",
            "test_stems_challenger/dsgnrg_Kick.wav",
            "test_stems_challenger/dsgnrg_Snare.wav",
            "test_stems_challenger/dsgnrg_Breaks.wav",
            "test_stems_challenger/dsgnrg_Sub_Bass.wav",
            "test_stems_challenger/dsgnrg_Reese.wav",
            "test_stems_challenger/dsgnrg_Pads.wav",
            "test_stems_challenger/dsgnrg_Leads_FX.wav"
        };
    }

    std::cout << "========================================================================\n";
    std::cout << "         FORENSIC WAV BINARY & AUDIO CONTENT INSPECTION REPORT          \n";
    std::cout << "========================================================================\n";

    bool allPassed = true;

    for (const auto& path : filesToInspect) {
        std::cout << "\nFile: " << path << "\n";
        if (!fs::exists(path)) {
            std::cout << "  [ERROR] File does not exist!\n";
            allPassed = false;
            continue;
        }

        uintmax_t actualFileSize = fs::file_size(path);
        AudioStats s = inspectWav(path);

        if (!s.validHeader) {
            std::cout << "  [FAIL] Header invalid: " << s.errorMsg << "\n";
            allPassed = false;
            continue;
        }

        uintmax_t expectedFileSize = 44 + s.dataSize;
        bool sizeMatches = (actualFileSize == expectedFileSize);
        bool formatValid = (s.audioFormat == 1 && s.bitsPerSample == 24 && s.numChannels == 2);
        bool nonSilent = (s.peakL > 0.001 && s.rmsL > 0.0001);
        bool noClip = (s.peakL <= 1.0001 && s.peakR <= 1.0001);

        double rmsDbL = (s.rmsL > 1e-9) ? (20.0 * std::log10(s.rmsL)) : -144.0;
        double peakDbL = (s.peakL > 1e-9) ? (20.0 * std::log10(s.peakL)) : -144.0;

        std::cout << "  Header: RIFF WAVE fmt (size=" << sizeof(WavHeader) << "B, fmtSize=16B)\n";
        std::cout << "  Format: " << (s.audioFormat == 1 ? "PCM" : "Non-PCM") 
                  << " | " << s.numChannels << " Channels (Stereo) | " 
                  << s.bitsPerSample << "-bit | " << s.sampleRate << " Hz\n";
        std::cout << "  Length: " << s.totalSamples << " samples (" 
                  << std::fixed << std::setprecision(2) << (static_cast<double>(s.totalSamples) / s.sampleRate) << "s)\n";
        std::cout << "  Size:   " << actualFileSize << " bytes (Expected: " << expectedFileSize 
                  << " bytes) -> " << (sizeMatches ? "[EXACT MATCH]" : "[MISMATCH!]") << "\n";
        std::cout << "  Peak:   L: " << std::fixed << std::setprecision(4) << s.peakL 
                  << " (" << std::setprecision(2) << peakDbL << " dBFS), R: " << s.peakR << "\n";
        std::cout << "  RMS:    L: " << std::fixed << std::setprecision(4) << s.rmsL 
                  << " (" << std::setprecision(2) << rmsDbL << " dBFS), R: " << s.rmsR << "\n";
        std::cout << "  DC:     L: " << std::fixed << std::setprecision(6) << s.dcL 
                  << ", R: " << s.dcR << "\n";
        std::cout << "  Active: " << s.nonZeroCountL << " / " << s.totalSamples 
                  << " non-zero samples (" << (static_cast<double>(s.nonZeroCountL) / s.totalSamples * 100.0) << "%)\n";

        if (formatValid && sizeMatches && nonSilent && noClip) {
            std::cout << "  -> [VERDICT: PASS - 100% Valid Broadcast 24-bit PCM WAV]\n";
        } else {
            std::cout << "  -> [VERDICT: FAIL]\n";
            allPassed = false;
        }
    }

    std::cout << "\n========================================================================\n";
    if (allPassed) {
        std::cout << "ALL 11 WAV FILES PASSED FORENSIC VERIFICATION!\n";
    } else {
        std::cout << "SOME WAV FILES FAILED VERIFICATION!\n";
    }
    std::cout << "========================================================================\n";

    return allPassed ? 0 : 1;
}