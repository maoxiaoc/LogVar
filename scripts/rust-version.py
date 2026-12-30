#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-only
"""Print the locked Rust Edition version only if all distribution metadata agrees."""
import json
from pathlib import Path
import re
import subprocess

root = Path(__file__).resolve().parents[1]
meta = json.loads(subprocess.check_output(
    ["cargo", "metadata", "--locked", "--no-deps", "--format-version", "1"],
    cwd=root / "rust-engine",
))
version = next(p["version"] for p in meta["packages"] if p["name"] == "logvar-engine")
if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+-rust-beta\.[0-9]+", version):
    raise SystemExit("Unexpected Rust Edition version")
tag = "rust-v" + version.replace("-rust-", "-")
apk = f"LogVar-Rust-{version}-arm64-v8a.apk"
checks = {
    "app/build.gradle": [f"versionName '{version}'"],
    "app/src/main/assets/nodejs-project/danmu_api/configs/globals.js": [f"VERSION: '{version}'"],
    "docs/rust/CHANGELOG.md": [f"# LogVar Rust {version}"],
    "docs/rust/editions.md": [tag, apk],
}
for file, fields in checks.items():
    content = (root / file).read_text(encoding="utf-8")
    for field in fields:
        if field not in content:
            raise SystemExit(f"{file} must contain {field}")
print(version)
