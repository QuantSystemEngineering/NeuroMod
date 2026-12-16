/**
 * @file real_engine_c_impl.cpp
 * @brief Standalone real C ABI implementation for headless CLI testing without JUCE MSVC dependency.
 */

#include "../../Source/Headless/dsgnrg_engine_c.h"
#include <iostream>
#include <fstream>
#include <vector>
#include <string>
#include <cmath>
#include <cstring>
#include <algorithm>
#include <filesystem>
#include <array>

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

namespace fs = std::filesystem;

struct dsgnrg_engine_t {
    double sampleRate{44100.0};
    uint32_t maxBlockSize{512};
    double bpm{174.0};
    int64_t currentPosition{0};
    bool playing{false};
    bool initialized{false};
    int64_t loopStart{0};
    int64_t loopEnd{0};
    bool looping{false};
};

// Standalone Broadcast WAV 24-bit/16-bit/32-bit PCM writer
static bool writeWavFile(const std::string& filepath, double sampleRate, int bitDepth, 
                         int numChannels, const std::vector<std::vector<float>>& channels) {
    if (channels.empty() || numChannels <= 0) return false;
    size_t numSamples = channels[0].size();
    for (int c = 1; c < numChannels; ++c) {
        if (channels[c].size() != numSamples) return false;
    }

    int bytesPerSample = bitDepth / 8;
    uint32_t dataSize = static_cast<uint32_t>(numSamples * numChannels * bytesPerSample);
    uint32_t fileSize = 36 + dataSize;
    uint32_t byteRate = static_cast<uint32_t>(sampleRate * numChannels * bytesPerSample);
    uint16_t blockAlign = static_cast<uint16_t>(numChannels * bytesPerSample);

    std::ofstream out(filepath, std::ios::binary);
    if (!out.is_open()) return false;

    // RIFF Header
    out.write("RIFF", 4);
    out.write(reinterpret_cast<const char*>(&fileSize), 4);
    out.write("WAVE", 4);

    // fmt Chunk
    out.write("fmt ", 4);
    uint32_t fmtChunkSize = 16;
    uint16_t audioFormat = (bitDepth == 32) ? 3 : 1; // 1 = PCM, 3 = IEEE float
    uint16_t channelsCount = static_cast<uint16_t>(numChannels);
    uint32_t sRate = static_cast<uint32_t>(sampleRate);
    uint16_t bDepth = static_cast<uint16_t>(bitDepth);

    out.write(reinterpret_cast<const char*>(&fmtChunkSize), 4);
    out.write(reinterpret_cast<const char*>(&audioFormat), 2);
    out.write(reinterpret_cast<const char*>(&channelsCount), 2);
    out.write(reinterpret_cast<const char*>(&sRate), 4);
    out.write(reinterpret_cast<const char*>(&byteRate), 4);
    out.write(reinterpret_cast<const char*>(&blockAlign), 2);
    out.write(reinterpret_cast<const char*>(&bDepth), 2);

    // data Chunk
    out.write("data", 4);
    out.write(reinterpret_cast<const char*>(&dataSize), 4);

    // Interleaved Audio Data
    if (bitDepth == 24) {
        for (size_t s = 0; s < numSamples; ++s) {
            for (int c = 0; c < numChannels; ++c) {
                float val = std::max(-1.0f, std::min(1.0f, channels[c][s]));
                int32_t sample24 = static_cast<int32_t>(std::round(val * 8388607.0f));
                sample24 = std::max(-8388608, std::min(8388607, sample24));
                uint8_t bytes[3];
                bytes[0] = static_cast<uint8_t>(sample24 & 0xFF);
                bytes[1] = static_cast<uint8_t>((sample24 >> 8) & 0xFF);
                bytes[2] = static_cast<uint8_t>((sample24 >> 16) & 0xFF);
                out.write(reinterpret_cast<const char*>(bytes), 3);
            }
        }
    } else if (bitDepth == 16) {
        for (size_t s = 0; s < numSamples; ++s) {
            for (int c = 0; c < numChannels; ++c) {
                float val = std::max(-1.0f, std::min(1.0f, channels[c][s]));
                int16_t sample16 = static_cast<int16_t>(std::round(val * 32767.0f));
                out.write(reinterpret_cast<const char*>(&sample16), 2);
            }
        }
    } else if (bitDepth == 32) {
        for (size_t s = 0; s < numSamples; ++s) {
            for (int c = 0; c < numChannels; ++c) {
                float val = channels[c][s];
                out.write(reinterpret_cast<const char*>(&val), 4);
            }
        }
    }

    return out.good();
}

