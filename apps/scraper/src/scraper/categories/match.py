"""Mapping rules to our categories (FS-20). Pure functions, no database."""

from collections import defaultdict
from dataclasses import dataclass


@dataclass(frozen=True)
class Rule:
    source: str  # productcenter | napolke | registry | rosstat
    kind: str  # path | prefix | code
    value: str
    category_id: int


class RuleSet:
    def __init__(self, rules: list[Rule]):
        self._by: dict[tuple[str, str], dict[str, list[int]]] = defaultdict(
            lambda: defaultdict(list)
        )
        for r in rules:
            self._by[(r.source, r.kind)][r.value].append(r.category_id)

    def path(self, source: str, path: str | None) -> int | None:
        """Marketplace category path: the longest rule value equal to the path or to one of its
        ancestors ("A / B" covers "A / B / C"). Deeper rules win over their parents."""
        if not path:
            return None
        rules = self._by.get((source, "path"), {})
        parts = path.split(" / ")
        for depth in range(len(parts), 0, -1):
            ids = rules.get(" / ".join(parts[:depth]))
            if ids:
                return ids[0]
        return None

    def prefix(self, source: str, code: str | None) -> list[int]:
        """Classifier code (ОКВЭД, ОКПД2): all categories of the longest matching prefix."""
        if not code:
            return []
        rules = self._by.get((source, "prefix"), {})
        best = max((v for v in rules if code.startswith(v)), key=len, default=None)
        return list(dict.fromkeys(rules[best])) if best else []

    def code(self, source: str, code: str | None) -> int | None:
        ids = self._by.get((source, "code"), {}).get(code or "")
        return ids[0] if ids else None

    def rosstat(self, kind: str, code: str) -> int | None:
        """Consumer goods by exact code, producer goods by ОКПД2 prefix."""
        if kind == "consumer":
            return self.code("rosstat", code)
        found = self.prefix("rosstat", code)
        return found[0] if found else None
