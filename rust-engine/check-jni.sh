#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
cargo build --locked --lib
out="${CARGO_TARGET_DIR:-target}"
mkdir -p "$out/jvm"
javac --release 17 -d "$out/jvm" jvm/app/logvar/*.java
java -Xcheck:jni -Djava.library.path="$out/debug" -cp "$out/jvm" app.logvar.RuntimeCheck
