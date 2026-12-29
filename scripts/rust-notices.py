#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-only
"""Gather license texts from the actual locked Android dependency graph."""
import json
from pathlib import Path
import subprocess

root = Path(__file__).resolve().parents[1]
metadata = subprocess.check_output([
    "cargo", "metadata", "--locked", "--format-version", "1",
    "--filter-platform", "aarch64-linux-android"
], cwd=root / "rust-engine")
parts = [
    "LogVar Rust Edition · AGPL-3.0-only",
    "Corresponding source: https://github.com/maoxiaoc/LogVar/tree/rust-edition",
    (root / "NOTICE.md").read_text(),
    (root / "LICENSE").read_text()
]
for crate in json.loads(metadata)["packages"]:
    if not crate["source"]:
        continue
    files = sorted(Path(crate["manifest_path"]).parent.glob("LICENSE*"))
    if not files:
        raise RuntimeError("Missing license for " + crate["name"])
    parts.append(f'{crate["name"]} {crate["version"]} · {crate["license"]}')
    for file in files:
        parts.extend([file.name, file.read_text()])
out = root / "app/build/generated/rustLicenses/RUST-NOTICES.txt"
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text("\n\n".join(parts))
