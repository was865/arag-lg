"""差し戻しへの返事の前置きを回答から外す（specs/041 R18g）。

差し戻して書き直させると、モデルが回答の頭に「失礼しました。…推測でした。以下、訂正した回答です」と
差し戻しへの返事を書くことがある（Qwen4 で多い）。本文は正しいので書き直しは取り消さず、頭の段落だけを
外す。外すのは、最初の段落が短く、引用が無く、返事の言葉を含み、その後に本文があるときだけ。
"""

import re

# 差し戻しへの返事の言葉
_REPLY = re.compile(
    r"失礼(?:しました|いたしました)|すみません|申し訳|訂正(?:します|しました|した回答|いたします)|"
    r"ご指摘|了解(?:しました|いたしました)|承知(?:しました|いたしました)|かしこまりました|"
    r"推測でした|誤りでした|根拠がありませんでした|I apologi[sz]e|Sorry"
)
_MARK = re.compile(r"\[\d+\]")
# 区切りの線（---・***）
_RULE = re.compile(r"^\s*(?:-{3,}|\*{3,}|_{3,})\s*$")
# 前置きと見なす最初の段落の長さの上限
HEAD_MAX_CHARS = 150


def strip_reply_head(text: str) -> tuple[str, str | None]:
    """頭の返事の段落を外した本文と、外した段落（外さなければ None）。"""
    lead = len(text) - len(text.lstrip())
    body = text[lead:]
    parts = re.split(r"\n\s*\n", body, maxsplit=1)
    if len(parts) < 2:
        return text, None
    head, rest = parts[0].strip(), parts[1]
    if len(head) > HEAD_MAX_CHARS or _MARK.search(head) or not _REPLY.search(head):
        return text, None
    # 前置きの後の区切り線と空行も外す
    lines = rest.split("\n")
    while lines and (not lines[0].strip() or _RULE.match(lines[0])):
        lines.pop(0)
    out = "\n".join(lines)
    if not out.strip():
        return text, None
    return out, head
