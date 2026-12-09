"""崩れたツールの引数を直す（specs/046 の試走）。

Qwen4 が空の引数を書くと、llama.cpp の解析が次の引数のタグごと値に入れることがある:
`{"part": "</parameter>\\n<parameter=supplier>", "since": "</parameter>\\n<parameter=until>\\n2026-12-09"}`。
タグで分けて、それぞれの引数に戻す（part="", supplier="", since="", until="2026-12-09"）。
"""

import re
from typing import Any

_CLOSE = "</parameter>"
_OPEN = re.compile(r"<parameter=([\w.-]+)>\s*(.*)", re.DOTALL)


def repair(args: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    """(直した引数, 直したか)。崩れていなければそのまま返す。"""
    if not any(isinstance(v, str) and (_CLOSE in v or "<parameter=" in v) for v in args.values()):
        return args, False
    out: dict[str, Any] = {}
    spilled: dict[str, str] = {}
    for k, v in args.items():
        if not isinstance(v, str) or (_CLOSE not in v and "<parameter=" not in v):
            out[k] = v
            continue
        head, *rest = re.split(r"\s*</parameter>\s*", v)
        out[k] = head.strip()
        for seg in rest:
            if m := _OPEN.match(seg.strip()):
                spilled[m.group(1)] = m.group(2).strip()
    for k, v in spilled.items():
        if not out.get(k):
            out[k] = v
    return out, True
