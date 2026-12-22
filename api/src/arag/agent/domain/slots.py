"""回答の値の差し込み（specs/046）。値は資料の表から入れ、モデルには書き写させない。

規則の層（specs/037 R3）。モデルは資料の表の値を `{{n|行|列}}`（資料の番号・表の 1 列目の値・列の名前）、
計算した数を `{{calc|式}}` で書く。ここで値と出典番号に置き換える。
値が無いとき（上限で呼べなかった・見る権限が無い・行や列の誤り）は、理由を書いて利用者に見えるようにする。
"""

from __future__ import annotations

import ast
import operator
import re
import unicodedata
from collections.abc import Callable
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation
from typing import Any

SLOT = re.compile(r"\{\{\s*(\d+)\s*\|([^|{}\n]+)\|([^|{}\n]+)\}\}")
CALC = re.compile(r"\{\{\s*calc\s*\|((?:[^{}\n]|\{\{[^{}\n]*\}\})+)\}\}")
ANY = re.compile(r"\{\{[^{}\n]*(?:\{\{[^{}\n]*\}\}[^{}\n]*)*\}\}")
_MARK = re.compile(r"\[(\d+)\]")
# 値が無いときの書き方（理由ごと）
MISSING = {
    "limit": "確かめられなかった（問い合わせの上限）",
    "restricted": "見る権限が無い",
    "unknown": "確かめられなかった",
}
EMPTY = "（空欄）"
# 列の名前の末尾の単位（「標準単価（円）」の「（円）」）。モデルが落として書くことがある
_UNIT_SUFFIX = re.compile(r"\s*[（(][^（）()]*[）)]$")
# 値が無いとき、差し込みの直後の単位は消す（「確かめられなかった 円」にしない）
_UNITS = "千円|万円|億円|円|個|台|件|本|枚|時間|日間|か月|ヶ月|分|秒|回|名|人|%|％|kg|mm|cm"
_MISS = re.compile(rf"\x00(\w+)\x00[ \u3000]*(?:{_UNITS})?")
# 列の単位（列の名前の末尾の「（個）」）を値と一緒に入れる印。
# 直後にモデルが書いた助数詞は替える（単位も値の一部）
_WITH_UNIT = re.compile(rf"\x01([^\x01]+)\x01[ \u3000]*(?:{_UNITS})?")


@dataclass(frozen=True)
class Table:
    """資料の表（社内システムの結果）。行は 1 列目の値で引く。"""

    n: int
    columns: list[str]
    rows: list[list[Any]]
    restricted: list[str] = field(default_factory=list)


@dataclass
class Filled:
    text: str
    # 置き換えた差し込みの数・別の資料で見つけた差し込み・値が無かった差し込み（理由付き）
    filled: int = 0
    redirected: list[dict[str, Any]] = field(default_factory=list)
    missing: list[dict[str, Any]] = field(default_factory=list)

    @property
    def errors(self) -> list[dict[str, Any]]:
        """モデルの書き誤り（行・列が無い・計算できない）。上限・権限で無いものは含めない。"""
        return [m for m in self.missing if m["reason"] in ("unknown", "calc")]


def has_slots(text: str) -> bool:
    return "{{" in text and bool(ANY.search(text))


def _norm(s: Any) -> str:
    return unicodedata.normalize("NFKC", str(s)).strip()


def _cell(v: Any) -> str:
    if v is None or (isinstance(v, str) and not v.strip()):
        return EMPTY
    return str(v).replace("|", "｜").replace("\n", " ")


def _column(cols: list[str], col: str) -> int | None:
    """列の位置。名前がそのまま無ければ、末尾の単位を除いて 1 つに決まるときだけ認める。"""
    if col in cols:
        return cols.index(col)
    bare = _UNIT_SUFFIX.sub("", col)
    hits = [i for i, c in enumerate(cols) if _UNIT_SUFFIX.sub("", c) == bare]
    return hits[0] if len(hits) == 1 else None


def _unit(column: str) -> str | None:
    """列の名前の末尾の単位（「数量（個）」の「個」）。"""
    m = _UNIT_SUFFIX.search(column)
    return m.group(0).strip().strip("（）()").strip() or None if m else None


def _lookup(t: Table, row: str, col: str) -> tuple[bool, Any]:
    ok, v, _ = _lookup_unit(t, row, col)
    return ok, v


def _lookup_unit(t: Table, row: str, col: str) -> tuple[bool, Any, str | None]:
    i = _column([_norm(c) for c in t.columns], col)
    if i is None:
        return False, None, None
    r = next((r for r in t.rows if r and _norm(r[0]) == row), None)
    if r is None:
        return False, None, None
    return True, (r[i] if i < len(r) else None), _unit(_norm(t.columns[i]))


def _columns(tables: dict[int, Table], n: str) -> list[str]:
    """差し戻しで示す、指した資料の表の列（資料が無ければ空）。"""
    t = tables.get(int(n))
    return [str(c) for c in t.columns] if t is not None else []


def _number(v: Any) -> Decimal:
    return Decimal(_norm(v).replace(",", ""))


_OPS: dict[type, Callable[[Any, Any], Any]] = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
}


