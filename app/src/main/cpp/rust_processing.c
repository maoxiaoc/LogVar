// SPDX-License-Identifier: AGPL-3.0-only
#include <node_api.h>
#include <stdlib.h>
#include <stdint.h>

extern char *logvar_process(const uint8_t *input, size_t length);
extern void logvar_free(char *result);

static napi_value transform(napi_env env, napi_callback_info info) {
    napi_value arg, result;
    size_t argc = 1, length = 0;
    if (napi_get_cb_info(env, info, &argc, &arg, NULL, NULL) != napi_ok ||
        argc != 1 || napi_get_value_string_utf8(env, arg, NULL, 0, &length) != napi_ok ||
        length > 4 * 1024 * 1024) goto fallback;
    char *input = malloc(length + 1);
    if (!input) goto fallback;
    size_t copied = 0;
    napi_status status = napi_get_value_string_utf8(env, arg, input, length + 1, &copied);
    char *output = (status == napi_ok && copied == length) ?
        logvar_process((const uint8_t *)input, length) : NULL;
    free(input);
    if (output) {
        status = napi_create_string_utf8(env, output, NAPI_AUTO_LENGTH, &result);
        logvar_free(output);
        if (status == napi_ok) return result;
    }
fallback:
    napi_get_undefined(env, &result);
    return result;
}

NAPI_MODULE_INIT() {
    napi_value fn;
    if (napi_create_function(env, "transform", NAPI_AUTO_LENGTH, transform, NULL, &fn) != napi_ok ||
        napi_set_named_property(env, exports, "transform", fn) != napi_ok) {
        napi_throw_error(env, NULL, "Cannot register Rust processing");
        return NULL;
    }
    return exports;
}
