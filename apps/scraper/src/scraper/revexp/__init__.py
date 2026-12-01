"""Importer for the FNS dataset of organisations' revenue and expenses (revexp).

Sets companies.is_active for legal entities; see docs/sources/README.md and todo-FS-2.
"""

from pathlib import Path

from ..common.archive import ArchiveInfo, UnsupportedArchiveError, parse_archive_name

SOURCE = "revexp"
BASE_URL = "https://file.nalog.ru/opendata/7707329152-revexp"
SUPPORTED_STRUCTURES = frozenset({"20180110"})

__all__ = ["SOURCE", "ArchiveInfo", "UnsupportedArchiveError", "archive_info"]


def archive_info(path: Path) -> ArchiveInfo:
    """Validate the archive name (data date is YYYYMMDD) and read date and schema version."""
    return parse_archive_name(
        path,
        date_format="%Y%m%d",
        supported=SUPPORTED_STRUCTURES,
        base_url=BASE_URL,
        schema_dir="docs/sources/revexp/",
    )
