"""文書の改訂と、過去の回答の見直し（specs/057）。"""

import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from arag.agent.adapters.sql_documents import SqlDocumentStore
from arag.auth.principal import Principal
from arag.db.models import AuditLog, Citation, Document, Message, Section, Thread
from arag.ingest.index import QdrantIndex, QdrantPayloadSync
from arag.ingest.pipeline import run_ingest
from arag.ingest.sparse import SparseEncoder
from arag.search.config import SearchConfig
from arag.search.schemas import SearchRequest, SearchResult
from arag.search.service import SearchDeps, search

from .conftest import ALICE, BOB
from .ingest_helpers import FakeEmbedder, make_deps
from .test_ingest import _personal, _upload

pytestmark = pytest.mark.integration

ALICE_P = Principal(user_id="alice")


def _doc(edition: int, torque: int) -> bytes:
    return (
        f"# 分解手順書（第{edition}版）\n\n## 組立\n\n"
        f"ケーシングボルトの締付トルクは {torque} N·m とする。\n\n"
        "## 清掃\n\n周囲を清掃して終える。\n"
    ).encode()


@dataclass
class World:
    client: httpx.AsyncClient
    sm: async_sessionmaker[AsyncSession]
    index: QdrantIndex
    root: str
    kb: str
    docs: dict[str, str]

    async def add(self, name: str, body: bytes) -> str:
        item = (await _upload(self.client, self.kb, [(name, body)])).json()["items"][0]
        assert (
            await run_ingest(uuid.UUID(item["job_id"]), make_deps(self.sm, self.root, self.index)) == "ready"
        )
        self.docs[name] = item["document_id"]
        return str(item["document_id"])

    async def link(self, new: str, old: str) -> httpx.Response:
        return await self.client.put(
            f"/v1/documents/{self.docs[new]}/previous", json={"document_id": self.docs[old]}, headers=ALICE
        )

    async def search(self, query: str = "締付トルク", **kw: Any) -> SearchResult:
        deps = SearchDeps(
            client=self.index.client,
            collection=self.index.alias,
            embedder=FakeEmbedder(),
            reranker=None,
            sparse_factory=lambda: SparseEncoder("C"),
            config=SearchConfig(),
        )
        async with self.sm() as s:
            return await search(s, deps, ALICE_P, SearchRequest(query=query, mode="keyword", **kw))

    async def names(self, **kw: Any) -> set[str]:
        return {h.document_name for h in (await self.search(**kw)).hits}

    async def answer(self, text: str, *cited: str, user: str = "alice", days_ago: int = 1) -> str:
        """文書の「組立」の章を引用した回答を作る。"""
        async with self.sm() as s:
            t = Thread(id=uuid.uuid4(), user_id=user, title="締付トルク")
            s.add(t)
            await s.flush()
            sources, cmap = [], {}
            m = Message(
                id=uuid.uuid4(),
                thread_id=t.id,
                ordinal=1,
                query="締付トルクは？",
                answer_text=text,
                created_at=datetime.now(UTC) - timedelta(days=days_ago),
            )
            s.add(m)
            await s.flush()
            for n, name in enumerate(cited, start=1):
                doc = await s.get(Document, uuid.UUID(self.docs[name]))
                assert doc is not None
                sec = (
                    await s.scalars(
                        select(Section).where(
                            Section.content_hash == doc.content_hash, Section.text.contains("締付")
                        )
                    )
                ).first()
                assert sec is not None
                section = {"n": n, "id": str(sec.id), "body": sec.text}
                sources.append({"id": str(doc.id), "title": name, "sections": [section]})
                cmap[str(n)] = {"source_id": str(doc.id), "section_id": str(sec.id)}
                s.add(Citation(message_id=m.id, ordinal=n, document_id=doc.id, document_title=name))
            m.sources, m.citation_map = sources, cmap
            await s.commit()
            return str(m.id)

    async def revised(self, message_id: str, headers: dict[str, str] = ALICE) -> list[dict[str, Any]]:
        async with self.sm() as s:
            m = await s.get(Message, uuid.UUID(message_id))
            assert m is not None
        res = await self.client.get(f"/v1/threads/{m.thread_id}/revised-answers", headers=headers)
        assert res.status_code == 200, res.text
        return list(res.json())


