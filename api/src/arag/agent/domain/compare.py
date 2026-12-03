"""2 つの文書の章の突き合わせ（specs/039 R10 compare_documents）と、本文の正規表現の検査（grep_sections）。"""

import difflib
import re
import unicodedata
from dataclasses import dataclass, field

# 見出しの近さでつなぐ下限（正規化した見出しが一致しない章どうし）
HEADING_RATIO = 0.6
# 変わった章ごとに出す差分の行の上限
DIFF_LINES = 40
PATTERN_MAX = 200

_SPACE = re.compile(r"\s+")
# 入れ子の量指定（(a+)+・(a*)*・(a|b+){2,} の形）。Postgres の正規表現でも時間がかかりうるので弾く
_NESTED = re.compile(r"\([^()]*[+*}][^()]*\)\s*[+*{]")


@dataclass(frozen=True, slots=True)
class Part:
    heading: str
    text: str


@dataclass(slots=True)
class Comparison:
    # (a の章の番号, b の章の番号, 差分の行)。番号は 0 から
    changed: list[tuple[int, int, list[str]]] = field(default_factory=list)
    added: list[int] = field(default_factory=list)  # b にだけある章
    removed: list[int] = field(default_factory=list)  # a にだけある章
    same: int = 0


def norm_heading(h: str) -> str:
    return _SPACE.sub("", unicodedata.normalize("NFKC", h)).lower()


def _norm_text(t: str) -> str:
    return _SPACE.sub(" ", unicodedata.normalize("NFKC", t)).strip()


def compare(a: list[Part], b: list[Part]) -> Comparison:
    """見出しで章を突き合わせ、増えた・消えた・変わった章を返す。

    正規化した見出しが一致する章を先につなぎ、残りは見出しの近さでつなぐ。"""
    out = Comparison()
    pairs: dict[int, int] = {}
    by_heading: dict[str, list[int]] = {}
    for j, p in enumerate(b):
        by_heading.setdefault(norm_heading(p.heading), []).append(j)
    for i, p in enumerate(a):
        cands = by_heading.get(norm_heading(p.heading))
        if cands:
            pairs[i] = cands.pop(0)
    used = set(pairs.values())
    for i, p in enumerate(a):
        if i in pairs:
            continue
        best: int | None = None
        ratio = HEADING_RATIO
        for j, q in enumerate(b):
            if j in used:
                continue
            r = difflib.SequenceMatcher(None, norm_heading(p.heading), norm_heading(q.heading)).ratio()
            if r >= ratio:
                best, ratio = j, r
        if best is not None:
            pairs[i] = best
            used.add(best)
    for i in range(len(a)):
        k = pairs.get(i)
        if k is None:
            out.removed.append(i)
        elif _norm_text(a[i].text) == _norm_text(b[k].text) and norm_heading(a[i].heading) == norm_heading(
            b[k].heading
        ):
            out.same += 1
        else:
            out.changed.append((i, k, line_diff(a[i], b[k])))
    out.added = [j for j in range(len(b)) if j not in used]
    return out


def line_diff(a: Part, b: Part) -> list[str]:
    """行の差（- 前の版だけ・+ 後の版だけ）。見出しが変わっていれば先頭に出す。"""
    lines: list[str] = []
    if norm_heading(a.heading) != norm_heading(b.heading):
        lines.append(f"見出し: {a.heading} → {b.heading}")
    al = [x for x in (s.strip() for s in a.text.splitlines()) if x]
    bl = [x for x in (s.strip() for s in b.text.splitlines()) if x]
    for d in difflib.ndiff(al, bl):
        if d.startswith(("- ", "+ ")):
            lines.append(d)
        if len(lines) >= DIFF_LINES:
            lines.append("…（差分の行が多いため省略）")
            break
    return lines


def check_pattern(pattern: str) -> str | None:
    """grep_sections の正規表現を確かめる。使えなければ理由を返す。"""
    if not pattern.strip():
        return "パターンが空です"
    if len(pattern) > PATTERN_MAX:
        return f"パターンが長すぎます（{PATTERN_MAX} 字まで）"
    if _NESTED.search(pattern):
        return "入れ子の繰り返し（(a+)+ の形）は使えません"
    try:
        re.compile(pattern)
    except re.error as e:
        return f"正規表現として読めません（{e}）"
    return None


def snippet(text: str, pattern: str, width: int = 120) -> str:
    """一致した箇所の前後（見つからなければ先頭）。"""
    m = re.search(pattern, text, re.IGNORECASE)
    if m is None:
        return text[: width * 2]
    s, e = max(0, m.start() - width), min(len(text), m.end() + width)
    return ("…" if s else "") + text[s:e] + ("…" if e < len(text) else "")
