"""Bookkeeping in import_runs: one row per importer run over one source archive."""

import json
from datetime import date

import psycopg

from .archive import ArchiveInfo


class OlderArchiveError(RuntimeError):
    pass


def latest_imported_date(conn: psycopg.Connection, source: str) -> date | None:
    with conn.cursor() as cur:
        cur.execute(
            "SELECT max(data_date) FROM import_runs WHERE source = %s AND status = 'success'",
            (source,),
        )
        row = cur.fetchone()
        return row[0] if row else None


def check_not_older(conn: psycopg.Connection, source: str, info: ArchiveInfo) -> None:
    """Refuse an archive older than one already imported: it would overwrite newer data."""
    latest = latest_imported_date(conn, source)
    if latest is not None and info.data_date < latest:
        raise OlderArchiveError(
            f"Archive is as of {info.data_date:%d.%m.%Y}, but {source} data as of "
            f"{latest:%d.%m.%Y} is already imported; refusing to overwrite newer data."
        )


def start_run(conn: psycopg.Connection, source: str, info: ArchiveInfo, options: dict) -> int:
    with conn.cursor() as cur:
        cur.execute(
            """INSERT INTO import_runs
                   (source, source_url, archive_name, data_date, schema_version, options, status)
               VALUES (%s, %s, %s, %s, %s, %s, 'running') RETURNING id""",
            (
                source,
                info.source_url,
                info.name,
                info.data_date,
                info.structure,
                json.dumps(options),
            ),
        )
        run_id = cur.fetchone()[0]
    conn.commit()
    return run_id


def finish_run(
    cur: psycopg.Cursor,
    run_id: int,
    *,
    docs_read: int = 0,
    matched: int = 0,
    inserted: int = 0,
    updated: int = 0,
    left_registry: int = 0,
) -> None:
    """Mark the run successful (inside the caller's data transaction) and store its counts.

    clock_timestamp(): now() would be the transaction's start time.
    """
    cur.execute(
        """UPDATE import_runs SET status = 'success', finished_at = clock_timestamp(),
                  docs_read = %s, matched = %s, inserted = %s, updated = %s, left_registry = %s
            WHERE id = %s""",
        (docs_read, matched, inserted, updated, left_registry, run_id),
    )


def fail_run(conn: psycopg.Connection, run_id: int, error: str) -> None:
    conn.rollback()
    with conn.cursor() as cur:
        cur.execute(
            """UPDATE import_runs SET status = 'failed', finished_at = clock_timestamp(),
                      error = %s
                WHERE id = %s""",
            (error[:2000], run_id),
        )
    conn.commit()
