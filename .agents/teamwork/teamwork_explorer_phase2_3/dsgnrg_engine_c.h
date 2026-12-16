/**
 * @file dsgnrg_engine_c.h
 * @brief Universal Pure C99 ABI for DSGNRG Audio Engine
 *
 * Strict C99 compliance: verifiable via gcc -std=c99 -Wall -Wextra -pedantic
 * Provides an opaque, ABI-stable C interface for the headless DSP engine,
 * offline rendering, stem export, transport control, and real-time MIDI triggering.
 */

#ifndef DSGNRG_ENGINE_C_H
#define DSGNRG_ENGINE_C_H

#include <stdint.h>
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

/* -------------------------------------------------------------------------- */
/* Dynamic Symbol Visibility / Calling Convention                             */
/* -------------------------------------------------------------------------- */
#if defined(_WIN32) || defined(__CYGWIN__)
  #if defined(DSGNRG_ENGINE_EXPORTS)
    #define DSGNRG_API __declspec(dllexport)
  #elif defined(DSGNRG_STATIC_LIB)
    #define DSGNRG_API
  #else
    #define DSGNRG_API __declspec(dllimport)
  #endif
#else
  #if defined(__GNUC__) && __GNUC__ >= 4
    #define DSGNRG_API __attribute__((visibility("default")))
  #else
    #define DSGNRG_API
  #endif
#endif

/* -------------------------------------------------------------------------- */
/* Status / Error Codes                                                       */
/* -------------------------------------------------------------------------- */
typedef enum dsgnrg_status_t {
    DSGNRG_OK                     =  0,
    DSGNRG_ERROR_INVALID_ARGUMENT = -1,
    DSGNRG_ERROR_NULL_POINTER     = -2,
    DSGNRG_ERROR_OUT_OF_MEMORY    = -3,
    DSGNRG_ERROR_NOT_INITIALIZED  = -4,
    DSGNRG_ERROR_IO_FAILURE       = -5,
    DSGNRG_ERROR_UNSUPPORTED      = -6,
    DSGNRG_ERROR_INTERNAL         = -7
} dsgnrg_status_t;

/* -------------------------------------------------------------------------- */
/* Transport States                                                           */
/* -------------------------------------------------------------------------- */
typedef enum dsgnrg_transport_state_t {
    DSGNRG_TRANSPORT_STOPPED = 0,
    DSGNRG_TRANSPORT_PLAYING = 1,
    DSGNRG_TRANSPORT_PAUSED  = 2
} dsgnrg_transport_state_t;

/* -------------------------------------------------------------------------- */
/* Multi-Bus Stem Output Indices                                              */
/* -------------------------------------------------------------------------- */
typedef enum dsgnrg_stem_bus_t {
    DSGNRG_BUS_MASTER    = 0,
    DSGNRG_BUS_KICK      = 1,
    DSGNRG_BUS_SNARE     = 2,
    DSGNRG_BUS_BREAKS    = 3,
    DSGNRG_BUS_SUB_BASS  = 4,
    DSGNRG_BUS_REESE     = 5,
    DSGNRG_BUS_PADS      = 6,
    DSGNRG_BUS_LEADS_FX  = 7,
    DSGNRG_NUM_BUSES     = 8
} dsgnrg_stem_bus_t;

/* -------------------------------------------------------------------------- */
/* Opaque Engine Handle                                                       */
/* -------------------------------------------------------------------------- */
typedef struct dsgnrg_engine_t dsgnrg_engine_t;

/* -------------------------------------------------------------------------- */
/* Progress Callback Type (for Offline Rendering & Stem Export)               */
/* -------------------------------------------------------------------------- */
typedef void (*dsgnrg_progress_fn)(float progress_norm, const char* status_message, void* user_data);

/* -------------------------------------------------------------------------- */
/* Lifecycle APIs                                                             */
/* -------------------------------------------------------------------------- */

/**
 * @brief Allocates and creates a new headless DSGNRG engine instance.
 * @return Pointer to opaque dsgnrg_engine_t instance, or NULL on allocation failure.
 */
DSGNRG_API dsgnrg_engine_t* dsgnrg_engine_create(void);

/**
 * @brief Destroys an engine instance and releases all associated resources.
 * @param engine Pointer to opaque engine handle. Safe to pass NULL (no-op).
 */
DSGNRG_API void dsgnrg_engine_destroy(dsgnrg_engine_t* engine);

