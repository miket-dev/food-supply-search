"""Search views of the web app (FS-25): refreshed from offers on the test database."""

from scraper.search.refresh import refresh_search


def rows(conn, sql, params=()):
    with conn.cursor() as cur:
        cur.execute(sql, params)
        return cur.fetchall()


def test_refresh_rebuilds_the_search_views(db):
    db.execute("TRUNCATE offers, marketplace_suppliers RESTART IDENTITY CASCADE")
    refresh_search(db)
    assert rows(db, "SELECT count(*) FROM offer_search") == [(0,)]

    with db.cursor() as cur:
        cur.execute(
            """INSERT INTO import_runs (source, source_url, archive_name, data_date,
                                        schema_version, status)
               VALUES ('napolke', 'x', 'x', '2026-12-01', 'x', 'success') RETURNING id"""
        )
        (run_id,) = cur.fetchone()
        # Two offers on one product page (one per region variant) and one without a supplier key
        # source: the product id is the page's smallest offer id.
        cur.execute(
            """INSERT INTO offers (source, source_url, variant, title, category_path, price_from,
                                   supplier_inn, city, fetched_at, raw_path, import_run_id,
                                   first_seen_at, last_seen_at)
               VALUES ('napolke', 'https://n.test/p1', 'msk', 'Сыр моцарелла', 'Сыры', 120,
                       '7701234567', 'Москва', now(), 'x', %(r)s, now(), now()),
                      ('napolke', 'https://n.test/p1', 'spb', 'Сыр моцарелла', 'Сыры', 130,
                       '7701234567', 'Санкт-Петербург', now(), 'x', %(r)s, now(), now()),
                      ('productcenter', 'https://p.test/1', '', 'Кефир', NULL, NULL,
                       NULL, NULL, now(), 'x', %(r)s, now(), now())
               RETURNING id""",
            {"r": run_id},
        )
        first, _, kefir = (r[0] for r in cur.fetchall())
    db.commit()

    # The view does not follow offers until refreshed, as after an import.
    assert rows(db, "SELECT count(*) FROM offer_search") == [(0,)]
    refresh_search(db)

    assert rows(db, "SELECT product_id, skey, region_label FROM offer_search ORDER BY id") == [
        (first, "i7701234567", "Москва"),
        (first, "i7701234567", "Санкт-Петербург"),
        (kefir, f"o{kefir}", None),
    ]
    # Full text matches word forms ("сыры" → "сыр") through offer_search_text.
    assert rows(
        db,
        """SELECT count(*) FROM offer_search_text
           WHERE tsv @@ plainto_tsquery('russian', 'сыры')""",
    ) == [(2,)]
