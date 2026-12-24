"""ファイル名からの改訂の候補（specs/057 R4）。

版の表記だけが違う名前と、同じ名前を組にする。年月・期・型番の違いは改訂ではないので、版の表記とは見なさない。
"""

import re
import unicodedata
from collections.abc import Hashable, Sequence
from dataclasses import dataclass
from datetime import datetime
from itertools import pairwise

_KANJI = {c: i for i, c in enumerate("〇一二三四五六七八九")} | {"十": 10}
_MARK = re.compile(
    r"第\s*(?P<ban>\d+|[一二三四五六七八九十])\s*版"
    r"|改訂?\s*(?P<kai>\d+)(?!\d|年|月|日)"
    # v・ver・rev は区切りの後ろだけ（型番の途中の字と取り違えない）
    r"|(?<![0-9a-z])(?:version|ver|v|revision|rev)[\s._-]*(?P<ver>\d+(?:\.\d+)*)(?![0-9a-z])"
)
_EDGE = re.compile(r"[\s_\-・()（）\[\]【】.]+")


@dataclass(frozen=True, slots=True)
class Named:
    id: Hashable
    filename: str
    created_at: datetime


def name_key(filename: str) -> tuple[str, tuple[int, ...]]:
    """版の表記を除いた名前と、版（表記が無ければ空）。"""
    stem = re.sub(r"\.[^.]*$", "", unicodedata.normalize("NFKC", filename)).lower()
    version: tuple[int, ...] = ()
    if m := _MARK.search(stem):
        raw = m["ban"] or m["kai"] or m["ver"]
        version = (_KANJI[raw],) if raw in _KANJI else tuple(int(x) for x in raw.split("."))
        stem = f"{stem[: m.start()]} {stem[m.end() :]}"
    # 版を除いた跡の区切りの違いは見ない
    return _EDGE.sub("-", stem).strip("-"), version


def _ext(filename: str) -> str:
    return filename.rsplit(".", 1)[-1].lower() if "." in filename else ""


def find_candidates[N: Named](docs: Sequence[N]) -> list[tuple[N, N]]:
    """（古い版, 新しい版）の組。同じ名前の中で、版の順・登録の順に隣どうしをつなぐ。"""
    groups: dict[str, list[tuple[tuple[int, ...], N]]] = {}
    for d in docs:
        key, version = name_key(d.filename)
        if key:
            groups.setdefault(key, []).append((version, d))
    out: list[tuple[N, N]] = []
    for group in groups.values():
        group.sort(key=lambda x: (x[0], x[1].created_at))
        for (va, a), (vb, b) in pairwise(group):
            if va == vb and _ext(a.filename) != _ext(b.filename):
                continue  # 同じ版を別の形式で置いただけ
            out.append((a, b))
    return out
