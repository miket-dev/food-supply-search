"""FNS open-data archive names: data-<date>-structure-<date>.zip."""

import re
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path

_ARCHIVE_RE = re.compile(r"^data-(\d{8})-structure-(\d{8})\.zip$")


class UnsupportedArchiveError(ValueError):
    pass


@dataclass(frozen=True)
class ArchiveInfo:
    path: Path
    name: str
    data_date: date
    structure: str
    source_url: str


def parse_archive_name(
    path: Path, *, date_format: str, supported: frozenset[str], base_url: str, schema_dir: str
) -> ArchiveInfo:
    """Validate the archive name and read the data date and schema version from it.

    date_format is the strptime format of the data date in the name: datasets differ
    (the SME registry uses DDMMYYYY, revexp uses YYYYMMDD).
    """
    match = _ARCHIVE_RE.match(path.name)
    if not match:
        raise UnsupportedArchiveError(
            f"Unexpected archive name {path.name!r}; expected data-<date>-structure-<date>.zip"
        )
    data_part, structure = match.groups()
    if structure not in supported:
        raise UnsupportedArchiveError(
            f"Archive uses schema structure-{structure}; "
            f"the parser supports structure-{', '.join(sorted(supported))}. "
            f"Save the new XSD to {schema_dir} and review the parser before importing."
        )
    try:
        data_date = datetime.strptime(data_part, date_format).date()
    except ValueError as exc:
        raise UnsupportedArchiveError(f"Bad data date in archive name {path.name!r}") from exc
    return ArchiveInfo(
        path=path,
        name=path.name,
        data_date=data_date,
        structure=structure,
        source_url=f"{base_url}/{path.name}",
    )
