#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
cargo build --locked --lib
out="${CARGO_TARGET_DIR:-target}/debug"
cc -std=c11 -Wall -Wextra -Werror -shared -fPIC -I../app/libnode/include/node \
    ../app/src/main/cpp/rust_processing.c -L"$out" -llogvar_engine -Wl,-rpath,'$ORIGIN' -o "$out/liblogvar_processing.so"
node tests/addon.mjs "$out"
