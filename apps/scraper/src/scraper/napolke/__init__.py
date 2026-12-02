"""napolke.ru («На_полке»): wholesale marketplace of food distributors (FS-14).

Suppliers come from the /suppliers page (robots.txt: Allow), prices from the public catalog API
the site itself calls (no login). NOT FOR
PRODUCTION USE: the site's terms (п. 7.12) allow content use only within the service; the
prototype uses it as a test assignment by the user's decision (todo-FS-14 D0).
"""

from dataclasses import dataclass

SOURCE = "napolke"
BASE_URL = "https://napolke.ru"
API = BASE_URL + "/api"
API_QUERY = "?country=RU&lang=RU"

# The API answers JSON only to its own web client; without these it serves the HTML app.
API_HEADERS = {
    "Accept": "application/json",
    "X-Application-Version": "v3",
    "X-Soft-Version": "web v2.0",
}


# Regions of the service: region-level ФИАС GUID -> delivery address in the regional centre.
# Suppliers depend on the delivery zone of the exact address (street and house), so the crawl
# sets it the way a visitor does: the `location` cookie of the site (todo-FS-14).
@dataclass(frozen=True)
class Region:
    name: str
    locality: str
    street: str
    house: str
    lat: float
    lng: float


REGIONS: dict[str, Region] = {
    "0c5b2444-70a0-4932-980c-b4dc0d3f02b5": Region(
        "Москва", "г Москва", "Красная пл", "9", 55.7536639, 37.6198822
    ),
    "c2deb16a-0330-4f05-821f-1d09c93331e6": Region(
        "Санкт-Петербург", "г Санкт-Петербург", "Дворцовая пл", "2", 59.9398, 30.3156
    ),
    "d00e1013-16bd-4c09-b3d5-3cb09fc54bd8": Region(
        "Краснодарский край", "г Краснодар", "ул Красная", "122", 45.0355, 38.9753
    ),
    "1ac46b49-3209-4814-b7bf-a509ea1aecd9": Region(
        "Новосибирская область", "г Новосибирск", "Красный пр-кт", "1", 55.0302, 82.9204
    ),
    "8276c6a1-1a86-4f0d-8920-aba34d4cc34a": Region(
        "Алтайский край", "г Барнаул", "пр-кт Ленина", "6", 53.3481, 83.7798
    ),
    "05426864-466d-41a3-82c4-11e61cdc98ce": Region(
        "Омская область", "г Омск", "ул Ленина", "2", 54.9893, 73.3682
    ),
    "88cd27e2-6a8a-4421-9718-719a28a0a088": Region(
        "Нижегородская область",
        "г Нижний Новгород",
        "пл Минина и Пожарского",
        "1",
        56.3269,
        44.0059,
    ),
    "a84b2ef4-db03-474b-b552-6229e801ae9b": Region(
        "Ярославская область", "г Ярославль", "Советская пл", "3", 57.6261, 39.8845
    ),
    "0c089b04-099e-4e0e-955a-6bf1ce525f1a": Region(
        "Республика Татарстан", "г Казань", "ул Баумана", "1", 55.7963, 49.1088
    ),
    # Not in the site's list of regions, but regional price lists exist (checked 2026-12-02).
    # Sverdlovsk oblast returned only the nationwide suppliers, so it is not crawled.
    "f10763dc-63e3-48db-83e1-9c566fe3092b": Region(
        "Ростовская область", "г Ростов-на-Дону", "ул Большая Садовая", "47", 47.2221, 39.7187
    ),
    "df3d7359-afa9-4aaa-8ff9-197e73906b1c": Region(
        "Самарская область", "г Самара", "ул Куйбышева", "1", 53.1959, 50.1002
    ),
}

# Root categories with food and drinks (todo-FS-14 D2). Not collected: beer (18+), household,
# cosmetics, tableware, pet goods, and overlapping showcase sections (HoReCa, Asian, holidays).
FOOD_ROOTS: dict[int, str] = {
    148: "Соки, воды, напитки",
    121: "Кондитерские изделия",
    143: "Чай, кофе, какао",
    951: "Чипсы, снеки, закуски, семечки",
    125: "Бакалея, специи, приправы",
    138: "Майонез, кетчуп, соусы, горчица",
    135: "Заморозка и полуфабрикаты",
    1159: "Готовые блюда",
    107: "Молочные продукты, яйца",
    970: "Колбасные изделия",
    104: "Консервированные продукты",
    113: "Мороженое",
    207: "Мясо, субпродукты",
    257: "Рыба и морепродукты",
    174: "Свежие овощи, фрукты, зелень, грибы",
    246: "Хлеб, хлебобулочные изделия",
    917: "Здоровое питание",
}
