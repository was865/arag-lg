"""深く調べるの計画（specs/039 R7）。項目の整え・前後の差・システムの文に出す形。"""

from typing import Any, Literal

Status = Literal["todo", "doing", "done", "dropped"]
STATUSES: tuple[Status, ...] = ("todo", "doing", "done", "dropped")
MARK = {"todo": "[ ]", "doing": "[…]", "done": "[x]", "dropped": "[-]"}
MAX_ITEMS = 20
TEXT_MAX = 200
# やめた理由などの添え書き（specs/039 R29）
NOTE_MAX = 80


def normalize(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """モデルが渡した項目を整える（空の項目を除き、状態を既定の値に、番号を振り直す）。"""
    out: list[dict[str, Any]] = []
    for it in items:
        text = str(it.get("text") or "").strip()[:TEXT_MAX]
        if not text:
            continue
        status = it.get("status")
        item: dict[str, Any] = {
            "id": len(out) + 1,
            "text": text,
            "status": status if status in STATUSES else "todo",
        }
        note = str(it.get("note") or "").strip()[:NOTE_MAX]
        if note:
            item["note"] = note
        out.append(item)
        if len(out) >= MAX_ITEMS:
            break
    return out


def diff(before: list[dict[str, Any]], after: list[dict[str, Any]]) -> dict[str, list[str]]:
    """前後の差（項目の文で突き合わせる）: 足した・外した・状態が変わった（「文: 前 → 後」）。"""
    old = {it["text"]: it["status"] for it in before}
    new = {it["text"]: it["status"] for it in after}
    return {
        "added": [t for t in new if t not in old],
        "removed": [t for t in old if t not in new],
        "changed": [f"{t}: {old[t]} → {s}" for t, s in new.items() if t in old and old[t] != s],
    }


def render(plan: list[dict[str, Any]]) -> str:
    return "\n".join(
        f"{it['id']}. {MARK[it['status']]} {it['text']}" + (f"（{it['note']}）" if it.get("note") else "")
        for it in plan
    )


def counts(plan: list[dict[str, Any]]) -> dict[str, int]:
    return {s: sum(1 for it in plan if it["status"] == s) for s in STATUSES}


# ツールの呼び出しがこの回数続いても計画を直さなければ、次の呼び出しで更新を求める（specs/039 R22）
STALE_AFTER = 2


def is_stale(plan: list[dict[str, Any]], rounds: int) -> bool:
    """計画に済んでいない項目があり、最後の更新からツールを STALE_AFTER 回以上呼んだ。"""
    return bool(unfinished(plan)) and rounds >= STALE_AFTER


def stale_note(rounds: int) -> str:
    return (
        f"\n\n## 計画の更新\n\n計画を直さないまま、ツールを {rounds} 回呼びました。"
        "済んだ項目を done、今調べている項目を doing、やめた項目を dropped にして、"
        "update_plan を呼んでから続けてください。"
    )


def unfinished(plan: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """済んでいない（まだ・調べ中の）項目。"""
    return [it for it in plan if it["status"] in ("todo", "doing")]


def close(plan: list[dict[str, Any]], done_ids: list[int]) -> list[dict[str, Any]]:
    """回答を書いた後の締め（specs/039 R26）: 済んだと確かめた項目（まだ・調べ中のもの）を done にする。"""
    ids = set(done_ids)
    return [
        {**it, "status": "done"} if it["id"] in ids and it["status"] in ("todo", "doing") else dict(it)
        for it in plan
    ]


def parse_close(text: str) -> list[int] | None:
    """補助モデルの答え（{"done": [番号…]}）から番号を取り出す。読めなければ None。"""
    import json
    import re

    m = re.search(r"\{.*\}", text or "", re.DOTALL)
    if not m:
        return None
    try:
        data = json.loads(m.group(0))
    except json.JSONDecodeError:
        return None
    done = data.get("done") if isinstance(data, dict) else None
    if not isinstance(done, list):
        return None
    return [n for n in done if isinstance(n, int) and not isinstance(n, bool)]


def continue_note(left: list[dict[str, Any]]) -> str:
    """調べ残しのまま回答を書いたときに、回答の前に残りを調べるよう求める文（specs/039 R27）。"""
    items = "\n".join(f"- {it['text']}" for it in left)
    return (
        "\n\n## 調べ残し\n\n回答を書く前に、計画の次の項目がまだ調べられていません。"
        "ツールで調べ、計画を直してから回答を書いてください（今は回答を書かない）。"
        "調べる必要が無いと判断した項目は dropped にして理由を note に書き、"
        "回答では「調べていない」と書いてください"
        f"（調べていないことを「見つからなかった」「特定に至らなかった」と書かない）。\n{items}"
    )


UNREAD_NOTE = (
    "\n\n## まだ資料を調べていない\n\n深く調べるのターンで、まだ 1 度もツールを呼んでいません。"
    "会話の中の前の回答を写さず、ツールで資料を調べ直してから回答を書いてください（今は回答を書かない）。"
)