/**
 * @brief Initializes the engine's sample rate, block size, and DSP voice pool.
 * @param engine Non-null engine handle.
 * @param sample_rate Audio sample rate in Hz (e.g. 44100.0, 48000.0).
 * @param max_block_size Maximum processing block size in samples (e.g. 512, 1024).
 * @return DSGNRG_OK on success, or appropriate error code.
 */
DSGNRG_API dsgnrg_status_t dsgnrg_engine_init(dsgnrg_engine_t* engine, double sample_rate, uint32_t max_block_size);

/**
 * @brief Resets all DSP voice envelopes, filters, and active audio buffers.
 * @param engine Non-null engine handle.
 * @return DSGNRG_OK on success.
 */
DSGNRG_API dsgnrg_status_t dsgnrg_engine_reset(dsgnrg_engine_t* engine);

/* -------------------------------------------------------------------------- */
/* Transport Control APIs                                                     */
/* -------------------------------------------------------------------------- */

/**
 * @brief Starts autonomous timeline playback from the current sample position.
 */
DSGNRG_API dsgnrg_status_t dsgnrg_engine_play(dsgnrg_engine_t* engine);

/**
 * @brief Pauses timeline playback without resetting playhead position.
 */
DSGNRG_API dsgnrg_status_t dsgnrg_engine_pause(dsgnrg_engine_t* engine);

/**
 * @brief Stops timeline playback and rewinds playhead position to 0.
 */
DSGNRG_API dsgnrg_status_t dsgnrg_engine_stop(dsgnrg_engine_t* engine);

/**
 * @brief Atomically seeks to a specific sample position at the next block boundary.
 * @param engine Non-null engine handle.
 * @param sample_position Target sample index (>= 0).
 */
DSGNRG_API dsgnrg_status_t dsgnrg_engine_seek(dsgnrg_engine_t* engine, int64_t sample_position);

/**
 * @brief Sets tempo in Beats Per Minute.
 * @param engine Non-null engine handle.
 * @param bpm Tempo in BPM (e.g. 174.0). Must be > 0.
 */
DSGNRG_API dsgnrg_status_t dsgnrg_engine_set_bpm(dsgnrg_engine_t* engine, double bpm);

/**
 * @brief Gets current tempo in Beats Per Minute.
 */
DSGNRG_API double dsgnrg_engine_get_bpm(const dsgnrg_engine_t* engine);

/**
 * @brief Configures loop range and enables/disables sample-accurate loop wrapping.
 * @param engine Non-null engine handle.
 * @param start_sample Loop start position in samples (>= 0).
 * @param end_sample Loop end position in samples (> start_sample).
 * @param enable_loop 1 to enable looping, 0 to disable.
 */
DSGNRG_API dsgnrg_status_t dsgnrg_engine_set_loop(dsgnrg_engine_t* engine, 
                                                 int64_t start_sample, 
                                                 int64_t end_sample, 
                                                 int enable_loop);

/**
 * @brief Retrieves current sample position of autonomous transport.
 */
DSGNRG_API int64_t dsgnrg_engine_get_position(const dsgnrg_engine_t* engine);

/**
 * @brief Returns 1 if transport is currently playing, 0 otherwise.
 */
DSGNRG_API int dsgnrg_engine_is_playing(const dsgnrg_engine_t* engine);

/* -------------------------------------------------------------------------- */
/* Real-Time Block Rendering & Audio I/O                                      */
/* -------------------------------------------------------------------------- */

/**
 * @brief Renders the next audio block into caller-provided channel buffers.
 * Real-time safe: Zero heap allocation, lock-free SPSC event consumption.
 * @param engine Non-null engine handle.
 * @param channel_buffers Array of pointers to float channel buffers (minimum 2 channels for stereo).
 * @param num_channels Number of channels in channel_buffers (e.g. 2 for Master stereo, 16 for all 8 stems).
 * @param num_samples Number of samples to render in this block (must be <= max_block_size).
 * @return DSGNRG_OK on success.
 */
DSGNRG_API dsgnrg_status_t dsgnrg_engine_render_block(dsgnrg_engine_t* engine, 
                                                      float** channel_buffers, 
                                                      uint32_t num_channels, 
                                                      uint32_t num_samples);

/* -------------------------------------------------------------------------- */
/* Offline Audio & Stem Export APIs                                           */
/* -------------------------------------------------------------------------- */

/**
 * @brief Renders the arrangement offline to a 16, 24, or 32-bit float broadcast WAV file.
 * Multi-threaded, executes at 15x–40x real-time bounce speed.
 * @param engine Non-null engine handle.
 * @param output_filepath Destination path for output WAV file.
 * @param sample_rate Audio sample rate (e.g. 44100.0 or 48000.0).
 * @param bit_depth WAV bit depth (16, 24, or 32).
 * @param num_samples_to_render Total samples to render (0 for full arrangement duration).
 * @param progress_callback Optional progress callback (can be NULL).
 * @param user_data User context pointer passed to progress_callback.
 */
