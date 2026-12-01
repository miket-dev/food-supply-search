import io
from datetime import date
from pathlib import Path

import pytest
from lxml import etree

from scraper.rmsp import UnsupportedArchiveError, archive_info
from scraper.rmsp.parse import is_food_wholesale, parse_archive, parse_stream


def parse(xml: bytes, known=frozenset(), exclude_ip=False):
    result = parse_stream(io.BytesIO(xml), known, exclude_ip)
    return result.docs_read, {c.inn: c for c in result.companies}


@pytest.mark.parametrize(
    ("code", "expected"),
    [
        ("46.31", True),
        ("46.3", True),
        ("46.38.1", True),
        ("46.39", True),
        ("46.35", False),
        ("46.35.1", False),
        ("46.2", False),
        ("46.41", False),
        ("10.31", False),
    ],
)
def test_is_food_wholesale(code, expected):
    assert is_food_wholesale(code) is expected


def test_filter_and_match_kind(sample_xml):
    docs_read, companies = parse(sample_xml)
    assert docs_read == 8
    assert set(companies) == {
        "7700000001",
        "4700000003",
        "780400000004",
        "780400000005",
        "6600000008",
    }
    assert companies["7700000001"].okved_match == "main"
    assert companies["6600000008"].okved_match == "main"  # whole group 46.3
    assert companies["4700000003"].okved_match == "extra"
    assert companies["780400000005"].okved_match == "extra"


def test_legal_entity_fields(sample_xml):
    _, companies = parse(sample_xml)
    c = companies["7700000001"]
    assert c.entity_type == "UL"
    assert c.ogrn == "1027700000001"
    assert c.name_full == 'ОБЩЕСТВО С ОГРАНИЧЕННОЙ ОТВЕТСТВЕННОСТЬЮ "ОВОЩБАЗА"'
    assert c.name_short == 'ООО "ОВОЩБАЗА"'
    assert (c.region_code, c.region) == ("77", "г. Москва")
    assert c.msp_category == 2
    assert c.msp_included_at == date(2016, 8, 1)
    assert c.is_new_msp is False
    assert c.employees == 42
    assert (c.okved_main, c.okved_main_name) == ("46.31", "Торговля оптовая фруктами и овощами")


def test_okveds_deduplicated_and_reported_kept(sample_xml):
    _, companies = parse(sample_xml)
    okveds = {(o.kind, o.code): o for o in companies["7700000001"].okveds}
    assert set(okveds) == {("declared", "46.31"), ("declared", "46.35"), ("reported", "46.39")}
    assert okveds[("declared", "46.31")].is_main is True
    assert okveds[("declared", "46.31")].name == "Торговля оптовая фруктами и овощами"


def test_products_whitespace_collapsed(sample_xml):
    _, companies = parse(sample_xml)
    (product,) = companies["7700000001"].products
    assert (product.code, product.name, product.innovative) == (
        "10.39.17",
        "Овощи консервированные",
        False,
    )


def test_missing_optional_fields(sample_xml):
    _, companies = parse(sample_xml)
    c = companies["4700000003"]
    assert c.employees is None
    assert c.city is None and c.locality is None
    assert c.name_short is None
    assert c.region == "Ленинградская обл."
    assert c.district == "Всеволожский р-н"
    assert c.is_new_msp is True


def test_ip_and_kfh(sample_xml):
    _, companies = parse(sample_xml)
    ip, kfh = companies["780400000004"], companies["780400000005"]
    assert (ip.entity_type, ip.name_full, ip.ogrn) == (
        "IP",
        "ИП ИВАНОВА АННА ПЕТРОВНА",
        "319784700000004",
    )
    assert (ip.city, ip.locality) == ("г. Кудрово", "д. Энколово")
    assert (kfh.entity_type, kfh.name_full) == ("KFH", "Глава КФХ ПЕТРОВ ИВАН")


def test_exclude_ip(sample_xml):
    _, companies = parse(sample_xml, exclude_ip=True)
    assert {c.entity_type for c in companies.values()} == {"UL"}
    assert "780400000004" not in companies


def test_known_company_that_no_longer_matches(sample_xml):
    _, companies = parse(sample_xml, known=frozenset({"7700000006", "7700000002"}))
    assert companies["7700000006"].okved_match == "none"
    assert companies["7700000002"].okved_match == "none"  # tobacco now
    assert "7700000007" not in companies  # reported codes don't count


def test_xml_entities_not_expanded():
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<!DOCTYPE Файл [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>'
        '<Файл><Документ ВидСубМСП="1" КатСубМСП="1">'
        '<ОргВклМСП НаимОрг="&xxe;" ИННЮЛ="7700000009"/>'
        '<СвОКВЭД><СвОКВЭДОсн КодОКВЭД="46.31"/></СвОКВЭД></Документ></Файл>'
    ).encode()
    # lxml refuses the external entity instead of reading the file
    with pytest.raises(etree.XMLSyntaxError, match="external entity"):
        parse(xml)


def test_parse_archive_sequential_and_parallel(tmp_path, sample_xml):
    from conftest import make_archive

    archive = make_archive(tmp_path, {"a.xml": sample_xml, "b/c.xml": sample_xml})
    for workers in (1, 2):
        results = list(parse_archive(archive, workers=workers))
        assert sum(r.docs_read for r in results) == 16
        assert sum(len(r.companies) for r in results) == 10


def test_archive_info():
    info = archive_info(Path("x/data-10112026-structure-12052026.zip"))
    assert info.data_date == date(2026, 11, 10)
    assert info.structure == "12052026"
    assert info.source_url.endswith("/7707329152-rsmp/data-10112026-structure-12052026.zip")


@pytest.mark.parametrize(
    "name", ["data-10112026-structure-10062025.zip", "registry.zip", "data-1011-structure-1.zip"]
)
def test_archive_info_rejects_unsupported(name):
    with pytest.raises(UnsupportedArchiveError):
        archive_info(Path(name))
