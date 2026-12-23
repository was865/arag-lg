"""Office の原本を、画面で見せるための PDF にする（specs/055）。

変換は別の容器（Gotenberg = LibreOffice）に頼み、結果を原本の隣に置く。原本の内容ごとに 1 度だけ変換する。
"""

import asyncio
import time
from weakref import WeakValueDictionary

import httpx

from arag.errors import ApiError, not_found
from arag.logging import get_logger
from arag.storage import Storage, content_prefix

log = get_logger("arag.office")

SHEETS = frozenset({"xlsx", "xls", "ods"})
OFFICE = SHEETS | {"docx", "doc", "rtf", "odt", "pptx", "ppt", "odp"}

# 変換のしかた（フォント・シートの扱いなど）を変えたら番号を上げる。
# 前のものは使われなくなり、文書と一緒に消える
PREVIEW_NAME = "preview.v1.pdf"


class OfficeConverter:
    """変換の容器の口。url が空なら変換できない（表示用 PDF を出さない構成）。"""

    def __init__(
        self, url: str, *, timeout_sec: float, transport: httpx.AsyncBaseTransport | None = None
    ) -> None:
        self._url = url.rstrip("/")
        self._timeout = timeout_sec
        self._transport = transport
        self._locks: WeakValueDictionary[str, asyncio.Lock] = WeakValueDictionary()

    def lock(self, key: str) -> asyncio.Lock:
        """同じ文書を同時に開いたとき、変換を 1 度で済ませる。"""
        return self._locks.setdefault(key, asyncio.Lock())

    async def to_pdf(self, data: bytes, ext: str) -> bytes:
        if not self._url:
            raise _unavailable()
        # 利用者のファイル名は渡さない（R2）
        files = {"files": (f"original.{ext}", data)}
        form = {"singlePage": "true"} if ext in SHEETS else {}
        try:
            async with httpx.AsyncClient(timeout=self._timeout, transport=self._transport) as client:
                res = await client.post(f"{self._url}/forms/libreoffice/convert", files=files, data=form)
        except httpx.HTTPError as e:
            log.warning("office_preview_unreachable", ext=ext, error=type(e).__name__)
            raise _unavailable() from e
        if res.status_code >= 500:
            log.warning("office_preview_failed", ext=ext, status=res.status_code)
            raise _unavailable()
        if res.status_code != 200 or not res.content.startswith(b"%PDF"):
            log.warning("office_preview_rejected", ext=ext, status=res.status_code)
            raise ApiError(422, "preview_failed", "この文書は表示用に変換できませんでした")
        return res.content


def _unavailable() -> ApiError:
    return ApiError(503, "preview_unavailable", "いまは表示用に変換できません")


async def preview_key(storage: Storage, converter: OfficeConverter, content_hash: str, ext: str) -> str:
    """表示用 PDF のキー。まだ無ければ変換して保存する。"""
    if ext not in OFFICE:
        raise ApiError(415, "preview_unsupported", "この形式には表示用の PDF がありません")
    prefix = content_prefix(content_hash)
    key = f"{prefix}/{PREVIEW_NAME}"
    async with converter.lock(key):
        if await storage.exists(key):
            return key
        original = f"{prefix}/original.{ext}"
        if not await storage.exists(original):
            raise not_found("原本ファイルが見つかりません")
        started = time.monotonic()
        data = await storage.read(original)
        pdf = await converter.to_pdf(data, ext)
        await storage.put(key, pdf)
        log.info(
            "office_preview_made",
            ext=ext,
            bytes_in=len(data),
            bytes_out=len(pdf),
            ms=round((time.monotonic() - started) * 1000),
        )
    return key
