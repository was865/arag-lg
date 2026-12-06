"""引用した節の原図を DB から読む（specs/044 R3）。"""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from arag.agent.figures import load_figures
from arag.db.models import Chunk, Content, Section


async def test_load_figures_reads_named_figure_chunks_in_order(
    sessionmaker: async_sessionmaker[AsyncSession],
) -> None:
    h = uuid.uuid4().hex + uuid.uuid4().hex
    s1, s2 = uuid.uuid4(), uuid.uuid4()

    def chunk(sec: uuid.UUID, ordinal: int, block_type: str, text: str, asset: str | None) -> Chunk:
        return Chunk(
            content_hash=h,
            section_id=sec,
            ordinal=ordinal,
            block_type=block_type,
            text=text,
            token_len=len(text),
            asset=asset,
        )

    async with sessionmaker() as s, s.begin():
        s.add(Content(content_hash=h, mime="application/pdf", ext="pdf", size=1))
        await s.flush()
        s.add_all(
            [
                Section(id=sec, content_hash=h, ordinal=i, text="節", token_len=1)
                for i, sec in enumerate([s1, s2])
            ]
        )
        await s.flush()
        s.add_all(
            [
                chunk(s1, 3, "figure", "図: 後の図\n説明", "fig-b.png"),
                chunk(s1, 1, "figure", "図: 先の図\n説明", "fig-a.png"),
                chunk(s1, 2, "text", "本文", None),
                chunk(s1, 4, "figure", "図: 名前の無い図\n説明", None),
                chunk(s2, 1, "figure", "図: 別の節\n説明", "fig-c.png"),
            ]
        )

    async with sessionmaker() as s:
        got = await load_figures(s, [s1])
    assert got == {
        s1: [{"name": "fig-a.png", "caption": "先の図"}, {"name": "fig-b.png", "caption": "後の図"}]
    }
    async with sessionmaker() as s:
        assert await load_figures(s, []) == {}
