"""Write companies.is_active for legal entities. All values go through COPY or bound parameters."""

from dataclasses import dataclass

import psycopg

from ..common.runs import finish_run


@dataclass(frozen=True)
class LoadCounts:
    active: int
    inactive: int
    no_data: int


def known_legal_entities(conn: psycopg.Connection) -> dict[str, str]:
    """INN -> okved_match for every legal entity in companies."""
    with conn.cursor() as cur:
        cur.execute("SELECT inn, okved_match::text FROM companies WHERE entity_type = 'UL'")
        return dict(cur.fetchall())


def load_activity(
    conn: psycopg.Connection, run_id: int, flags: dict[str, bool], docs_read: int
) -> LoadCounts:
    """Set is_active from flags (INN -> bool); legal entities not in flags get NULL (no data).

    One transaction: either the whole archive is applied or nothing is.
    """
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            "CREATE TEMP TABLE stage_activity (inn text PRIMARY KEY, is_active boolean) "
            "ON COMMIT DROP"
        )
        with cur.copy("COPY stage_activity (inn, is_active) FROM STDIN") as copy:
            for inn, active in flags.items():
                copy.write_row((inn, active))
        cur.execute(
            """UPDATE companies c SET is_active = s.is_active, updated_at = now()
                 FROM stage_activity s
                WHERE c.inn = s.inn AND c.entity_type = 'UL'
                  AND c.is_active IS DISTINCT FROM s.is_active"""
        )
        changed = cur.rowcount
        cur.execute(
            """UPDATE companies c SET is_active = NULL, updated_at = now()
                WHERE c.entity_type = 'UL' AND c.is_active IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM stage_activity s WHERE s.inn = c.inn)"""
        )
        changed += cur.rowcount
        cur.execute(
            """SELECT count(*) FILTER (WHERE is_active),
                      count(*) FILTER (WHERE NOT is_active),
                      count(*) FILTER (WHERE is_active IS NULL)
                 FROM companies WHERE entity_type = 'UL'"""
        )
        active, inactive, no_data = cur.fetchone()
        finish_run(cur, run_id, docs_read=docs_read, matched=len(flags), updated=changed)
    return LoadCounts(active=active, inactive=inactive, no_data=no_data)
