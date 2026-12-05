"""会話のモデルの読み込みの待ち（model_load）・応答のモデル名の記録と食い違い（model_mismatch）。

specs/041 R9・R10。

偽の入口（llama-swap の /running と /upstream/<モデル>/health）を httpx.MockTransport で立てる。
"""

from collections.abc import Iterator
from typing import Any

import httpx
import pytest
from langchain_core.messages import AIMessage
from langgraph.checkpoint.memory import InMemorySaver

from arag import model_entry
from arag.agent.graph import build_agent
from arag.agent.model_load import check_served, ensure_loaded

from .agent_fakes import FakeSearch, FakeToolModel, script, tool_call
from .test_agent_graph import ctx, run


class EntryModel(FakeToolModel):
    """入口（OpenAI 互換の自前の口）を指す偽の会話モデル。"""

    model_name: str = "gemma4-12b"
    openai_api_base: str = "http://entry:8090/v1"
    # 偽のモデルのストリーミングは応答の response_metadata を落とす（ChatOpenAI は model_name を残す）
    disable_streaming: bool = True


class FakeEntry:
    """偽の入口。最初は載っておらず、読み込みを頼まれると載る。"""

    def __init__(self, *, loaded: bool = False, running: bool = True, fail_load: bool = False) -> None:
        self.loaded = loaded
        self.has_running = running
        self.fail_load = fail_load
        self.paths: list[str] = []

    def __call__(self, req: httpx.Request) -> httpx.Response:
        self.paths.append(req.url.path)
        if req.url.path == "/running":
            if not self.has_running:
                return httpx.Response(404)
            rows = [{"model": "bge-m3", "state": "ready"}]
            rows.append({"model": "gemma4-12b" if self.loaded else "qwen4-35b-a3b", "state": "ready"})
            return httpx.Response(200, json={"running": rows})
        if req.url.path == "/upstream/gemma4-12b/health":
            if self.fail_load:
                return httpx.Response(502, json={"error": "load failed"})
            self.loaded = True
            return httpx.Response(200, json={"status": "ok"})
        return httpx.Response(404)


@pytest.fixture
def entry(monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeEntry]:
    fake = FakeEntry()
    monkeypatch.setattr(model_entry, "transport", httpx.MockTransport(fake))
    yield fake


def _events(custom: list[Any], kind: str) -> list[dict[str, Any]]:
    return [
        e["step"]
        for e in custom
        if e["type"] == "step" and e["step"]["name"] == "system" and e["step"]["input"].get("kind") == kind
    ]


def test_target_of_strips_the_version_path() -> None:
    t = model_entry.target_of(EntryModel(messages=script()))
    assert t == model_entry.Target("http://entry:8090", "gemma4-12b")
    # base_url の無いモデル（外部 API・偽のモデル）は入口ではない
    assert model_entry.target_of(FakeToolModel(messages=script())) is None


async def test_waits_for_the_load_and_records_it(entry: FakeEntry) -> None:
    custom: list[Any] = []
    c = ctx(FakeSearch("x"))
    await ensure_loaded(c, custom.append, EntryModel(messages=script()))
    steps = [e["step"] for e in custom]
    # 読み込み中（running）を先に送り、済んだら done で閉じる（画面は running の間「モデルを読み込み中」）
    assert [s["status"] for s in steps] == ["running", "done"]
    assert steps[0]["summary"] == "モデルを読み込み中（gemma4-12b）"
    done = steps[1]
    assert done["input"] == {"kind": "model_load", "model": "gemma4-12b"}
    assert done["output"]["state_before"] == "not_loaded"
    assert done["output"]["loaded_before"] == ["bge-m3", "qwen4-35b-a3b"]
    assert done["output"]["waited_ms"] >= 0 and done["summary"].startswith("gemma4-12b の読み込みを")
    assert entry.paths == ["/running", "/upstream/gemma4-12b/health"]


async def test_loaded_model_is_not_recorded(entry: FakeEntry) -> None:
    entry.loaded = True
    custom: list[Any] = []
    await ensure_loaded(ctx(FakeSearch("x")), custom.append, EntryModel(messages=script()))
    assert custom == [] and entry.paths == ["/running"]


