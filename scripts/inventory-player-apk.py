#!/usr/bin/env python3
"""Inventory an APK for license review; this is not a signature or source audit."""
import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile


def digest(stream):
    hasher = hashlib.sha256()
    for block in iter(lambda: stream.read(1024 * 1024), b""):
        hasher.update(block)
    return hasher.hexdigest()


def inventory(path):
    with path.open("rb") as file:
        apk_sha256 = digest(file)
    with ZipFile(path) as archive:
        names = archive.namelist()
        if len(names) != len(set(names)):
            raise ValueError("APK contains duplicate ZIP entries")
        libraries = []
        for name in sorted(names):
            parts = name.split("/")
            if len(parts) == 3 and parts[0] == "lib" and parts[2].endswith(".so"):
                with archive.open(name) as file:
                    libraries.append({"path": name, "sha256": digest(file)})
        if not libraries:
            raise ValueError("APK contains no native libraries")
    return {"apk": path.name, "apkSha256": apk_sha256, "nativeLibraries": libraries}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    report = inventory(args.apk)
    args.output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
