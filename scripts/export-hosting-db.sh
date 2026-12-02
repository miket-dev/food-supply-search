#!/usr/bin/env bash
# Dump the local database for the hosted prototype (small Postgres: 0.25 vCPU, 1 GiB RAM).
#
# The dump keeps the full schema (so Prisma migrations match) but leaves out the DATA of
# company_okveds: 15.8 M rows / ~9.4 GB of every company's ОКВЭД codes, which the web app does not
# use (companies.okved_main and company_categories cover it). A logical dump also drops the dead
# rows left by repeated imports, so no VACUUM is needed.
#
# Usage: scripts/export-hosting-db.sh            -> data/export/fss-hosting.dump
# Restore on the host: pg_restore --no-owner --no-privileges -d "$HOSTING_DATABASE_URL" data/export/fss-hosting.dump
#
# The dump contains personal data of individual entrepreneurs and public contacts: only for a
# database in Russia behind the app's password (PO-DISCUSS.md, п. 2); never commit it.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="$ROOT/data/export"
OUT="$OUT_DIR/fss-hosting.dump"
mkdir -p "$OUT_DIR"

cd "$ROOT"
docker compose exec -T postgres pg_dump -U fss -d fss --format=custom --no-owner --no-privileges \
  --exclude-table-data=public.company_okveds > "$OUT.part"
mv "$OUT.part" "$OUT"
echo "Saved: $OUT ($(du -h "$OUT" | cut -f1))"
