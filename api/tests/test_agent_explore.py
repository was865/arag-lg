"""自律の調査（深く調べる。specs/039 R2〜R5）の流れ（偽モデル）。"""

from typing import Any

from langchain_core.messages import AIMessage, HumanMessage, SystemMessage
from langgraph.checkpoint.memory import InMemorySaver

from arag.agent.context import Completion, DeepBudget, RunContext, RunHooks
from arag.agent.graph import build_agent
from arag.auth.principal import Principal

from .agent_fakes import FakeSearch, FakeToolModel, null_sessionmaker, prompt_script, script, tool_call


def ctx(search: FakeSearch, **kw: Any) -> RunContext:
    return RunContext(
        principal=Principal(user_id="u"), sessionmaker=null_sessionmaker, search=search, question="q", **kw
    )


async def run(agent: Any, c: RunContext, q: str, thread: str = "t") -> tuple[dict[str, Any], list[Any]]:
    custom: list[Any] = []
    cfg = {"configurable": {"thread_id": thread}}
    async for ns, mode, chunk in agent.astream(
        {"messages": [HumanMessage(q)]}, cfg, context=c, stream_mode=["messages", "custom"], subgraphs=True
    ):
        if mode == "custom":
            # 部分グラフの中のステップは、runner と同じく名前空間から節点を決める
            if chunk.get("type") == "step" and not chunk["step"].get("node") and ns:
                chunk = {**chunk, "step": {**chunk["step"], "node": ns[0].split(":")[0]}}
            custom.append(chunk)
    return (await agent.aget_state(cfg)).values, custom


def nodes(custom: list[Any]) -> set[str]:
    return {e["step"].get("node") for e in custom if e["type"] == "step"}


def completions(c: RunContext) -> list[Completion]:
    got: list[Completion] = []

    async def completed(x: Completion) -> None:
        got.append(x)

    c.hooks = RunHooks(completed=completed)
    return got


def understand_model(kind: str) -> FakeToolModel:
    # 最初の検索の書き換えと並行に呼ばれるので、プロンプトで答えを選ぶ
    return prompt_script(
        agent_understand=[AIMessage(content=f'{{"kind": "{kind}", "queries": ["HP-300 版"]}}')],
        agent_rewrite=[AIMessage(content="言い換え")] * 3,
    )


async def test_deep_goes_through_explore_and_finalize_only() -> None:
    model = FakeToolModel(
        messages=script(
            tool_call("search", query="HP-300 第2版 第3版"), AIMessage(content="違いは 3 点です[1]")
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(
        FakeSearch("第3版でトルクを 52 N·m に変更"), mode="deep", utility_model=understand_model("explore")
    )
    got = completions(c)
    state, custom = await run(agent, c, "HP-300 の第2版と第3版の違いをすべて挙げて")
    assert state["messages"][-1].text == "違いは 3 点です[1]"
    seen = nodes(custom)
    assert {"understand", "explore", "finalize"} <= seen
    assert not seen & {"primer_search", "guard", "review", "investigate"}
    # 最初の検索はしない（質問文での検索も）。モデルが自分で調べる
    assert c.stats.primer_searches == 0 and c.stats.tool_calls == 1
    human = next(m for m in model.calls[0] if isinstance(m, HumanMessage))
    assert "<検索結果>" not in human.text
    sys = model.calls[0][0]
    assert isinstance(sys, SystemMessage) and "計画" in sys.text
    # 理解の検索語は参考としてシステムの文に入る
    assert "HP-300 版" in sys.text
    assert got and got[0].deep_offer is None


async def test_deep_ask_user_ends_as_clarify() -> None:
    model = FakeToolModel(
        messages=script(tool_call("ask_user", question="どの拠点ですか？", options=["浜松", "ペナン"]))
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("x"), mode="deep")
    got = completions(c)
    state, _ = await run(agent, c, "規程の違いをまとめて")
    assert got[0].answer == "どの拠点ですか？" and got[0].suggestions == ["浜松", "ペナン"]
    assert state["messages"][-1].additional_kwargs.get("clarify") is True


async def test_deep_retries_empty_generation_once() -> None:
    model = FakeToolModel(messages=script(AIMessage(content=""), AIMessage(content="まとめです[1]")))
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("x"), mode="deep")
    state, custom = await run(agent, c, "まとめて")
    assert state["messages"][-1].text == "まとめです" and len(model.calls) == 2
    kinds = [
        e["step"]["input"].get("kind")
        for e in custom
        if e["type"] == "step" and e["step"]["name"] == "system"
    ]
    assert "empty_generation" in kinds and c.stats.empty_retries == 1


async def test_guided_explore_kind_suggests_deep_without_switching() -> None:
    model = FakeToolModel(messages=script(AIMessage(content="第3版ではトルクが変わりました[1]")))
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("第3版でトルクを 52 N·m に変更"), utility_model=understand_model("explore"))
    got = completions(c)
    _, custom = await run(agent, c, "HP-300 の第2版と第3版の違いをすべて挙げて")
    # 導く流れのまま（最初の検索・見張り・確認を通る）
    assert {"primer_search", "investigate", "guard", "review"} <= nodes(custom)
    assert got[0].deep_offer == "suggest"


async def test_guided_no_sources_offers_deep_below() -> None:
    model = FakeToolModel(messages=script(AIMessage(content=""), AIMessage(content="")))
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch())
    got = completions(c)
    await run(agent, c, "保存期間は？")
    assert got[0].reason == "no_sources" and got[0].deep_offer == "fallback"


async def test_chat_never_offers_deep() -> None:
    model = FakeToolModel(messages=script(AIMessage(content="こんにちは")))
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch(), utility_model=understand_model("chat"))
    got = completions(c)
    await run(agent, c, "こんにちは")
    assert got[0].deep_offer is None


