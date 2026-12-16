/**
 * @file test_dsgnrg_c99_full.c
 * @brief Comprehensive Pure C99 ABI Symbol Availability and Runtime Execution Verification
 */

#include "../../Source/Headless/dsgnrg_engine_c.h"
#include <stdio.h>
#include <stdlib.h>
#include <assert.h>
#include <string.h>

static void test_progress_callback(float progress_norm, const char* status_message, void* user_data) {
    (void)progress_norm;
    (void)status_message;
    int* counter = (int*)user_data;
    if (counter) (*counter)++;
}

int main(void) {
    printf("[C99 ABI FULL] Beginning pure C99 ABI lifecycle and symbol execution test...\n");

    /* 1. Verify Enum Values */
    assert(DSGNRG_OK == 0);
    assert(DSGNRG_ERROR_INVALID_ARGUMENT == -1);
    assert(DSGNRG_ERROR_NULL_POINTER == -2);
    assert(DSGNRG_ERROR_OUT_OF_MEMORY == -3);
    assert(DSGNRG_ERROR_NOT_INITIALIZED == -4);
    assert(DSGNRG_ERROR_IO_FAILURE == -5);
    assert(DSGNRG_ERROR_UNSUPPORTED == -6);
    assert(DSGNRG_ERROR_INTERNAL == -7);

    assert(DSGNRG_BUS_MASTER == 0);
    assert(DSGNRG_BUS_KICK == 1);
    assert(DSGNRG_BUS_SNARE == 2);
    assert(DSGNRG_BUS_BREAKS == 3);
    assert(DSGNRG_BUS_SUB_BASS == 4);
    assert(DSGNRG_BUS_REESE == 5);
    assert(DSGNRG_BUS_PADS == 6);
    assert(DSGNRG_BUS_LEADS_FX == 7);
    assert(DSGNRG_NUM_BUSES == 8);
    printf("  [PASS] Enums and status codes verified.\n");

    /* 2. Lifecycle APIs */
    dsgnrg_engine_t* engine = dsgnrg_engine_create();
    assert(engine != NULL);
    printf("  [PASS] dsgnrg_engine_create succeeded.\n");

    dsgnrg_status_t status = dsgnrg_engine_init(engine, 48000.0, 512);
    assert(status == DSGNRG_OK);
    printf("  [PASS] dsgnrg_engine_init succeeded.\n");

    /* 3. Transport APIs */
    status = dsgnrg_engine_set_bpm(engine, 174.5);
    assert(status == DSGNRG_OK);
    double bpm = dsgnrg_engine_get_bpm(engine);
    assert(bpm >= 174.49 && bpm <= 174.51);

    status = dsgnrg_engine_set_loop(engine, 0, 96000, 1);
    assert(status == DSGNRG_OK);

    assert(dsgnrg_engine_is_playing(engine) == 0);
    status = dsgnrg_engine_play(engine);
    assert(status == DSGNRG_OK);
    assert(dsgnrg_engine_is_playing(engine) == 1);

    status = dsgnrg_engine_pause(engine);
    assert(status == DSGNRG_OK);
    assert(dsgnrg_engine_is_playing(engine) == 0);

    status = dsgnrg_engine_seek(engine, 48000);
    assert(status == DSGNRG_OK);
    assert(dsgnrg_engine_get_position(engine) == 48000);

    status = dsgnrg_engine_stop(engine);
    assert(status == DSGNRG_OK);
    assert(dsgnrg_engine_is_playing(engine) == 0);
    assert(dsgnrg_engine_get_position(engine) == 0);
    printf("  [PASS] Transport controls (play, pause, stop, seek, bpm, loop) verified.\n");

    /* 4. Real-Time Audio Block Processing */
    float leftBuffer[512] = {0};
    float rightBuffer[512] = {0};
    float* channels[2];
    channels[0] = leftBuffer;
    channels[1] = rightBuffer;

    status = dsgnrg_engine_render_block(engine, channels, 2, 512);
    assert(status == DSGNRG_OK);
    printf("  [PASS] dsgnrg_engine_render_block succeeded.\n");

    /* 5. Real-Time MIDI Push APIs */
    status = dsgnrg_engine_send_note_on(engine, 10, 36, 0.95f, 0);
    assert(status == DSGNRG_OK);

    status = dsgnrg_engine_send_note_off(engine, 10, 36, 256);
    assert(status == DSGNRG_OK);

    uint8_t rawMidi[3] = { 0x90, 60, 100 };
    status = dsgnrg_engine_send_midi(engine, rawMidi, 3, 0);
    assert(status == DSGNRG_OK);
    printf("  [PASS] MIDI push APIs (note_on, note_off, raw midi) verified.\n");

    /* 6. Parameters & Status Strings */
    status = dsgnrg_engine_set_parameter(engine, "cutoff", 0.5f);
    assert(status == DSGNRG_OK);
    float paramVal = dsgnrg_engine_get_parameter(engine, "cutoff");
    (void)paramVal;

    const char* okStr = dsgnrg_status_to_string(DSGNRG_OK);
    assert(okStr != NULL && strlen(okStr) > 0);
    const char* errStr = dsgnrg_status_to_string(DSGNRG_ERROR_INVALID_ARGUMENT);
    assert(errStr != NULL && strlen(errStr) > 0);
    printf("  [PASS] Parameter & status string APIs verified.\n");

    /* 7. Progress callback function pointer signature */
    int cbCount = 0;
    dsgnrg_progress_fn cb = test_progress_callback;
    cb(0.5f, "Testing callback", &cbCount);
    assert(cbCount == 1);
    printf("  [PASS] Progress callback function pointer verified.\n");

    /* 8. Teardown */
    dsgnrg_engine_destroy(engine);
    printf("  [PASS] dsgnrg_engine_destroy succeeded.\n");

    printf("\n========================================================\n");
    printf("[C99 ABI FULL VERIFICATION SUCCESS] All symbols linked and executed flawlessly in pure C99!\n");
    printf("========================================================\n");

    return 0;
}