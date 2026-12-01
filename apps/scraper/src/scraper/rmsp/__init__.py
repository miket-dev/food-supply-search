"""Importer for the FNS SME registry (Единый реестр субъектов МСП), see docs/sources/README.md."""

from pathlib import Path

from ..common.archive import ArchiveInfo, UnsupportedArchiveError, parse_archive_name

SOURCE = "rmsp"
BASE_URL = "https://file.nalog.ru/opendata/7707329152-rsmp"

# Schema versions (the "structure-DDMMYYYY" part of the archive name) the parser was checked
# against. A new version needs its XSD saved to docs/sources/rmsp/ and the parser reviewed.
SUPPORTED_STRUCTURES = frozenset({"12052026"})

__all__ = ["SOURCE", "ArchiveInfo", "UnsupportedArchiveError", "archive_info"]


def archive_info(path: Path) -> ArchiveInfo:
    """Validate the archive name (data date is DDMMYYYY) and read date and schema version."""
    return parse_archive_name(
        path,
        date_format="%d%m%Y",
        supported=SUPPORTED_STRUCTURES,
        base_url=BASE_URL,
        schema_dir="docs/sources/rmsp/",
    )
