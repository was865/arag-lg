"""質問に無い補足の削除（specs/041 R18b）。

1 つの値を尋ねる質問に、モデルが「なお」「補足:」の行で別の版・別の拠点・別の台帳の話を足すことがある
（Qwen4 で多い。プロンプトでは直らなかった）。本文（最初の補足の印より前）が 1 つも引用していない資料
だけを根拠にした補足の行を落とす。本文の資料も引いている行・引用の無い行は触らない（判断できないので）。
中身が無くなった補足の見出し（「**補足:**」だけの行）も落とす。
"""

import re
from typing import Any

_MARK = re.compile(r"\[(\d+)\](?!\()")
# 補足の始まり（行頭。見出しの太字・箇条書きの印を許す）
_ASIDE = re.compile(r"^\s*(?:[-*•・]\s*)?(?:\*\*)?\s*(?:なお|補足|参考|ちなみに|背景|変更の経緯|経緯)")
# 見出しだけの行（「**補足:**」「補足：」）
_HEADER = re.compile(r"^\s*(?:\*\*)?\s*[^\[\]。]{1,12}?\s*[:：]?\s*(?:\*\*)?\s*[:：]?\s*$")
_LIST = re.compile(r"^\s*(?:[-*•・]|\d+[.)．])\s+")
# 1 つの値を尋ねる質問ではない（比較・経緯・理由・列挙・複数）
_NOT_SINGLE = re.compile(
    r"違い|比較|比べ|変更|変わ|経緯|推移|履歴|なぜ|理由|それぞれ|両方|一覧|すべて|全部|全て|ほか|他に|関連|背景|詳しく|"
    r"compare|differ|change|why|history|\ball\b",
    re.IGNORECASE,
)


def single_question(question: str) -> bool:
    """1 つの値・事実を尋ねる質問か（比較・経緯・理由・列挙を尋ねていない）。"""
    q = question.strip()
    return bool(q) and not _NOT_SINGLE.search(q)


def _docs(line: str, docs: dict[int, str]) -> set[str]:
    return {docs[int(n)] for n in _MARK.findall(line) if int(n) in docs}


def drop_asides(text: str, docs: dict[int, str]) -> tuple[str, list[dict[str, Any]]]:
    """本文が引用していない資料だけを根拠にした補足の行を落とす。docs は出典番号 → 資料（文書）の名前。

    戻り値は直した本文と、落とした行の記録（行の先頭・その行が引いた資料）。
    """
    lines = text.split("\n")
    start = next((i for i, ln in enumerate(lines) if _ASIDE.match(ln)), None)
    if start is None:
        return text, []
    main = set().union(*(_docs(ln, docs) for ln in lines[:start])) if start else set()
    if not main:
        return text, []
    keep: list[str] = lines[:start]
    dropped: list[dict[str, Any]] = []
    header: int | None = None  # 直前の見出し（keep の中の位置）と、その下に残した行があるか
    header_used = False
    for ln in lines[start:]:
        cited = _docs(ln, docs)
        if not cited and _HEADER.match(ln) and ln.strip():
            if header is not None and not header_used:
                keep.pop(header)
            header, header_used = len(keep), False
            keep.append(ln)
            continue
        if cited and not (cited & main):
            dropped.append({"line": _LIST.sub("", ln).strip()[:60], "documents": sorted(cited)})
            continue
        if ln.strip() and header is not None:
            header_used = True
        keep.append(ln)
    if not dropped:
        return text, []
    if header is not None and not header_used:
        keep.pop(header)
    out = "\n".join(keep)
    # 落とした跡の空行の重なりを詰め、末尾の改行は元に合わせる
    out = re.sub(r"\n{3,}", "\n\n", out).rstrip("\n")
    if text.endswith("\n"):
        out += "\n"
    return out, dropped
