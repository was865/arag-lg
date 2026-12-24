"""文書の読み出しの口（DocumentStore）の SQLAlchemy の実装（specs/037 R11）。"""

import uuid
from datetime import date
from typing import Any

from sqlalchemy import String, and_, bindparam, func, literal_column, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import aliased
from sqlalchemy.sql import Select

from arag.agent.documents import Listing
from arag.auth.principal import Principal
from arag.db.models import Content, Document, Folder, Section
from arag.db.revisions import is_current
from arag.search.schemas import SearchRequest
from arag.search.scope import Scope, resolve_scope

# grep_sections の打ち切り（正規表現の時間を限る。specs/039 R10）
GREP_TIMEOUT = "3s"


def _newer_name() -> Any:
    """すぐ次の版の名前（ごみ箱に無ければ）。一覧で旧版と分かるようにする。"""
    newer = aliased(Document)
    return (
        select(newer.filename)
        .where(newer.id == Document.superseded_by, newer.deleted_at.is_(None))
        .correlate(Document)
        .scalar_subquery()
        .label("newer")
    )


class SqlDocumentStore:
    def __init__(
        self,
        sessionmaker: async_sessionmaker[AsyncSession],
        principal: Principal,
        *,
        kb_ids: list[uuid.UUID] | None = None,
        document_ids: list[uuid.UUID] | None = None,
        include_archived: bool = False,
    ) -> None:
        self.sessionmaker = sessionmaker
        self.principal = principal
        self.kb_ids = kb_ids
        self.document_ids = document_ids
        self.include_archived = include_archived

    async def _scope(self, s: AsyncSession) -> Scope:
        req = SearchRequest(
            query="範囲",
            kb_ids=self.kb_ids,
            document_ids=self.document_ids,
            include_archived=self.include_archived,
            top_k=1,
            candidate_k=1,
        )
        return await resolve_scope(s, self.principal, req)

    @staticmethod
    def _in_scope[Q: Select[*tuple[Any, ...]]](q: Q, scope: Scope) -> Q:
        q = q.where(Document.deleted_at.is_(None), Document.kb_id.in_([uuid.UUID(k) for k in scope.kb_ids]))
        if scope.document_ids is not None:
            q = q.where(Document.id.in_([uuid.UUID(d) for d in scope.document_ids]))
        return q

    async def list_documents(self, query: str | None, limit: int) -> list[Listing] | None:
        async with self.sessionmaker() as s:
            scope = await self._scope(s)
            if scope.empty:
                return None
            q = self._in_scope(
                select(
                    Document.id,
                    Document.filename,
                    Document.created_at,
                    Content.page_count,
                    Content.status,
                    _newer_name(),
                )
                .join(Content, Content.content_hash == Document.content_hash)
                .order_by(Document.filename)
                .limit(limit),
                scope,
            )
            if query and query.strip():
                q = q.where(Document.filename.ilike(f"%{query.strip()}%"))
            rows = (await s.execute(q)).all()
        return [Listing(r.id, r.filename, r.created_at, r.page_count, r.status, r.newer) for r in rows]

    async def list_filtered(
        self,
        query: str | None,
        limit: int,
        *,
        kind: str | None = None,
        registered_after: date | None = None,
        folder: str | None = None,
    ) -> list[Listing] | None:
        async with self.sessionmaker() as s:
            scope = await self._scope(s)
            if scope.empty:
                return None
            q = self._in_scope(
                select(
                    Document.id,
                    Document.filename,
                    Document.created_at,
                    Content.page_count,
                    Content.status,
                    _newer_name(),
                )
                .join(Content, Content.content_hash == Document.content_hash)
                .order_by(Document.filename)
                .limit(limit),
                scope,
            )
            if query and query.strip():
                q = q.where(Document.filename.ilike(f"%{query.strip()}%"))
            if kind and kind.strip():
                q = q.where(Document.filename.ilike(f"%.{kind.strip().lstrip('.')}"))
            if registered_after is not None:
                q = q.where(func.date(Document.created_at) >= registered_after)
            if folder and folder.strip():
                q = q.join(Folder, Folder.id == Document.folder_id).where(
                    Folder.deleted_at.is_(None), Folder.name.ilike(f"%{folder.strip()}%")
                )
            rows = (await s.execute(q)).all()
        return [Listing(r.id, r.filename, r.created_at, r.page_count, r.status, r.newer) for r in rows]

    async def grep_sections(
        self, pattern: str, document_ids: list[uuid.UUID] | None, limit: int
    ) -> list[tuple[Section, Document]] | None:
        async with self.sessionmaker() as s:
            scope = await self._scope(s)
            if scope.empty:
                return None
            await s.execute(text(f"SET LOCAL statement_timeout = '{GREP_TIMEOUT}'"))
            q = self._in_scope(
                select(Section, Document)
                .join(Document, Document.content_hash == Section.content_hash)
                .where(Section.text.op("~*")(pattern))
                .order_by(Document.filename, Section.ordinal, Document.created_at),
                scope,
            )
            if document_ids is not None:
                q = q.where(Document.id.in_(document_ids))
            elif self.document_ids is None:
                q = q.where(is_current())  # 旧版は、文書を指定したときだけ探す（specs/057 R6）
            out: list[tuple[Section, Document]] = []
            seen: set[uuid.UUID] = set()
            for sec, doc in (await s.execute(q.limit(limit * 3))).all():
                if sec.id in seen:
                    continue
                seen.add(sec.id)
                out.append((sec, doc))
                if len(out) >= limit:
                    break
            return out

    async def document(self, document_id: uuid.UUID) -> Document | None:
        async with self.sessionmaker() as s:
            scope = await self._scope(s)
            if scope.empty:
                return None
            q = self._in_scope(select(Document).where(Document.id == document_id), scope)
            return (await s.scalars(q)).first()

    async def documents_named(self, fragment: str, limit: int) -> list[Document] | None:
        async with self.sessionmaker() as s:
            scope = await self._scope(s)
            if scope.empty:
                return None
            q = self._in_scope(select(Document).where(Document.filename.ilike(f"%{fragment}%")), scope)
            return list((await s.scalars(q.order_by(Document.filename).limit(limit))).all())

    async def sections(self, content_hash: str) -> list[Section]:
        async with self.sessionmaker() as s:
            return list(
                await s.scalars(
                    select(Section).where(Section.content_hash == content_hash).order_by(Section.ordinal)
                )
            )

    async def section(self, section_id: uuid.UUID) -> tuple[Section, list[Document]] | None:
        async with self.sessionmaker() as s:
            sec = await s.get(Section, section_id)
            if sec is None:
                return None
            scope = await self._scope(s)
            if scope.empty:
                return sec, []
            q = self._in_scope(select(Document).where(Document.content_hash == sec.content_hash), scope)
            return sec, list(await s.scalars(q.order_by(Document.created_at)))

    async def sheet_sections(self, content_hash: str, headings: list[str]) -> list[Section]:
        async with self.sessionmaker() as s:
            return list(
                await s.scalars(
                    select(Section)
                    .where(Section.content_hash == content_hash, Section.heading_path.in_(headings))
                    .order_by(Section.ordinal)
                )
            )

    async def recent(self, user_id: str, limit: int) -> list[str]:
        async with self.sessionmaker() as s:
            scope = await self._scope(s)
            if scope.empty:
                return []
            q = self._in_scope(
                select(Document.filename)
                .where(Document.uploaded_by == user_id)
                .order_by(Document.created_at.desc())
                .limit(limit),
                scope,
            )
            return list((await s.scalars(q)).all())

    async def named_in(self, question_flat: str, stem_min: int, limit: int) -> list[tuple[str, str]] | None:
        async with self.sessionmaker() as s:
            scope = await self._scope(s)
            if scope.empty:
                return None
            # 照合は DB の側で行う（文書が多くても漏らさない）。全角・半角・空白・大文字小文字の違いを無くす
            flat = func.lower(
                func.regexp_replace(
                    literal_column("normalize(app.documents.filename, NFKC)"), r"\s+", "", "g"
                )
            )
            stem = func.regexp_replace(flat, r"\.[^.]*$", "")
            qflat = bindparam("qflat", question_flat, type_=String)
            q = self._in_scope(
                select(Document.id, Document.filename).where(
                    or_(
                        func.strpos(qflat, flat) > 0,
                        and_(func.length(stem) >= stem_min, func.strpos(qflat, stem) > 0),
                    ),
                ),
                scope,
            )
            return [(str(r.id), r.filename) for r in (await s.execute(q.limit(limit))).all()]
