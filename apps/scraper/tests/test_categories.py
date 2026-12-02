"""Our categories (FS-20): rule matching, the starting set, seed and apply on the test database."""

import pytest
from conftest import FIXTURES

from scraper.categories import seed
from scraper.categories.load import NotEmptyError, run_apply, run_seed
from scraper.categories.match import Rule, RuleSet
from scraper.productcenter.parse import parse_card

RULES = RuleSet(
    [
        Rule("napolke", "path", "Молочные продукты, яйца", 1),
        Rule("napolke", "path", "Молочные продукты, яйца / Сыры твёрдые", 2),
        Rule("registry", "prefix", "46.32", 10),
        Rule("registry", "prefix", "46.32", 11),
        Rule("registry", "prefix", "46.3", 12),
        Rule("rosstat", "prefix", "10.51", 20),
        Rule("rosstat", "prefix", "10.51.40.130", 21),
        Rule("rosstat", "code", "1204", 30),
    ]
)


def test_path_longest_prefix_wins():
    assert RULES.path("napolke", "Молочные продукты, яйца / Сыры твёрдые") == 2
    assert RULES.path("napolke", "Молочные продукты, яйца / Йогурты ложковые") == 1  # parent
    assert RULES.path("napolke", "Молочные продукты, яйца / Сыры твёрдые / Гауда") == 2
    assert RULES.path("napolke", "Мороженое") is None
    assert RULES.path("productcenter", "Молочные продукты, яйца") is None  # other source
    assert RULES.path("napolke", None) is None


def test_prefix_returns_all_categories_of_the_longest_match():
    assert RULES.prefix("registry", "46.32.1") == [10, 11]
    assert RULES.prefix("registry", "46.39") == [12]
    assert RULES.prefix("registry", "10.11") == []


def test_rosstat_by_code_or_okpd2():
    assert RULES.rosstat("consumer", "1204") == 30
    assert RULES.rosstat("consumer", "12") is None  # consumer codes are exact
    assert RULES.rosstat("producer_industrial", "10.51.40.130") == 21
    assert RULES.rosstat("producer_industrial", "10.51.11.110") == 20


# --- the starting set ---------------------------------------------------------------------


def test_seed_is_consistent():
    slugs = [g for g, _, _ in seed.GROUPS] + [s for _, _, subs in seed.GROUPS for s, _ in subs]
    assert len(slugs) == len(set(slugs))
    assert {slug for *_, slug in seed.rules()} <= set(slugs)


def test_seed_maps_fixture_cards():
    ids = {
        slug: i
        for i, slug in enumerate(
            [g for g, _, _ in seed.GROUPS] + [s for _, _, subs in seed.GROUPS for s, _ in subs]
        )
    }
    rules = RuleSet([Rule(src, kind, value, ids[slug]) for src, kind, value, slug in seed.rules()])
    for name, url in [
        ("card_106513.html", "https://productcenter.ru/products/106513/x"),
        ("card_16106.html", "https://productcenter.ru/products/16106/x"),
    ]:
        card = parse_card((FIXTURES / "productcenter" / name).read_bytes(), url)
        assert rules.path("productcenter", card.category_path) is not None, card.category_path


# --- test database ------------------------------------------------------------------------


def rows(conn, sql, params=()):
    with conn.cursor() as cur:
        cur.execute(sql, params)
        return cur.fetchall()


@pytest.fixture
def cat_db(db):
    db.execute("TRUNCATE categories RESTART IDENTITY CASCADE")
    with db.cursor() as cur:
        cur.execute(
            """INSERT INTO import_runs (source, source_url, archive_name, data_date,
                                        schema_version, status)
               VALUES ('rmsp', 'x', 'x', '2026-11-10', 'x', 'success') RETURNING id"""
        )
        (run_id,) = cur.fetchone()
        cur.execute(
            """INSERT INTO companies (inn, entity_type, name_full, okved_match, okved_main,
                                      first_seen_at, last_seen_at, last_import_run_id)
               VALUES ('7700000001', 'UL', 'Мясной опт', 'main', '46.32.1', '2026-11-10',
                       '2026-11-10', %(r)s),
                      ('7700000002', 'UL', 'Неспециализированный', 'main', '46.39', '2026-11-10',
                       '2026-11-10', %(r)s)
               RETURNING id""",
            {"r": run_id},
        )
        meat_id, general_id = (r[0] for r in cur.fetchall())
        cur.execute(
            """INSERT INTO offers (source, source_url, title, category_path, company_id,
                                   fetched_at, raw_path, import_run_id, first_seen_at,
                                   last_seen_at)
               VALUES ('napolke', 'https://n.test/1', 'Сыр',
                       'Молочные продукты, яйца / Сыры твёрдые', %(g)s, now(), 'x', %(r)s,
                       now(), now()),
                      ('productcenter', 'https://p.test/1', 'Пельмени',
                       'Продукты питания / Кулинария / Пельмени', NULL, now(), 'x', %(r)s, now(),
                       now()),
                      ('napolke', 'https://n.test/2', 'Что-то', NULL, NULL, now(), 'x', %(r)s,
                       now(), now())""",
            {"g": general_id, "r": run_id},
        )
        cur.execute(
            """INSERT INTO market_prices (kind, product_code, product_name, unit, price,
                                          territory_name, territory_level, period, source_url,
                                          file_name, import_run_id)
               VALUES ('consumer', '1204', 'Сыры твердые', 'кг', 900, 'Российская Федерация',
                       'country', '2026-10-01', 'x', 'x', %(r)s),
                      ('producer_industrial', '10.11.31.110', 'Говядина замороженная', 'т',
                       600000, 'Российская Федерация', 'country', '2026-09-01', 'x', 'x', %(r)s)""",
            {"r": run_id},
        )
    db.commit()
    return db, meat_id, general_id


def test_seed_then_apply(cat_db):
    db, meat_id, general_id = cat_db
    summary = run_seed(db)
    assert summary.groups == len(seed.GROUPS) and summary.rules == len(set(seed.rules()))
    with pytest.raises(NotEmptyError):
        run_seed(db)

    result = run_apply(db)
    assert result.offers == {"napolke": 1, "productcenter": 1}
    assert result.prices == 2
    offers = dict(
        rows(
            db,
            "SELECT o.title, c.slug FROM offers o LEFT JOIN categories c ON c.id = o.category_id",
        )
    )
    assert offers == {"Сыр": "cheese-hard", "Пельмени": "frozen-dumplings", "Что-то": None}
    prices = dict(
        rows(
            db,
            "SELECT m.product_code, c.slug FROM market_prices m "
            "JOIN categories c ON c.id = m.category_id",
        )
    )
    assert prices == {"1204": "cheese-hard", "10.11.31.110": "meat-beef"}
    companies = sorted(
        rows(
            db,
            "SELECT cc.company_id, c.slug, cc.source FROM company_categories cc "
            "JOIN categories c ON c.id = cc.category_id",
        )
    )
    assert companies == sorted(
        [
            (meat_id, "meat", "okved_main"),
            (meat_id, "sausages", "okved_main"),
            (general_id, "cheese-hard", "offers"),
        ]
    )
    again = run_apply(db)  # idempotent
    assert again.offers == result.offers
    assert rows(db, "SELECT count(*) FROM company_categories") == [(3,)]
