#!/usr/bin/env bash
# Download a monthly archive of the FNS dataset "Сведения о суммах доходов и расходов
# по данным бухгалтерской (финансовой) отчётности" (revexp) into data/raw/revexp/.
# With no argument it picks the newest archive on the dataset page.
#
# Usage: scripts/download-revexp.sh [data-YYYYMMDD-structure-YYYYMMDD.zip]
#
# Resumes interrupted downloads, skips a file that is already complete, checks the size
# and ZIP integrity. Afterwards update docs/sources/README.md with the new local copy.
set -euo pipefail

PAGE_URL="https://www.nalog.gov.ru/opendata/7707329152-revexp/"
BASE_URL="https://file.nalog.ru/opendata/7707329152-revexp"
SUPPORTED_STRUCTURE="20180110"   # schema the parser supports: docs/sources/revexp/
UA="Mozilla/5.0"
DEST_DIR="$(cd "$(dirname "$0")/.." && pwd)/data/raw/revexp"

name="${1:-}"
if [[ -z "$name" ]]; then
  # Names look like data-20261125-structure-20180110.zip; the data date is YYYYMMDD,
  # so a plain sort puts the newest last.
  name="$(curl -fsSL -A "$UA" "$PAGE_URL" \
    | grep -oE 'data-[0-9]{8}-structure-[0-9]{8}\.zip' | sort -u | tail -n 1 || true)"
fi

if [[ ! "$name" =~ ^data-([0-9]{8})-structure-([0-9]{8})\.zip$ ]]; then
  echo "Could not determine the archive name (got: '$name')." >&2
  exit 1
fi
structure="${BASH_REMATCH[2]}"
if [[ "$structure" != "$SUPPORTED_STRUCTURE" ]]; then
  echo "WARNING: archive uses structure-$structure, the parser supports structure-$SUPPORTED_STRUCTURE." >&2
  echo "         Download continues; save the new XSD to docs/sources/revexp/ and update the parser before importing." >&2
fi

mkdir -p "$DEST_DIR"
cd "$DEST_DIR"
url="$BASE_URL/$name"

expected="$(curl -fsSIL -A "$UA" "$url" | tr -d '\r' \
  | awk 'tolower($1) == "content-length:" { n = $2 } END { print n }')"
size_of() { if [[ -f "$1" ]]; then wc -c < "$1" | tr -d ' '; else echo 0; fi; }

if [[ -n "$expected" && "$(size_of "$name")" == "$expected" ]]; then
  echo "Already downloaded: $DEST_DIR/$name"
else
  echo "Downloading $url (${expected:-unknown} bytes) -> $DEST_DIR/$name"
  curl -fL -A "$UA" --retry 10 --retry-delay 10 --retry-all-errors -C - -o "$name" "$url"
  actual="$(size_of "$name")"
  if [[ -n "$expected" && "$actual" != "$expected" ]]; then
    echo "Size mismatch: got $actual bytes, expected $expected." >&2
    exit 1
  fi
fi

echo "Checking ZIP integrity..."
if command -v unzip > /dev/null; then
  unzip -tq "$name"
else
  for py in python3 python; do
    if "$py" -c "import zipfile" 2> /dev/null; then
      "$py" -I -c 'import sys, zipfile; bad = zipfile.ZipFile(sys.argv[1]).testzip(); sys.exit(f"Corrupt member: {bad}" if bad else 0)' "$name"
      break
    fi
  done
fi

echo "OK: $DEST_DIR/$name"
echo "Next: update docs/sources/README.md (local copy, date, size)."
