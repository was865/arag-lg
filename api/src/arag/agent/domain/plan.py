"""深く調べるの計画（specs/039 R7）。項目の整え・前後の差・システムの文に出す形。"""

from typing import Any, Literal

Status = Literal["todo", "doing", "done", "dropped"]
STATUSES: tuple[Status, ...] = ("todo", "doing", "done", "dropped")
MARK = {"todo": "[ ]", "doing": "[…]", "done": "[x]", "dropped": "[-]"}
MAX_ITEMS = 20
TEXT_MAX = 200


def normalize(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """モデルが渡した項目を整える（空の項目を除き、状態を既定の値に、番号を振り直す）。"""
    out: list[dict[str, Any]] = []
    for it in items:
        text = str(it.get("text") or "").strip()[:TEXT_MAX]
        if not text:
            continue
        status = it.get("status")
        out.append({"id": len(out) + 1, "text": text, "status": status if status in STATUSES else "todo"})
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
    return "\n".join(f"{it['id']}. {MARK[it['status']]} {it['text']}" for it in plan)


def counts(plan: list[dict[str, Any]]) -> dict[str, int]:
    return {s: sum(1 for it in plan if it["status"] == s) for s in STATUSES}
