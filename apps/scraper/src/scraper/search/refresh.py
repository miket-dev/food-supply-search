"""Refreshes the web app's search views (FS-25).

offer_search and offer_search_text are materialized views created by a Prisma migration (the web
app's lists read them instead of the wide offers table). They do not follow changes to offers,
companies, marketplace suppliers or categories until refreshed, so every step that changes those
ends with a refresh: `categories apply` and `places geocode`, the last steps after any import.
"""

import time

import psycopg

VIEWS = ("offer_search", "offer_search_text")


def refresh_search(conn: psycopg.Connection) -> float:
    """Rebuilds both views without blocking readers; returns the seconds it took."""
    started = time.monotonic()
    for view in VIEWS:
        # CONCURRENTLY keeps the web app's searches running during the rebuild (needs the unique
        # index on id, created with the view). View names are constants, not input.
        conn.execute(f"REFRESH MATERIALIZED VIEW CONCURRENTLY {view}")  # noqa: S608
    conn.commit()
    return time.monotonic() - started
