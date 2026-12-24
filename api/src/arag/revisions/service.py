"""改訂の登録と、過去の回答への知らせ（specs/057）。権限の判定は呼び出し側で済ませる。"""

import uuid
from dataclasses import dataclass
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from arag.db.models import Citation, Content, Document, KnowledgeBase, Message, Section, Thread
from arag.db.revisions import is_superseded, successors
from arag.errors import ApiError
from arag.kb.access import Access
from arag.kb.service import readable_kb_clause, utcnow
from arag.revisions.candidates import Named, find_candidates
from arag.revisions.diff import Part, Row, changed_passages, split_units

# 一度に比べる回答の上限（新しい順）
ANSWERS_MAX = 100


def _conflict(code: str, message: str) -> ApiError:
    return ApiError(409, code, message)


async def previous_of(session: AsyncSession, doc_id: uuid.UUID) -> Document | None:
    return (await session.scalars(select(Document).where(Document.superseded_by == doc_id))).first()


async def check_linkable(session: AsyncSession, old: Document, new: Document) -> None:
    """改訂として結べるか（R2）。"""
    if old.id == new.id:
        raise ApiError(400, "same_document", "同じ文書は改訂版にできません")
    if old.kb_id != new.kb_id:
        raise ApiError(400, "different_kb", "同じナレッジベースの文書だけを改訂として登録できます")
    if old.superseded_by is not None and old.superseded_by != new.id:
        raise _conflict("already_superseded", f"「{old.filename}」には、すでに別の改訂版があります")
    prev = await previous_of(session, new.id)
    if prev is not None and prev.id != old.id:
        raise _conflict("already_revision", f"「{new.filename}」は、すでに別の文書の改訂版です")
    for d in (old, new):
        content = await session.get(Content, d.content_hash)
        if content is None or content.status != "ready":
            raise _conflict("not_ready", f"「{d.filename}」の解析が終わってから登録してください")
    node: Document | None = new
    while node is not None and node.superseded_by is not None:
        if node.superseded_by == old.id:
            raise _conflict("revision_cycle", "改訂の順が逆です。新しい版から登録してください")
        node = await session.get(Document, node.superseded_by)


async def link(session: AsyncSession, old: Document, new: Document) -> None:
    await check_linkable(session, old, new)
    old.superseded_by = new.id
    old.superseded_at = utcnow()
    try:
        await session.flush()
    except IntegrityError as e:  # 同時に別の組を登録した
        raise _conflict("already_revision", f"「{new.filename}」は、すでに別の文書の改訂版です") from e


async def parts(session: AsyncSession, content_hash: str) -> list[Part]:
    rows = await session.execute(
        select(Section.heading_path, Section.text)
        .where(Section.content_hash == content_hash)
        .order_by(Section.ordinal)
    )
    return [Part(h, t) for h, t in rows]


async def candidates(session: AsyncSession, kb_id: uuid.UUID) -> list[tuple[Document, Document]]:
    """登録していない改訂の候補（古い版, 新しい版）。"""
    rows = await session.execute(
        select(Document.id, Document.filename, Document.created_at)
        .join(Content, Content.content_hash == Document.content_hash)
        .where(Document.kb_id == kb_id, Document.deleted_at.is_(None), Content.status == "ready")
    )
    pairs = find_candidates([Named(r.id, r.filename, r.created_at) for r in rows])
    if not pairs:
        return []
    ids = {n.id for pair in pairs for n in pair}
    docs = {d.id: d for d in await session.scalars(select(Document).where(Document.id.in_(ids)))}
    has_previous = set(
        await session.scalars(select(Document.superseded_by).where(Document.superseded_by.in_(ids)))
    )
    return [
        (docs[a.id], docs[b.id])  # type: ignore[index]
        for a, b in pairs
        if docs[a.id].superseded_by is None  # type: ignore[index]
        and b.id not in has_previous
        and not docs[b.id].not_revision  # type: ignore[index]
    ]


# ---------------------------------------------------------------- 過去の回答


