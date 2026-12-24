"""改訂の関係の読み出し（specs/057）。検索・索引・API が同じ判定を使う。"""

import uuid
from collections.abc import Iterable
from typing import Any

from sqlalchemy import ColumnElement, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from arag.db.models import Document


def _superseded_ids() -> Any:
    """旧版の文書の ID: 改訂の鎖の先に、ごみ箱でない文書があるもの（R6・R9）。"""
    newer = aliased(Document)
    found = (
        select(Document.id)
        .join(newer, newer.id == Document.superseded_by)
        .where(newer.deleted_at.is_(None))
        .cte("superseded", recursive=True)
    )
    older = aliased(Document)
    return found.union(select(older.id).join(found, older.superseded_by == found.c.id))


def is_superseded() -> ColumnElement[bool]:
    return Document.id.in_(select(_superseded_ids().c.id))


def is_current() -> ColumnElement[bool]:
    return Document.id.not_in(select(_superseded_ids().c.id))


async def with_older_hashes(session: AsyncSession, hashes: Iterable[str]) -> set[str]:
    """渡された内容と、その文書の前の版すべての内容。版の状態が変わると、前の版の見え方も変わる。"""
    given = set(hashes)
    if not given:
        return given
    chain = select(Document.id).where(Document.content_hash.in_(given)).cte("older", recursive=True)
    older = aliased(Document)
    chain = chain.union(select(older.id).join(chain, older.superseded_by == chain.c.id))
    found = await session.scalars(
        select(Document.content_hash).where(Document.id.in_(select(chain.c.id))).distinct()
    )
    return given | set(found)


async def successors(
    session: AsyncSession, ids: Iterable[uuid.UUID]
) -> dict[uuid.UUID, tuple[Document, Document]]:
    """旧版の ID → （今の版、今の版に改訂された文書）。

    今の版は、鎖の先の、ごみ箱でない最後の文書。
    """
    docs: dict[uuid.UUID, Document] = {}
    want = set(ids)
    while want:
        rows = list(await session.scalars(select(Document).where(Document.id.in_(want))))
        docs.update({d.id: d for d in rows})
        want = {d.superseded_by for d in rows if d.superseded_by is not None} - docs.keys()
    out: dict[uuid.UUID, tuple[Document, Document]] = {}
    for i in set(ids) & docs.keys():
        node, latest, revised = docs[i], None, docs[i]
        while node.superseded_by is not None and node.superseded_by in docs:
            before, node = node, docs[node.superseded_by]
            if node.deleted_at is None:
                latest, revised = node, before
        if latest is not None:
            out[i] = (latest, revised)
    return out
