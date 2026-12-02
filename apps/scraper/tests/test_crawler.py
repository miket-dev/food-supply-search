"""Generic crawler: robots.txt with wildcards, politeness, retries, blocking (no network)."""

import gzip

import httpx
import pytest

from scraper.common.crawler import (
    BlockedError,
    Crawler,
    RefusedError,
    looks_blocked,
    read_raw,
    save_raw,
)
from scraper.common.robots import RobotsRules

ROBOTS = """
User-agent: *
Disallow: /cp/
Disallow: /*/s-cenoy
Disallow: */cat-
Disallow: /map/r-

User-agent: SemrushBot
disallow: /
"""


# --- robots.txt ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("path", "expected"),
    [
        ("/products/106513/solianka-kholmovaia-ekstrakt", True),
        ("/products/catalog-produkty-pitaniia-45/page-2", True),
        ("/products/catalog-produkty-pitaniia-45/s-cenoy", False),
        ("/products/r-moskva/cat-moloko", False),
        ("/cp/login", False),
        ("/map/r-moskva", False),
        ("/map/", True),
    ],
)
def test_robots_wildcards(path, expected):
    assert RobotsRules.parse(ROBOTS).allowed(path) is expected


def test_robots_named_group_and_longest_match():
    assert RobotsRules.parse(ROBOTS, agent="SemrushBot").allowed("/products/1/x") is False
    rules = RobotsRules.parse("User-agent: *\nDisallow: /a\nAllow: /a/b$\n")
    assert rules.allowed("/a/b") is True
    assert rules.allowed("/a/b/c") is False
    assert RobotsRules.parse("User-agent: *\nDisallow:\n").allowed("/anything") is True


# --- crawler ------------------------------------------------------------------------------


class Site:
    """Fake site: path -> list of (status, body) responses served in order (last one repeats)."""

    def __init__(self, pages: dict[str, list[tuple[int, bytes]]]):
        self.pages = {"/robots.txt": [(200, ROBOTS.encode())], **pages}
        self.hits: list[str] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.hits.append(request.url.path)
        queue = self.pages.get(request.url.path, [(404, b"not found")])
        status, body = queue.pop(0) if len(queue) > 1 else queue[0]
        return httpx.Response(status, content=body)


def make_crawler(site: Site, sleeps: list[float], **kw) -> Crawler:
    crawler = Crawler(
        "https://example.ru",
        transport=httpx.MockTransport(site),
        sleep=sleeps.append,
        clock=lambda: 0.0,  # time never advances: every pause is slept in full
        jitter=0,
        **kw,
    )
    crawler.load_robots()
    return crawler


def test_pause_between_requests_and_user_agent():
    seen_agents = []

    def handler(request):
        seen_agents.append(request.headers["user-agent"])
        return httpx.Response(200, content=b"<html>ok</html>")

    sleeps: list[float] = []
    crawler = Crawler(
        "https://example.ru",
        transport=httpx.MockTransport(handler),
        sleep=sleeps.append,
        clock=lambda: 0.0,
        delay=1.0,
        jitter=0,
        user_agent="UA-test",
    )
    crawler.fetch("https://example.ru/a")
    crawler.fetch("https://example.ru/b")
    assert sleeps == [1.0]
    assert seen_agents == ["UA-test", "UA-test"]


def test_retries_server_errors_with_backoff():
    site = Site({"/p": [(503, b""), (503, b""), (200, b"<html>ok</html>")]})
    sleeps: list[float] = []
    crawler = make_crawler(site, sleeps, delay=1.0)
    result = crawler.fetch("https://example.ru/p")
    assert result.status == 200
    assert site.hits.count("/p") == 3
    assert 5.0 in sleeps and 10.0 in sleeps  # backoff grows


def test_not_found_is_returned_not_retried():
    site = Site({})
    crawler = make_crawler(site, [])
    assert crawler.fetch("https://example.ru/missing").status == 404
    assert site.hits.count("/missing") == 1


