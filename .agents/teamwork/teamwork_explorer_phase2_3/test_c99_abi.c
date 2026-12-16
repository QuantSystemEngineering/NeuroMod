/**
 * @file test_c99_abi.c
 * @brief Strict C99 verification of dsgnrg_engine_c.h
 */

#include "dsgnrg_engine_c.h"
#include <stdio.h>
#include <assert.h>

int main(void) {
    /* Verify enum constants are valid in C99 */
    assert(DSGNRG_OK == 0);
    assert(DSGNRG_ERROR_INVALID_ARGUMENT == -1);
    assert(DSGNRG_ERROR_NULL_POINTER == -2);
    assert(DSGNRG_TRANSPORT_STOPPED == 0);
    assert(DSGNRG_BUS_MASTER == 0);
    assert(DSGNRG_NUM_BUSES == 8);

    /* Verify function pointer type syntax */
    dsgnrg_progress_fn cb = NULL;
    (void)cb;

    /* Verify opaque pointer type */
    dsgnrg_engine_t* engine = NULL;
    (void)engine;

    printf("[C99 ABI SMOKE TEST PASSED] dsgnrg_engine_c.h compiles strictly under C99!\n");
    return 0;
}