@dataclass(frozen=True, slots=True)
class Cited:
    """回答が引用した 1 つの文書の改訂と、引用した箇所の変わった文。"""

    numbers: list[int]
    old: Document
    current: Document
    rows: list[Row]


@dataclass(frozen=True, slots=True)
class RevisedAnswer:
    message_id: uuid.UUID
    items: list[Cited]


def _passages(m: Message) -> dict[uuid.UUID, tuple[list[int], list[str]]]:
    """引用した文書ごとの、出典番号と引用した箇所の文（回答のときのスナップショット）。"""
    cited = {int(n) for n in m.citation_map if n.isdigit()}
    out: dict[uuid.UUID, tuple[list[int], list[str]]] = {}
    for src in m.sources:
        if src.get("kind") == "system":
            continue
        try:
            doc_id = uuid.UUID(str(src.get("id")))
        except ValueError:
            continue
        secs: list[dict[str, Any]] = [s for s in src.get("sections", []) if s.get("n") in cited]
        if secs:
            out[doc_id] = ([s["n"] for s in secs], [str(s.get("body") or "") for s in secs])
    return out


class _Units:
    """今の版の全文（文の並び）。同じ要求の中では 1 回だけ読む。"""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.cache: dict[str, list[str]] = {}

    async def of(self, content_hash: str) -> list[str]:
        if content_hash not in self.cache:
            texts = [p.text for p in await parts(self.session, content_hash)]
            self.cache[content_hash] = [u for t in texts for u in split_units(t)]
        return self.cache[content_hash]


async def revised_answers(session: AsyncSession, a: Access, thread_id: uuid.UUID) -> list[RevisedAnswer]:
    """引用した箇所の文が、回答の後の改訂で変わった、自分の回答（R13・R14・R17）。"""
    cited = aliased(Document)
    affected = (
        select(Citation.message_id)
        .join(cited, cited.id == Citation.document_id)
        .where(cited.id.in_(select(Document.id).where(is_superseded())))
    )
    q = (
        select(Message)
        .join(Thread, Thread.id == Message.thread_id)
        .where(
            Thread.id == thread_id,
            Thread.user_id == a.user_id,
            Message.status == "completed",
            Message.id.in_(affected),
        )
        .order_by(Message.created_at.desc())
        .limit(ANSWERS_MAX)
    )
    rows = list(await session.scalars(q))
    passages = {m.id: _passages(m) for m in rows}
    chain = await successors(session, {d for p in passages.values() for d in p})
    current_ids = {latest.id for latest, _ in chain.values()}
    readable = set(
        await session.scalars(
            select(Document.id)
            .join(KnowledgeBase, KnowledgeBase.id == Document.kb_id)
            .where(Document.id.in_(current_ids), KnowledgeBase.deleted_at.is_(None), readable_kb_clause(a))
        )
    )
    old_docs = {d.id: d for d in await session.scalars(select(Document).where(Document.id.in_(chain.keys())))}
    units = _Units(session)
    out: list[RevisedAnswer] = []
    for m in rows:
        items: list[Cited] = []
        for doc_id, (numbers, bodies) in passages[m.id].items():
            if doc_id not in chain:
                continue
            latest, revised = chain[doc_id]
            at = revised.superseded_at
            if (
                latest.id not in readable
                or latest.id in passages[m.id]  # 今の版も引用している
                or at is None
                or m.created_at >= at
            ):
                continue
            # 引用した箇所が変わっていなければ知らせない
            if changed := changed_passages(bodies, await units.of(latest.content_hash)):
                items.append(Cited(numbers, old_docs[doc_id], latest, changed))
        if items:
            out.append(RevisedAnswer(m.id, items))
    return out


async def cited_answers(session: AsyncSession, doc_id: uuid.UUID) -> int:
    """その文書を引用した回答の数（全員の分。件数だけ。R3）。"""
    q = select(func.count(Citation.message_id.distinct())).where(Citation.document_id == doc_id)
    return int(await session.scalar(q) or 0)
