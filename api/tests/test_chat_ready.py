"""readiness の会話のモデル（chat）と、自前の embedding・rerank の疎通（specs/041 R11）。"""

import asyncio
from collections.abc import Iterator
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage

from arag import model_entry
from arag.agent.config import ModelCatalog, ModelSpec
from arag.chat_ready import CACHE_SEC, chat_check
from arag.health import Check
from arag.inference import inference_checks, is_private
from arag.main import create_app
from arag.settings import Settings

from .agent_fakes import FakeToolModel


class EntryModel(FakeToolModel):
    model_name: str = "gemma4-12b"
    openai_api_base: str = "http://entry:8090/v1"
    disable_streaming: bool = True


class Probe:
    """偽の入口（/running）と、生成の回数・遅れ。"""

    def __init__(self) -> None:
        self.state: str | None = "ready"
        self.has_running = True
        self.generations = 0
        self.delay = 0.0

    def handler(self, req: httpx.Request) -> httpx.Response:
        if not self.has_running:
            return httpx.Response(404)
        rows = [{"model": "bge-m3", "state": "ready"}]
        if self.state:
            rows.append({"model": "gemma4-12b", "state": self.state})
        return httpx.Response(200, json={"running": rows})

    def model(self) -> Any:
        probe = self

        class Counted(EntryModel):
            async def ainvoke(self, *a: Any, **kw: Any) -> Any:  # type: ignore[override]
                probe.generations += 1
                assert kw.get("max_tokens") == 1
                if probe.delay:
                    await asyncio.sleep(probe.delay)
                return AIMessage(content="o")

        return Counted(messages=iter([]))


@pytest.fixture
def probe(monkeypatch: pytest.MonkeyPatch) -> Iterator[Probe]:
    p = Probe()
    monkeypatch.setattr(model_entry, "transport", httpx.MockTransport(p.handler))
    yield p


def _catalog(*specs: ModelSpec) -> Any:
    async def load() -> ModelCatalog:
        return ModelCatalog(specs)

    return load


LOCAL = ModelSpec(
    id="gemma4-12b", label="Gemma", model="openai:gemma4-12b", base_url="http://entry:8090/v1", available=True
)
CLOUD = ModelSpec(id="deepseek", label="DeepSeek", model="deepseek:deepseek-flash", available=True)


def _check(probe: Probe, *specs: ModelSpec, now: list[float] | None = None, limit: float = 1.0) -> Check:
    clock = now or [0.0]
    return chat_check(
        _catalog(*specs), build=lambda _s: probe.model(), clock=lambda: clock[0], limit_sec=limit
    )


async def _run(c: Check) -> Any:
    assert c.run is not None
    return await c.run()


async def test_loaded_model_answers_one_token_and_is_cached(probe: Probe) -> None:
    now = [0.0]
    c = _check(probe, CLOUD, LOCAL, now=now)
    # 目録の先頭は外部 API でも、確かめるのは先頭の自前のモデル
    assert await _run(c) is True and probe.generations == 1
    now[0] = CACHE_SEC - 1
    assert await _run(c) is True and probe.generations == 1  # キャッシュ
    now[0] = CACHE_SEC + 1
    assert await _run(c) is True and probe.generations == 2


async def test_model_not_loaded_is_loading_without_generating(probe: Probe) -> None:
    # 生成を投げると入口がモデルを入れ替えてしまう（ほかの利用者のモデルを下ろす）。載っていなければ尋ねるだけ
    probe.state = None
    assert await _run(_check(probe, LOCAL)) == "loading" and probe.generations == 0
    probe.state = "starting"
    assert await _run(_check(probe, LOCAL)) == "loading" and probe.generations == 0


async def test_slow_answer_is_slow_not_failure(probe: Probe) -> None:
    probe.delay = 0.3
    assert await _run(_check(probe, LOCAL, limit=0.05)) == "slow"


async def test_server_without_running_still_generates(probe: Probe) -> None:
    # vLLM（/running が無い）: 短い生成で確かめる
    probe.has_running = False
    assert await _run(_check(probe, LOCAL)) is True and probe.generations == 1


async def test_only_external_models_are_external(probe: Probe) -> None:
    assert await _run(_check(probe, CLOUD)) == "external" and probe.generations == 0
    assert await _run(_check(probe)) == "skipped"


def test_readyz_reports_loading_and_slow_without_503() -> None:
    async def loading() -> str:
        return "loading"

    async def slow() -> str:
        return "slow"

    app = create_app(
        settings=Settings(ready_timeout_sec=1.0),
        checks=[Check("chat", loading), Check("other", slow)],
    )
    res = TestClient(app).get("/readyz")
    assert res.status_code == 200
    assert res.json()["checks"] == {"chat": "loading", "other": "slow"}


def test_private_hosts() -> None:
    for url in (
        "http://host.docker.internal:8090/v1",
        "http://localhost:8090/v1",
        "http://127.0.0.1:8081",
        "http://192.168.1.5:8081",
        "http://10.0.0.2/v1",
        "http://100.118.110.25:8084",  # Tailscale
        "http://gpu.local:8081",
        "http://tei:80",  # compose のサービス名
    ):
        assert is_private(url), url
    for url in ("https://api.openai.com/v1", "https://api.cohere.com/v2", "https://api.jina.ai/v1"):
        assert not is_private(url), url


def test_self_hosted_openai_and_cohere_are_checked() -> None:
    s = Settings(
        _env_file=None,  # type: ignore[call-arg]
        embed_provider="openai",
        embed_url="http://host.docker.internal:8090/v1",
        rerank_provider="cohere",
        rerank_url="http://host.docker.internal:8090/v1",
    )
    checks = {c.name: c for c in inference_checks(s)}
    assert checks["embed"].run is not None and not checks["embed"].external
    assert checks["rerank"].run is not None and not checks["rerank"].external
