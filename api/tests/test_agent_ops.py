"""ツール処理の純粋な部分（specs/005-agent R17）。"""

import uuid
from typing import Any

from arag.agent.context import RunContext
from arag.agent.ops import op_search, rewrite_message
from arag.auth.principal import Principal
from arag.search.schemas import OldVersion, SearchRequest, SearchResult

from .agent_fakes import DOC, FakeSearch, fake_hit, null_sessionmaker


def test_rewrite_message_asks_for_japanese_for_foreign_questions() -> None:
    hits = [fake_hit("本文")]
    en = rewrite_message("What is the approval threshold?", "approval threshold", hits)
    assert "日本語に訳した" in en and "規程.pdf" in en
    ja = rewrite_message("承認の上限は？", "承認 上限", hits)
    assert "日本語に訳した" not in ja
    assert "（なし）" in rewrite_message("承認の上限は？", "承認", [])


def test_diversify_caps_hits_per_document() -> None:
    import uuid

    from arag.agent.ops import diversify

    a, b = uuid.uuid4(), uuid.uuid4()
    hits = [fake_hit(f"a{i}", 0.9 - i * 0.01).model_copy(update={"document_id": a}) for i in range(5)]
    hits += [fake_hit(f"b{i}", 0.5 - i * 0.01).model_copy(update={"document_id": b}) for i in range(2)]
    out = diversify(hits, k=4, per_document=2)
    # 1 文書に偏らず、別の文書の上位も入る（並びはスコア順のまま）
    assert [h.text for h in out] == ["a0", "a1", "b0", "b1"]
    # 他に文書が無ければ上限を超えて埋める
    assert [h.text for h in diversify(hits[:5], k=4, per_document=2)] == ["a0", "a1", "a2", "a3"]
    assert [h.text for h in diversify(hits, k=3, per_document=0)] == ["a0", "a1", "a2"]


# ── 章立て（specs/031 R1〜R3） ──


def _secs(n: int, toc_at: int | None = None) -> list[object]:
    from types import SimpleNamespace

    return [
        SimpleNamespace(
            id=f"id-{i}",
            level=1,
            heading_path="目 次" if i == toc_at else f"節{i}",
            page_start=i,
            token_len=10,
        )
        for i in range(1, n + 1)
    ]


def test_short_outline_lists_every_section_with_numbers() -> None:
    from arag.agent.ops import OUTLINE_OMITTED, format_outline

    out = format_outline("a.pdf", _secs(3))
    assert "（3 節）" in out and "- 1. 節1（p.1、10 トークン、ID: id-1）" in out and "- 3. 節3" in out
    assert OUTLINE_OMITTED not in out and "目次の節" not in out


def test_long_outline_shows_head_and_tail_and_how_to_read_the_middle() -> None:
    from arag.agent.ops import OUTLINE_HEAD, OUTLINE_OMITTED, OUTLINE_TAIL, format_outline

    out = format_outline("a.pdf", _secs(643))
    # 「最後の章」が見えるように末尾も出す
    assert f"- {OUTLINE_HEAD}. 節{OUTLINE_HEAD}（" in out and "- 643. 節643（" in out
    assert f"- {643 - OUTLINE_TAIL + 1}. " in out and f"- {643 - OUTLINE_TAIL}. " not in out
    assert f"- {OUTLINE_HEAD + 1}. " not in out
    assert f"{OUTLINE_OMITTED}第 {OUTLINE_HEAD + 1}〜{643 - OUTLINE_TAIL} 節は未表示" in out
    assert f"start={OUTLINE_HEAD + 1}" in out


def test_outline_start_pages_through_the_middle() -> None:
    from arag.agent.ops import OUTLINE_MAX, OUTLINE_OMITTED, format_outline

    out = format_outline("a.pdf", _secs(643), start=121)
    assert "- 121. 節121（" in out and "- 120. " not in out
    assert f"- {120 + OUTLINE_MAX}. " in out and f"- {121 + OUTLINE_MAX}. " not in out
    assert f"{OUTLINE_OMITTED}第 {121 + OUTLINE_MAX}〜643 節は未表示" in out
    # 末尾まで届けば省略の印は出さない
    assert OUTLINE_OMITTED not in format_outline("a.pdf", _secs(643), start=600)


def test_outline_points_to_the_table_of_contents_section() -> None:
    from arag.agent.ops import format_outline

    out = format_outline("a.pdf", _secs(5, toc_at=2))
    assert "目次の節「目 次」（p.2、ID: id-2）" in out and "read_section" in out
    # 最初の検索で目次の節を読むときは、この案内から ID を取る（specs/031 R11）
    from types import SimpleNamespace

    from arag.agent.ops import TOC_SECTION_ID

    sid = "49bc9475-3832-4e76-8400-a2792a4a25ff"
    toc = [SimpleNamespace(id=sid, level=1, heading_path="Contents", page_start=None, token_len=3)]
    m = TOC_SECTION_ID.search(format_outline("a.pdf", toc))
    assert m is not None and m.group(1) == sid


