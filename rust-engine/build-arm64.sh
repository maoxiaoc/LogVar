#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${ANDROID_NDK_HOME:?Set ANDROID_NDK_HOME to Android NDK r27d}"
grep -Eq '^Pkg.Revision *= *27\.3\.13750724$' "$ANDROID_NDK_HOME/source.properties"
bin="$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/linux-x86_64/bin"
export CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER="$bin/aarch64-linux-android26-clang"
cargo rustc --locked --release --target aarch64-linux-android --lib -- -C link-arg=-Wl,-z,max-page-size=16384 -C link-arg=-Wl,-soname,liblogvar_engine.so
lib="${CARGO_TARGET_DIR:-target}/aarch64-linux-android/release/liblogvar_engine.so"
"$bin/llvm-readelf" -h "$lib" | grep 'Machine:.*AArch64'
for method in start stop; do
  "$bin/llvm-nm" -D --defined-only "$lib" | grep " T Java_app_logvar_RustRuntime_${method}$"
done
"$bin/llvm-readelf" -lW "$lib" | awk '$1=="LOAD" { n++; if ($NF!="0x4000") bad=1 } END { exit(!n || bad) }'
for symbol in logvar_process logvar_free; do
  "$bin/llvm-nm" -D --defined-only "$lib" | grep " T ${symbol}$"
done
