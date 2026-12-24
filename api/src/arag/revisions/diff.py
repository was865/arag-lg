"""版の比較（specs/057 R11・R13）。DB・モデルに依存しない。

文（行と「。」、表は 1 行）を単位にする。全角・半角と空白の違いは変化と見なさない。
"""

import re
import unicodedata
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass, field
from difflib import SequenceMatcher
from typing import Literal

from arag.agent.domain.compare import Part, compare

__all__ = [
    "Part",
    "Row",
    "changed_passages",
    "compare_versions",
    "diff_units",
    "split_units",
]

# 似た文としてつなぐ下限
RATIO = 0.55
# 総当たりの上限（大きな表どうし）。超えたら、似た文は探さず増減として出す
PAIRS_MAX = 40_000

type Segment = dict[str, str]

_RULE = re.compile(r"^[\s|:\-]+$")
_SPACE = re.compile(r"\s+")
_SENTENCE = re.compile(r"(?<=。)")
_TOKEN = re.compile(r"\d+(?:[.,]\d+)*|[A-Za-z]+|\s+|.", re.DOTALL)
_HEAD_VERSION = re.compile(r"[（(]?\s*第\s*[0-9０-９一二三四五六七八九十]+\s*版\s*[）)]?")


@dataclass(frozen=True, slots=True)
class Row:
    kind: Literal["changed", "added", "removed"]
    segments: list[Segment]


@dataclass(frozen=True, slots=True)
class SectionChange:
    kind: Literal["changed", "added", "removed"]
    heading: str
    rows: list[Row]


@dataclass(slots=True)
class VersionDiff:
    sections: list[SectionChange] = field(default_factory=list)
    same_sections: int = 0


def _norm(s: str) -> str:
    return _SPACE.sub("", unicodedata.normalize("NFKC", s))


def split_units(text: str) -> list[str]:
    out: list[str] = []
    for line in text.splitlines():
        line = line.strip()
        if not line or _RULE.match(line):
            continue
        parts = [line] if line.startswith("|") else _SENTENCE.split(line)
        out.extend(p.strip() for p in parts if p.strip())
    return out


def _segments(old: str, new: str) -> list[Segment]:
    a, b = _TOKEN.findall(old), _TOKEN.findall(new)
    ops = SequenceMatcher(None, a, b, autojunk=False).get_opcodes()
    out: list[Segment] = []

    def put(op: str, text: str) -> None:
        if text:
            out.append({"op": op, "text": text})

    for op, i1, i2, j1, j2 in ops:
        if op == "equal":
            put("same", "".join(b[j1:j2]))
            continue
        put("del", "".join(a[i1:i2]))
        put("ins", "".join(b[j1:j2]))
    return out


def _match(old: list[str], new: list[str]) -> list[tuple[int, int]]:
    """似た文どうしを、近い順に 1 対 1 でつなぐ。"""
    if len(old) * len(new) > PAIRS_MAX:
        return []
    scored: list[tuple[float, int, int]] = []
    for j, q in enumerate(new):
        sm = SequenceMatcher(None, autojunk=False)
        sm.set_seq2(_norm(q))
        for i, p in enumerate(old):
            sm.set_seq1(_norm(p))
            if sm.real_quick_ratio() >= RATIO and sm.quick_ratio() >= RATIO and (r := sm.ratio()) >= RATIO:
                scored.append((r, i, j))
    # 同じ近さなら、並びの順を保つ
    scored.sort(key=lambda x: (-x[0], abs(x[1] - x[2]), x[1]))
    used_i: set[int] = set()
    used_j: set[int] = set()
    pairs: list[tuple[int, int]] = []
    for _, i, j in scored:
        if i not in used_i and j not in used_j:
            used_i.add(i)
            used_j.add(j)
            pairs.append((i, j))
    return pairs


def _without(units: Sequence[str], others: Sequence[str]) -> list[str]:
    """others にも同じ文がある分を除く（同じ文が 2 回あれば 2 回まで）。"""
    left = Counter(_norm(o) for o in others)
    out = []
    for u in units:
        k = _norm(u)
        if left[k] > 0:
            left[k] -= 1
        else:
            out.append(u)
    return out


def diff_units(old: Sequence[str], new: Sequence[str]) -> list[Row]:
    a, b = _without(old, new), _without(new, old)
    pairs = dict(_match(a, b))
    rows: list[Row] = []
    for i, p in enumerate(a):
        if (j := pairs.get(i)) is None:
            rows.append(Row("removed", [{"op": "del", "text": p}]))
            continue
        rows.append(Row("changed", _segments(p, b[j])))
    used = set(pairs.values())
    rows.extend(Row("added", [{"op": "ins", "text": q}]) for j, q in enumerate(b) if j not in used)
    return rows


def compare_versions(old: Sequence[Part], new: Sequence[Part]) -> VersionDiff:
    """章を見出しで突き合わせ、変わった章だけを新しい版の順に返す（無くなった章は最後）。"""

    def clean(p: Part) -> Part:
        # 見出しの「第2版」の違いで、同じ章を変わったと見なさない
        return Part(_HEAD_VERSION.sub("", p.heading), p.text)

    c = compare([clean(p) for p in old], [clean(p) for p in new])
    out = VersionDiff(same_sections=c.same)
    found: list[tuple[int, SectionChange]] = []
    for i, j, _ in c.changed:
        rows = diff_units(split_units(old[i].text), split_units(new[j].text))
        if not rows:
            out.same_sections += 1
            continue
        found.append((j, SectionChange("changed", new[j].heading, rows)))
    for j in c.added:
        rows = [Row("added", [{"op": "ins", "text": u}]) for u in split_units(new[j].text)]
        found.append((j, SectionChange("added", new[j].heading, rows)))
    for i in c.removed:
        rows = [Row("removed", [{"op": "del", "text": u}]) for u in split_units(old[i].text)]
        found.append((len(new) + i, SectionChange("removed", old[i].heading, rows)))
    out.sections = [s for _, s in sorted(found, key=lambda x: x[0]) if s.rows]
    return out


def changed_passages(passages: Sequence[str], current: Sequence[str]) -> list[Row]:
    """引用した箇所（旧版の文）のうち、今の版のどこにも無い文と、その今の文（R13）。無ければ空。"""
    have = {_norm(u) for u in current}
    old = [u for p in passages for u in split_units(p) if _norm(u) not in have]
    # 引用していない箇所の追加は関係ない
    return [r for r in diff_units(list(dict.fromkeys(old)), current) if r.kind != "added"]