def _eval(node: ast.AST) -> Decimal:
    if isinstance(node, ast.Expression):
        return _eval(node.body)
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
        return Decimal(str(node.value))
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
        return -_eval(node.operand)
    if isinstance(node, ast.BinOp) and type(node.op) in _OPS:
        return Decimal(_OPS[type(node.op)](_eval(node.left), _eval(node.right)))
    raise ValueError("数と四則だけ")


def _show(v: Decimal) -> str:
    q = v.quantize(Decimal("0.01")).normalize()
    return format(q, "f")


def _limited(row: str, blocked: list[dict[str, Any]]) -> bool:
    """上限で呼べなかった呼び出しの引数に、その行の番号が含まれるか。"""
    for b in blocked:
        for v in (b.get("args") or {}).values():
            words = {_norm(w) for w in re.split(r"[,、，\s]+", str(v)) if w.strip()}
            if row in words:
                return True
    return False


def _place_marks(line: str, marks: list[int]) -> str:
    """出典番号を行に 1 つずつ添える（表の行は最後の欄、文は句点の前）。既にある番号は足さない。"""
    have = {int(n) for n in _MARK.findall(line)}
    add = "".join(f"[{n}]" for n in dict.fromkeys(marks) if n not in have)
    if not add:
        return line
    stripped = line.rstrip()
    if stripped.startswith("|") and stripped.endswith("|") and stripped.count("|") >= 2:
        return stripped[:-1].rstrip() + f" {add} |"
    if stripped.endswith("。"):
        return stripped[:-1] + f" {add}。"
    return stripped + f" {add}"


def _missing(why: str) -> str:
    # 印を置き、行を入れ終えてから理由の文に替える（直後の単位を一緒に消すため）
    return f"\x00{why}\x00"


def fill(text: str, tables: dict[int, Table], blocked: list[dict[str, Any]] | None = None) -> Filled:
    """差し込みを値と出典番号に置き換える。差し込みの無い文はそのまま返す。"""
    out = Filled(text=text)
    if not has_slots(text):
        return out
    blocked = blocked or []

    units: dict[str, str] = {}

    def resolve(n: str, row: str, col: str) -> tuple[Any, int | None, str | None]:
        """(値, 出典の番号, 無い理由)。列に単位があれば units に置く（差し込みの文字列ごと）。"""
        key = f"{n}|{row}|{col}"
        row, col = _norm(row), _norm(col)
        t = tables.get(int(n))
        if t is not None:
            ok, v, unit = _lookup_unit(t, row, col)
            if ok:
                if unit:
                    units[key] = unit
                return v, t.n, None
        # 番号の誤り: 同じ行・列を持つ別の資料で探す
        for other in tables.values():
            ok, v, unit = _lookup_unit(other, row, col)
            if ok:
                out.redirected.append({"slot": f"{n}|{row}|{col}", "to": other.n})
                if unit:
                    units[key] = unit
                return v, other.n, None
        if any(col in [_norm(c) for c in x.restricted] for x in tables.values()):
            return None, None, "restricted"
        if _limited(row, blocked):
            return None, None, "limit"
        return None, None, "unknown"

    # 今の行で使った出典の番号（行ごとに空にする）
    marks: list[int] = []

    def calc(m: re.Match[str]) -> str:
        bad: list[str] = []

        def inner(s: re.Match[str]) -> str:
            v, n, why = resolve(s.group(1), s.group(2), s.group(3))
            if why is not None:
                bad.append(why)
                return "0"
            if n is not None:
                marks.append(n)
            return str(_number(v))

        expr = SLOT.sub(inner, m.group(1))
        try:
            if bad:
                raise ValueError(bad[0])
            value = _eval(ast.parse(expr.strip(), mode="eval"))
        except (ValueError, SyntaxError, InvalidOperation, ZeroDivisionError, TypeError):
            why = bad[0] if bad else "calc"
            out.missing.append({"slot": m.group(0), "reason": why})
            return _missing(why if why in MISSING else "unknown")
        out.filled += 1
        return _show(value)

    def slot(m: re.Match[str]) -> str:
        v, n, why = resolve(m.group(1), m.group(2), m.group(3))
        if why is not None:
            out.missing.append(
                {
                    "slot": m.group(0),
                    "row": _norm(m.group(2)),
                    "reason": why,
                    "columns": _columns(tables, m.group(1)),
                }
            )
            return _missing(why)
        out.filled += 1
        if n is not None:
            marks.append(n)
        cell = _cell(v)
        unit = units.get(f"{m.group(1)}|{m.group(2)}|{m.group(3)}")
        return f"{cell}\x01{unit}\x01" if unit and cell != EMPTY else cell

    def broken(m: re.Match[str]) -> str:
        # 形の崩れた差し込み（{{3|P-1043}} など）は残さない
        out.missing.append({"slot": m.group(0), "reason": "unknown"})
        return _missing("unknown")

    lines = []
    for raw in text.split("\n"):
        marks.clear()
        line = CALC.sub(calc, raw)
        line = SLOT.sub(slot, line)
        line = ANY.sub(broken, line)
        line = _MISS.sub(lambda x: MISSING[x.group(1)], line)
        line = _WITH_UNIT.sub(lambda x: f" {x.group(1)}", line)
        lines.append(_place_marks(line, marks) if marks else line)
    out.text = "\n".join(lines)
    return out
