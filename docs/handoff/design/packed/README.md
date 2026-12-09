# Original Hotel OS design boards (lossless parts)

These are the original 4180-wide and 7078-wide SVG exports, stored as reversible text parts because the upload connection rejects the original multi-megabyte payloads. Embedded image data is stored once per board. No image resizing, rasterization, or design edits were performed.

From this directory, run:

```sh
python3 restore_design_boards.py --verify-only
python3 restore_design_boards.py
```

The restored SVG files appear in the parent design directory. The script verifies every part's Git blob hash, the original byte length, original SHA-256 and original Git blob hash. It refuses to overwrite different existing files. Do not commit restored copies alongside these parts unless intentionally replacing the packed representation.

The four other outstanding original uploads (screen review PDF, photo-assets ZIP, 260-screen handoff ZIP and OpenCode kit ZIP) are not contained here. Do not treat this folder as a complete binary handoff.
