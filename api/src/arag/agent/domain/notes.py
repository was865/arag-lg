"""深く調べるの結果の退避（specs/039 R8）。大きなツールの結果を状態に置き、モデルには要約と参照だけを渡す。"""

import re
from typing import Any

# これより長いツールの結果は退避する（日本語でおよそ 2,000〜3,000 トークン）
NOTE_MIN_CHARS = 4000
# read_note で一度に返す長さの既定
READ_LENGTH = 4000
# 要約に並べる資料の数
DIGEST_ITEMS = 30
PREFIX = "note:"

_MATERIAL = re.compile(r'<資料 n="(\d+)" 文書="([^"]*)" 見出し="([^"]*)"')


def merge(old: dict[str, Any] | None, new: dict[str, Any] | None) -> dict[str, Any]:
    """状態の reducer。並行のツールの退避を合わせる。空の辞書を渡すと空に戻す（ターンの始め）。"""
    if not new:
        return {}
    return {**(old or {}), **new}


def last(_old: Any, new: Any) -> Any:
    """同じ段で何度書かれても最後の値にする reducer（並行のツール呼び出しで衝突させない）。"""
    return new


def ref(n: int) -> str:
    return f"{PREFIX}{n}"


def parse_ref(value: str) -> str:
    return value.strip().removeprefix(PREFIX)


def next_number(notes: dict[str, Any], used: int) -> int:
    return max([used, *(int(k) for k in notes if k.isdigit())]) + 1


def digest(tool: str, text: str, n: int) -> str:
    """退避した結果の代わりにモデルへ渡す文: 資料の一覧（出典番号・文書・見出し）と読み直し方。"""
    found = _MATERIAL.findall(text)
    lines = [
        f'（{tool} の結果は長いため退避しました。全文 {len(text):,} 字は read_note("{ref(n)}") で読めます。'
        f"start と length で区切って読めます。）"
    ]
    if found:
        lines.append(f"資料 {len(found)} 件:")
        lines += [f"- [{num}] {doc} / {head}" for num, doc, head in found[:DIGEST_ITEMS]]
        if len(found) > DIGEST_ITEMS:
            lines.append(f"- ほか {len(found) - DIGEST_ITEMS} 件")
    else:
        lines.append("先頭: " + text[:300].replace("\n", " "))
    return "\n".join(lines)


def listing(notes: dict[str, Any]) -> str:
    """退避した結果の一覧（参照・ツール・引数・字数）。"""
    lines = []
    for k in sorted(notes, key=lambda x: int(x) if x.isdigit() else 0):
        n = notes[k]
        args = "、".join(f"{a}={v}" for a, v in (n.get("args") or {}).items() if v not in (None, "", []))
        lines.append(f"- {PREFIX}{k}: {n.get('tool')}（{args[:80]}）{len(str(n.get('text', ''))):,} 字")
    return "\n".join(lines)


def read(notes: dict[str, Any], value: str, start: int = 0, length: int = READ_LENGTH) -> str:
    key = parse_ref(value)
    note = notes.get(key)
    if note is None:
        have = "・".join(ref(int(k)) for k in sorted(notes, key=int)) or "なし"
        return f"{ref(int(key)) if key.isdigit() else value} はありません（退避した結果: {have}）"
    body = str(note["text"])
    start = max(0, start)
    part = body[start : start + max(1, length)]
    end = start + len(part)
    tail = f"（続きは start={end}）" if end < len(body) else "（ここまで）"
    return (
        f"{ref(int(key))}（{note['tool']} の結果）の {start}〜{end} 字 / 全 {len(body):,} 字 {tail}\n{part}"
    )