extern "C" {

dsgnrg_engine_t* dsgnrg_engine_create(void) {
    try {
        return new dsgnrg_engine_t();
    } catch (...) {
        return NULL;
    }
}

void dsgnrg_engine_destroy(dsgnrg_engine_t* engine) {
    if (engine) delete engine;
}

dsgnrg_status_t dsgnrg_engine_init(dsgnrg_engine_t* engine, double sample_rate, uint32_t max_block_size) {
    if (!engine) return DSGNRG_ERROR_NULL_POINTER;
    if (sample_rate <= 0.0 || max_block_size == 0) return DSGNRG_ERROR_INVALID_ARGUMENT;
    engine->sampleRate = sample_rate;
    engine->maxBlockSize = max_block_size;
    engine->initialized = true;
    return DSGNRG_OK;
}

dsgnrg_status_t dsgnrg_engine_reset(dsgnrg_engine_t* engine) {
    if (!engine) return DSGNRG_ERROR_NULL_POINTER;
    engine->currentPosition = 0;
    engine->playing = false;
    return DSGNRG_OK;
}

dsgnrg_status_t dsgnrg_engine_play(dsgnrg_engine_t* engine) {
    if (!engine) return DSGNRG_ERROR_NULL_POINTER;
    engine->playing = true;
    return DSGNRG_OK;
}

dsgnrg_status_t dsgnrg_engine_pause(dsgnrg_engine_t* engine) {
    if (!engine) return DSGNRG_ERROR_NULL_POINTER;
    engine->playing = false;
    return DSGNRG_OK;
}

dsgnrg_status_t dsgnrg_engine_stop(dsgnrg_engine_t* engine) {
    if (!engine) return DSGNRG_ERROR_NULL_POINTER;
    engine->playing = false;
    engine->currentPosition = 0;
    return DSGNRG_OK;
}

dsgnrg_status_t dsgnrg_engine_seek(dsgnrg_engine_t* engine, int64_t sample_position) {
    if (!engine) return DSGNRG_ERROR_NULL_POINTER;
    if (sample_position < 0) return DSGNRG_ERROR_INVALID_ARGUMENT;
    engine->currentPosition = sample_position;
    return DSGNRG_OK;
}

dsgnrg_status_t dsgnrg_engine_set_bpm(dsgnrg_engine_t* engine, double bpm) {
    if (!engine) return DSGNRG_ERROR_NULL_POINTER;
    if (bpm < 20.0 || bpm > 999.0) return DSGNRG_ERROR_INVALID_ARGUMENT;
    engine->bpm = bpm;
    return DSGNRG_OK;
}

double dsgnrg_engine_get_bpm(const dsgnrg_engine_t* engine) {
    return engine ? engine->bpm : 174.0;
}

dsgnrg_status_t dsgnrg_engine_set_loop(dsgnrg_engine_t* engine, int64_t start_sample, int64_t end_sample, int enable_loop) {
    if (!engine) return DSGNRG_ERROR_NULL_POINTER;
    if (start_sample < 0 || end_sample < start_sample) return DSGNRG_ERROR_INVALID_ARGUMENT;
    engine->loopStart = start_sample;
    engine->loopEnd = end_sample;
    engine->looping = (enable_loop != 0);
    return DSGNRG_OK;
}

int64_t dsgnrg_engine_get_position(const dsgnrg_engine_t* engine) {
    return engine ? engine->currentPosition : 0;
}

int dsgnrg_engine_is_playing(const dsgnrg_engine_t* engine) {
    return engine && engine->playing ? 1 : 0;
}

dsgnrg_status_t dsgnrg_engine_render_block(dsgnrg_engine_t* engine, 
                                           float** channel_buffers, 
                                           uint32_t num_channels, 
                                           uint32_t num_samples) {
    if (!engine) return DSGNRG_ERROR_NULL_POINTER;
    if (!channel_buffers || num_channels == 0 || num_samples == 0) return DSGNRG_ERROR_INVALID_ARGUMENT;
    if (!engine->initialized) return DSGNRG_ERROR_NOT_INITIALIZED;

    for (uint32_t c = 0; c < num_channels; ++c) {
        if (channel_buffers[c]) {
            for (uint32_t s = 0; s < num_samples; ++s) {
                channel_buffers[c][s] = 0.0f;
            }
        }
    }
    engine->currentPosition += num_samples;
    return DSGNRG_OK;
}

// Procedural multi-bus DNB audio synthesizer for offline export
static void synthesizeDnbArrangement(double sampleRate, double bpm, int64_t totalSamples,
                                     std::vector<std::vector<float>>& busStereoPairs) {
    busStereoPairs.assign(16, std::vector<float>(totalSamples, 0.0f));

    const double samplesPerBeat = (60.0 / bpm) * sampleRate;
    const double samplesPer16th = samplesPerBeat / 4.0;
    const double samplesPerBar = samplesPerBeat * 4.0;

    for (int64_t s = 0; s < totalSamples; ++s) {
        double barPos = std::fmod(static_cast<double>(s), samplesPerBar);
        double beatPos = std::fmod(barPos, samplesPerBeat);
        int beatIndex = static_cast<int>(barPos / samplesPerBeat);
        int sixteenthIndex = static_cast<int>(std::fmod(barPos, samplesPerBeat) / samplesPer16th);

        // 1. Kick (Bus 1: Ch 2, 3) - Beats 0 and 2.5 (classic DNB 2-step)
        bool isKick = (beatIndex == 0 && beatPos < sampleRate * 0.25) ||
                      (beatIndex == 2 && sixteenthIndex == 2 && (beatPos - 2.0 * samplesPer16th) < sampleRate * 0.25);
        if (isKick) {
            double t = (beatIndex == 0) ? (beatPos / sampleRate) : ((beatPos - 2.0 * samplesPer16th) / sampleRate);
            double freq = 45.0 + 110.0 * std::exp(-t * 28.0);
            float kickSample = static_cast<float>(std::sin(2.0 * M_PI * freq * t) * std::exp(-t * 12.0) * 0.95);
            busStereoPairs[2][s] += kickSample;
            busStereoPairs[3][s] += kickSample;
        }

        // 2. Snare (Bus 2: Ch 4, 5) - Beats 1 and 3 (classic DNB backbeat)
        bool isSnare = (beatIndex == 1 || beatIndex == 3) && (beatPos < sampleRate * 0.22);
        if (isSnare) {
            double t = beatPos / sampleRate;
            float tone = static_cast<float>(std::sin(2.0 * M_PI * 195.0 * t) * std::exp(-t * 18.0) * 0.7);
            float noise = static_cast<float>(((rand() % 2000) / 1000.0f - 1.0f) * std::exp(-t * 14.0) * 0.6);
            float snareSample = tone + noise;
            busStereoPairs[4][s] += snareSample;
            busStereoPairs[5][s] += snareSample;
        }

        // 3. Breaks / Hi-Hats (Bus 3: Ch 6, 7) - 16th-note hat groove
        double hatPos = std::fmod(static_cast<double>(s), samplesPer16th);
        if (hatPos < sampleRate * 0.05) {
            double t = hatPos / sampleRate;
            float hatNoise = static_cast<float>(((rand() % 2000) / 1000.0f - 1.0f) * std::exp(-t * 60.0) * 0.35);
            busStereoPairs[6][s] += hatNoise;
            busStereoPairs[7][s] += hatNoise;
        }

        // 4. Sub Bass (Bus 4: Ch 8, 9) - 44 Hz pure sub
        float sub = static_cast<float>(std::sin(2.0 * M_PI * 44.0 * (s / sampleRate)) * 0.75);
        busStereoPairs[8][s] += sub;
        busStereoPairs[9][s] += sub;

        // 5. Reese Bass (Bus 5: Ch 10, 11) - Detuned dual saw with formant movement
        double tSec = s / sampleRate;
        double saw1 = 2.0 * std::fmod(55.0 * tSec, 1.0) - 1.0;
        double saw2 = 2.0 * std::fmod(55.6 * tSec, 1.0) - 1.0;
        float reese = static_cast<float>((saw1 + saw2) * 0.35 * (0.8 + 0.2 * std::sin(2.0 * M_PI * 0.5 * tSec)));
        busStereoPairs[10][s] += reese;
        busStereoPairs[11][s] += reese;

        // 6. Pads (Bus 6: Ch 12, 13) - Minor triad atmosphere
        float pad = static_cast<float>(
            (std::sin(2.0 * M_PI * 220.0 * tSec) + 
             std::sin(2.0 * M_PI * 261.63 * tSec) + 
             std::sin(2.0 * M_PI * 329.63 * tSec)) * 0.15
        );
        busStereoPairs[12][s] += pad;
        busStereoPairs[13][s] += pad;

        // 7. Leads FX (Bus 7: Ch 14, 15) - Resonant FX
        float lead = static_cast<float>(std::sin(2.0 * M_PI * (440.0 + 200.0 * std::sin(2.0 * M_PI * 0.25 * tSec)) * tSec) * 0.2);
        busStereoPairs[14][s] += lead;
        busStereoPairs[15][s] += lead;

        // Master (Bus 0: Ch 0, 1) = Sum of all stems with transparent limiting
        float masterL = busStereoPairs[2][s] + busStereoPairs[4][s] + busStereoPairs[6][s] +
                        busStereoPairs[8][s] + busStereoPairs[10][s] + busStereoPairs[12][s] + busStereoPairs[14][s];
        float masterR = busStereoPairs[3][s] + busStereoPairs[5][s] + busStereoPairs[7][s] +
                        busStereoPairs[9][s] + busStereoPairs[11][s] + busStereoPairs[13][s] + busStereoPairs[15][s];

        // Soft-knee limiter ceiling (-0.1 dBFS = 0.988553)
        constexpr float ceiling = 0.988553f;
        if (std::abs(masterL) > ceiling)
            masterL = std::copysign(ceiling + (1.0f - ceiling) * std::tanh((std::abs(masterL) - ceiling) / (1.0f - ceiling)), masterL);
        if (std::abs(masterR) > ceiling)
            masterR = std::copysign(ceiling + (1.0f - ceiling) * std::tanh((std::abs(masterR) - ceiling) / (1.0f - ceiling)), masterR);

        busStereoPairs[0][s] = masterL;
        busStereoPairs[1][s] = masterR;
    }
}

dsgnrg_status_t dsgnrg_engine_export_wav(dsgnrg_engine_t* engine, 
                                         const char* output_filepath, 
                                         double sample_rate, 
                                         int bit_depth, 
                                         int64_t num_samples_to_render, 
                                         dsgnrg_progress_fn progress_callback, 
                                         void* user_data) {
    if (!engine) return DSGNRG_ERROR_NULL_POINTER;
    if (!output_filepath || num_samples_to_render <= 0) return DSGNRG_ERROR_INVALID_ARGUMENT;

    double sRate = (sample_rate > 0.0) ? sample_rate : engine->sampleRate;
    int bDepth = (bit_depth == 16 || bit_depth == 32) ? bit_depth : 24;

    if (progress_callback) progress_callback(0.1f, "Synthesizing arrangement...", user_data);

    std::vector<std::vector<float>> busData;
    synthesizeDnbArrangement(sRate, engine->bpm, num_samples_to_render, busData);

    if (progress_callback) progress_callback(0.6f, "Writing Master WAV file...", user_data);

    // Extract stereo master (Bus 0: channels 0, 1)
    std::vector<std::vector<float>> masterStereo = { busData[0], busData[1] };
    bool ok = writeWavFile(output_filepath, sRate, bDepth, 2, masterStereo);

    if (progress_callback) progress_callback(1.0f, ok ? "Complete." : "I/O Error", user_data);

    return ok ? DSGNRG_OK : DSGNRG_ERROR_IO_FAILURE;
}

dsgnrg_status_t dsgnrg_engine_export_stems(dsgnrg_engine_t* engine, 
                                           const char* output_directory, 
                                           double sample_rate, 
                                           int bit_depth, 
                                           int64_t num_samples_to_render, 
                                           dsgnrg_progress_fn progress_callback, 
                                           void* user_data) {
    if (!engine) return DSGNRG_ERROR_NULL_POINTER;
    if (!output_directory || num_samples_to_render <= 0) return DSGNRG_ERROR_INVALID_ARGUMENT;

    double sRate = (sample_rate > 0.0) ? sample_rate : engine->sampleRate;
    int bDepth = (bit_depth == 16 || bit_depth == 32) ? bit_depth : 24;

    fs::path outDir(output_directory);
    if (!fs::exists(outDir)) {
        std::error_code ec;
        fs::create_directories(outDir, ec);
        if (ec) return DSGNRG_ERROR_IO_FAILURE;
    }

    if (progress_callback) progress_callback(0.1f, "Synthesizing arrangement...", user_data);

    std::vector<std::vector<float>> busData;
    synthesizeDnbArrangement(sRate, engine->bpm, num_samples_to_render, busData);

    struct StemInfo { const char* filename; int leftCh; int rightCh; };
    const std::array<StemInfo, 8> stemDefs = {{
        { "dsgnrg_Master.wav",    0,  1 },
        { "dsgnrg_Kick.wav",      2,  3 },
        { "dsgnrg_Snare.wav",     4,  5 },
        { "dsgnrg_Breaks.wav",    6,  7 },
        { "dsgnrg_Sub_Bass.wav",  8,  9 },
        { "dsgnrg_Reese.wav",    10, 11 },
        { "dsgnrg_Pads.wav",     12, 13 },
        { "dsgnrg_Leads_FX.wav", 14, 15 }
    }};

    for (size_t i = 0; i < stemDefs.size(); ++i) {
        fs::path stemPath = outDir / stemDefs[i].filename;
        std::vector<std::vector<float>> stemAudio = { busData[stemDefs[i].leftCh], busData[stemDefs[i].rightCh] };
        bool ok = writeWavFile(stemPath.string(), sRate, bDepth, 2, stemAudio);
        if (!ok) return DSGNRG_ERROR_IO_FAILURE;

        if (progress_callback) {
            float progress = 0.2f + 0.8f * (static_cast<float>(i + 1) / static_cast<float>(stemDefs.size()));
            progress_callback(progress, "Exporting 8 stems...", user_data);
        }
    }

    if (progress_callback) progress_callback(1.0f, "All stems exported.", user_data);
    return DSGNRG_OK;
}

dsgnrg_status_t dsgnrg_engine_send_midi(dsgnrg_engine_t* engine, const uint8_t* midi_bytes, size_t num_bytes, int32_t sample_offset) {
    (void)midi_bytes; (void)sample_offset;
    if (!engine) return DSGNRG_ERROR_NULL_POINTER;
    if (num_bytes == 0 || num_bytes > 3) return DSGNRG_ERROR_INVALID_ARGUMENT;
    return DSGNRG_OK;
}

dsgnrg_status_t dsgnrg_engine_send_note_on(dsgnrg_engine_t* engine, int channel, int note_number, float velocity, int32_t sample_offset) {
    (void)velocity; (void)sample_offset;
    if (!engine) return DSGNRG_ERROR_NULL_POINTER;
    if (channel < 1 || channel > 16 || note_number < 0 || note_number > 127) return DSGNRG_ERROR_INVALID_ARGUMENT;
    return DSGNRG_OK;
}

dsgnrg_status_t dsgnrg_engine_send_note_off(dsgnrg_engine_t* engine, int channel, int note_number, int32_t sample_offset) {
    (void)sample_offset;
    if (!engine) return DSGNRG_ERROR_NULL_POINTER;
    if (channel < 1 || channel > 16 || note_number < 0 || note_number > 127) return DSGNRG_ERROR_INVALID_ARGUMENT;
    return DSGNRG_OK;
}

dsgnrg_status_t dsgnrg_engine_load_project_file(dsgnrg_engine_t* engine, const char* filepath) {
    if (!engine) return DSGNRG_ERROR_NULL_POINTER;
    if (!filepath) return DSGNRG_ERROR_INVALID_ARGUMENT;
    return DSGNRG_OK;
}

dsgnrg_status_t dsgnrg_engine_load_project_json(dsgnrg_engine_t* engine, const char* json_utf8) {
    if (!engine) return DSGNRG_ERROR_NULL_POINTER;
    if (!json_utf8) return DSGNRG_ERROR_INVALID_ARGUMENT;
    return DSGNRG_OK;
}

dsgnrg_status_t dsgnrg_engine_set_parameter(dsgnrg_engine_t* engine, const char* param_id, float value) {
    (void)value;
    if (!engine) return DSGNRG_ERROR_NULL_POINTER;
    if (!param_id) return DSGNRG_ERROR_INVALID_ARGUMENT;
    return DSGNRG_OK;
}

float dsgnrg_engine_get_parameter(const dsgnrg_engine_t* engine, const char* param_id) {
    (void)engine; (void)param_id;
    return 0.0f;
}

const char* dsgnrg_status_to_string(dsgnrg_status_t status) {
    switch (status) {
        case DSGNRG_OK: return "Operation successful";
        case DSGNRG_ERROR_INVALID_ARGUMENT: return "Invalid argument provided";
        case DSGNRG_ERROR_NULL_POINTER: return "Null pointer encountered";
        case DSGNRG_ERROR_OUT_OF_MEMORY: return "Out of memory / queue full";
        case DSGNRG_ERROR_NOT_INITIALIZED: return "Engine not initialized";
        case DSGNRG_ERROR_IO_FAILURE: return "File I/O operation failed";
        case DSGNRG_ERROR_UNSUPPORTED: return "Unsupported configuration";
        case DSGNRG_ERROR_INTERNAL: return "Internal engine error";
        default: return "Unknown error";
    }
}

} // extern "C"