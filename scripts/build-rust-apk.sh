#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
set -euo pipefail
cd "$(dirname "$0")/.."
: "${ANDROID_HOME:?Android SDK 36 required}"
export ANDROID_NDK_HOME="${ANDROID_NDK_HOME:-$ANDROID_HOME/ndk/27.3.13750724}"
version=$(python3 scripts/rust-version.py)
./scripts/rust-test-key.sh
gradle -PrustTestSigning=true :app:assembleRelease
out="app/build/rust-edition/$version"
apk="LogVar-Rust-$version-arm64-v8a.apk"
mkdir -p "$out"
cp app/build/outputs/apk/release/*arm64-v8a*release.apk "$out/$apk"
python3 scripts/verify-rust-apk.py "$out/$apk" | tee "$out/APK-CHECKS.txt"
cp docs/rust/{progress,editions,CHANGELOG}.md "$out/"
cp app/build/generated/rustLicenses/RUST-NOTICES.txt "$out/"
(cd "$out" && sha256sum "$apk" > "$apk.sha256")