async def test_server_without_running_is_left_alone(entry: FakeEntry) -> None:
    # vLLM など /running の無い口: 尋ねるだけで何もしない
    entry.has_running = False
    custom: list[Any] = []
    await ensure_loaded(ctx(FakeSearch("x")), custom.append, EntryModel(messages=script()))
    assert custom == [] and entry.paths == ["/running"]


async def test_failed_load_is_recorded_as_error(entry: FakeEntry) -> None:
    entry.fail_load = True
    custom: list[Any] = []
    await ensure_loaded(ctx(FakeSearch("x")), custom.append, EntryModel(messages=script()))
    done = custom[-1]["step"]
    assert done["status"] == "error" and "502" in done["output"]["error"]
    assert done["summary"] == "gemma4-12b の読み込みに失敗した"


def test_mismatch_is_recorded_once_and_versions_are_not() -> None:
    custom: list[Any] = []
    c = ctx(FakeSearch("x"))
    model = EntryModel(messages=script())
    check_served(
        c, custom.append, model, AIMessage(content="a", response_metadata={"model_name": "gemma4-12b"})
    )
    check_served(
        c, custom.append, model, AIMessage(content="a", response_metadata={"model_name": "gemma4-12b-q4"})
    )
    assert custom == []
    other = AIMessage(content="a", response_metadata={"model_name": "qwen4-35b-a3b"})
    check_served(c, custom.append, model, other)
    check_served(c, custom.append, model, other)
    assert len(custom) == 1
    step = custom[0]["step"]
    assert step["input"] == {"kind": "model_mismatch", "requested": "gemma4-12b"}
    assert step["output"] == {"served": "qwen4-35b-a3b"}
    assert step["summary"] == "gemma4-12b を頼んだが、応答は qwen4-35b-a3b が返した"


async def test_agent_waits_for_load_and_records_served_model(entry: FakeEntry) -> None:
    served = {"model_name": "qwen4-35b-a3b"}
    model = EntryModel(
        messages=script(
            AIMessage(
                content="", tool_calls=tool_call("search", query="MX-17").tool_calls, response_metadata=served
            ),
            AIMessage(content="停止する[1]", response_metadata=served),
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    state, custom = await run(agent, ctx(FakeSearch("MX-17 は即時停止を推奨する。")), "MX-17 は？")
    assert state["messages"][-1].text == "停止する[1]"
    # 読み込みはターンの最初の呼び出しの前に 1 度だけ
    loads = [s for s in _events(custom, "model_load") if s["status"] == "done"]
    assert len(loads) == 1
    # 応答が返したモデル名を、モデルの応答の記録に残す
    calls = [s for s in _events(custom, "model_call") if s["status"] == "done"]
    assert calls and all(s["output"]["model"] == "qwen4-35b-a3b" for s in calls)
    # 頼んだ名前と違うので、食い違いを 1 度記録する
    mismatches = _events(custom, "model_mismatch")
    assert len(mismatches) == 1 and mismatches[0]["output"] == {"served": "qwen4-35b-a3b"}


async def test_utility_model_is_loaded_before_understanding(entry: FakeEntry) -> None:
    # 補助モデル（質問の整理。時間切れがある）が入口に載っていなければ、整理を始める前に読み込みを待つ
    util = EntryModel(messages=iter([AIMessage(content='{"kind": "docs", "queries": ["MX-17"]}')] * 3))
    chat = FakeToolModel(messages=script(AIMessage(content="停止する[1]")))
    agent = build_agent(chat, checkpointer=InMemorySaver())
    _, custom = await run(
        agent, ctx(FakeSearch("MX-17 は即時停止を推奨する。"), utility_model=util), "MX-17 は？"
    )
    order = [e["step"]["id"] for e in custom if e["type"] == "step" and e["step"]["status"] == "running"]
    assert order.index("system-model-load-1") < order.index("understand")
    assert entry.paths[:2] == ["/running", "/upstream/gemma4-12b/health"]