@pytest.mark.parametrize(
    "response",
    [
        (403, b"forbidden"),
        (200, b"<html>Please confirm you are not a robot: showcaptcha</html>"),
        (200, "<html>Подтвердите, что вы не робот</html>".encode()),
    ],
)
def test_blocking_stops_the_crawl(response):
    crawler = make_crawler(Site({"/p": [response]}), [])
    with pytest.raises(BlockedError):
        crawler.fetch("https://example.ru/p")


def test_repeated_429_is_blocking():
    crawler = make_crawler(Site({"/p": [(429, b"")]}), [], retries=2)
    with pytest.raises(BlockedError):
        crawler.fetch("https://example.ru/p")


def test_refuses_other_hosts_and_robots_disallowed():
    site = Site({})
    crawler = make_crawler(site, [])
    for url in (
        "https://evil.example/p",
        "http://example.ru/p",
        "https://example.ru/products/x/s-cenoy",
    ):
        with pytest.raises(RefusedError):
            crawler.fetch(url)
    assert site.hits == ["/robots.txt"]


def test_redirect_is_reported_not_followed():
    def handler(request):
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        return httpx.Response(301, headers={"location": "https://other.example/x"})

    crawler = Crawler(
        "https://example.ru", transport=httpx.MockTransport(handler), sleep=lambda s: None
    )
    crawler.load_robots()
    result = crawler.fetch("https://example.ru/p")
    assert (result.status, result.url) == (301, "https://other.example/x")


def test_size_limit():
    crawler = make_crawler(Site({"/big": [(200, b"x" * 2000)]}), [], max_bytes=1000, retries=0)
    with pytest.raises(httpx.TransportError):
        crawler.fetch("https://example.ru/big")


def test_normal_page_with_captcha_script_is_not_blocked():
    page = b'<html><script src="https://smartcaptcha.yandexcloud.net/captcha.js"></script></html>'
    assert looks_blocked(page) is False


def test_raw_pages_are_gzipped(tmp_path):
    path = save_raw(tmp_path, "cards/1.html.gz", "<html>Пельмени</html>".encode())
    assert gzip.decompress(path.read_bytes()).decode() == "<html>Пельмени</html>"
    assert read_raw(path) == "<html>Пельмени</html>".encode()


def test_crawl_delay_is_a_floor():
    rules = RobotsRules.parse("User-agent: *\nCrawl-delay: 5\nDisallow: /page\n")
    assert rules.crawl_delay == 5.0
    site = Site({"/robots.txt": [(200, b"User-agent: *\nCrawl-delay: 5\n")]})
    sleeps: list[float] = []
    crawler = Crawler(
        "https://example.ru",
        transport=httpx.MockTransport(site),
        sleep=sleeps.append,
        clock=lambda: 0.0,
        delay=1.0,
        jitter=0,
    )
    crawler.load_robots()
    assert crawler.delay == 5.0
    fast_site = Site({"/robots.txt": [(200, b"User-agent: *\nCrawl-delay: 0.1\n")]})
    slow = Crawler("https://example.ru", transport=httpx.MockTransport(fast_site), delay=2.0)
    slow.load_robots()
    assert slow.delay == 2.0  # never faster than our own pause


def test_post_json_sends_body_and_headers():
    seen = {}

    def handler(request):
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        seen["method"] = request.method
        seen["body"] = request.content
        seen["header"] = request.headers.get("x-app")
        return httpx.Response(200, json={"ok": True})

    crawler = Crawler(
        "https://example.ru", transport=httpx.MockTransport(handler), sleep=lambda s: None
    )
    crawler.load_robots()
    result = crawler.post_json("https://example.ru/api/x?lang=RU", {"a": 1}, {"X-App": "v3"})
    assert result.status == 200
    assert (seen["method"], seen["body"], seen["header"]) == ("POST", b'{"a":1}', "v3")
