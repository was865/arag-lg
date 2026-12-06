"""回答の出典に原図を添える（specs/044 R3・R4）。"""

import uuid

from arag.agent.domain.citations import CitationRegistry, finalize_citations
from arag.agent.figures import MAX_FIGURES, attach_figures, figure_ref
from arag.search.schemas import SearchHit

D1, D2 = uuid.uuid4(), uuid.uuid4()
S1, S2, S3 = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()


def hit(
    doc: uuid.UUID, section: uuid.UUID, *, block_type: str = "text", text: str = "本文です。"
) -> SearchHit:
    return SearchHit(
        rank=1,
        chunk_id=uuid.uuid4(),
        document_id=doc,
        document_name="規程.pdf",
        kb_id=uuid.uuid4(),
        section_id=section,
        heading_path="第1章",
        page_start=2,
        page_end=2,
        block_type=block_type,
        text=text,
        context="",
        boxes=[],
        score=0.8,
        fused_score=0.1,
    )


def _sections(fin):  # type: ignore[no-untyped-def]
    return {sec["n"]: sec for src in fin.sources for sec in src["sections"]}


def test_figure_ref_caption_is_the_first_line_only_when_there_is_a_description() -> None:
    assert figure_ref("fig-1.png", "図: 申請の流れ\nフロー図。申請 → 承認。") == {
        "name": "fig-1.png",
        "caption": "申請の流れ",
    }
    assert figure_ref("fig-2.png", "図: フロー図。申請 → 承認。") == {"name": "fig-2.png", "caption": ""}


def test_cited_sections_get_their_figures_and_others_do_not() -> None:
    reg = CitationRegistry()
    a = reg.add_hit(hit(D1, S1))
    b = reg.add_hit(hit(D2, S2))
    reg.add_hit(hit(D2, S3))  # 引用されない資料
    fin = finalize_citations(f"規程による[{b}]。手順は[{a}]。", reg)
    attach_figures(
        fin,
        {
            S1: [figure_ref("fig-1.png", "図: 申請の流れ\n説明")],
            S3: [figure_ref("fig-9.png", "図: 別の図\n説明")],
        },
    )
    secs = _sections(fin)
    # 回答に出た順に振り直した番号: D2/S2 が 1、D1/S1 が 2
    assert secs[1]["figures"] == []
    assert secs[2]["figures"] == [{"name": "fig-1.png", "caption": "申請の流れ"}]
    assert all(f["name"] != "fig-9.png" for s in secs.values() for f in s["figures"])


def test_same_figure_is_attached_once_to_the_smallest_number() -> None:
    """同じ節の本文と図の説明を両方引用したときは、番号の小さい箇所にだけ添える。"""
    reg = CitationRegistry()
    a = reg.add_hit(hit(D1, S1))
    b = reg.add_hit(hit(D1, S1, block_type="figure", text="図: 申請の流れ\n説明"))
    fin = finalize_citations(f"流れは[{a}]と図[{b}]のとおり。", reg)
    attach_figures(fin, {S1: [figure_ref("fig-1.png", "図: 申請の流れ\n説明")]})
    secs = _sections(fin)
    assert [f["name"] for f in secs[1]["figures"]] == ["fig-1.png"]
    assert secs[2]["figures"] == []


def test_system_sources_get_no_figures() -> None:
    reg = CitationRegistry()
    n = reg.add_record(server="erp", label="ERP", key="k", heading="在庫", text="表", record={"rows": []})
    fin = finalize_citations(f"在庫は 6[{n}]。", reg)
    attach_figures(fin, {})
    assert _sections(fin)[1]["figures"] == []


def test_figures_are_capped_by_citation_order() -> None:
    reg = CitationRegistry()
    sections = [uuid.uuid4() for _ in range(5)]
    nums = [reg.add_hit(hit(D1, s)) for s in sections]
    fin = finalize_citations("".join(f"文[{n}]。" for n in nums), reg)
    attach_figures(
        fin, {s: [figure_ref(f"fig-{i}-{j}.png", "図: x") for j in range(4)] for i, s in enumerate(sections)}
    )
    secs = _sections(fin)
    counts = [len(secs[n]["figures"]) for n in sorted(secs)]
    assert sum(counts) == MAX_FIGURES
    assert counts == [4, 4, 4, 0, 0]
