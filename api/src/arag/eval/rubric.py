"""場面の題の rubric の採点（specs/039 R18）。

各項目を judge モデルが「書かれている（present）・書かれていない（absent）・誤って書かれている（wrong）」に
判定し、重みつきの網羅（present の重み / 全体の重み）と誤りの数を出す。
人の抜き取り（review_sample）と一致率（agreement）も持つ。
"""

import random
from collections.abc import Awaitable, Callable
from typing import Any, Literal

from pydantic import BaseModel, Field

from arag.eval.dataset import RubricItem

Verdict = Literal["present", "absent", "wrong"]
VERDICTS: tuple[str, ...] = ("present", "absent", "wrong")
RubricJudge = Callable[[str, str, list[RubricItem]], Awaitable[list[str]]]

# 人が確かめる題の数（各回。specs/039 R18）
REVIEW_N = 5


def rubric_score(items: list[RubricItem], verdicts: list[str]) -> tuple[float | None, int]:
    """重みつきの網羅と誤りの数。判定の数が項目と合わなければ (None, 0)。"""
    if not items or len(verdicts) != len(items):
        return None, 0
    total = sum(i.weight for i in items) or 1.0
    got = sum(i.weight for i, v in zip(items, verdicts, strict=True) if v == "present")
    return got / total, sum(1 for v in verdicts if v == "wrong")


class _Item(BaseModel):
    n: int = Field(description="項目の番号（1 から）")
    verdict: Verdict
    reason: str | None = Field(default=None, description="absent・wrong のときの理由（短く）")


class _Verdicts(BaseModel):
    items: list[_Item]


RUBRIC_PROMPT = """あなたは社内の調査の回答を採点する judge です。
回答に、採点の項目それぞれが書かれているかを判定します。

- present: 項目の内容が回答に書かれている（言い換え・要約・表記の違いは可。数字・日付・品番は一致すること）
- absent: 書かれていない（触れていても内容が足りなければ absent）
- wrong: 項目と食い違う内容が書かれている（数字・日付・品番・向きの違い）

項目はすべて、番号の順に 1 つずつ判定してください。

## 質問
{query}

## 回答
{answer}

## 採点の項目
{items}
"""


def make_rubric_judge(model: Any) -> RubricJudge:
    structured = model.with_structured_output(_Verdicts, method="function_calling")

    async def judge(query: str, answer: str, items: list[RubricItem]) -> list[str]:
        listing = "\n".join(f"{n}. {it.fact}" for n, it in enumerate(items, 1))
        out = await structured.ainvoke(RUBRIC_PROMPT.format(query=query, answer=answer, items=listing))
        v = out if isinstance(out, _Verdicts) else _Verdicts.model_validate(out)
        by_n = {i.n: i.verdict for i in v.items}
        # 判定の抜けは absent とみなす（書かれていると判定できなかった）
        return [by_n.get(n, "absent") for n in range(1, len(items) + 1)]

    return judge


def review_sample(cases: list[dict[str, Any]], *, n: int = REVIEW_N, seed: int = 0) -> list[dict[str, Any]]:
    """人が確かめる題を選ぶ（rubric を判定した題から n 題）。human を埋めて agreement に渡す。"""
    judged = [c for c in cases if c.get("rubric_verdicts")]
    picked = random.Random(seed).sample(judged, min(n, len(judged)))
    return [
        {
            "id": c["id"],
            "query": c["query"],
            "answer": c["answer"],
            "items": [
                {"fact": it["fact"], "machine": v, "human": None}
                for it, v in zip(c.get("rubric") or [], c["rubric_verdicts"], strict=False)
            ],
        }
        for c in sorted(picked, key=lambda c: c["id"])
    ]


def agreement(labels: list[dict[str, Any]]) -> float | None:
    """judge と人の判定の一致率（人が埋めた項目だけ）。"""
    pairs = [(it["machine"], it["human"]) for c in labels for it in c["items"] if it.get("human") in VERDICTS]
    if not pairs:
        return None
    return sum(1 for m, h in pairs if m == h) / len(pairs)


async def rescore_rubric(
    cases: list[dict[str, Any]], by_id: dict[str, Any], judge: RubricJudge
) -> list[dict[str, Any]]:
    """保存した回答評価の題（asdict の dict）に rubric の判定を入れ直す（judge を後から替えるとき）。"""
    out = []
    for c in cases:
        case = by_id.get(c["id"])
        c = dict(c)
        if case is not None and case.rubric:
            c["rubric_error"] = None
            if not str(c.get("answer") or "").strip():
                c["rubric_verdicts"], c["rubric_coverage"], c["rubric_wrong"] = (
                    ["absent"] * len(case.rubric),
                    0.0,
                    0,
                )
            else:
                try:
                    v = await judge(case.query, c["answer"], case.rubric)
                    c["rubric_verdicts"] = v
                    c["rubric_coverage"], c["rubric_wrong"] = rubric_score(case.rubric, v)
                except Exception as e:
                    c["rubric_error"] = f"{type(e).__name__}: {e}"[:300]
        out.append(c)
    return out


def verdicts_from_file(entries: list[dict[str, Any]]) -> dict[tuple[str, str], list[str]]:
    """人や別の judge が書いた判定（[{report, id, verdicts, reasons?}]）を (報告の名前, 題) で引ける形にする。

    判定は present / absent / wrong のどれか（それ以外は ValueError）。"""
    out: dict[tuple[str, str], list[str]] = {}
    for e in entries:
        vs = [str(v) for v in e["verdicts"]]
        if bad := [v for v in vs if v not in VERDICTS]:
            raise ValueError(
                f"{e['report']}/{e['id']}: 判定 {bad} は present / absent / wrong のどれでもない"
            )
        out[(str(e["report"]), str(e["id"]))] = vs
    return out
