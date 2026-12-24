"""ごみ箱の物理削除と、参照の無くなった内容の回収（R35・R36）。"""

import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import delete, exists, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from arag.audit import AuditEvent, write_audit
from arag.db.models import Content, Document, Folder, KnowledgeBase
from arag.ingest.pipeline import Index
from arag.logging import get_logger
from arag.storage import Storage, content_prefix

log = get_logger("arag.ingest.gc")

# 監査に残すファイル名の上限（KB ごと）。超えた分は件数だけ
AUDIT_FILES_MAX = 100


async def delete_documents(session: AsyncSession, doc_ids: list[uuid.UUID]) -> set[str]:
    """文書行を物理削除して ref_count を減らす。影響した内容ハッシュを返す。"""
    if not doc_ids:
        return set()
    await _relink_versions(session, doc_ids)
    hashes = list(
        await session.scalars(
            delete(Document).where(Document.id.in_(doc_ids)).returning(Document.content_hash)
        )
    )
    for h in hashes:
        await session.execute(
            update(Content)
            .where(Content.content_hash == h)
            .values(ref_count=func.greatest(Content.ref_count - 1, 0))
        )
    return set(hashes)


async def _relink_versions(session: AsyncSession, doc_ids: list[uuid.UUID]) -> None:
    """改訂の鎖の途中を消すとき、前の版を次の版につなぎ直す（specs/057 R10）。"""
    for i in doc_ids:
        after = await session.scalar(select(Document.superseded_by).where(Document.id == i))
        if after is None:
            continue  # 先頭を消すときは FK の SET NULL に任せる
        await session.execute(update(Document).where(Document.id == i).values(superseded_by=None))
        await session.execute(update(Document).where(Document.superseded_by == i).values(superseded_by=after))


async def _describe_purge(
    session: AsyncSession, kb_ids: list[uuid.UUID], doc_ids: list[uuid.UUID]
) -> list[dict[str, Any]]:
    """これから消すものを KB ごとにまとめる。ファイル名は公開の範囲によらず残す（specs/011 R6・R7）。"""
    files: dict[uuid.UUID, list[str]] = {}
    for kb_id, filename in await session.execute(
        select(Document.kb_id, Document.filename)
        .where(Document.id.in_(doc_ids))
        .order_by(Document.filename, Document.id)
    ):
        files.setdefault(kb_id, []).append(filename)
    rows = await session.execute(
        select(KnowledgeBase.id, KnowledgeBase.name)
        .where(KnowledgeBase.id.in_({*kb_ids, *files}))
        .order_by(KnowledgeBase.name, KnowledgeBase.id)
    )
    return [
        {
            "kb": name,
            "kb_deleted": kb_id in kb_ids,
            "documents": len(files.get(kb_id, [])),
            "files": files.get(kb_id, [])[:AUDIT_FILES_MAX],
        }
        for kb_id, name in rows
    ]


async def purge_expired(
    session: AsyncSession, now: datetime, retention: timedelta
) -> tuple[dict[str, int], list[dict[str, Any]]]:
    """保持期間を過ぎたごみ箱の文書・フォルダ・KB を物理削除する。件数と、消したものの名前を返す。"""
    cutoff = now - retention
    expired_kbs = list(
        await session.scalars(select(KnowledgeBase.id).where(KnowledgeBase.deleted_at < cutoff))
    )
    doc_ids = list(
        await session.scalars(
            select(Document.id).where(or_(Document.deleted_at < cutoff, Document.kb_id.in_(expired_kbs)))
        )
    )
    items = await _describe_purge(session, expired_kbs, doc_ids)  # 消した後は名前を引けない
    await delete_documents(session, doc_ids)
    folders = await session.execute(
        delete(Folder).where(or_(Folder.deleted_at < cutoff, Folder.kb_id.in_(expired_kbs)))
    )
    kbs = await session.execute(delete(KnowledgeBase).where(KnowledgeBase.id.in_(expired_kbs)))
    counts = {
        "documents": len(doc_ids),
        "folders": folders.rowcount or 0,  # type: ignore[attr-defined]
        "kbs": kbs.rowcount or 0,  # type: ignore[attr-defined]
    }
    return counts, items


async def collect_orphans(
    session: AsyncSession, storage: Storage, index: Index, only: list[str] | None = None
) -> list[str]:
    """どの文書からも参照されない内容の原本・成果物・チャンク・点を消す（R35）。"""
    q = select(Content.content_hash).where(~exists().where(Document.content_hash == Content.content_hash))
    if only is not None:
        q = q.where(Content.content_hash.in_(only))
    orphans = list(await session.scalars(q))
    for h in orphans:
        await index.delete_content(h)
        await storage.delete_prefix(content_prefix(h))
        # sections / chunks / ingest_jobs は ON DELETE CASCADE
        await session.execute(delete(Content).where(Content.content_hash == h))
    return orphans


async def run_gc(
    session: AsyncSession, storage: Storage, index: Index, *, now: datetime, retention: timedelta
) -> dict[str, int]:
    counts, items = await purge_expired(session, now, retention)
    orphans = await collect_orphans(session, storage, index)
    counts["contents"] = len(orphans)
    if any(counts.values()):
        await write_audit(session, AuditEvent(action="gc.purge", detail={**counts, "items": items}))
    await session.commit()
    if any(counts.values()):
        log.info("gc_done", **counts)
    return counts
