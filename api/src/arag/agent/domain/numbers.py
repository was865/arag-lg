"""回答の数字の照合（specs/026 R15）。回答に出た数字が、資料・計算結果・質問のどれかにあるかを確かめる。

小さいモデルは、もっともらしい数字を出典番号付きで書くことがある（価格表に無い単価など）。
数字そのものを突き合わせるだけなので、意味の正しさ（どの行の値か）までは見ない。
"""

import re
import unicodedata
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation
from itertools import combinations
from typing import Any

_MARK = re.compile(r"\[\d+\]")
# 行頭の箇条書きの番号（「1. 」「2) 」）と、見出しの節番号（「#### 1.1 」「## 3. 」。specs/041）
_LIST_HEAD = re.compile(r"^\s*(?:\d{1,2}[.)]\s|#{1,6}\s*\d{1,2}(?:\.\d{1,2})*[.)]?\s)", re.MULTILINE)
# 前が英数字・小数点のときだけ数として拾わない（型番の中の数字）。\w は日本語を含むので使わない
_NUM = re.compile(r"(?<![A-Za-z0-9.])(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?")
# 1万8,400 / 2.5万 / 3千 / 1億2000万
_UNIT = re.compile(r"(\d[\d,]*(?:\.\d+)?)(億|万|千)(\d[\d,]*)?")
_UNITS = {"億": Decimal(100_000_000), "万": Decimal(10_000), "千": Decimal(1_000)}
_KANJI = re.compile(r"[〇一二三四五六七八九十百千]+")
_DIGIT = {c: i for i, c in enumerate("〇一二三四五六七八九")}
# 内訳からの導出（R24）: 材料は回答に出て資料に裏付けのある数字だけ。
# 多すぎると偶然の一致が増えるので救済しない
DERIVE_MAX_MATERIALS = 12
DERIVE_SUM_TERMS = (2, 6)
# 積・百分率（specs/054 R1・R2）。小さい数は偶然に一致しやすいので 1,000 以上だけ
PRODUCT_MAX_MATERIALS = 40
PRODUCT_MIN = Decimal(1000)
_PERCENT = re.compile(r"(?<![A-Za-z0-9.])(\d+(?:\.\d+)?)\s*(?:%|パーセント)")


# 番号（P-1043・PO-2026-0433・HP-300）と時刻（13:51）の中の数字は数えない（specs/045 R7）
_CODE = re.compile(r"(?<![A-Za-z0-9])[A-Za-z]+(?:-[A-Za-z0-9]+)+")
_TIME = re.compile(r"(?<![\d:])\d{1,2}:\d{2}(?::\d{2})?(?![\d:])")


def strip_codes(text: str) -> str:
    """番号と時刻を空白に置き換える（数として拾わない）。"""
    return _TIME.sub(" ", _CODE.sub(" ", text))


def _canon(token: str) -> str | None:
    try:
        v = Decimal(token.replace(",", ""))
    except InvalidOperation:
        return None
    out = format(v.normalize(), "f")
    return "0" if out in {"-0", ""} else out


def _expand_units(text: str) -> str:
    """「1万8,400」「2.5万」を 18400・25000 と読めるよう、展開した数を後ろに足す。"""

    def repl(m: re.Match[str]) -> str:
        try:
            v = Decimal(m.group(1).replace(",", "")) * _UNITS[m.group(2)]
            if m.group(3):
                v += Decimal(m.group(3).replace(",", ""))
        except InvalidOperation:
            return m.group(0)
        return f"{m.group(0)} {format(v.normalize(), 'f')} "

    return _UNIT.sub(repl, text)


def _kanji_value(s: str) -> int | None:
    """千の位までの漢数字（十四 → 14、二百五十 → 250、三〇 → 30）。"""
    if all(c in _DIGIT for c in s):
        return int("".join(str(_DIGIT[c]) for c in s))
    total, cur = 0, 0
    for c in s:
        if c in _DIGIT:
            cur = _DIGIT[c]
        else:
            total += (cur or 1) * {"十": 10, "百": 100, "千": 1000}[c]
            cur = 0
    return total + cur


def numbers_in(text: str, *, kanji: bool = False) -> set[str]:
    """文章に出る数（正規化した文字列）。kanji=True なら漢数字も数として拾う（照合先用）。"""
    s = _expand_units(unicodedata.normalize("NFKC", text))
    out = {c for m in _NUM.finditer(s) if (c := _canon(m.group(0))) is not None}
    if kanji:
        for m in _KANJI.finditer(s):
            v = _kanji_value(m.group(0))
            if v is not None:
                out.add(str(v))
    return out


@dataclass(slots=True)
class NumberCheck:
    """数字の照合の結果。matched は資料にそのまま在った数字の数、
    missing は未確認の数字（回答に出た順、元の書き方）、
    derived は計算で確かめた数字（計算ツールの結果と、回答の中の数字から導けたもの。記録に残す）。"""

    matched: int = 0
    missing: list[str] = field(default_factory=list)
    derived: list[dict[str, Any]] = field(default_factory=list)

    @property
    def checked(self) -> int:
        """照合した数字の数（重なり・1 桁の整数・番号・時刻を除く。specs/054 R4）。"""
        return self.matched + len(self.missing) + len(self.derived)