@pytest.fixture
async def world(
    make_client: Callable[..., Awaitable[httpx.AsyncClient]],
    sessionmaker: async_sessionmaker[AsyncSession],
    qdrant_index: QdrantIndex,
    storage_root: str,
    monkeypatch: pytest.MonkeyPatch,
    payload_sync: Any,
) -> World:
    # API の同期も本物の索引へ届ける
    monkeypatch.setattr(payload_sync, "sync", QdrantPayloadSync(qdrant_index, sessionmaker).sync)
    client = await make_client(index=qdrant_index)
    w = World(client, sessionmaker, qdrant_index, storage_root, await _personal(client, ALICE), {})
    await w.add("手順書_第2版.md", _doc(2, 45))
    await w.add("手順書_第3版.md", _doc(3, 52))
    return w


V2, V3, V4 = "手順書_第2版.md", "手順書_第3版.md", "手順書_第4版.md"


async def test_old_version_leaves_search_but_stays_readable(world: World) -> None:
    assert await world.names() == {V2, V3}
    assert (await world.link(V3, V2)).status_code == 204
    res = await world.search()
    assert {h.document_name for h in res.hits} == {V3}
    assert [(o.document_name, o.current_name) for o in res.old_versions] == [(V2, V3)]
    # 文書を指定すれば旧版も読める（R7）
    assert await world.names(document_ids=[uuid.UUID(world.docs[V2])]) == {V2}

    store = SqlDocumentStore(world.sm, ALICE_P)
    listed = {r.filename: r.newer for r in await store.list_documents(None, 10) or []}
    assert listed == {V2: V3, V3: None}
    assert {d.filename for _, d in await store.grep_sections("締付", None, 10) or []} == {V3}
    only = [uuid.UUID(world.docs[V2])]
    assert {d.filename for _, d in await store.grep_sections("締付", only, 10) or []} == {V2}

    assert (
        await world.client.delete(f"/v1/documents/{world.docs[V3]}/previous", headers=ALICE)
    ).status_code == 204
    assert await world.names() == {V2, V3}


async def test_another_users_document_id_does_not_widen_the_search(world: World) -> None:
    """文書の指定だけで絞るので、読めない文書の ID を渡しても当たらないことを確かめる。"""
    kb = await _personal(world.client, BOB)
    item = (
        await _upload(world.client, kb, [("bob.md", "# 秘密\n\n締付トルクの秘密。".encode())], BOB)
    ).json()
    got = item["items"][0]
    await run_ingest(uuid.UUID(got["job_id"]), make_deps(world.sm, world.root, world.index))
    assert (await world.search(document_ids=[uuid.UUID(got["document_id"])])).hits == []


async def test_trash_restore_and_purge_follow_the_chain(world: World) -> None:
    await world.add(V4, _doc(4, 60))
    assert (await world.link(V3, V2)).status_code == 204
    assert (await world.link(V4, V3)).status_code == 204
    assert await world.names() == {V4}
    c, d4, d3 = world.client, world.docs[V4], world.docs[V3]
    await c.delete(f"/v1/documents/{d4}", headers=ALICE)
    assert await world.names() == {V3}
    await c.delete(f"/v1/documents/{d3}", headers=ALICE)
    assert await world.names() == {V2}
    # 途中の版だけが無くても、先頭があれば旧版のまま
    await c.post(f"/v1/documents/{d4}/restore", headers=ALICE)
    assert await world.names() == {V4}
    # 途中の版を完全に消すと、前後をつなぎ直す（R10）
    assert (await c.delete(f"/v1/documents/{d3}/purge", headers=ALICE)).status_code == 204
    assert await world.names() == {V4}
    got = (await c.get(f"/v1/documents/{d4}", headers=ALICE)).json()
    assert (got["previous"]["filename"], got["next"]) == (V2, None)


async def test_link_rules_and_audit(world: World) -> None:
    await world.add(V4, _doc(4, 60))
    assert (await world.link(V3, V3)).json()["error"]["code"] == "same_document"
    assert (await world.link(V3, V2)).status_code == 204
    assert (await world.link(V3, V2)).status_code == 204  # 同じ登録は何度でも
    assert (await world.link(V4, V2)).json()["error"]["code"] == "already_superseded"
    assert (await world.link(V3, V4)).json()["error"]["code"] == "already_revision"
    assert (await world.link(V2, V3)).json()["error"]["code"] == "revision_cycle"
    res = await world.client.put(
        f"/v1/documents/{world.docs[V4]}/previous", json={"document_id": world.docs[V3]}, headers=BOB
    )
    assert res.status_code == 404
    async with world.sm() as s:
        log = (await s.scalars(select(AuditLog).where(AuditLog.action == "document.revise"))).first()
        assert log is not None and log.detail is not None
        assert (log.detail["filename"], log.detail["previous"]) == (V3, V2)


