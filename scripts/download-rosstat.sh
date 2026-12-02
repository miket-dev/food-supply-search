#!/usr/bin/env bash
# Download Rosstat price workbooks (FS-11) into data/raw/rosstat/.
#
# Usage: scripts/download-rosstat.sh <file.xlsx> [<file.xlsx> ...]
#   e.g. scripts/download-rosstat.sh sred_potreb_cen_11-2026.xlsx \
#          cena_sx_10-2026.xlsx Proizvoditeli_Cena_10-2026.xlsx
#
# File names change every month (MM-YYYY = the latest month in the file); take the current ones
# from https://rosstat.gov.ru/statistics/price (links to /storage/mediabank/<name>.xlsx).
# Only the three supported tables are accepted. Each file is checked to be an xlsx (ZIP).
# Afterwards import it: uv run python -m scraper.rosstat import --file ../../data/raw/rosstat/<file>
# and update docs/sources/README.md with the new local copy.
set -euo pipefail

BASE_URL="https://rosstat.gov.ru/storage/mediabank"
UA="Mozilla/5.0"
DEST_DIR="$(cd "$(dirname "$0")/.." && pwd)/data/raw/rosstat"

if [[ $# -eq 0 ]]; then
  sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'
  exit 1
fi

mkdir -p "$DEST_DIR"
for name in "$@"; do
  if [[ ! "$name" =~ ^(sred_potreb_cen|cena_sx|Proizvoditeli_Cena)_[0-9]{2}-[0-9]{4}\.xlsx$ ]]; then
    echo "Unsupported file name: '$name' (expected sred_potreb_cen_MM-YYYY.xlsx," \
         "cena_sx_MM-YYYY.xlsx or Proizvoditeli_Cena_MM-YYYY.xlsx)." >&2
    exit 1
  fi
  target="$DEST_DIR/$name"
  if [[ -f "$target" ]]; then
    echo "Already downloaded: $target"
    continue
  fi
  echo "Downloading $BASE_URL/$name"
  curl -fSL -A "$UA" -o "$target.part" "$BASE_URL/$name"
  # An xlsx is a ZIP: it must start with "PK". An HTML error page would not.
  if [[ "$(head -c 2 "$target.part")" != "PK" ]]; then
    echo "Not an xlsx file (the server returned something else): $name" >&2
    rm -f "$target.part"
    exit 1
  fi
  mv "$target.part" "$target"
  echo "Saved: $target ($(wc -c < "$target") bytes)"
done
