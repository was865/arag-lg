"""自前の推論の入口（llama-swap）に、会話のモデルが載っているかを尋ね、載せる（specs/041 R10）。

入口は `GET /running`（載っているモデルと状態）と、
`GET /upstream/<モデル>/health`（読み込みを始め、済むまで待って返す）を出す。
`/running` が無い口（vLLM・外部 API）では何もしない。
"""

from dataclasses import dataclass
from typing import Any

import httpx

PROBE_TIMEOUT_SEC = 2.0
# 大きなモデルをディスクから読むと 1 分を超えることがある
LOAD_TIMEOUT_SEC = 600.0

# テストで偽の入口に差し替える
transport: httpx.AsyncBaseTransport | None = None


@dataclass(frozen=True)
class Target:
    """入口の根（/v1 を外した URL）と、頼むモデルの名前。"""

    root: str
    name: str


def target_of(model: Any) -> Target | None:
    """自前の OpenAI 互換の口（base_url あり）を指すモデルなら、その入口と名前。"""
    base = getattr(model, "openai_api_base", None)
    name = getattr(model, "model_name", None)
    if not isinstance(base, str) or not base or not isinstance(name, str) or not name:
        return None
    root = base.rstrip("/")
    root = root.removesuffix("/v1")
    return Target(root, name)


@dataclass(frozen=True)
class Loaded:
    """`/running` の答え: 頼んだモデルの状態（載っていなければ None）と、ほかに載っている名前。"""

    state: str | None
    others: list[str]


async def running(t: Target) -> Loaded | None:
    """入口に載っているモデル。入口が `/running` を出さない・届かないときは None（何もしない）。"""
    try:
        async with httpx.AsyncClient(timeout=PROBE_TIMEOUT_SEC, transport=transport) as c:
            res = await c.get(f"{t.root}/running")
        if res.status_code != 200:
            return None
        rows = res.json().get("running")
    except (httpx.HTTPError, ValueError, AttributeError):
        return None
    if not isinstance(rows, list):
        return None
    state = next((r.get("state") for r in rows if isinstance(r, dict) and r.get("model") == t.name), None)
    others = [str(r.get("model")) for r in rows if isinstance(r, dict) and r.get("model") != t.name]
    return Loaded(state if isinstance(state, str) else None, others)


async def load(t: Target) -> None:
    """読み込みを頼み、済むまで待つ。失敗は例外（呼び出し側が記録する）。"""
    async with httpx.AsyncClient(timeout=LOAD_TIMEOUT_SEC, transport=transport) as c:
        res = await c.get(f"{t.root}/upstream/{t.name}/health")
    res.raise_for_status()