async def test_not_ready_document_is_refused(world: World) -> None:
    item = (await _upload(world.client, world.kb, [(V4, _doc(4, 60))])).json()["items"][0]
    world.docs[V4] = item["document_id"]
    assert (await world.link(V4, V3)).json()["error"]["code"] == "not_ready"


async def test_candidates_can_be_dismissed(world: World) -> None:
    async def pairs() -> list[tuple[str, str]]:
        res = await world.client.get(f"/v1/revision-candidates?kb_id={world.kb}", headers=ALICE)
        return [(c["old"]["filename"], c["new"]["filename"]) for c in res.json()]

    assert await pairs() == [(V2, V3)]
    await world.client.post(f"/v1/documents/{world.docs[V3]}/not-revision", headers=ALICE)
    assert await pairs() == []
    await world.add(V4, _doc(4, 60))
    assert await pairs() == [(V3, V4)]
    await world.link(V4, V3)
    assert await pairs() == []


async def test_changes_and_impact(world: World) -> None:
    await world.answer("45 N·m です [1]。", V2)
    await world.answer("ボルトを締めます [1]。", V2, user="bob")
    url = f"/v1/documents/{world.docs[V3]}/changes"
    assert (await world.client.get(url, headers=ALICE)).status_code == 404
    got = (await world.client.get(url, params={"against": world.docs[V2]}, headers=ALICE)).json()
    assert got["linked"] is False
    assert [(s["kind"], len(s["rows"])) for s in got["sections"]] == [("changed", 1)]
    assert got["answers"] == 2
    await world.link(V3, V2)
    assert (await world.client.get(url, headers=ALICE)).json()["linked"] is True


async def test_revised_answers_show_what_changed(world: World) -> None:
    mid = await world.answer("45 N·m です [1]。", V2)
    both = await world.answer("45 N·m から 52 N·m へ [1][2]。", V2, V3)  # 今の版も引用している
    assert await world.revised(mid) == []
    await world.link(V3, V2)
    got = await world.revised(mid)
    assert [r["message_id"] for r in got] == [mid]
    item = got[0]["items"][0]
    assert (item["numbers"], item["old"]["filename"], item["current"]["filename"]) == ([1], V2, V3)
    assert [[s["text"] for s in r["segments"] if s["op"] != "same"] for r in item["rows"]] == [["45", "52"]]
    assert await world.revised(both) == []
    # 解除すれば消える（状態を保存しない）
    await world.client.delete(f"/v1/documents/{world.docs[V3]}/previous", headers=ALICE)
    assert await world.revised(mid) == []


async def test_answers_after_the_revision_are_not_flagged(world: World) -> None:
    await world.link(V3, V2)
    assert await world.revised(await world.answer("第2版では 45 N·m です [1]。", V2, days_ago=-1)) == []


async def test_answer_follows_the_chain_to_the_latest_version(world: World) -> None:
    mid = await world.answer("45 N·m です [1]。", V2)
    await world.add(V4, _doc(4, 60))
    await world.link(V3, V2)
    await world.link(V4, V3)
    assert (await world.revised(mid))[0]["items"][0]["current"]["filename"] == V4


async def test_only_own_answers_and_readable_versions_are_told(world: World) -> None:
    mine = await world.answer("45 N·m です [1]。", V2)
    bobs = await world.answer("45 N·m です [1]。", V2, user="bob")
    await world.link(V3, V2)
    assert await world.revised(mine, BOB) == []  # 他の人のスレッド
    assert await world.revised(bobs, BOB) == []  # 今の版を読めない（R17）


async def test_unchanged_passage_is_not_told(world: World) -> None:
    v5 = "手順書_第5版.md"
    await world.add(v5, _doc(5, 52) + "\n## 追加\n\n漏れをみる。\n".encode())
    mid = await world.answer("52 N·m です [1]。", V3)
    await world.link(v5, V3)
    assert await world.revised(mid) == []