DSGNRG_API dsgnrg_status_t dsgnrg_engine_export_wav(dsgnrg_engine_t* engine, 
                                                    const char* output_filepath, 
                                                    double sample_rate, 
                                                    int bit_depth, 
                                                    int64_t num_samples_to_render, 
                                                    dsgnrg_progress_fn progress_callback, 
                                                    void* user_data);

/**
 * @brief Renders 8 discrete stems to separate WAV files in the designated directory:
 *   01_Master.wav, 02_Kick.wav, 03_Snare.wav, 04_Breaks.wav,
 *   05_SubBass.wav, 06_ReeseBass.wav, 07_Pads.wav, 08_LeadsFX.wav.
 * @param engine Non-null engine handle.
 * @param output_directory Directory where stems will be written.
 * @param sample_rate Audio sample rate.
 * @param bit_depth Bit depth (16, 24, 32).
 * @param num_samples_to_render Total samples to render (0 for auto).
 * @param progress_callback Optional progress callback.
 * @param user_data User context pointer passed to progress_callback.
 */
DSGNRG_API dsgnrg_status_t dsgnrg_engine_export_stems(dsgnrg_engine_t* engine, 
                                                      const char* output_directory, 
                                                      double sample_rate, 
                                                      int bit_depth, 
                                                      int64_t num_samples_to_render, 
                                                      dsgnrg_progress_fn progress_callback, 
                                                      void* user_data);

/* -------------------------------------------------------------------------- */
/* Real-Time Safe MIDI & Note Triggering APIs                                 */
/* -------------------------------------------------------------------------- */

/**
 * @brief Pushes a raw MIDI message into the lock-free audio thread queue.
 * @param engine Non-null engine handle.
 * @param midi_bytes Pointer to raw MIDI bytes (1 to 3 bytes).
 * @param num_bytes Length of MIDI message (typically 1 to 3).
 * @param sample_offset Sample offset within the current block (0 to block_size-1).
 */
DSGNRG_API dsgnrg_status_t dsgnrg_engine_send_midi(dsgnrg_engine_t* engine, 
                                                   const uint8_t* midi_bytes, 
                                                   size_t num_bytes, 
                                                   int32_t sample_offset);

/**
 * @brief Sends a Note On event (MIDI channel 1-16, note 0-127, velocity 0.0-1.0).
 * Channel 10 routes to native DrumSamplerVoice; channels 1-3 to synth voices.
 */
DSGNRG_API dsgnrg_status_t dsgnrg_engine_send_note_on(dsgnrg_engine_t* engine, 
                                                      int channel, 
                                                      int note_number, 
                                                      float velocity, 
                                                      int32_t sample_offset);

/**
 * @brief Sends a Note Off event.
 */
DSGNRG_API dsgnrg_status_t dsgnrg_engine_send_note_off(dsgnrg_engine_t* engine, 
                                                       int channel, 
                                                       int note_number, 
                                                       int32_t sample_offset);

/* -------------------------------------------------------------------------- */
/* Project State & Parameter Control APIs                                     */
/* -------------------------------------------------------------------------- */

/**
 * @brief Loads project arrangement and sound design state from a JSON file.
 */
DSGNRG_API dsgnrg_status_t dsgnrg_engine_load_project_file(dsgnrg_engine_t* engine, const char* filepath);

/**
 * @brief Loads project arrangement from a null-terminated UTF-8 JSON string.
 */
DSGNRG_API dsgnrg_status_t dsgnrg_engine_load_project_json(dsgnrg_engine_t* engine, const char* json_utf8);

/**
 * @brief Sets an APVTS parameter value by string ID.
 */
DSGNRG_API dsgnrg_status_t dsgnrg_engine_set_parameter(dsgnrg_engine_t* engine, const char* param_id, float value);

/**
 * @brief Gets an APVTS parameter value by string ID.
 */
DSGNRG_API float dsgnrg_engine_get_parameter(const dsgnrg_engine_t* engine, const char* param_id);

/**
 * @brief Converts a status code to a human-readable constant string.
 */
DSGNRG_API const char* dsgnrg_status_to_string(dsgnrg_status_t status);

#ifdef __cplusplus
}
#endif

#endif /* DSGNRG_ENGINE_C_H */
