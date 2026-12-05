"""readiness の会話のモデル（chat。specs/041 R11）。

`/health` だけでは足りない（固まっても 200 を返す例があった）ので、
目録の先頭の自前のモデルに 1 トークンの生成を投げる。
- 入口（llama-swap）でモデルが載っていなければ `loading`。生成は投げない（投げると入口がモデルを入れ替え、
  同じ入口を使うほかの項目のモデルを下ろしてしまう）。
- 生成が時間内に返らなければ `slow`（混んでいるか読み込み中。失敗にはしない）。
- 確かめた結果（ok）は CACHE_SEC のあいだ使い回し、問い合わせのたびに生成を投げない。
- 自前のモデルが無く外部 API だけなら `external`（課金・鍵の露出を避ける）、目録が空なら `skipped`。
"""

import asyncio
import math
import time
from collections.abc import Awaitable, Callable
from typing import Any

from langchain_core.messages import HumanMessage

from arag import model_entry
from arag.agent.config import ModelCatalog, ModelSpec
from arag.health import Check, CheckResult

CACHE_SEC = 60.0
# readiness 全体の時間切れ（ready_timeout_sec、既定 2 秒）より短くする
LIMIT_SEC = 1.5


def chat_check(
    load: Callable[[], Awaitable[ModelCatalog]],
    *,
    build: Callable[[ModelSpec], Any] = lambda s: s.build(),
    clock: Callable[[], float] = time.monotonic,
    limit_sec: float = LIMIT_SEC,
) -> Check:
    cached_at = -math.inf

    async def run() -> bool | CheckResult:
        nonlocal cached_at
        if clock() - cached_at < CACHE_SEC:
            return True
        catalog = await load()
        usable = [m for m in catalog.models if m.available]
        spec = next((m for m in usable if m.base_url), None)
        if spec is None:
            return "external" if usable else "skipped"
        model = build(spec)
        target = model_entry.target_of(model)
        if target is not None:
            loaded = await model_entry.running(target)
            if loaded is not None and loaded.state != "ready":
                return "loading"
        try:
            async with asyncio.timeout(limit_sec):
                await model.ainvoke([HumanMessage("ok")], max_tokens=1)
        except TimeoutError:
            return "slow"
        cached_at = clock()
        return True

    return Check("chat", run)


def db_catalog(sessionmaker: Any, settings: Any) -> Callable[[], Awaitable[ModelCatalog]]:
    """画面で登録したモデルと ARAG_CHAT_MODELS の合成（会話で使う目録と同じ）。"""

    async def load() -> ModelCatalog:
        from arag.agent.catalog import load_catalog

        async with sessionmaker() as s:
            return await load_catalog(s, settings)

    return load
