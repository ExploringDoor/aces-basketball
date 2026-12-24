#!/bin/bash
# The Attitude Board's own code, copied here so the postgame email can draw the board's pictures
# (api/_abart/index.js). Run this after the board changes, then `node tests/abart.test.mjs`.
# usage: api/_abart/sync.sh [path to the attitude-board repo]   (default ~/Desktop/attitude-board)
set -e
SRC="${1:-$HOME/Desktop/attitude-board}"
DST="$(cd "$(dirname "$0")" && pwd)/board"
for f in config.js fakedb.js app.js exportart.js box.js; do cp "$SRC/js/$f" "$DST/$f"; done
(cd "$SRC" && git log --oneline -1 | cut -c1-60) > "$DST/VERSION"
echo "board code copied: $(cat "$DST/VERSION")"