# ── 予算（specs/039 R6） ──


def system_kinds(custom: list[Any]) -> list[str]:
    return [
        e["step"]["input"].get("kind")
        for e in custom
        if e["type"] == "step" and e["step"]["name"] == "system"
    ]


async def test_budget_remaining_is_told_to_the_model() -> None:
    model = FakeToolModel(messages=script(AIMessage(content="まとめです")))
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("x"), mode="deep", budget=DeepBudget(tokens=100_000, seconds=600, calls=40))
    state, _ = await run(agent, c, "まとめて")
    sys = model.calls[0][0]
    assert isinstance(sys, SystemMessage) and "残りの予算" in sys.text and "40 回" in sys.text
    used = state["budget_used"]
    assert used["tokens"] > 0 and used["calls"] == 0 and used["started_at"] > 0


async def test_budget_nearly_used_asks_for_the_answer_without_tools() -> None:
    model = FakeToolModel(
        messages=script(
            tool_call("search", query="a"),
            tool_call("search", query="b"),
            AIMessage(content="集めたもので書きました"),
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("x"), mode="deep", budget=DeepBudget(tokens=10_000_000, seconds=600, calls=2))
    state, custom = await run(agent, c, "まとめて")
    assert state["messages"][-1].text == "集めたもので書きました"
    # 3 回目は呼び出しを使い切ったので、ツールを渡さずに回答を求める
    assert model.tool_counts[0] > 0 and model.tool_counts[2] == 0
    assert "集めたもので回答を書く" in model.calls[2][0].text
    kinds = system_kinds(custom)
    assert "budget_final" in kinds and "budget_status" in kinds
    assert state["budget_used"]["calls"] == 2


async def test_budget_empty_final_answer_is_classified_as_budget() -> None:
    model = FakeToolModel(
        messages=script(tool_call("search", query="a"), AIMessage(content=""), AIMessage(content=""))
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("x"), mode="deep", budget=DeepBudget(tokens=10_000_000, seconds=600, calls=1))
    got = completions(c)
    await run(agent, c, "まとめて")
    assert got[0].reason == "budget"


def test_budget_fraction_and_clamp() -> None:
    b = DeepBudget(tokens=1000, seconds=100, calls=10)
    assert b.used_fraction({"tokens": 500, "calls": 2, "started_at": 0.0}, now=10.0) == 0.5
    assert b.used_fraction({"tokens": 0, "calls": 9, "started_at": 0.0}, now=1.0) == 0.9
    c = DeepBudget.clamped(tokens=1, seconds=99_999, calls=50)
    assert (c.tokens, c.seconds, c.calls) == (20_000, 1800, 50)


# ── 計画（specs/039 R7）と聞き返しの後の続き（R11） ──


def plan_call(*items: tuple[str, str]) -> AIMessage:
    return tool_call("update_plan", items=[{"text": t, "status": s} for t, s in items])


async def test_update_plan_is_kept_in_state_and_shown_every_call() -> None:
    model = FakeToolModel(
        messages=script(
            plan_call(("第2版を読む", "todo"), ("第3版を読む", "todo")),
            plan_call(("第2版を読む", "done"), ("第3版を読む", "doing"), ("差を表にする", "todo")),
            AIMessage(content="違いは 3 点です"),
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("x"), mode="deep")
    state, custom = await run(agent, c, "第2版と第3版の違いをすべて")
    assert [(p["text"], p["status"]) for p in state["plan"]] == [
        ("第2版を読む", "done"),
        ("第3版を読む", "doing"),
        ("差を表にする", "todo"),
    ]
    steps = [e["step"] for e in custom if e["type"] == "step" and e["step"]["name"] == "update_plan"]
    done = [s for s in steps if s["status"] == "done"]
    assert done[-1]["output"]["diff"] == {
        "added": ["差を表にする"],
        "removed": [],
        "changed": ["第2版を読む: todo → done", "第3版を読む: todo → doing"],
    }
    assert done[-1]["summary"].startswith("計画 3 項目")
    # 計画は次のモデル呼び出しのシステムの文に出る
    assert "## 今の計画" in model.calls[2][0].text and "[x] 第2版を読む" in model.calls[2][0].text
    assert "## 今の計画" not in model.calls[0][0].text


async def test_answer_to_deep_clarify_continues_deep_with_plan() -> None:
    model = FakeToolModel(
        messages=script(
            plan_call(("拠点を確かめる", "doing")),
            tool_call("ask_user", question="どの拠点ですか？", options=["浜松", "ペナン"]),
            AIMessage(content="浜松の規程をまとめました"),
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("x"), mode="deep")
    completions(c)
    await run(agent, c, "規程の違いをまとめて")
    # 答えのターンは、画面が深く調べるを外していても続ける
    c2 = ctx(FakeSearch("x"))
    completions(c2)
    state, custom = await run(agent, c2, "浜松")
    assert state["messages"][-1].text == "浜松の規程をまとめました"
    assert state["mode"] == "deep" and c2.mode == "deep"
    assert [p["text"] for p in state["plan"]] == ["拠点を確かめる"]
    assert "deep_continue" in system_kinds(custom)
    assert "primer_search" not in nodes(custom)


async def test_new_turn_after_deep_answer_starts_a_fresh_plan() -> None:
    model = FakeToolModel(
        messages=script(
            plan_call(("A", "done")),
            AIMessage(content="答え 1"),
            AIMessage(content="答え 2"),
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("x"), mode="deep")
    await run(agent, c, "1 つ目")
    state, _ = await run(agent, ctx(FakeSearch("x"), mode="deep"), "2 つ目")
    assert state["plan"] == []
