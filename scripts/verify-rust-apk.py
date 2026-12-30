#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-only
"""Fail the build if independent identity, runtime assets or native linkage drift."""
from pathlib import Path
import hashlib
import os
import subprocess
import sys
import tempfile
import zipfile

apk = Path(sys.argv[1])
tools = Path(os.environ["ANDROID_HOME"]) / "build-tools/34.0.0"
llvm = Path(os.environ["ANDROID_NDK_HOME"]) / "toolchains/llvm/prebuilt/linux-x86_64/bin"
root = Path(__file__).resolve().parents[1]
subprocess.run([tools/"apksigner", "verify", "--verbose", "--print-certs", apk], check=True)
subprocess.run([tools/"zipalign", "-c", "4", apk], check=True)
manifest = subprocess.check_output([tools/"aapt", "dump", "badging", apk], text=True)
print(manifest.splitlines()[0])
assert "package: name='app.logvar.rust'" in manifest
version = subprocess.check_output([sys.executable, root/"scripts/rust-version.py"], text=True).strip()
assert f"versionName='{version}'" in manifest
assert apk.name == f"LogVar-Rust-{version}-arm64-v8a.apk"
assert "versionCode='20'" in manifest
assert "application-label:'LogVar Rust'" in manifest

with zipfile.ZipFile(apk) as archive, tempfile.TemporaryDirectory() as tmp:
    assert archive.testzip() is None
    entries = archive.namelist()
    assert not any(Path(n).name in {'.env','rust-signing.properties','release-signing.properties'}
                   or n.endswith(('.jks','.keystore','.p12')) for n in entries)
    assert {n.split('/')[1] for n in entries if n.startswith('lib/')} == {'arm64-v8a'}
    base = "assets/nodejs-project/"
    for relative in ['main.cjs','danmu_api/server.js','danmu_api/utils/rust-runtime.cjs',
                     'danmu_api/utils/danmu-util.js','danmu_api/utils/dan-any.js','danmu_api/utils/merge-util.js',
                     'danmu_api/utils/playback-title.js','danmu_api/configs/globals.js']:
        assert archive.read(base+relative) == (root/"app/src/main/assets/nodejs-project"/relative).read_bytes()
    for dependency in ['node_modules/zod/package.json','node_modules/fast-xml-parser/package.json',
                       'danmu_api/sources/hongguo-catalog.json']:
        assert base+dependency in entries
    assert b"logvar-engine" in archive.read("assets/RUST-NOTICES.txt") or b"LogVar Rust Edition" in archive.read("assets/RUST-NOTICES.txt")
    for lib in ['logvar_engine','logvar_processing','logvar_native','node','c++_shared']:
        name = 'lib'+lib+'.so'
        file = Path(tmp)/name
        file.write_bytes(archive.read('lib/arm64-v8a/'+name))
        elf = subprocess.check_output([llvm/'llvm-readelf','-h','-lW','-d',file], text=True)
        assert 'AArch64' in elf
        alignment = {line.split()[-1] for line in elf.splitlines() if line.strip().startswith('LOAD ')}
        print(name,'alignment',sorted(alignment))
        if lib.startswith('logvar_'):
            assert alignment == {'0x4000'}
            symbols = subprocess.check_output([llvm/'llvm-nm','-D','--defined-only',file], text=True)
            if lib == 'logvar_engine':
                assert ' T logvar_process' in symbols and ' T logvar_free' in symbols
            if lib == 'logvar_native':
                assert 'Java_app_logvar_NodeRuntime_start' in symbols
            if lib == 'logvar_processing':
                assert 'napi_register_module_v1' in symbols
                assert '[libnode.so]' in elf and '[liblogvar_engine.so]' in elf

print(apk.name, apk.stat().st_size, "bytes", hashlib.sha256(apk.read_bytes()).hexdigest())
print('Checks are static APK checks. No physical-device validation.')
