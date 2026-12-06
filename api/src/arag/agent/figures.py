"""回答の出典に原図を添える（specs/044 R3・R4）。

引用した箇所と同じ節にある図チャンクのうち、原図の名前（`chunks.asset`）が分かるものを、
出典の箇所に `figures: [{name, caption}]` として付ける。画像そのものは既存の
`GET /v1/documents/{id}/assets/{name}` が配る（R5。閲覧の権限はそこで確かめる）。
"""

import uuid
from collections.abc import Mapping
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from arag.agent.domain.citations import FinalCitations
from arag.db.models import Chunk

# 1 つの回答に添える原図の上限（R4）
MAX_FIGURES = 12
_PREFIX = "図: "


def figure_ref(name: str, text: str) -> dict[str, str]:
    """図チャンクの本文から、画面に出す見出しを取る。

    本文は「図: 見出し\\n説明…」の形。説明だけの 1 行なら見出しは空（説明を見出しにしない）。
    """
    first, sep, _ = text.partition("\n")
    caption = first.removeprefix(_PREFIX).strip() if sep else ""
    return {"name": name, "caption": caption}


async def load_figures(
    session: AsyncSession, section_ids: list[uuid.UUID]
) -> dict[uuid.UUID, list[dict[str, str]]]:
    """節ごとの原図（文書の中の順）。"""
    if not section_ids:
        return {}
    rows = await session.execute(
        select(Chunk.section_id, Chunk.asset, Chunk.text)
        .where(
            Chunk.section_id.in_(section_ids),
            Chunk.block_type == "figure",
            Chunk.asset.is_not(None),
        )
        .order_by(Chunk.section_id, Chunk.ordinal)
    )
    out: dict[uuid.UUID, list[dict[str, str]]] = {}
    for section_id, asset, text in rows:
        if asset:
            out.setdefault(section_id, []).append(figure_ref(asset, text))
    return out


def figure_sections(fin: FinalCitations) -> list[uuid.UUID]:
    """原図を探す節（文書の出典だけ）。"""
    return list(dict.fromkeys(c.section_id for c in fin.items.values() if c.kind == "document"))


def attach_figures(fin: FinalCitations, figures_by_section: Mapping[uuid.UUID, list[dict[str, str]]]) -> None:
    """出典の各箇所に figures を付ける（その場で書き換える）。

    番号の小さい箇所から順に付け、同じ原図は 1 度だけ。全体で MAX_FIGURES まで。
    """
    by_n: dict[int, dict[str, Any]] = {sec["n"]: sec for src in fin.sources for sec in src["sections"]}
    seen: set[tuple[uuid.UUID, str]] = set()
    total = 0
    for n in sorted(by_n):
        sec = by_n[n]
        sec["figures"] = []
        c = fin.items.get(n)
        if c is None or c.kind != "document":
            continue
        for fig in figures_by_section.get(c.section_id, []):
            key = (c.document_id, fig["name"])
            if key in seen or total >= MAX_FIGURES:
                continue
            seen.add(key)
            sec["figures"].append(dict(fig))
            total += 1
