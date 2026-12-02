"""robots.txt rules with wildcards (* and $), as Google and Yandex read them.

urllib.robotparser ignores wildcards, and marketplace rules such as "Disallow: /*/s-cenoy" need
them. Only the group that applies to our crawler is used; the longest matching rule wins, and
Allow wins a tie (RFC 9309).
"""

import re
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Rule:
    allow: bool
    pattern: str
    regex: re.Pattern


def _compile(pattern: str) -> re.Pattern:
    anchored = pattern.endswith("$")
    body = pattern[:-1] if anchored else pattern
    regex = ".*".join(re.escape(part) for part in body.split("*"))
    return re.compile(regex + ("$" if anchored else ""))


@dataclass
class RobotsRules:
    rules: list[Rule] = field(default_factory=list)
    crawl_delay: float | None = None

    @classmethod
    def parse(cls, text: str, agent: str = "*") -> "RobotsRules":
        """Rules of the group for `agent` (case-insensitive), or of the `*` group if none."""
        groups: dict[str, list[Rule]] = {}
        delays: dict[str, float] = {}
        current: list[str] = []
        in_rules = False
        for raw in text.splitlines():
            line = raw.split("#", 1)[0].strip()
            if ":" not in line:
                continue
            key, value = (part.strip() for part in line.split(":", 1))
            key = key.lower()
            if key == "user-agent":
                if in_rules:
                    current, in_rules = [], False
                current.append(value.lower())
                for name in current:
                    groups.setdefault(name, [])
            elif key in ("allow", "disallow"):
                in_rules = True
                if not value:
                    continue  # "Disallow:" with no path allows everything
                rule = Rule(key == "allow", value, _compile(value))
                for name in current:
                    groups.setdefault(name, []).append(rule)
            elif key == "crawl-delay":
                in_rules = True
                try:
                    delay = float(value)
                except ValueError:
                    continue
                for name in current:
                    delays[name] = delay
        name = agent.lower() if agent.lower() in groups else "*"
        return cls(groups.get(name, []), delays.get(name))

    def allowed(self, path: str) -> bool:
        """path: URL path with query, e.g. "/products/1/x?page=2"."""
        best: Rule | None = None
        for rule in self.rules:
            if rule.regex.match(path) and (
                best is None
                or len(rule.pattern) > len(best.pattern)
                or (len(rule.pattern) == len(best.pattern) and rule.allow)
            ):
                best = rule
        return best is None or best.allow
