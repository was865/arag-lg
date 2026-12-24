"""文書の改訂と、過去の回答への知らせの API（specs/057）。"""

import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Query, Response, status
from pydantic import BaseModel, Field

from arag.audit import AuditEvent
from arag.db.models import Document
from arag.deps import Ctx, CtxDep
from arag.errors import ApiError, not_found
from arag.kb import service as kb_service
from arag.revisions import service
from arag.revisions.diff import Row, compare_versions

router = APIRouter(tags=["revisions"])

# 変更点として返す文の数の上限
ROWS_MAX = 400


class DocRef(BaseModel):
    id: uuid.UUID
    filename: str


class SegmentOut(BaseModel):
    op: Literal["same", "del", "ins"]
    text: str


class RowOut(BaseModel):
    kind: Literal["changed", "added", "removed"]
    segments: list[SegmentOut]


class SectionChangeOut(BaseModel):
    kind: Literal["changed", "added", "removed"]
    heading: str
    rows: list[RowOut]


class ChangesOut(BaseModel):
    old: DocRef
    new: DocRef
    linked: bool = Field(description="改訂として登録済みか")
    sections: list[SectionChangeOut]
    same_sections: int = Field(description="変わっていない章の数")
    truncated: bool = Field(description="変更点が多く、途中までを返したか")
    answers: int = Field(description="古い版を引用した回答の数（全員の分）")


class PreviousIn(BaseModel):
    document_id: uuid.UUID = Field(description="1 つ前の版の文書")


class CandidateOut(BaseModel):
    old: DocRef
    new: DocRef


class CitedRevisionOut(BaseModel):
    numbers: list[int] = Field(description="回答の中の出典番号")
    old: DocRef
    current: DocRef
    rows: list[RowOut] = Field(description="引用した箇所の、今の版で変わった文")


class RevisedAnswerOut(BaseModel):
    message_id: uuid.UUID
    items: list[CitedRevisionOut]


def _ref(d: Document) -> DocRef:
    return DocRef(id=d.id, filename=d.filename)


def _rows(rows: list[Row]) -> list[RowOut]:
    return [RowOut(kind=r.kind, segments=[SegmentOut.model_validate(s) for s in r.segments]) for r in rows]


async def _doc(ctx: Ctx, doc_id: uuid.UUID, *, write: bool = False) -> Document:
    doc = await ctx.session.get(Document, doc_id)
    if doc is None or doc.deleted_at is not None:
        raise not_found()
    if write:
        await kb_service.get_writable_kb(ctx.session, ctx.access, doc.kb_id)
    else:
        await kb_service.get_readable_kb(ctx.session, ctx.access, doc.kb_id)
    return doc


async def _changes(ctx: Ctx, old: Document, new: Document) -> ChangesOut:
    old_parts = await service.parts(ctx.session, old.content_hash)
    new_parts = await service.parts(ctx.session, new.content_hash)
    diff = compare_versions(old_parts, new_parts)
    sections: list[SectionChangeOut] = []
    left = ROWS_MAX
    for s in diff.sections:
        if left <= 0:
            break
        sections.append(SectionChangeOut(kind=s.kind, heading=s.heading, rows=_rows(s.rows[:left])))
        left -= len(s.rows)
    return ChangesOut(
        old=_ref(old),
        new=_ref(new),
        linked=old.superseded_by == new.id,
        sections=sections,
        same_sections=diff.same_sections,
        truncated=sum(len(s.rows) for s in diff.sections) > ROWS_MAX,
        answers=await service.cited_answers(ctx.session, old.id),
    )


@router.get("/v1/documents/{doc_id}/changes", response_model=ChangesOut)
async def changes(
    doc_id: uuid.UUID,
    ctx: CtxDep,
    against: Annotated[uuid.UUID | None, Query(description="比べる古い版。省けば登録済みの前の版")] = None,
) -> ChangesOut:
    new = await _doc(ctx, doc_id)
    if against is not None:
        old = await _doc(ctx, against)
    else:
        prev = await service.previous_of(ctx.session, new.id)
        if prev is None or prev.deleted_at is not None:
            raise not_found("前の版が登録されていません")
        old = prev
    if old.kb_id != new.kb_id or old.id == new.id:
        raise ApiError(400, "not_comparable", "同じナレッジベースの別の文書を指定してください")
    return await _changes(ctx, old, new)


@router.put("/v1/documents/{doc_id}/previous", status_code=status.HTTP_204_NO_CONTENT)
async def set_previous(doc_id: uuid.UUID, body: PreviousIn, ctx: CtxDep) -> Response:
    """doc_id を、body の文書の改訂版として登録する。"""
    new = await _doc(ctx, doc_id, write=True)
    old = await _doc(ctx, body.document_id, write=True)
    await service.link(ctx.session, old, new)
    await ctx.audit(
        AuditEvent(
            action="document.revise",
            resource_type="document",
            resource_id=str(new.id),
            detail={"filename": new.filename, "previous_id": str(old.id), "previous": old.filename},
        )
    )
    await ctx.session.commit()
    await ctx.payload_sync.sync([old.content_hash])
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/v1/documents/{doc_id}/previous", status_code=status.HTTP_204_NO_CONTENT)
async def unset_previous(doc_id: uuid.UUID, ctx: CtxDep) -> Response:
    new = await _doc(ctx, doc_id, write=True)
    old = await service.previous_of(ctx.session, new.id)
    if old is None:
        raise not_found("前の版が登録されていません")
    old.superseded_by = None
    old.superseded_at = None
    await ctx.audit(
        AuditEvent(
            action="document.unrevise",
            resource_type="document",
            resource_id=str(new.id),
            detail={"filename": new.filename, "previous_id": str(old.id), "previous": old.filename},
        )
    )
    await ctx.session.commit()
    await ctx.payload_sync.sync([old.content_hash])
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/v1/revision-candidates", response_model=list[CandidateOut])
async def revision_candidates(kb_id: uuid.UUID, ctx: CtxDep) -> list[CandidateOut]:
    """ファイル名から見つけた改訂の候補。登録できる人（編集者）だけに返す。"""
    await kb_service.get_writable_kb(ctx.session, ctx.access, kb_id)
    return [CandidateOut(old=_ref(a), new=_ref(b)) for a, b in await service.candidates(ctx.session, kb_id)]


@router.post("/v1/documents/{doc_id}/not-revision", status_code=status.HTTP_204_NO_CONTENT)
async def not_revision(doc_id: uuid.UUID, ctx: CtxDep) -> Response:
    """この文書を、改訂の候補（新しい側）に挙げない。"""
    doc = await _doc(ctx, doc_id, write=True)
    doc.not_revision = True
    await ctx.session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/v1/threads/{thread_id}/revised-answers", response_model=list[RevisedAnswerOut])
async def revised_answers(thread_id: uuid.UUID, ctx: CtxDep) -> list[RevisedAnswerOut]:
    """引用した箇所の文が、回答の後の改訂で変わった、自分の回答。"""
    return [
        RevisedAnswerOut(
            message_id=r.message_id,
            items=[
                CitedRevisionOut(
                    numbers=i.numbers, old=_ref(i.old), current=_ref(i.current), rows=_rows(i.rows)
                )
                for i in r.items
            ],
        )
        for r in await service.revised_answers(ctx.session, ctx.access, thread_id)
    ]
