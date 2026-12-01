"""Write parsed registry records to PostgreSQL. Tables are owned by Prisma (prisma/schema.prisma).

All values go through COPY or bound parameters; no SQL is built from data.
"""

from dataclasses import dataclass

import psycopg

from ..common.archive import ArchiveInfo
from ..common.runs import OlderArchiveError, finish_run
from .parse import CompanyRecord

__all__ = ["LoadCounts", "OlderArchiveError", "known_inns", "load_companies"]


@dataclass(frozen=True)
class LoadCounts:
    inserted: int
    updated: int
    left_registry: int


_STAGE_DDL = """
CREATE TEMP TABLE stage_companies (
    inn text PRIMARY KEY, entity_type text, ogrn text, name_full text, name_short text,
    region_code text, region text, district text, city text, locality text,
    msp_category smallint, msp_included_at date, is_new_msp boolean, employees integer,
    okved_main text, okved_main_name text, okved_match text
) ON COMMIT DROP;
CREATE TEMP TABLE stage_okveds (
    inn text, kind text, code text, name text, is_main boolean, version text
) ON COMMIT DROP;
CREATE TEMP TABLE stage_products (
    inn text, code text, name text, innovative boolean
) ON COMMIT DROP;
"""

_UPSERT = """
WITH up AS (
    INSERT INTO companies (
        inn, entity_type, ogrn, name_full, name_short, region_code, region, district, city,
        locality, msp_category, msp_included_at, is_new_msp, employees, okved_main,
        okved_main_name, okved_match, in_msp_registry, first_seen_at, last_seen_at,
        last_import_run_id, updated_at
    )
    SELECT inn, entity_type::entity_type, ogrn, name_full, name_short, region_code, region,
           district, city, locality, msp_category, msp_included_at, is_new_msp, employees,
           okved_main, okved_main_name, okved_match::okved_match, true, %(data_date)s,
           %(data_date)s, %(run_id)s, now()
    FROM stage_companies
    ON CONFLICT (inn) DO UPDATE SET
        entity_type = EXCLUDED.entity_type, ogrn = EXCLUDED.ogrn,
        name_full = EXCLUDED.name_full, name_short = EXCLUDED.name_short,
        region_code = EXCLUDED.region_code, region = EXCLUDED.region,
        district = EXCLUDED.district, city = EXCLUDED.city, locality = EXCLUDED.locality,
        msp_category = EXCLUDED.msp_category, msp_included_at = EXCLUDED.msp_included_at,
        is_new_msp = EXCLUDED.is_new_msp, employees = EXCLUDED.employees,
        okved_main = EXCLUDED.okved_main, okved_main_name = EXCLUDED.okved_main_name,
        okved_match = EXCLUDED.okved_match, in_msp_registry = true,
        last_seen_at = EXCLUDED.last_seen_at, last_import_run_id = EXCLUDED.last_import_run_id,
        updated_at = now()
    RETURNING (xmax = 0) AS was_inserted
)
SELECT count(*) FILTER (WHERE was_inserted), count(*) FILTER (WHERE NOT was_inserted) FROM up
"""

_REPLACE_CHILDREN = """
DELETE FROM company_okveds o USING companies c, stage_companies s
 WHERE o.company_id = c.id AND c.inn = s.inn;
INSERT INTO company_okveds (company_id, kind, code, name, is_main, version)
SELECT c.id, so.kind::okved_kind, so.code, so.name, so.is_main, so.version
  FROM stage_okveds so JOIN companies c ON c.inn = so.inn;
DELETE FROM company_products p USING companies c, stage_companies s
 WHERE p.company_id = c.id AND c.inn = s.inn;
INSERT INTO company_products (company_id, code, name, innovative)
SELECT c.id, sp.code, sp.name, sp.innovative
  FROM stage_products sp JOIN companies c ON c.inn = sp.inn;
"""

# Companies imported before but absent from this (complete) archive left the registry.
# With exclude_ip only legal entities were read, so only they can be judged.
_MARK_LEFT = """
UPDATE companies SET in_msp_registry = false, updated_at = now()
 WHERE in_msp_registry
   AND last_import_run_id <> %(run_id)s
   AND (NOT %(exclude_ip)s OR entity_type = 'UL')
"""


def known_inns(conn: psycopg.Connection, exclude_ip: bool) -> set[str]:
    sql = "SELECT inn FROM companies"
    if exclude_ip:
        sql += " WHERE entity_type = 'UL'"
    with conn.cursor() as cur:
        cur.execute(sql)
        return {row[0] for row in cur}


def load_companies(
    conn: psycopg.Connection,
    run_id: int,
    info: ArchiveInfo,
    companies: list[CompanyRecord],
    docs_read: int,
    exclude_ip: bool,
) -> LoadCounts:
    """Upsert all records, replace their ОКВЭД and products, mark companies that left.

    Runs in one transaction: either the whole archive is applied or nothing is.
    """
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(_STAGE_DDL)
        with cur.copy(
            "COPY stage_companies (inn, entity_type, ogrn, name_full, name_short, region_code, "
            "region, district, city, locality, msp_category, msp_included_at, is_new_msp, "
            "employees, okved_main, okved_main_name, okved_match) FROM STDIN"
        ) as copy:
            for c in companies:
                copy.write_row(
                    (
                        c.inn,
                        c.entity_type,
                        c.ogrn,
                        c.name_full,
                        c.name_short,
                        c.region_code,
                        c.region,
                        c.district,
                        c.city,
                        c.locality,
                        c.msp_category,
                        c.msp_included_at,
                        c.is_new_msp,
                        c.employees,
                        c.okved_main,
                        c.okved_main_name,
                        c.okved_match,
                    )
                )
        with cur.copy(
            "COPY stage_okveds (inn, kind, code, name, is_main, version) FROM STDIN"
        ) as copy:
            for c in companies:
                for o in c.okveds:
                    copy.write_row((c.inn, o.kind, o.code, o.name, o.is_main, o.version))
        with cur.copy("COPY stage_products (inn, code, name, innovative) FROM STDIN") as copy:
            for c in companies:
                for p in c.products:
                    copy.write_row((c.inn, p.code, p.name, p.innovative))

        params = {"data_date": info.data_date, "run_id": run_id, "exclude_ip": exclude_ip}
        cur.execute(_UPSERT, params)
        inserted, updated = cur.fetchone()
        cur.execute(_REPLACE_CHILDREN)
        cur.execute(_MARK_LEFT, params)
        left = cur.rowcount
        finish_run(
            cur,
            run_id,
            docs_read=docs_read,
            matched=len(companies),
            inserted=inserted,
            updated=updated,
            left_registry=left,
        )
    return LoadCounts(inserted=inserted, updated=updated, left_registry=left)
