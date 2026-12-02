"""Polite single-threaded HTTP fetcher for marketplace crawls (FS-13), shared by all sources.

- only one host (https), robots.txt checked for every URL;
- a pause between requests (delay ± jitter), retries with backoff on 429 / 5xx / network errors;
- a size limit on responses;
- stops the whole crawl (BlockedError) on signs of blocking: 401/403, a captcha or anti-bot page,
  or repeated 429. Protection is never bypassed (skills/coding.md).
"""

import gzip
import random
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urljoin, urlsplit

import httpx

from .robots import RobotsRules

# A regular desktop browser (todo-FS-13 D4, trial mode); override with --user-agent.
BROWSER_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)
# Honest identification, the fallback if a site starts limiting us (D4)
BOT_USER_AGENT = "FoodSupplySearchBot/0.1 (prototype)"

# Text of anti-bot / captcha pages. Plain "captcha" is not enough: normal pages load captcha
# scripts for their forms.
BLOCK_MARKERS = (
    "showcaptcha",
    "checkcaptcha",
    "вы не робот",
    "you are not a robot",
    "ddos-guard",
    "cf-challenge",
    "challenge-platform",
    "access denied",
    "доступ ограничен",
)
RETRY_STATUSES = frozenset({429, 500, 502, 503, 504})


class BlockedError(RuntimeError):
    """The site shows signs of blocking us: the crawl must stop, not work around it."""


class RefusedError(RuntimeError):
    """The URL is outside the allowed host or disallowed by robots.txt."""


@dataclass(frozen=True)
class FetchResult:
    url: str
    status: int
    body: bytes


class Crawler:
    def __init__(
        self,
        base_url: str,
        *,
        user_agent: str = BROWSER_USER_AGENT,
        delay: float = 1.0,
        jitter: float = 0.3,
        retries: int = 3,
        max_bytes: int = 5_000_000,
        timeout: float = 30.0,
        transport: httpx.BaseTransport | None = None,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        parts = urlsplit(base_url)
        if parts.scheme != "https" or not parts.hostname:
            raise ValueError(f"base_url must be an https URL: {base_url}")
        self.base_url = f"https://{parts.hostname}"
        self.host = parts.hostname
        self.delay = delay
        self.jitter = jitter
        self.retries = retries
        self.max_bytes = max_bytes
        self._sleep = sleep
        self._clock = clock
        self._last_request: float | None = None
        self.robots = RobotsRules()
        self.requests = 0
        self.client = httpx.Client(
            headers={
                "User-Agent": user_agent,
                "Accept": "text/html,application/xhtml+xml,*/*;q=0.8",
                "Accept-Language": "ru-RU,ru;q=0.9",
            },
            timeout=timeout,
            follow_redirects=False,
            transport=transport,
        )

    def close(self) -> None:
        self.client.close()

    def __enter__(self) -> "Crawler":
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()

    # --- rules ------------------------------------------------------------------------------

    def load_robots(self) -> None:
        """Fetch robots.txt; a missing file (4xx) allows everything."""
        result = self._get(self.base_url + "/robots.txt")
        if result.status == 200:
            self.robots = RobotsRules.parse(result.body.decode("utf-8", "replace"))
            # Crawl-delay is a floor for our pause, never a reason to go faster.
            if self.robots.crawl_delay and self.robots.crawl_delay > self.delay:
                self.delay = self.robots.crawl_delay
        elif result.status < 400 or result.status >= 500:
            raise RuntimeError(f"robots.txt: unexpected HTTP {result.status}")

    def absolute(self, href: str) -> str:
        return urljoin(self.base_url + "/", href)

    def check_allowed(self, url: str) -> None:
        parts = urlsplit(url)
        if parts.scheme != "https" or parts.hostname != self.host:
            raise RefusedError(f"outside {self.host}: {url}")
        path = parts.path + (f"?{parts.query}" if parts.query else "")
        if not self.robots.allowed(path or "/"):
            raise RefusedError(f"disallowed by robots.txt: {url}")

    def allowed(self, url: str) -> bool:
        try:
            self.check_allowed(url)
        except RefusedError:
            return False
        return True

    # --- fetching ---------------------------------------------------------------------------

    def fetch(self, url: str, headers: dict[str, str] | None = None) -> FetchResult:
        """GET an allowed URL. Returns any final status (200, 404, ...) except blocking signs,
        which raise BlockedError; 429 / 5xx / network errors are retried first."""
        self.check_allowed(url)
        return self._send("GET", url, None, headers)

    def post_json(self, url: str, body: dict, headers: dict[str, str] | None = None) -> FetchResult:
        """POST a JSON body to an allowed URL (a marketplace's public catalog API), with the same
        pauses, retries and blocking checks as fetch()."""
        self.check_allowed(url)
        return self._send("POST", url, body, headers)

    def _get(self, url: str) -> FetchResult:
        return self._send("GET", url, None, None)

    def _send(
        self, method: str, url: str, body: dict | None, headers: dict[str, str] | None
    ) -> FetchResult:
        attempt = 0
        while True:
            self._wait()
            try:
                result = self._request(method, url, body, headers)
            except httpx.TransportError:
                if attempt >= self.retries:
                    raise
                attempt += 1
                self._backoff(attempt)
                continue
            if result.status in (401, 403):
                raise BlockedError(f"HTTP {result.status} for {url}")
            if looks_blocked(result.body):
                raise BlockedError(f"anti-bot page for {url} (HTTP {result.status})")
            if result.status in RETRY_STATUSES:
                if attempt >= self.retries:
                    if result.status == 429:
                        raise BlockedError(f"HTTP 429 after {attempt} retries for {url}")
                    return result
                attempt += 1
                self._backoff(attempt)
                continue
            return result

    def _request(
        self, method: str, url: str, body: dict | None, headers: dict[str, str] | None
    ) -> FetchResult:
        self.requests += 1
        with self.client.stream(method, url, json=body, headers=headers) as response:
            if response.is_redirect:
                target = self.absolute(response.headers.get("location", ""))
                # Redirects are reported, not followed: the caller decides (and robots applies).
                return FetchResult(target, response.status_code, b"")
            data = bytearray()
            for chunk in response.iter_bytes():
                data.extend(chunk)
                if len(data) > self.max_bytes:
                    raise httpx.TransportError(f"response larger than {self.max_bytes} bytes")
            return FetchResult(url, response.status_code, bytes(data))

    def _wait(self) -> None:
        now = self._clock()
        if self._last_request is not None:
            pause = self.delay + random.uniform(-self.jitter, self.jitter)  # noqa: S311
            remaining = self._last_request + pause - now
            if remaining > 0:
                self._sleep(remaining)
        self._last_request = self._clock()

    def _backoff(self, attempt: int) -> None:
        self._sleep(max(self.delay, 1.0) * 5 * 2 ** (attempt - 1))


def looks_blocked(body: bytes) -> bool:
    head = body[:200_000].decode("utf-8", "replace").lower()
    return any(marker in head for marker in BLOCK_MARKERS)


def save_raw(root: Path, relative: str, body: bytes) -> Path:
    """Write a fetched page gzip-compressed (todo-FS-13 D5); returns the file path."""
    path = root / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_bytes(gzip.compress(body, compresslevel=6))
    tmp.replace(path)
    return path


def read_raw(path: Path) -> bytes:
    return gzip.decompress(path.read_bytes())
