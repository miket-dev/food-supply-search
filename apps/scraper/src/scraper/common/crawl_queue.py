"""The crawl_pages queue (table owned by Prisma): which marketplace pages to fetch next.

Each fetch is committed on its own, so an interrupted crawl continues where it stopped.
"""

from dataclasses import dataclass
from datetime import datetime

import psycopg


@dataclass(frozen=True)
class QueuedPage:
    id: int
    url: str


def enqueue(
    conn: psycopg.Connection, source: str, kind: str, urls: list[str], seen_at: datetime
) -> int:
    """Add new URLs as pending; for known ones only refresh last_seen_at. Returns new count."""
    if not urls:
        return 0
    with conn.cursor() as cur:
        cur.execute(
            """WITH ins AS (
                   INSERT INTO crawl_pages (source, url, kind, last_seen_at)
                   SELECT %s, u, %s::crawl_kind, %s FROM unnest(%s::text[]) AS u
                   ON CONFLICT (url) DO UPDATE SET last_seen_at = EXCLUDED.last_seen_at,
                                                   updated_at = now()
                   RETURNING (xmax = 0) AS was_inserted
               )
               SELECT count(*) FILTER (WHERE was_inserted) FROM ins""",
            (source, kind, seen_at, list(dict.fromkeys(urls))),
        )
        (new,) = cur.fetchone()
    conn.commit()
    return new


def fresh(conn: psycopg.Connection, url: str, max_age_days: int) -> bool:
    """True if the URL was fetched successfully less than max_age_days ago."""
    with conn.cursor() as cur:
        cur.execute(
            """SELECT 1 FROM crawl_pages
                WHERE url = %s AND status = 'done'
                  AND fetched_at >= now() - make_interval(days => %s)""",
            (url, max_age_days),
        )
        return cur.fetchone() is not None


def due_cards(
    conn: psycopg.Connection, source: str, max_age_days: int, limit: int | None
) -> list[QueuedPage]:
    """Cards never fetched, failed with a retryable error, or fetched more than max_age_days ago
    (todo-FS-13 D6). Gone (404/410) and robots-skipped cards wait for the max age too."""
    with conn.cursor() as cur:
        cur.execute(
            """SELECT id, url FROM crawl_pages
                WHERE source = %s AND kind = 'card'
                  AND (fetched_at IS NULL
                       OR fetched_at < now() - make_interval(days => %s)
                       OR (status = 'failed' AND coalesce(http_status, 0) NOT IN (404, 410)
                           AND attempts < 3))
                ORDER BY fetched_at NULLS FIRST, id
                LIMIT %s""",
            (source, max_age_days, limit),
        )
        return [QueuedPage(*row) for row in cur.fetchall()]


def record_fetch(
    conn: psycopg.Connection,
    url_or_id: int | str,
    *,
    source: str,
    kind: str,
    status: str,
    http_status: int | None = None,
    raw_path: str | None = None,
    error: str | None = None,
    fetched_at: datetime | None = None,
) -> None:
    """Store the outcome of one fetch (insert the URL if it is not queued yet) and commit."""
    with conn.cursor() as cur:
        if isinstance(url_or_id, int):
            cur.execute(
                """UPDATE crawl_pages SET status = %s::crawl_status, attempts = attempts + 1,
                          http_status = %s, raw_path = coalesce(%s, raw_path), error = %s,
                          fetched_at = coalesce(%s, now()), updated_at = now()
                    WHERE id = %s""",
                (status, http_status, raw_path, error, fetched_at, url_or_id),
            )
        else:
            cur.execute(
                """INSERT INTO crawl_pages (source, url, kind, status, attempts, http_status,
                                            raw_path, error, fetched_at, last_seen_at)
                   VALUES (%s, %s, %s::crawl_kind, %s::crawl_status, 1, %s, %s, %s,
                           coalesce(%s, now()), coalesce(%s, now()))
                   ON CONFLICT (url) DO UPDATE SET
                       status = EXCLUDED.status, attempts = crawl_pages.attempts + 1,
                       http_status = EXCLUDED.http_status,
                       raw_path = coalesce(EXCLUDED.raw_path, crawl_pages.raw_path),
                       error = EXCLUDED.error, fetched_at = EXCLUDED.fetched_at,
                       last_seen_at = EXCLUDED.last_seen_at, updated_at = now()""",
                (
                    source,
                    url_or_id,
                    kind,
                    status,
                    http_status,
                    raw_path,
                    error,
                    fetched_at,
                    fetched_at,
                ),
            )
    conn.commit()
