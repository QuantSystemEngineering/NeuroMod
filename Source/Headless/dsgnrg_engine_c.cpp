#include "dsgnrg_engine_c.h"
#include "../PluginProcessor.h"
#include "../Export/OfflineRenderer.h"
#include "../Core/TransportController.h"

#include <memory>
#include <string>
#include <cstring>

struct dsgnrg_engine_t
{
    std::unique_ptr<DSGNRGAudioProcessor> processor;
    double sampleRate{44100.0};
    uint32_t maxBlockSize{512};
    bool initialized{false};

    dsgnrg_engine_t()
    {
        processor = std::make_unique<DSGNRGAudioProcessor>();
    }
};

extern "C" {

dsgnrg_engine_t* dsgnrg_engine_create(void)
{
    try
    {
        return new dsgnrg_engine_t();
    }
    catch (...)
    {
        return NULL;
    }
}

void dsgnrg_engine_destroy(dsgnrg_engine_t* engine)
{
    if (engine != NULL)
    {
        delete engine;
    }
}

dsgnrg_status_t dsgnrg_engine_init(dsgnrg_engine_t* engine, double sample_rate, uint32_t max_block_size)
{
    if (engine == NULL || engine->processor == NULL)
        return DSGNRG_ERROR_NULL_POINTER;

    if (sample_rate <= 0.0 || max_block_size == 0)
        return DSGNRG_ERROR_INVALID_ARGUMENT;

    engine->sampleRate = sample_rate;
    engine->maxBlockSize = max_block_size;

    try
    {
        engine->processor->prepareToPlay(sample_rate, static_cast<int>(max_block_size));
        engine->initialized = true;
        return DSGNRG_OK;
    }
    catch (...)
    {
        return DSGNRG_ERROR_INTERNAL;
    }
}

dsgnrg_status_t dsgnrg_engine_reset(dsgnrg_engine_t* engine)
{
    if (engine == NULL || engine->processor == NULL)
        return DSGNRG_ERROR_NULL_POINTER;

    engine->processor->releaseResources();
    engine->processor->getTransportController().reset();
    return DSGNRG_OK;
}

dsgnrg_status_t dsgnrg_engine_play(dsgnrg_engine_t* engine)
{
    if (engine == NULL || engine->processor == NULL)
        return DSGNRG_ERROR_NULL_POINTER;

    engine->processor->setUseHostTransport(false);
    engine->processor->getTransportController().play();
    return DSGNRG_OK;
}

dsgnrg_status_t dsgnrg_engine_pause(dsgnrg_engine_t* engine)
{
    if (engine == NULL || engine->processor == NULL)
        return DSGNRG_ERROR_NULL_POINTER;

    engine->processor->getTransportController().pause();
    return DSGNRG_OK;
}

dsgnrg_status_t dsgnrg_engine_stop(dsgnrg_engine_t* engine)
{
    if (engine == NULL || engine->processor == NULL)
        return DSGNRG_ERROR_NULL_POINTER;

    engine->processor->getTransportController().stop();
    return DSGNRG_OK;
}

dsgnrg_status_t dsgnrg_engine_seek(dsgnrg_engine_t* engine, int64_t sample_position)
{
    if (engine == NULL || engine->processor == NULL)
        return DSGNRG_ERROR_NULL_POINTER;

    if (sample_position < 0)
        return DSGNRG_ERROR_INVALID_ARGUMENT;

    engine->processor->getTransportController().setPositionSamples(sample_position);
    return DSGNRG_OK;
}

dsgnrg_status_t dsgnrg_engine_set_bpm(dsgnrg_engine_t* engine, double bpm)
{
    if (engine == NULL || engine->processor == NULL)
        return DSGNRG_ERROR_NULL_POINTER;

    if (bpm < 20.0 || bpm > 999.0)
        return DSGNRG_ERROR_INVALID_ARGUMENT;

    engine->processor->getTransportController().setBpm(bpm);
    if (auto* param = engine->processor->getAPVTS().getParameter("tempo"))
    {
        param->setValueNotifyingHost(param->convertTo0to1(static_cast<float>(bpm)));
    }
    return DSGNRG_OK;
}

double dsgnrg_engine_get_bpm(const dsgnrg_engine_t* engine)
{
    if (engine == NULL || engine->processor == NULL)
        return 174.0;

    return engine->processor->getTransportController().getBpm();
}

dsgnrg_status_t dsgnrg_engine_set_loop(dsgnrg_engine_t* engine, int64_t start_sample, int64_t end_sample, int enable_loop)
{
    if (engine == NULL || engine->processor == NULL)
        return DSGNRG_ERROR_NULL_POINTER;

    if (start_sample < 0 || end_sample < start_sample)
        return DSGNRG_ERROR_INVALID_ARGUMENT;

    engine->processor->getTransportController().setLoopRange(start_sample, end_sample, enable_loop != 0);
    return DSGNRG_OK;
}

int64_t dsgnrg_engine_get_position(const dsgnrg_engine_t* engine)
{
    if (engine == NULL || engine->processor == NULL)
        return 0;

    return engine->processor->getTransportController().getSamplePosition();
}

int dsgnrg_engine_is_playing(const dsgnrg_engine_t* engine)
{
    if (engine == NULL || engine->processor == NULL)
        return 0;

    return engine->processor->getTransportController().isPlaying() ? 1 : 0;
}

dsgnrg_status_t dsgnrg_engine_render_block(dsgnrg_engine_t* engine, 
                                           float** channel_buffers, 
                                           uint32_t num_channels, 
                                           uint32_t num_samples)
{
    if (engine == NULL || engine->processor == NULL)
        return DSGNRG_ERROR_NULL_POINTER;

    if (channel_buffers == NULL || num_channels == 0 || num_samples == 0)
        return DSGNRG_ERROR_INVALID_ARGUMENT;

    if (!engine->initialized)
        return DSGNRG_ERROR_NOT_INITIALIZED;

    // Wrap caller-allocated pointers non-destructively without heap allocation
    juce::AudioBuffer<float> buffer(channel_buffers, static_cast<int>(num_channels), static_cast<int>(num_samples));
    juce::MidiBuffer midiBuffer;

    engine->processor->processBlock(buffer, midiBuffer);
    return DSGNRG_OK;
}

dsgnrg_status_t dsgnrg_engine_export_wav(dsgnrg_engine_t* engine, 
                                         const char* output_filepath, 
                                         double sample_rate, 
                                         int bit_depth, 
                                         int64_t num_samples_to_render, 
                                         dsgnrg_progress_fn progress_callback, 
                                         void* user_data)
{
    if (engine == NULL || engine->processor == NULL)
        return DSGNRG_ERROR_NULL_POINTER;

    if (output_filepath == NULL)
        return DSGNRG_ERROR_INVALID_ARGUMENT;

    DSGNRG::Export::RenderConfig config;
    config.masterOutputFilePath = output_filepath;
    config.sampleRate = (sample_rate > 0.0) ? sample_rate : engine->sampleRate;
    config.bitDepth = (bit_depth == 16 || bit_depth == 32) ? bit_depth : 24;
    config.startSample = 0;
    config.endSample = num_samples_to_render;
    config.tailSeconds = 1.0;
    config.renderDiscreteStems = false;
    config.applyLimiter = true;

    auto progressLambda = [progress_callback, user_data](float progress, const std::string& status) {
        if (progress_callback != NULL)
        {
            progress_callback(progress, status.c_str(), user_data);
        }
    };

    auto result = DSGNRG::Export::OfflineRenderer::render(*engine->processor, config, nullptr, progressLambda);
    return result.success ? DSGNRG_OK : DSGNRG_ERROR_IO_FAILURE;
}

dsgnrg_status_t dsgnrg_engine_export_stems(dsgnrg_engine_t* engine, 
                                           const char* output_directory, 
                                           double sample_rate, 
                                           int bit_depth, 
                                           int64_t num_samples_to_render, 
                                           dsgnrg_progress_fn progress_callback, 
                                           void* user_data)
{
    if (engine == NULL || engine->processor == NULL)
        return DSGNRG_ERROR_NULL_POINTER;

    if (output_directory == NULL)
        return DSGNRG_ERROR_INVALID_ARGUMENT;

    DSGNRG::Export::RenderConfig config;
    config.outputDirectory = output_directory;
    config.filenamePrefix = "dsgnrg";
    config.sampleRate = (sample_rate > 0.0) ? sample_rate : engine->sampleRate;
    config.bitDepth = (bit_depth == 16 || bit_depth == 32) ? bit_depth : 24;
    config.startSample = 0;
    config.endSample = num_samples_to_render;
    config.tailSeconds = 1.0;
    config.renderDiscreteStems = true;
    config.applyLimiter = true;

    auto progressLambda = [progress_callback, user_data](float progress, const std::string& status) {
        if (progress_callback != NULL)
        {
            progress_callback(progress, status.c_str(), user_data);
        }
    };

    auto result = DSGNRG::Export::OfflineRenderer::render(*engine->processor, config, nullptr, progressLambda);
    return result.success ? DSGNRG_OK : DSGNRG_ERROR_IO_FAILURE;
}

dsgnrg_status_t dsgnrg_engine_send_midi(dsgnrg_engine_t* engine, 
                                        const uint8_t* midi_bytes, 
                                        size_t num_bytes, 
                                        int32_t sample_offset)
{
    if (engine == NULL || engine->processor == NULL)
        return DSGNRG_ERROR_NULL_POINTER;

    if (midi_bytes == NULL || num_bytes == 0 || num_bytes > 3)
        return DSGNRG_ERROR_INVALID_ARGUMENT;

    juce::MidiMessage msg(midi_bytes, static_cast<int>(num_bytes), 0.0);
    bool queued = engine->processor->getLockFreeMidiQueue().push(msg, sample_offset);
    return queued ? DSGNRG_OK : DSGNRG_ERROR_OUT_OF_MEMORY;
}

dsgnrg_status_t dsgnrg_engine_send_note_on(dsgnrg_engine_t* engine, 
                                           int channel, 
                                           int note_number, 
                                           float velocity, 
                                           int32_t sample_offset)
{
    if (engine == NULL || engine->processor == NULL)
        return DSGNRG_ERROR_NULL_POINTER;

    if (channel < 1 || channel > 16 || note_number < 0 || note_number > 127)
        return DSGNRG_ERROR_INVALID_ARGUMENT;

    const int velInt = juce::jlimit(1, 127, static_cast<int>(velocity * 127.0f));
    auto msg = juce::MidiMessage::noteOn(channel, note_number, (juce::uint8)velInt);
    bool queued = engine->processor->getLockFreeMidiQueue().push(msg, sample_offset);
    return queued ? DSGNRG_OK : DSGNRG_ERROR_OUT_OF_MEMORY;
}

dsgnrg_status_t dsgnrg_engine_send_note_off(dsgnrg_engine_t* engine, 
                                            int channel, 
                                            int note_number, 
                                            int32_t sample_offset)
{
    if (engine == NULL || engine->processor == NULL)
        return DSGNRG_ERROR_NULL_POINTER;

    if (channel < 1 || channel > 16 || note_number < 0 || note_number > 127)
        return DSGNRG_ERROR_INVALID_ARGUMENT;

    auto msg = juce::MidiMessage::noteOff(channel, note_number);
    bool queued = engine->processor->getLockFreeMidiQueue().push(msg, sample_offset);
    return queued ? DSGNRG_OK : DSGNRG_ERROR_OUT_OF_MEMORY;
}

dsgnrg_status_t dsgnrg_engine_trigger_composition(dsgnrg_engine_t* engine)
{
    if (engine == NULL || engine->processor == NULL)
        return DSGNRG_ERROR_NULL_POINTER;

    engine->processor->triggerComposition();
    return DSGNRG_OK;
}

dsgnrg_status_t dsgnrg_engine_set_genre(dsgnrg_engine_t* engine, const char* genre_name)
{
    if (engine == NULL || engine->processor == NULL)
        return DSGNRG_ERROR_NULL_POINTER;
    if (genre_name == NULL)
        return DSGNRG_ERROR_INVALID_ARGUMENT;

    return engine->processor->setGenreByName(genre_name) ? DSGNRG_OK : DSGNRG_ERROR_INVALID_ARGUMENT;
}

dsgnrg_status_t dsgnrg_engine_load_break_file(dsgnrg_engine_t* engine, const char* filepath)
{
    if (engine == NULL || engine->processor == NULL)
        return DSGNRG_ERROR_NULL_POINTER;
    if (filepath == NULL)
        return DSGNRG_ERROR_INVALID_ARGUMENT;

    juce::String err;
    const bool ok = engine->processor->loadBreakSampleFile(juce::File(filepath), err);
    return ok ? DSGNRG_OK : DSGNRG_ERROR_IO_FAILURE;
}

dsgnrg_status_t dsgnrg_engine_export_midi(dsgnrg_engine_t* engine, const char* output_filepath, int bars)
{
    if (engine == NULL || engine->processor == NULL)
        return DSGNRG_ERROR_NULL_POINTER;
    if (output_filepath == NULL)
        return DSGNRG_ERROR_INVALID_ARGUMENT;

    const bool ok = engine->processor->exportArrangementToMidiFile(juce::File(output_filepath), bars);
    return ok ? DSGNRG_OK : DSGNRG_ERROR_IO_FAILURE;
}

dsgnrg_status_t dsgnrg_engine_get_status_json(const dsgnrg_engine_t* engine, char* out_buf, size_t out_buf_size)
{
    if (engine == NULL || engine->processor == NULL || out_buf == NULL)
        return DSGNRG_ERROR_NULL_POINTER;
    if (out_buf_size < 16)
        return DSGNRG_ERROR_INVALID_ARGUMENT;

    const auto breakInfo = engine->processor->getBreakSampleInfo();
    juce::DynamicObject::Ptr obj = new juce::DynamicObject();
    obj->setProperty("version", "2.0.0");
    obj->setProperty("headless", true);
    obj->setProperty("initialized", engine->initialized);
    obj->setProperty("sampleRate", engine->sampleRate);
    obj->setProperty("maxBlockSize", static_cast<int>(engine->maxBlockSize));
    obj->setProperty("bpm", engine->processor->getTransportController().getBpm());
    obj->setProperty("isPlaying", engine->processor->getTransportController().isPlaying());
    obj->setProperty("positionSamples", static_cast<double>(engine->processor->getTransportController().getSamplePosition()));
    obj->setProperty("breakLoadedFromFile", breakInfo.loadedFromFile);
    obj->setProperty("breakFilePath", juce::String(breakInfo.filePath));
    obj->setProperty("breakSampleRate", breakInfo.sourceSampleRate);
    obj->setProperty("breakEstimatedBpm", breakInfo.estimatedBpm);

    const std::string json = juce::JSON::toString(juce::var(obj.get()), true).toStdString();
    if (json.size() + 1 > out_buf_size)
        return DSGNRG_ERROR_OUT_OF_MEMORY;

    std::memcpy(out_buf, json.c_str(), json.size() + 1);
    return DSGNRG_OK;
}

dsgnrg_status_t dsgnrg_engine_load_project_file(dsgnrg_engine_t* engine, const char* filepath)
{
    if (engine == NULL || engine->processor == NULL)
        return DSGNRG_ERROR_NULL_POINTER;

    if (filepath == NULL)
        return DSGNRG_ERROR_INVALID_ARGUMENT;

    juce::File file(filepath);
    if (!file.existsAsFile())
        return DSGNRG_ERROR_IO_FAILURE;

    juce::var parsedJson;
    auto result = juce::JSON::parse(file.loadFileAsString(), parsedJson);
    if (result.failed())
        return DSGNRG_ERROR_INVALID_ARGUMENT;

    engine->processor->syncArrangeSequence(parsedJson);
    return DSGNRG_OK;
}

dsgnrg_status_t dsgnrg_engine_load_project_json(dsgnrg_engine_t* engine, const char* json_utf8)
{
    if (engine == NULL || engine->processor == NULL)
        return DSGNRG_ERROR_NULL_POINTER;

    if (json_utf8 == NULL)
        return DSGNRG_ERROR_INVALID_ARGUMENT;

    juce::var parsedJson;
    auto result = juce::JSON::parse(juce::String::fromUTF8(json_utf8), parsedJson);
    if (result.failed())
        return DSGNRG_ERROR_INVALID_ARGUMENT;

    engine->processor->syncArrangeSequence(parsedJson);
    return DSGNRG_OK;
}

dsgnrg_status_t dsgnrg_engine_set_parameter(dsgnrg_engine_t* engine, const char* param_id, float value)
{
    if (engine == NULL || engine->processor == NULL)
        return DSGNRG_ERROR_NULL_POINTER;

    if (param_id == NULL)
        return DSGNRG_ERROR_INVALID_ARGUMENT;

    if (auto* param = engine->processor->getAPVTS().getParameter(param_id))
    {
        param->setValueNotifyingHost(param->convertTo0to1(value));
        return DSGNRG_OK;
    }
    return DSGNRG_ERROR_INVALID_ARGUMENT;
}

float dsgnrg_engine_get_parameter(const dsgnrg_engine_t* engine, const char* param_id)
{
    if (engine == NULL || engine->processor == NULL || param_id == NULL)
        return 0.0f;

    if (auto* param = const_cast<DSGNRGAudioProcessor*>(engine->processor.get())->getAPVTS().getParameter(param_id))
    {
        return param->convertFrom0to1(param->getValue());
    }
    return 0.0f;
}

const char* dsgnrg_status_to_string(dsgnrg_status_t status)
{
    switch (status)
    {
        case DSGNRG_OK:                     return "Operation successful";
        case DSGNRG_ERROR_INVALID_ARGUMENT: return "Invalid argument provided";
        case DSGNRG_ERROR_NULL_POINTER:     return "Null pointer encountered";
        case DSGNRG_ERROR_OUT_OF_MEMORY:    return "Out of memory / queue full";
        case DSGNRG_ERROR_NOT_INITIALIZED:  return "Engine not initialized";
        case DSGNRG_ERROR_IO_FAILURE:       return "File I/O operation failed";
        case DSGNRG_ERROR_UNSUPPORTED:      return "Unsupported configuration";
        case DSGNRG_ERROR_INTERNAL:         return "Internal engine error";
        default:                            return "Unknown error";
    }
}

} // extern "C"