def test_filename_with_spaces_and_fullwidth_brackets_is_found_in_the_question() -> None:
    from arag.agent.ops import filename_in_question

    name = "Architect-Professional-学習ハンドブック（iPad 版）.pdf"
    assert filename_in_question(name, f"{name}\nこの資料の最後の章の内容を教えて")
    # 全角・半角、空白の有無、大文字小文字の違いは無視する
    assert filename_in_question(name, "architect-professional-学習ハンドブック(iPad版).PDF の目次")
    # 拡張子なしでも、十分長い名前なら
    assert filename_in_question(name, "Architect-Professional-学習ハンドブック（iPad 版）の最後の章")
    # 短い名前は拡張子なしでは照合しない（本文の語と偶然に一致する）
    assert not filename_in_question("a.md", "a の内容")
    assert filename_in_question("a.md", "a.md を要約して")
    assert not filename_in_question(name, "学習ハンドブックの最後の章")


def test_long_outline_lists_chapters_with_section_ranges() -> None:
    """節の多い文書は、見出しの最上位（章）の一覧を先頭に出す。中略の間の章も見える（specs/031 T20）。"""
    from types import SimpleNamespace

    from arag.agent.ops import format_outline

    def sec(i: int, path: str) -> object:
        return SimpleNamespace(
            id=f"id-{i}", level=path.count(" > ") + 1, heading_path=path, page_start=i, token_len=5
        )

    paths = ["目 次"]
    for n, name in enumerate(["第1章 設計", "第2章 運用", "第3章 監査"], start=1):
        paths += [name] + [f"{name} > {n}.{k} 節" for k in range(1, 20)]
    paths += [f"付録 用語集 > 語{k}" for k in range(1, 6)]
    secs = [sec(i, p) for i, p in enumerate(paths, start=1)]
    # 最初の検索に添える章立て（先頭と末尾 20 節）では、中略の間の章が見えない
    out = format_outline("a.pdf", secs, head=20, tail=20)
    assert "章の一覧" in out
    assert "- 第2章 運用（第 22〜41 節、p.22〜）" in out
    assert "- 付録 用語集（第 62〜66 節、p.62〜）" in out
    # 見出しが平らな（章の無い）文書には出さない
    assert "章の一覧" not in format_outline("a.pdf", _secs(643))
    # 全部の節を出せるなら一覧は要らない
    assert "章の一覧" not in format_outline("a.pdf", secs)


def test_outline_lists_sections_of_the_asked_chapter() -> None:
    """「第2章の最後の節」のように章を指す質問には、その章の節を全部出す（中略の間でも。T20）。"""
    from types import SimpleNamespace

    from arag.agent.ops import format_outline

    paths = ["目 次"]
    for n, name in enumerate(["第1章 設計", "第2章 運用", "第3章 監査"], start=1):
        paths += [name] + [f"{name} > {n}.{k} 節" for k in range(1, 20)]
    secs = [
        SimpleNamespace(id=f"id-{i}", level=1, heading_path=p, page_start=i, token_len=5)
        for i, p in enumerate(paths, start=1)
    ]
    out = format_outline("a.pdf", secs, head=20, tail=20, chapter=2)
    part = out.split("第2章の節")[1].split("節の一覧")[0]
    assert "- 22. 第2章 運用（" in part and "- 41. 第2章 運用 > 2.19 節（" in part
    assert "第1章 設計 > 1.1" not in part
    assert "第2章の節" not in format_outline("a.pdf", secs, head=20, tail=20, chapter=9)


async def test_search_tells_the_old_version_and_records_it() -> None:
    """旧版があることと読み方をモデルに伝え、外したことをステップに残す（specs/057 R8）。"""
    ctx = RunContext(
        principal=Principal(user_id="u"), sessionmaker=null_sessionmaker, search=_Revised(), question="q"
    )
    steps: list[dict[str, Any]] = []
    out = await op_search(ctx, steps.append, "c1", "締付トルク")
    assert f"「手順書_第2版」（ID: {_Revised.old_id}。改訂版は「規程.pdf」）" in out.text
    done = [e["step"] for e in steps if e["step"]["name"] == "retrieve" and e["step"]["status"] == "done"]
    assert done[-1]["output"]["old_versions"] == [{"title": "手順書_第2版", "current": "規程.pdf"}]


class _Revised(FakeSearch):
    old_id = uuid.UUID(int=2)

    def __init__(self) -> None:
        super().__init__("締付トルクは 52 N·m")

    async def __call__(self, p: Any, req: SearchRequest) -> SearchResult:
        res = await super().__call__(p, req)
        old = OldVersion(
            document_id=self.old_id, document_name="手順書_第2版", current_id=DOC, current_name="規程.pdf"
        )
        # 結果に出ていない文書の旧版は伝えない
        other = old.model_copy(update={"document_name": "別の文書", "current_id": uuid.UUID(int=9)})
        return res.model_copy(update={"old_versions": [old, other]})
