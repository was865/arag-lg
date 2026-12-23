"""Office の表示用 PDF（specs/055）。変換の容器は偽の応答で代える。"""

import asyncio
from pathlib import Path

import httpx
import pytest

from arag.errors import ApiError
from arag.kb.office import PREVIEW_NAME, OfficeConverter, preview_key
from arag.storage import LocalStorage

HASH = "a" * 64
PDF = b"%PDF-1.7 preview"


class Fake:
    """変換の容器の代わり。受けた要求を覚える。"""

    def __init__(self, response: httpx.Response | Exception | None = None) -> None:
        self.response = response or httpx.Response(200, content=PDF)
        self.bodies: list[bytes] = []

    async def __call__(self, request: httpx.Request) -> httpx.Response:
        self.bodies.append(await request.aread())
        await asyncio.sleep(0.01)
        if isinstance(self.response, Exception):
            raise self.response
        return httpx.Response(self.response.status_code, content=self.response.content)


def _converter(fake: Fake, url: str = "http://office:3000") -> OfficeConverter:
    return OfficeConverter(url, timeout_sec=5, transport=httpx.MockTransport(fake))


async def _storage(tmp_path: Path, ext: str = "docx") -> LocalStorage:
    storage = LocalStorage(tmp_path)
    await storage.put(f"contents/aa/{HASH}/original.{ext}", b"office")
    return storage


async def test_converts_once_and_keeps_the_result(tmp_path: Path) -> None:
    storage, fake = await _storage(tmp_path), Fake()
    conv = _converter(fake)
    key = await preview_key(storage, conv, HASH, "docx")
    assert key == f"contents/aa/{HASH}/{PREVIEW_NAME}"
    assert await storage.read(key) == PDF
    assert await preview_key(storage, conv, HASH, "docx") == key
    assert len(fake.bodies) == 1
    # 利用者のファイル名は渡らず、拡張子だけを伝える
    assert b'filename="original.docx"' in fake.bodies[0] and b"office" in fake.bodies[0]


async def test_same_document_is_converted_once_when_asked_together(tmp_path: Path) -> None:
    storage, fake = await _storage(tmp_path), Fake()
    conv = _converter(fake)
    await asyncio.gather(*(preview_key(storage, conv, HASH, "docx") for _ in range(4)))
    assert len(fake.bodies) == 1


@pytest.mark.parametrize(("ext", "single"), [("xlsx", True), ("ods", True), ("docx", False), ("pptx", False)])
async def test_sheets_become_one_page_each(tmp_path: Path, ext: str, single: bool) -> None:
    storage, fake = await _storage(tmp_path, ext), Fake()
    await preview_key(storage, _converter(fake), HASH, ext)
    assert (b'name="singlePage"' in fake.bodies[0]) is single


async def test_other_formats_have_no_preview(tmp_path: Path) -> None:
    storage, fake = await _storage(tmp_path, "md"), Fake()
    with pytest.raises(ApiError) as e:
        await preview_key(storage, _converter(fake), HASH, "md")
    assert (e.value.status, fake.bodies) == (415, [])


@pytest.mark.parametrize(
    ("response", "status"),
    [
        (httpx.Response(400, content=b"broken"), 422),
        (httpx.Response(200, content=b"<html>"), 422),
        (httpx.Response(503, content=b"busy"), 503),
        (httpx.ConnectError("refused"), 503),
        (httpx.ReadTimeout("slow"), 503),
    ],
)
async def test_failure_is_an_error_and_is_not_kept(
    tmp_path: Path, response: httpx.Response | Exception, status: int
) -> None:
    storage = await _storage(tmp_path)
    with pytest.raises(ApiError) as e:
        await preview_key(storage, _converter(Fake(response)), HASH, "docx")
    assert e.value.status == status
    assert not await storage.exists(f"contents/aa/{HASH}/{PREVIEW_NAME}")


async def test_without_a_converter(tmp_path: Path) -> None:
    storage, fake = await _storage(tmp_path), Fake()
    with pytest.raises(ApiError) as e:
        await preview_key(storage, _converter(fake, url=""), HASH, "docx")
    assert (e.value.status, fake.bodies) == (503, [])
