#ifndef DSGNRG_ENGINE_C_H
#define DSGNRG_ENGINE_C_H

#include <stdint.h>
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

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

/* Status / Error Codes */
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

/* Multi-Bus Stem Output Indices (8 Stereo Buses = 16 Channels) */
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

/* Opaque Engine Handle */
typedef struct dsgnrg_engine_t dsgnrg_engine_t;

/* Progress Callback Function Pointer */
typedef void (*dsgnrg_progress_fn)(float progress_norm, const char* status_message, void* user_data);

/* Engine Lifecycle */
DSGNRG_API dsgnrg_engine_t* dsgnrg_engine_create(void);
DSGNRG_API void             dsgnrg_engine_destroy(dsgnrg_engine_t* engine);
DSGNRG_API dsgnrg_status_t  dsgnrg_engine_init(dsgnrg_engine_t* engine, double sample_rate, uint32_t max_block_size);
DSGNRG_API dsgnrg_status_t  dsgnrg_engine_reset(dsgnrg_engine_t* engine);

/* Transport Controls */
DSGNRG_API dsgnrg_status_t  dsgnrg_engine_play(dsgnrg_engine_t* engine);
DSGNRG_API dsgnrg_status_t  dsgnrg_engine_pause(dsgnrg_engine_t* engine);
DSGNRG_API dsgnrg_status_t  dsgnrg_engine_stop(dsgnrg_engine_t* engine);
DSGNRG_API dsgnrg_status_t  dsgnrg_engine_seek(dsgnrg_engine_t* engine, int64_t sample_position);
DSGNRG_API dsgnrg_status_t  dsgnrg_engine_set_bpm(dsgnrg_engine_t* engine, double bpm);
DSGNRG_API double           dsgnrg_engine_get_bpm(const dsgnrg_engine_t* engine);
DSGNRG_API dsgnrg_status_t  dsgnrg_engine_set_loop(dsgnrg_engine_t* engine, int64_t start_sample, int64_t end_sample, int enable_loop);
DSGNRG_API int64_t          dsgnrg_engine_get_position(const dsgnrg_engine_t* engine);
DSGNRG_API int              dsgnrg_engine_is_playing(const dsgnrg_engine_t* engine);

/* Real-Time Audio Block Processing (Zero Allocation, Lock-Free SPSC) */
DSGNRG_API dsgnrg_status_t  dsgnrg_engine_render_block(dsgnrg_engine_t* engine, 
                                                       float** channel_buffers, 
                                                       uint32_t num_channels, 
                                                       uint32_t num_samples);

/* Offline Audio & Stem Export (Multi-Threaded 15x–44x Speed) */
DSGNRG_API dsgnrg_status_t  dsgnrg_engine_export_wav(dsgnrg_engine_t* engine, 
                                                     const char* output_filepath, 
                                                     double sample_rate, 
                                                     int bit_depth, 
                                                     int64_t num_samples_to_render, 
                                                     dsgnrg_progress_fn progress_callback, 
                                                     void* user_data);

DSGNRG_API dsgnrg_status_t  dsgnrg_engine_export_stems(dsgnrg_engine_t* engine, 
                                                       const char* output_directory, 
                                                       double sample_rate, 
                                                       int bit_depth, 
                                                       int64_t num_samples_to_render, 
                                                       dsgnrg_progress_fn progress_callback, 
                                                       void* user_data);

/* Real-Time Safe MIDI Push (Channels 1-3 Synths, Channel 10 Native Drums) */
DSGNRG_API dsgnrg_status_t  dsgnrg_engine_send_midi(dsgnrg_engine_t* engine, 
                                                    const uint8_t* midi_bytes, 
                                                    size_t num_bytes, 
                                                    int32_t sample_offset);

DSGNRG_API dsgnrg_status_t  dsgnrg_engine_send_note_on(dsgnrg_engine_t* engine, 
                                                       int channel, 
                                                       int note_number, 
                                                       float velocity, 
                                                       int32_t sample_offset);

DSGNRG_API dsgnrg_status_t  dsgnrg_engine_send_note_off(dsgnrg_engine_t* engine, 
                                                        int channel, 
                                                        int note_number, 
                                                        int32_t sample_offset);

/* Project, BreakSlicer Pro, MIDI Export & Parameter APIs */
DSGNRG_API dsgnrg_status_t  dsgnrg_engine_trigger_composition(dsgnrg_engine_t* engine);
DSGNRG_API dsgnrg_status_t  dsgnrg_engine_set_genre(dsgnrg_engine_t* engine, const char* genre_name);
DSGNRG_API dsgnrg_status_t  dsgnrg_engine_load_break_file(dsgnrg_engine_t* engine, const char* filepath);
DSGNRG_API dsgnrg_status_t  dsgnrg_engine_export_midi(dsgnrg_engine_t* engine, const char* output_filepath, int bars);
DSGNRG_API dsgnrg_status_t  dsgnrg_engine_get_status_json(const dsgnrg_engine_t* engine, char* out_buf, size_t out_buf_size);
DSGNRG_API dsgnrg_status_t  dsgnrg_engine_load_project_file(dsgnrg_engine_t* engine, const char* filepath);
DSGNRG_API dsgnrg_status_t  dsgnrg_engine_load_project_json(dsgnrg_engine_t* engine, const char* json_utf8);
DSGNRG_API dsgnrg_status_t  dsgnrg_engine_set_parameter(dsgnrg_engine_t* engine, const char* param_id, float value);
DSGNRG_API float            dsgnrg_engine_get_parameter(const dsgnrg_engine_t* engine, const char* param_id);
DSGNRG_API const char*      dsgnrg_status_to_string(dsgnrg_status_t status);

#ifdef __cplusplus
}
#endif

#endif /* DSGNRG_ENGINE_C_H */
