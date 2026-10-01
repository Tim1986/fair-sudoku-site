#!/usr/bin/env bash
# Assemble the web bundle the native app wraps (same set publish-site.sh ships,
# minus tools/CI). Run before `npx cap sync`.
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"
rm -rf "$SRC/www"; mkdir -p "$SRC/www"
rsync -a --exclude ".DS_Store" \
  "$SRC/index.html" "$SRC/play.html" "$SRC/checker.html" "$SRC/404.html" \
  "$SRC/manifest.webmanifest" "$SRC/sw.js" \
  "$SRC/css" "$SRC/js" "$SRC/icons" "$SRC/puzzles" \
  "$SRC/www/"
echo "www/ assembled"
