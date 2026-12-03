"""深く調べるの道具（specs/039 R10）: 文書の比較・本文の一括検索・絞り込みつきの一覧。DB なし。"""

import uuid
from datetime import datetime
from types import SimpleNamespace
from typing import Any

from arag.agent import ops
from arag.agent.context import RunContext
from arag.agent.documents import Listing
from arag.auth.principal import Principal
from tests.agent_fakes import FakeSearch, null_sessionmaker
from tests.test_document_store import FakeStore

V2 = SimpleNamespace(id=uuid.uuid4(), filename="手順書_第2版.docx", content_hash="v2")
V3 = SimpleNamespace(id=uuid.uuid4(), filename="手順書_第3版.docx", content_hash="v3")


def sec(h: str, text: str, hash_: str) -> Any:
    return SimpleNamespace(
        id=uuid.uuid4(), heading_path=h, page_start=1, text=text, level=1, token_len=5, content_hash=hash_
    )


class VersionStore(FakeStore):
    def __init__(self) -> None:
        super().__init__()
        self.by_hash = {
            "v2": [
                sec("1 範囲", "HP-300 に適用。", "v2"),
                sec("2 トルク", "M10 は 48 N·m。", "v2"),
                sec("3 旧点検", "毎月。", "v2"),
            ],
            "v3": [
                sec("1 範囲", "HP-300 に適用。", "v3"),
                sec("2 トルク", "M10 は 52 N·m。", "v3"),
                sec("4 新点検", "毎週。", "v3"),
            ],
        }
        self.filtered: dict[str, Any] = {}

    async def documents_named(self, fragment: str, limit: int) -> list[Any] | None:
        return [d for d in (V2, V3) if fragment in d.filename]

    async def sections(self, content_hash: str) -> list[Any]:
        return self.by_hash.get(content_hash, [])

    async def list_filtered(self, query: str | None, limit: int, **kw: Any) -> list[Listing] | None:
        self.filtered = kw
        return [Listing(V3.id, V3.filename, datetime(2026, 11, 1), 3, "ready")]

    async def grep_sections(
        self, pattern: str, document_ids: Any, limit: int
    ) -> list[tuple[Any, Any]] | None:
        import re

        rows = [(s, V2) for s in self.by_hash["v2"]] + [(s, V3) for s in self.by_hash["v3"]]
        return [(s, d) for s, d in rows if re.search(pattern, s.text, re.I)][:limit]


def ctx(store: FakeStore) -> RunContext:
    return RunContext(
        principal=Principal(user_id="u"),
        sessionmaker=null_sessionmaker,
        search=FakeSearch("x"),
        document_store=store,
    )


async def test_compare_documents_lists_changes_and_cites_both_versions() -> None:
    c = ctx(VersionStore())
    out = await ops.op_compare_documents(c, "第2版", "第3版")
    assert "同じ章 1・変わった章 1・増えた章 1・消えた章 1" in out.text
    assert "- M10 は 48 N·m。" in out.text and "+ M10 は 52 N·m。" in out.text
    assert "（前 [1]・後 [2]）" in out.text and "毎週" in out.text
    names = [c.registry.get(n).document_name for n in c.registry.numbers()]  # type: ignore[union-attr]
    assert names == ["手順書_第2版.docx", "手順書_第3版.docx", "手順書_第3版.docx", "手順書_第2版.docx"]
    assert out.materials == 4


async def test_compare_documents_ambiguous_name() -> None:
    out = await ops.op_compare_documents(ctx(VersionStore()), "手順書", "第3版")
    assert "複数あります" in out.text


async def test_grep_sections_cites_each_match_and_rejects_bad_patterns() -> None:
    c = ctx(VersionStore())
    out = await ops.op_grep_sections(c, r"\d+ N·m")
    assert out.text.startswith("「\\d+ N·m」に当てはまる章 2 件（2 文書）") and out.materials == 2
    assert "48 N·m" in out.text and "52 N·m" in out.text
    bad = await ops.op_grep_sections(c, "(a+)+")
    assert "使えません" in bad.text and bad.materials == 0


async def test_list_filtered_passes_conditions_and_validates_date() -> None:
    store = VersionStore()
    out = await ops.op_list_filtered(ctx(store), kind="docx", registered_after="2026-10-01", folder="保全")
    assert "条件: 形式 docx・2026-10-01 以降に登録・フォルダ「保全」" in out.text
    assert str(store.filtered["registered_after"]) == "2026-10-01" and store.filtered["folder"] == "保全"
    bad = await ops.op_list_filtered(ctx(store), registered_after="先月")
    assert "2026-10-01 の形" in bad.text


def test_explore_has_filtered_list_but_guided_does_not() -> None:
    from arag.agent.explore_tools import EXPLORE_LIST
    from arag.agent.tools import TOOLS

    guided = next(t for t in TOOLS if t.name == "list_documents")
    assert "kind" not in guided.args and "kind" in EXPLORE_LIST.args
