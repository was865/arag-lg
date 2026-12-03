"""場面の題の rubric の採点（specs/039 R17・R18）と、深く調べるでの回答評価。"""

from typing import Any

import pytest

from arag.eval.answer import run_case, summarize
from arag.eval.dataset import Case, RubricItem
from arag.eval.rubric import agreement, review_sample, rubric_score

RUBRIC = [
    RubricItem(fact="M10 の締め付けトルクが 48 から 52 N·m に変わった", weight=2),
    RubricItem(fact="点検の周期が毎月から毎週に変わった"),
    RubricItem(fact="旧点検表は第 3 版で廃止された"),
]


def test_rubric_score_weights_and_wrong() -> None:
    cov, wrong = rubric_score(RUBRIC, ["present", "absent", "wrong"])
    assert cov == pytest.approx(2 / 4) and wrong == 1
    assert rubric_score(RUBRIC, ["present", "present", "present"]) == (1.0, 0)
    # 判定の数が合わなければ採点しない
    assert rubric_score(RUBRIC, ["present"]) == (None, 0)


class FakeApi:
    def __init__(self) -> None:
        self.bodies: list[dict[str, Any]] = []

    async def start(self, body: dict[str, Any], thread_id: str | None = None) -> tuple[str, str]:
        self.bodies.append(body)
        return "r1", "t1"

    async def stream(self, run_id: str):  # type: ignore[no-untyped-def]
        yield "run.queued", {"type": "run.queued", "position": 1}
        yield (
            "run.completed",
            {
                "type": "run.completed",
                "answer": "トルクは 52 N·m に変わりました[1]。",
                "tokens_in": 10,
                "tokens_out": 5,
                "duration_ms": 100,
                "no_answer_reason": None,
                "citation_map": {},
                "sources": [],
            },
        )


async def test_run_case_in_deep_mode_scores_the_rubric() -> None:
    seen: list[list[str]] = []

    async def judge(query: str, answer: str, items: list[RubricItem]) -> list[str]:
        seen.append([i.fact for i in items])
        return ["present", "absent", "absent"]

    api = FakeApi()
    case = Case(id="x1", query="第 2 版から第 3 版で何が変わった？", rubric=RUBRIC, scenario="version_diff")
    r = await run_case(api, case, kb_id="k", model_id=None, mode="deep", rubric_judge=judge)
    assert api.bodies[0]["mode"] == "deep"
    assert seen and r.rubric_verdicts == ["present", "absent", "absent"]
    assert r.rubric_coverage == pytest.approx(0.5) and r.rubric_wrong == 0
    s = summarize([r])
    assert s["rubric_coverage"] == pytest.approx(0.5) and s["rubric_wrong_rate"] == 0.0


async def test_run_case_without_rubric_judge_leaves_rubric_empty() -> None:
    r = await run_case(FakeApi(), Case(id="x", query="q", rubric=RUBRIC), kb_id="k", model_id=None)
    assert r.rubric_coverage is None and r.rubric_verdicts == []
    assert summarize([r])["rubric_coverage"] is None


def test_review_sample_and_agreement() -> None:
    cases = [
        {"id": f"c{i}", "query": "q", "answer": "a", "rubric": [{"fact": "f1"}, {"fact": "f2"}],
         "rubric_verdicts": ["present", "absent"]}
        for i in range(8)
    ]  # fmt: skip
    cases.append({"id": "norubric", "query": "q", "answer": "a", "rubric_verdicts": []})
    sample = review_sample(cases, n=5, seed=1)
    assert len(sample) == 5 and all(s["id"] != "norubric" for s in sample)
    assert sample == review_sample(cases, n=5, seed=1)
    # 人の判定（human を埋める）との一致率
    labels = [dict(s, items=[dict(it, human=it["machine"]) for it in s["items"]]) for s in sample]
    labels[0]["items"][1]["human"] = "present"
    assert agreement(labels) == pytest.approx(9 / 10)
    # 埋めていない項目は数えない
    labels[1]["items"][0]["human"] = None
    assert agreement(labels) == pytest.approx(8 / 9)


async def test_rescore_rubric_fills_saved_reports() -> None:
    from arag.eval.rubric import rescore_rubric

    async def judge(query: str, answer: str, items: list[RubricItem]) -> list[str]:
        return ["present"] * len(items)

    case = Case(id="x1", query="q", rubric=RUBRIC)
    saved = [
        {"id": "x1", "query": "q", "answer": "52 N·m", "rubric_coverage": None, "rubric_verdicts": []},
        {"id": "x1", "query": "q", "answer": "", "rubric_coverage": None, "rubric_verdicts": []},
        {"id": "other", "query": "q", "answer": "a", "rubric_coverage": None, "rubric_verdicts": []},
    ]
    out = await rescore_rubric(saved, {"x1": case}, judge)
    assert out[0]["rubric_coverage"] == 1.0 and out[0]["rubric_verdicts"] == ["present"] * 3
    assert out[1]["rubric_coverage"] == 0.0  # 答えが無い題は網羅 0
    assert out[2]["rubric_coverage"] is None  # rubric の無い題は触らない


def test_verdict_file_judge_looks_up_by_report_and_case() -> None:
    from arag.eval.rubric import verdicts_from_file

    entries = [
        {
            "report": "answer__default__r1",
            "id": "x1",
            "verdicts": ["present", "wrong", "absent"],
            "reasons": ["", "45 と書いた", ""],
        },
    ]
    table = verdicts_from_file(entries)
    assert table[("answer__default__r1", "x1")] == ["present", "wrong", "absent"]
    import pytest as _p

    with _p.raises(ValueError):
        verdicts_from_file([{"report": "r", "id": "x", "verdicts": ["maybe"]}])


def test_rubric_item_rejects_unknown_keys() -> None:
    """YAML の流れの形 {fact: 1,280,000 円, ...} は桁の区切りで鍵が割れる。黙って項目を欠かさず落とす。"""
    with pytest.raises(ValueError):
        RubricItem.model_validate({"fact": "標準価格 1", "280": None, "weight": 2})
