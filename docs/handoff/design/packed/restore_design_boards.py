#!/usr/bin/env python3
"""Restore the original SVG byte streams; never overwrite a different file."""
import argparse
import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent

def git_sha(data):
    return hashlib.sha1(b"blob " + str(len(data)).encode("ascii") + b"\0" + data).hexdigest()

def restore(board):
    chunks = {"template": [], "images": []}
    for entry in board["parts"]:
        path = ROOT / board["file"] / entry["path"]
        data = path.read_bytes()
        if len(data) != entry["bytes"] or git_sha(data) != entry["git_sha"]:
            raise ValueError(f"Part integrity mismatch: {path}")
        kind = entry["path"].split("-", 1)[0]
        chunks[kind].append(data)
    template = b"".join(chunks["template"]).decode("utf-8")
    images = json.loads(b"".join(chunks["images"]).decode("utf-8"))
    data = re.sub(r"__HOTEL_OS_IMAGE_(\d+)__", lambda m: images[int(m.group(1))], template).encode("utf-8")
    if (len(data) != board["bytes"] or
        hashlib.sha256(data).hexdigest() != board["sha256"] or
        git_sha(data) != board["git_sha"]):
        raise ValueError(f"Original SVG integrity mismatch: {board['file']}")
    return data

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify-only", action="store_true")
    parser.add_argument("--output", type=Path, default=ROOT.parent)
    args = parser.parse_args()
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    if manifest["format"] != "hotel-os-svg-parts-v1":
        raise ValueError("Unsupported archive format")
    results = [(board, restore(board)) for board in manifest["boards"]]
    if not args.verify_only:
        for board, data in results:
            dest = args.output / board["file"]
            if dest.exists() and dest.read_bytes() != data:
                raise FileExistsError(f"Refusing to overwrite {dest}")
        args.output.mkdir(parents=True, exist_ok=True)
        for board, data in results:
            dest = args.output / board["file"]
            if not dest.exists():
                with dest.open("xb") as handle:
                    handle.write(data)
    for board, data in results:
        print(f"PASS {board['file']} {len(data)} bytes SHA256 {board['sha256']}")

if __name__ == "__main__":
    main()
