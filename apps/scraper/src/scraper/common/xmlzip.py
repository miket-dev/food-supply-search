"""Stream XML documents from the members of a ZIP archive, optionally in parallel processes.

Archives are read in place (nothing is extracted to disk). XML is parsed with entity
resolution and network access off (no XXE), and elements are freed as soon as they are used.
"""

import zipfile
from collections.abc import Callable, Iterator
from multiprocessing import Pool
from pathlib import Path
from typing import IO, Any

from lxml import etree


def iter_documents(source: IO[bytes], tag: str) -> Iterator[etree._Element]:
    """Yield each <tag> element; it is cleared after the caller is done with it."""
    for _, element in etree.iterparse(
        source, events=("end",), tag=tag, resolve_entities=False, no_network=True
    ):
        yield element
        element.clear()
        parent = element.getparent()
        if parent is not None:
            while element.getprevious() is not None:
                del parent[0]


def xml_members(archive: Path) -> list[str]:
    with zipfile.ZipFile(archive) as zf:
        return [n for n in zf.namelist() if n.lower().endswith(".xml") and not n.endswith("/")]


_state: dict = {}


def _init(archive: str, fn: Callable, context: dict) -> None:
    _state.update(zip=zipfile.ZipFile(archive), fn=fn, context=context)


def _run(member: str) -> Any:
    with _state["zip"].open(member) as source:
        return _state["fn"](source, **_state["context"])


def map_members(
    archive: Path, fn: Callable[..., Any], context: dict, workers: int = 1
) -> Iterator[Any]:
    """Yield fn(member_stream, **context) for every XML member, in no particular order.

    fn must be a module-level function (it is sent to worker processes by reference),
    and context must be picklable.
    """
    members = xml_members(archive)
    if workers <= 1:
        _init(str(archive), fn, context)
        try:
            for member in members:
                yield _run(member)
        finally:
            _state.pop("zip").close()
        return
    with Pool(workers, initializer=_init, initargs=(str(archive), fn, context)) as pool:
        yield from pool.imap_unordered(_run, members, chunksize=8)