def _derive(value: str, materials: list[str]) -> dict[str, Any] | None:
    """value が材料の 2〜6 個の和か、2 個の差としてちょうど出せるなら、その導き方。"""
    if len(materials) > DERIVE_MAX_MATERIALS:
        return None
    target = Decimal(value)
    nums = [(m, Decimal(m)) for m in materials]
    lo, hi = DERIVE_SUM_TERMS
    for k in range(lo, min(hi, len(nums)) + 1):
        for combo in combinations(nums, k):
            if sum(v for _, v in combo) == target:
                return {"value": value, "op": "sum", "from": [m for m, _ in combo]}
    for (a, va), (b, vb) in combinations(nums, 2):
        if abs(va - vb) == target:
            big, small = (a, b) if va >= vb else (b, a)
            return {"value": value, "op": "diff", "from": [big, small]}
    return None


def _rates(body: str, known: set[str]) -> list[tuple[str, Decimal]]:
    """資料に裏付けのある百分率（8%）と、その残り（100% − 8%）。書き方と、掛ける数。"""
    out: dict[str, Decimal] = {}
    for m in _PERCENT.finditer(body):
        c = _canon(m.group(1))
        if c is None or c not in known or not 0 < Decimal(c) < 100:
            continue
        out[f"{c}%"] = Decimal(c) / 100
        out[f"(100% − {c}%)"] = 1 - Decimal(c) / 100
    return list(out.items())


def _product(value: str, materials: list[str], rates: list[tuple[str, Decimal]]) -> dict[str, Any] | None:
    """value が材料 2 個の積か、材料 1〜2 個と百分率の積なら、その導き方（specs/054 R1）。"""

    def found(*parts: str) -> dict[str, Any]:
        return {"value": value, "op": "product", "from": list(parts)}

    target = Decimal(value)
    for label, rate in rates:
        if rate == target:
            return found(label)
    if target < PRODUCT_MIN or len(materials) > PRODUCT_MAX_MATERIALS:
        return None
    # 大きい数を先に（「1,280,000 × 12」の順で読めるように）
    nums = sorted(((m, v) for m in materials if (v := Decimal(m)) > 1), key=lambda x: -x[1])
    pairs = [((a, b), va * vb) for (a, va), (b, vb) in combinations(nums, 2)]
    for parts, v in pairs:
        if v == target:
            return found(*parts)
    for label, rate in rates:
        for m, v in nums:
            if v * rate == target:
                return found(m, label)
        for parts, v in pairs:
            if v * rate == target:
                return found(*parts, label)
    return None


def _calculated(calculations: list[str]) -> dict[str, str]:
    """計算ツールの結果（「式 = 値」）から、値 → 式。計算していない式と負の結果は除く（specs/054 R10）。"""
    out: dict[str, str] = {}
    for text in calculations:
        expr, eq, value = text.rpartition(" = ")
        c = _canon(value.strip()) if eq else None
        # 回答には符号なしで書くので、負の値は式と符号が合わない
        if c is None or c.startswith("-") or _canon(expr.strip()) is not None:
            continue
        out.setdefault(c, expr.strip())
    return out


def check_numbers(answer: str, sources: list[str], calculations: list[str] | None = None) -> NumberCheck:
    """回答の数字を照合先と突き合わせる。

    引用記号と行頭の箇条書き番号は数えない。1 桁の整数は、個数など文章上の数が多いので数えない。
    照合先に無い数字でも、回答に出て照合先にある数字の和・差（1 桁の整数は除く。R24。
    「30・25・80 分で合計 135 分」）か、積・百分率（specs/054 R1。「1,280,000 円の 8% 引き」）で
    ちょうど出せれば、未確認にせず derived に記録する。導けた数字は、次の数字の材料にする。
    calculations（計算ツールの結果）も照合先に入れ、そこにだけ在る数字は式を derived に残す（specs/054 R10）。
    """
    known: set[str] = set()
    for src in sources:
        known |= numbers_in(src, kanji=True)
    calculated = {v: e for v, e in _calculated(calculations or []).items() if v not in known}
    for src in calculations or []:
        known |= numbers_in(src, kanji=True)
    body = strip_codes(_LIST_HEAD.sub("", _MARK.sub("", unicodedata.normalize("NFKC", answer))))
    expanded = _expand_units(body)
    # 「1万8,400」は展開した数（18400）が照合先にあれば、部分（1・8,400）も確かめられたとみなす
    covered: set[str] = set()
    for m in _UNIT.finditer(body):
        whole = _expand_units(m.group(0)).split()[-1]
        if _canon(whole) in known:
            covered |= {c for t in _NUM.finditer(m.group(0)) if (c := _canon(t.group(0)))}
    out = NumberCheck()
    unknown: list[tuple[str, str]] = []
    materials: list[str] = []
    digits: list[str] = []
    seen: set[str] = set()
    for m in _NUM.finditer(expanded):
        c = _canon(m.group(0))
        if c is None or c in seen:
            continue
        seen.add(c)
        if re.fullmatch(r"\d", c):
            if c in known:
                digits.append(c)
            continue
        if c in known or c in covered:
            materials.append(c)
            if c in calculated:
                out.derived.append({"value": c, "op": "calc", "from": [calculated[c]]})
            else:
                out.matched += c in known
            continue
        unknown.append((m.group(0), c))
    rates = _rates(body, known)
    progress = True
    while unknown and progress:
        progress = False
        for item in list(unknown):
            c = item[1]
            found = _derive(c, materials) or _product(c, [*materials, *digits], rates)
            if found is None:
                continue
            out.derived.append(found)
            unknown.remove(item)
            materials.append(c)
            progress = True
    out.missing = [raw for raw, _ in unknown]
    return out


def ungrounded(answer: str, sources: list[str]) -> list[str]:
    """回答の数字のうち、照合先に無く、回答の数字からの計算でも出せないもの（回答に出た順、元の書き方で）。"""
    return check_numbers(answer, sources).missing
