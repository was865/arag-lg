"""評価の土台（specs/039 R19〜R22）: 繰り返し・予算の門・システムの出典・保留の題。"""

from typing import Any

import pytest

from arag.agent.domain.citations import system_source_id
from arag.eval.answer import (
    budget_gate,
    cited_documents,
    combine_repeats,
    repeat_markdown,
    rescore_precision,
    run_case,
)
from arag.eval.dataset import Case, GoldenSuite, pick_holdout, split_cases

# ── システムの出典を正しい出典として数える（R21） ──

ERP = str(system_source_id("erp"))

COMPLETED: dict[str, Any] = {
    "type": "run.completed",
    "answer": "発注点は 20 個[1]、今の在庫は 15 個[2]。",
    "tokens_in": 100,
    "tokens_out": 10,
    "duration_ms": 1000,
    "no_answer_reason": None,
    "citation_map": {
        "1": {"source_id": "d1", "section_id": "s1"},
        "2": {"source_id": ERP, "section_id": "r1"},
    },
    "sources": [
        {"id": "d1", "title": "x01-部品台帳.xlsx", "sections": [{"id": "s1", "heading": "", "body": "20"}]},
        {
            "id": ERP,
            "title": "ERP（Odoo）",
            "kind": "system",
            "sections": [{"id": "r1", "heading": "在庫", "body": "15"}],
        },
    ],
}


def test_cited_documents_names_systems_by_server() -> None:
    assert cited_documents(COMPLETED, systems=["erp"]) == ["x01-部品台帳.xlsx", "system:erp"]
    # 呼んだシステムが分からないときは表示名で区別する（文書と取り違えない）
    assert cited_documents(COMPLETED) == ["x01-部品台帳.xlsx", "system:ERP（Odoo）"]


class FakeApi:
    def __init__(self, events: list[tuple[str, dict[str, Any]]]) -> None:
        self.events = events

    async def start(self, body: dict[str, Any], thread_id: str | None = None) -> tuple[str, str]:
        return "r1", "t1"

    async def stream(self, run_id: str):  # type: ignore[no-untyped-def]
        for e in self.events:
            yield e


async def test_run_case_counts_expected_system_as_correct_citation() -> None:
    step = {"id": "t1", "name": "erp__get_stock", "parent_id": None, "status": "done"}
    api = FakeApi([("step", {"type": "step", "step": step}), ("run.completed", COMPLETED)])
    case = Case(id="c", query="q", relevant_documents=["x01-部品台帳.xlsx"], expect_tools=["erp"])
    r = await run_case(api, case, kb_id="k", model_id=None)
    assert r.cited_documents == ["x01-部品台帳.xlsx", "system:erp"]
    assert r.citation_precision == 1.0 and r.citation_recall == 1.0
    # 期待していないシステムの出典は誤りのまま
    other = Case(id="c2", query="q", relevant_documents=["x01-部品台帳.xlsx"], expect_tools=["cmms"])
    api2 = FakeApi([("step", {"type": "step", "step": step}), ("run.completed", COMPLETED)])
    assert (await run_case(api2, other, kb_id="k", model_id=None)).citation_precision == 0.5


def test_expected_sources_accept_system_names() -> None:
    s = GoldenSuite(
        suite="s",
        documents=["a.pdf"],
        cases=[Case(id="c", query="q", relevant_documents=["a.pdf", "system:erp"])],
    )
    assert s.cases[0].relevant_documents == ["a.pdf", "system:erp"]
    with pytest.raises(ValueError):
        GoldenSuite(
            suite="s", documents=["a.pdf"], cases=[Case(id="c", query="q", relevant_documents=["b.pdf"])]
        )


def test_rescore_precision_of_old_reports() -> None:
    """既存の報告は出典に表示名が入っている。文書の一覧に無い名前はシステムの出典とみなす。"""
    case = Case(id="c", query="q", relevant_documents=["x01-部品台帳.xlsx"], expect_tools=["erp"])
    old = {"cited_documents": ["x01-部品台帳.xlsx", "ERP（Odoo）"], "systems_called": ["erp"], "answer": "x"}
    assert rescore_precision(case, old, documents={"x01-部品台帳.xlsx"}) == 1.0
    # 期待したシステムを呼んでいなければ当たりにしない
    old2 = old | {"systems_called": ["cmms"]}
    assert rescore_precision(case, old2, documents={"x01-部品台帳.xlsx"}) == 0.5


# ── 繰り返しと予算の門（R19・R20） ──


def _summary(**kw: float | None) -> dict[str, Any]:
    base: dict[str, Any] = {"n": 2, "citation_precision": 0.9, "tokens": 1000.0, "p95_ms": 5000, "failed": 0}
    return base | kw


def test_combine_repeats_mean_and_spread() -> None:
    runs = [
        {"suite": "s", "model_id": None, "judge_id": None, "summary": _summary(citation_precision=0.8)},
        {"suite": "s", "model_id": None, "judge_id": None, "summary": _summary(citation_precision=1.0)},
    ]
    out = combine_repeats(runs)
    assert out["repeat"] == 2
    assert out["summary"]["citation_precision"] == pytest.approx(0.9)
    assert out["spread"]["citation_precision"] == [0.8, 1.0]
    assert out["summary"]["tokens"] == 1000.0
    md = repeat_markdown(out)
    assert "0.900（0.800〜1.000）" in md


def test_combine_repeats_skips_missing_values() -> None:
    runs = [
        {"suite": "s", "summary": _summary(faithfulness=None)},
        {"suite": "s", "summary": _summary(faithfulness=0.5)},
    ]
    out = combine_repeats(runs)
    assert out["summary"]["faithfulness"] == 0.5
    assert out["spread"]["faithfulness"] == [0.5, 0.5]


def test_budget_gate() -> None:
    base = _summary()
    assert budget_gate(_summary(tokens=1090.0, p95_ms=5700), base, 0.10, 0.15) == []
    fails = budget_gate(_summary(tokens=1200.0, p95_ms=6000), base, 0.10, 0.15)
    assert len(fails) == 2 and "トークン" in fails[0] and "p95" in fails[1]


# ── 保留の題（R22） ──


def _cases() -> list[Case]:
    tags = [["ja", "a"]] * 6 + [["ja", "b"]] * 3
    return [Case(id=f"c{i:02d}", query="q", tags=t) for i, t in enumerate(tags)]


def test_pick_holdout_is_stratified_and_stable() -> None:
    picked = pick_holdout(_cases())
    assert picked == pick_holdout(list(reversed(_cases())))
    assert len(picked) == 3
    # 種類ごとにおよそ 1/3
    assert sum(1 for i in picked if int(i[1:]) < 6) == 2


def test_split_cases() -> None:
    cs = _cases()
    hold = {"c01", "c04"}
    assert [c.id for c in split_cases(cs, hold, "holdout")] == ["c01", "c04"]
    assert len(split_cases(cs, hold, "dev")) == 7
    assert len(split_cases(cs, hold, "all")) == 9
