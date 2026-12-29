#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# Dedicated per-workspace TEST key. Never touch either edition's release signing settings.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
mkdir -p .toolchain/rust-test
key=.toolchain/rust-test/edition.p12
settings=.toolchain/rust-test/signing.properties
if [[ -s "$key" && -s "$settings" ]]; then exit 0; fi
if [[ -e "$key" || -e "$settings" ]]; then echo "Incomplete local test key" >&2; exit 1; fi
export LOGVAR_TEST_PASSWORD="$(openssl rand -hex 24)"
keytool -genkeypair -storetype PKCS12 -keystore "$key" -alias rust-test \
  -keyalg RSA -keysize 3072 -validity 3650 -dname 'CN=LogVar Rust Test' \
  -storepass:env LOGVAR_TEST_PASSWORD -keypass:env LOGVAR_TEST_PASSWORD
printf 'storeFile=%s\nstorePassword=%s\nkeyAlias=rust-test\nkeyPassword=%s\n' \
  "$key" "$LOGVAR_TEST_PASSWORD" "$LOGVAR_TEST_PASSWORD" > "$settings"
