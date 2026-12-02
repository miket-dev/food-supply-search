#!/usr/bin/env bash
# Download the directory of Russian cities with coordinates (FS-18) into data/raw/places/city.csv.
# Source: https://github.com/hflabs/city (HFLabs / DaData), licence CC BY-SA 4.0 — keep the
# attribution wherever the coordinates are shown (the map in apps/web).
# Afterwards: cd apps/scraper && uv run python -m scraper.places import && uv run python -m scraper.places geocode
set -euo pipefail

URL="https://raw.githubusercontent.com/hflabs/city/master/city.csv"
DEST_DIR="$(cd "$(dirname "$0")/.." && pwd)/data/raw/places"
mkdir -p "$DEST_DIR"
curl -fSL -o "$DEST_DIR/city.csv.part" "$URL"
if ! head -n 1 "$DEST_DIR/city.csv.part" | grep -q '^address,postal_code,'; then
  echo "Unexpected file format (no CSV header): $URL" >&2
  rm -f "$DEST_DIR/city.csv.part"
  exit 1
fi
mv "$DEST_DIR/city.csv.part" "$DEST_DIR/city.csv"
echo "Saved: $DEST_DIR/city.csv ($(wc -l < "$DEST_DIR/city.csv") lines)"
