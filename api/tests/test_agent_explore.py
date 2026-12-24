"""自律の調査（深く調べる。specs/039 R2〜R5）の流れ（偽モデル）。"""

import itertools
from typing import Any

from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage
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
            # サブグラフの中のステップは、runner と同じく名前空間からノードを決める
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
    model = FakeToolModel(
        messages=script(
            AIMessage(content=""), tool_call("search", query="x"), AIMessage(content="まとめです[1]")
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("x"), mode="deep")
    state, custom = await run(agent, c, "まとめて")
    assert state["messages"][-1].text == "まとめです[1]" and len(model.calls) == 3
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
    model = FakeToolModel(messages=script(tool_call("search", query="x"), AIMessage(content="まとめです")))
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("x"), mode="deep", budget=DeepBudget(tokens=100_000, seconds=600, calls=40))
    state, _ = await run(agent, c, "まとめて")
    sys = model.calls[0][0]
    assert isinstance(sys, SystemMessage) and "残りの予算" in sys.text and "40 回" in sys.text
    used = state["budget_used"]
    assert used["tokens"] > 0 and used["calls"] == 1 and used["started_at"] > 0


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


async def test_empty_final_answer_is_retried_with_a_request_to_write() -> None:
    """ツールを外した後の空の応答は、集めたもので書くよう頼んでやり直す（Gemma は履歴にツールの呼び出しが
    あってツールが無いと、空を返すことがある）。"""
    model = FakeToolModel(
        messages=script(
            tool_call("search", query="a"), AIMessage(content=""), AIMessage(content="書きました[1]")
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("x"), mode="deep", budget=DeepBudget(tokens=10_000_000, seconds=600, calls=1))
    state, custom = await run(agent, c, "まとめて")
    assert state["messages"][-1].text.startswith("書きました")
    last = model.calls[2][-1]
    assert isinstance(last, HumanMessage) and "集めた" in last.text
    assert "empty_generation" in system_kinds(custom)


async def test_repeating_the_same_call_ends_the_investigation_with_an_answer() -> None:
    """同じ呼び出しを続けて繰り返したら（結果は同じで実行しない）、ツールを外して集めたもので回答を求める。"""
    same = [tool_call("list_documents", query="価格表") for _ in range(4)]
    model = FakeToolModel(messages=script(*same, AIMessage(content="集めたもので書きました")))
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("x"), mode="deep", budget=DeepBudget(tokens=10_000_000, seconds=600, calls=40))
    state, custom = await run(agent, c, "まとめて")
    assert state["messages"][-1].text == "集めたもので書きました"
    # 1 回目は実行、2〜4 回目は繰り返し。3 回続いたら、次の呼び出しはツールを渡さない
    assert model.tool_counts[3] > 0 and model.tool_counts[4] == 0
    assert "同じ呼び出し" in model.calls[4][0].text
    assert "repeat_final" in system_kinds(custom)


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
            # 計画が済まないまま回答したので、調べ残しを求められ、もう一度回答する（R27）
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
            tool_call("search", query="x"),
            AIMessage(content="答え 2"),
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("x"), mode="deep")
    await run(agent, c, "1 つ目")
    state, _ = await run(agent, ctx(FakeSearch("x"), mode="deep"), "2 つ目")
    assert state["plan"] == []


# ── 結果の退避（specs/039 R8） ──

LONG = "部品 SK-300 の発注点は 37 個。" + "保守の記録。" * 900


async def test_long_tool_result_is_noted_and_can_be_read_back() -> None:
    model = FakeToolModel(
        messages=script(
            tool_call("search", query="SK-300"),
            tool_call("read_note", ref="note:1", start=0, length=200),
            AIMessage(content="発注点は 37 個です[1]"),
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch(LONG), mode="deep")
    state, custom = await run(agent, c, "SK-300 の発注点は？")
    assert list(state["notes"]) == ["1"] and state["notes"]["1"]["tool"] == "search"
    assert "37 個" in state["notes"]["1"]["text"]
    # モデルには資料の一覧と参照だけを渡す
    tm = next(m for m in model.calls[1] if isinstance(m, ToolMessage) and m.name == "search")
    assert 'read_note("note:1")' in tm.text and len(tm.text) < 1000 and "[1] 規程.pdf / 第1章" in tm.text
    read = next(m for m in model.calls[2] if isinstance(m, ToolMessage) and m.name == "read_note")
    assert "37 個" in read.text and "続きは start=200" in read.text
    # 記録（ステップの出力）には本文がそのまま残る
    search_done = [
        e["step"]
        for e in custom
        if e["type"] == "step" and e["step"]["name"] == "search" and e["step"]["status"] == "done"
    ]
    assert "37 個" in search_done[0]["output"]["result"]
    assert "note_saved" in system_kinds(custom)


async def test_number_check_counts_noted_text_in_deep() -> None:
    model = FakeToolModel(
        messages=script(
            tool_call("search", query="SK-300"),
            AIMessage(content="発注点は 37 個です[1]"),
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch(LONG), mode="deep")
    _, custom = await run(agent, c, "SK-300 の発注点は？")
    [check] = [
        e["step"]
        for e in custom
        if e["type"] == "step"
        and e["step"]["name"] == "system"
        and e["step"]["input"].get("kind") == "number_check"
        and e["step"]["status"] == "done"
    ]
    assert check["output"]["unverified"] == []


def test_read_note_slices_and_reports_missing() -> None:
    from arag.agent.domain import notes as n

    notes = {"1": {"tool": "search", "text": "abcdef"}}
    assert n.read(notes, "note:1", 2, 3).endswith("cde")
    assert "ここまで" in n.read(notes, "note:1", 0, 100)
    assert "note:2 はありません" in n.read(notes, "note:2")
    assert n.merge({"1": {}}, {"2": {}}) == {"1": {}, "2": {}} and n.merge({"1": {}}, {}) == {}


# ── 子の調査（specs/039 R9） ──


async def test_delegate_runs_child_and_renumbers_its_citations() -> None:
    model = FakeToolModel(
        messages=script(
            # 親は子に任せる。子は 2 件見つけて [2] を引用する（親では最初の出典なので [1] になる）
            tool_call("delegate", task="第3版の変更点を挙げる"),
            # 子
            tool_call("keyword_search", terms=["第3版"]),
            AIMessage(content="トルクが 52 N·m に変わった[2]"),
            # 親
            AIMessage(content="第3版ではトルクが 52 N·m です[1]"),
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    search = FakeSearch("規程の本文", "第3版でトルクを 52 N·m に変更")
    c = ctx(search, mode="deep")
    got = completions(c)
    state, custom = await run(agent, c, "第3版の変更点をまとめて")
    tm = next(m for m in state["messages"] if isinstance(m, ToolMessage) and m.name == "delegate")
    assert "変わった[1]" in tm.text and '<資料 n="1"' in tm.text and "52 N·m に変更" in tm.text
    assert len(c.registry) == 1
    # 子のステップは delegate の呼び出しの下に入る
    steps = [e["step"] for e in custom if e["type"] == "step"]
    call = next(s for s in steps if s["name"] == "delegate")
    child = [s for s in steps if s["id"].startswith(call["id"] + "/")]
    assert any(s["name"] == "keyword_search" and s["parent_id"] == call["id"] for s in child)
    done = [s for s in steps if s["name"] == "delegate" and s["status"] == "done"][-1]
    assert done["summary"].startswith("サブエージェントの調査: 出典 1 件")
    # 子の出典は親の出典になり、数字の照合でも見つかる
    assert got[0].answer.startswith("第3版ではトルクが 52 N·m です")
    assert c.stats.child_tokens_in + c.stats.child_tokens_out > 0 and c.stats.child_calls == 1
    checks = [
        s
        for s in steps
        if s["name"] == "system" and s["input"].get("kind") == "number_check" and s["status"] == "done"
    ]
    assert checks and checks[-1]["output"]["unverified"] == []


async def test_child_cannot_ask_user_or_delegate() -> None:
    model = FakeToolModel(
        messages=script(
            tool_call("delegate", task="調べる"),
            AIMessage(content="子の結果"),
            AIMessage(content="まとめ"),
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("x"), mode="deep")
    await run(agent, c, "まとめて")
    parent_tools, child_tools = model.tool_names[0], model.tool_names[1]
    assert "delegate" in parent_tools and "ask_user" in parent_tools
    assert "delegate" not in child_tools and "ask_user" not in child_tools
    assert "任された調査" in model.calls[1][0].text


def test_renumber_and_adopt() -> None:
    from arag.agent.domain.citations import CitationRegistry, renumber

    from .agent_fakes import fake_hit

    parent, child = CitationRegistry(), CitationRegistry()
    a, b = fake_hit("A"), fake_hit("B")
    parent.add_hit(a)
    child.add_hit(b)
    child.add_hit(a)
    mapping = parent.adopt(child, [1, 2, 9])
    assert mapping == {1: 2, 2: 1}
    assert renumber("B です[1]。A です[2]。不明[9]", mapping) == "B です[2]。A です[1]。不明"


async def test_explore_tools_and_guided_tools() -> None:
    model = FakeToolModel(
        messages=script(
            tool_call("search", query="x"), AIMessage(content="まとめ"), AIMessage(content="答え")
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    await run(agent, ctx(FakeSearch("x"), mode="deep"), "まとめて")
    deep = set(model.tool_names[0])
    assert {
        "update_plan",
        "read_note",
        "delegate",
        "compare_documents",
        "grep_sections",
        "list_documents",
    } <= deep
    await run(agent, ctx(FakeSearch("x")), "質問", thread="t2")
    guided = set(model.tool_names[2])
    assert not guided & {"update_plan", "read_note", "delegate", "compare_documents", "grep_sections"}


async def test_notes_from_before_clarify_are_listed_in_the_next_turn() -> None:
    model = FakeToolModel(
        messages=script(
            tool_call("search", query="SK-300"),
            tool_call("ask_user", question="どの工場ですか？", options=["浜松", "ペナン"]),
            AIMessage(content="浜松では 37 個です"),
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch(LONG), mode="deep")
    completions(c)
    await run(agent, c, "SK-300 の発注点を全部")
    c2 = ctx(FakeSearch(LONG), mode="deep")
    completions(c2)
    await run(agent, c2, "浜松")
    sys = model.calls[2][0].text
    assert "## 退避した結果（read_note で読める）" in sys and "note:1: search（query=SK-300）" in sys


def system_steps(custom: list[Any], kind: str) -> list[dict[str, Any]]:
    return [
        e["step"]
        for e in custom
        if e["type"] == "step" and e["step"]["name"] == "system" and e["step"]["input"].get("kind") == kind
    ]


async def test_stale_plan_is_nudged_and_recorded() -> None:
    # 計画を立てたあとツールを 2 回呼んでも計画を直さない → 次の呼び出しで更新を求め、記録に残す（039 R22）
    model = FakeToolModel(
        messages=script(
            plan_call(("第2版を読む", "todo"), ("第3版を読む", "todo")),
            tool_call("search", query="a"),
            tool_call("search", query="b"),
            plan_call(("第2版を読む", "done"), ("第3版を読む", "done")),
            AIMessage(content="違いは 3 点です"),
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("x"), mode="deep")
    _, custom = await run(agent, c, "第2版と第3版の違いをすべて")
    assert "## 計画の更新" not in model.calls[2][0].text
    assert "## 計画の更新" in model.calls[3][0].text
    assert "## 計画の更新" not in model.calls[4][0].text
    stale = system_steps(custom, "plan_stale")
    assert len(stale) == 1 and stale[0]["input"]["rounds"] == 2
    # 最後は計画が済んでいるので、残りの記録は出ない
    assert system_steps(custom, "plan_unfinished") == []


async def test_answer_with_unfinished_plan_is_recorded() -> None:
    # 計画を直さないまま回答した → 済んでいない項目を記録に残す（画面はこれで「更新されなかった」と出す）
    model = FakeToolModel(
        messages=script(
            plan_call(("第2版を読む", "done"), ("第3版を読む", "todo"), ("差を表にする", "doing")),
            AIMessage(content="違いは 3 点です"),
            AIMessage(content="違いは 3 点です"),
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("x"), mode="deep")
    _, custom = await run(agent, c, "第2版と第3版の違いをすべて")
    left = system_steps(custom, "plan_unfinished")
    assert len(left) == 1
    assert left[0]["output"]["left"] == ["第3版を読む", "差を表にする"]
    assert left[0]["input"]["plan_done"] == 1 and left[0]["input"]["plan_items"] == 3


async def test_unfinished_plan_is_closed_by_asking_the_utility_model() -> None:
    # 済まないまま回答した → 補助モデルにツールと突き合わせて済んだ項目を聞き、計画を閉じて記録する（R26）
    model = FakeToolModel(
        messages=script(
            plan_call(("第2版を読む", "done"), ("第3版を読む", "doing"), ("旧版を読む", "todo")),
            tool_call("search", query="第3版"),
            AIMessage(content="違いは 3 点です"),
            AIMessage(content="違いは 3 点です"),
        )
    )
    u = FakeToolModel(messages=itertools.repeat(AIMessage(content='{"done": [2], "why": "第3版を検索した"}')))
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("x"), mode="deep", utility_model=u)
    state, custom = await run(agent, c, "第2版と第3版の違いをすべて")
    closed = system_steps(custom, "plan_close")
    assert len(closed) == 1
    assert [(p["text"], p["status"]) for p in closed[0]["output"]["plan"]] == [
        ("第2版を読む", "done"),
        ("第3版を読む", "done"),
        ("旧版を読む", "todo"),
    ]
    # 補助モデルには、済んでいない項目と呼んだツールを渡す
    asked = u.calls[-1][-1].text
    assert "2. 第3版を読む" in asked and "3. 旧版を読む" in asked and "search" in asked
    assert state["plan"][1]["status"] == "done"
    # 済まなかった項目だけが残りとして記録される
    left = system_steps(custom, "plan_unfinished")
    assert left[0]["output"]["left"] == ["旧版を読む"]


async def test_closing_the_plan_ignores_unknown_ids_and_bad_json() -> None:
    from arag.agent.domain import plan as plan_rules

    plan = plan_rules.normalize([{"text": "a", "status": "done"}, {"text": "b", "status": "todo"}])
    assert [it["status"] for it in plan_rules.close(plan, [1, 2, 9])] == ["done", "done"]
    assert plan_rules.parse_close('説明 {"done": [2]} です') == [2]
    assert plan_rules.parse_close("わかりません") is None
    assert plan_rules.parse_close('{"done": ["x", 2]}') == [2]


async def test_unfinished_plan_is_investigated_before_answering() -> None:
    # 調べ残しのまま回答を書いた → 予算があれば回答を採らず、残りを調べてから書くよう求める（R27）
    model = FakeToolModel(
        messages=script(
            plan_call(("第2版を読む", "done"), ("第3版を読む", "todo")),
            AIMessage(content="書きかけの回答"),
            tool_call("search", query="第3版"),
            plan_call(("第2版を読む", "done"), ("第3版を読む", "done")),
            AIMessage(content="違いは 3 点です"),
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("x"), mode="deep")
    state, custom = await run(agent, c, "第2版と第3版の違いをすべて")
    cont = system_steps(custom, "plan_continue")
    assert len(cont) == 1 and cont[0]["output"]["left"] == ["第3版を読む"]
    assert "## 調べ残し" in model.calls[2][0].text and "第3版を読む" in model.calls[2][0].text
    # 採らなかった回答は履歴に残さない
    assert all(m.text != "書きかけの回答" for m in state["messages"])
    assert state["messages"][-1].text.startswith("違いは 3 点です")
    assert system_steps(custom, "plan_unfinished") == []


async def test_investigating_the_rest_happens_only_once() -> None:
    model = FakeToolModel(
        messages=script(
            plan_call(("第2版を読む", "done"), ("第3版を読む", "todo")),
            AIMessage(content="一度目の回答"),
            AIMessage(content="二度目の回答"),
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("x"), mode="deep")
    state, custom = await run(agent, c, "第2版と第3版の違いをすべて")
    assert len(system_steps(custom, "plan_continue")) == 1
    assert system_steps(custom, "plan_unfinished")[0]["output"]["left"] == ["第3版を読む"]
    assert state["messages"][-1].text.startswith("二度目の回答")


def test_budget_without_tokens_is_bounded_by_time_and_calls() -> None:
    # ローカルのモデルはトークンの予算を持たない（費用が掛からない）。時間と呼び出し数だけ（R28）
    b = DeepBudget(tokens=None, seconds=600, calls=80)
    used = {"tokens": 10_000_000, "calls": 20, "started_at": 1000.0}
    assert b.used_fraction(used, now=1060.0) == 0.25
    assert "トークン" not in b.remaining_text(used, now=1060.0)
    assert b.share(used, 0.5, now=1060.0).tokens is None


def test_model_is_metered_unless_tagged_local() -> None:
    from arag.agent.config import ModelSpec

    assert not ModelSpec(id="g", label="g", model="openai:g", tags=("local",)).metered
    assert ModelSpec(id="c", label="c", model="openai:c", tags=("cloud",)).metered
    assert ModelSpec(id="x", label="x", model="openai:x").metered


async def test_utility_checks_inside_the_model_step_are_not_streamed_as_the_answer() -> None:
    # 計画を閉じる確認は model のノードの中で補助モデルを呼ぶ。その JSON を回答の本文として流さない
    model = FakeToolModel(
        messages=script(
            plan_call(("第2版を読む", "doing")),
            tool_call("search", query="第2版"),
            AIMessage(content="下書き"),
            AIMessage(content="違いは 3 点です"),
        )
    )
    u = FakeToolModel(messages=itertools.repeat(AIMessage(content='{"done": [], "why": "まだ"}')))
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("x"), mode="deep", utility_model=u)
    texts: list[str] = []
    async for _ns, mode, chunk in agent.astream(
        {"messages": [HumanMessage("違いをすべて")]},
        {"configurable": {"thread_id": "t"}},
        context=c,
        stream_mode=["messages", "custom"],
        subgraphs=True,
    ):
        if mode == "messages" and chunk[1].get("langgraph_node") == "model":
            texts.append(chunk[0].text)
    assert not any('"done"' in t for t in texts)


def test_dropped_plan_item_keeps_its_reason() -> None:
    # やめた項目の理由（権限が無い など）を計画に残し、画面と記録で分かるようにする（specs/039 R29）
    from arag.agent.domain import plan as plan_rules

    plan = plan_rules.normalize(
        [{"text": "作業指示を調べる", "status": "dropped", "note": "  権限が無く見られない  "}, {"text": "b"}]
    )
    assert plan[0]["note"] == "権限が無く見られない"
    assert "note" not in plan[1]
    assert "権限が無く見られない" in plan_rules.render(plan)
    assert plan_rules.close(plan, [1, 2])[0]["note"] == "権限が無く見られない"


def test_continue_note_forbids_saying_not_found_for_what_was_not_searched() -> None:
    # 調べないまま「特定に至らなかった」と書いた（2026-12-04 の PM-04）。調べていないと書かせる
    from arag.agent.domain import plan as plan_rules

    note = plan_rules.continue_note([{"id": 4, "text": "手順書の変更履歴を確かめる", "status": "todo"}])
    assert "調べていない" in note and "見つからなかった" in note and "dropped" in note


async def test_mixed_language_answer_is_rewritten_once() -> None:
    # 日本語の回答に簡体字・英単語が混ざった → 1 度だけ、ツール無しで書き直させ、
    # 見直しとして記録する（specs/041）
    model = FakeToolModel(
        messages=script(
            tool_call("search", query="第3版"),
            AIMessage(content="変更の总结: besides トルクが変わった [1]"),
            AIMessage(content="変更のまとめ: さらにトルクが変わった [1]"),
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("x"), mode="deep")
    state, custom = await run(agent, c, "第3版の変更点は？")
    # 書き直しの依頼はツールを外し、混ざった語を示す
    asked = model.calls[2][-1].text
    assert "总" in asked and "besides" in asked
    reviews = [e["step"] for e in custom if e["type"] == "step" and e["step"]["name"] == "review"]
    assert reviews and reviews[-1]["input"]["kind"] == "language" and reviews[-1]["status"] == "done"
    assert c.stats.reviewed("language") == 1
    assert state["messages"][-1].text.startswith("変更のまとめ")
    assert all("总结" not in m.text for m in state["messages"])


async def test_rewrite_without_citations_keeps_the_draft() -> None:
    model = FakeToolModel(
        messages=script(
            tool_call("search", query="第3版"),
            AIMessage(content="変更の总结はこうです [1]"),
            AIMessage(content="変更のまとめはこうです"),
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("x"), mode="deep")
    state, custom = await run(agent, c, "第3版の変更点は？")
    assert state["messages"][-1].text.startswith("変更の总结はこうです")
    assert system_steps(custom, "rewrite_discarded")


async def test_deep_answer_without_reading_is_sent_back_once() -> None:
    # 深く調べるで 1 度もツールを呼ばずに回答を書いた（前の回答の写しなど）
    # → 採らず、資料を調べてから書くよう求める（039 R31）
    model = FakeToolModel(
        messages=script(
            AIMessage(content="前の回答の写し"),
            tool_call("search", query="第3版"),
            AIMessage(content="違いは 3 点です"),
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("x"), mode="deep")
    state, custom = await run(agent, c, "第2版と第3版の違いをすべて")
    sent = system_steps(custom, "deep_unread")
    assert len(sent) == 1
    assert sent[0]["input"]["draft_chars"] == len("前の回答の写し")
    assert sent[0]["output"]["result"] == "read"
    assert "## まだ資料を調べていない" in model.calls[1][0].text
    # 採らなかった回答は履歴に残さない
    assert all(m.text != "前の回答の写し" for m in state["messages"])
    assert state["messages"][-1].text.startswith("違いは 3 点です")


async def test_deep_answer_without_reading_is_kept_when_written_again() -> None:
    model = FakeToolModel(messages=script(AIMessage(content="一度目"), AIMessage(content="二度目")))
    agent = build_agent(model, checkpointer=InMemorySaver())
    c = ctx(FakeSearch("x"), mode="deep")
    state, custom = await run(agent, c, "第2版と第3版の違いをすべて")
    sent = system_steps(custom, "deep_unread")
    assert len(sent) == 1 and sent[0]["output"]["result"] == "answered_without_reading"
    assert state["messages"][-1].text.startswith("二度目")


async def test_deep_resend_after_unread_answer_leaves_out_the_earlier_answers() -> None:
    # 差し戻した後の呼び出しには、前のターンの回答を渡さない（写せる元を外し、調べ直させる。039 R31）
    model = FakeToolModel(
        messages=script(
            tool_call("search", query="第3版"),
            AIMessage(content="一つ目の回答: トルクは 52 N·m"),
            AIMessage(content="一つ目の回答: トルクは 52 N·m"),
            tool_call("search", query="第2版"),
            AIMessage(content="二つ目の回答"),
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    await run(agent, ctx(FakeSearch("x"), mode="deep"), "第3版のトルクは")
    state, custom = await run(agent, ctx(FakeSearch("x"), mode="deep"), "第3版のトルクは")
    sent = system_steps(custom, "deep_unread")
    assert len(sent) == 1 and sent[0]["output"]["result"] == "read"
    resend = model.calls[3]
    assert all("一つ目の回答" not in m.text for m in resend)
    assert any(isinstance(m, HumanMessage) and "第3版のトルクは" in m.text for m in resend)
    assert state["messages"][-1].text.startswith("二つ目の回答")


async def run_with_id(agent: Any, c: RunContext, q: str, mid: str) -> tuple[dict[str, Any], list[Any]]:
    """runner と同じく、質問のメッセージにそのターンのメッセージ ID を付けて流す。"""
    custom: list[Any] = []
    cfg = {"configurable": {"thread_id": "t"}}
    async for _ns, mode, chunk in agent.astream(
        {"messages": [HumanMessage(q, id=mid)]},
        cfg,
        context=c,
        stream_mode=["messages", "custom"],
        subgraphs=True,
    ):
        if mode == "custom":
            custom.append(chunk)
    return (await agent.aget_state(cfg)).values, custom


async def test_deep_redo_leaves_out_the_turn_it_redoes() -> None:
    # 勧めから深く調べ直すとき、調べ直す元のターン（質問と前の回答）はモデルに渡さない（039 R32）。
    # その前のターンは残す（指示語や条件の手がかり）
    model = FakeToolModel(
        messages=script(
            AIMessage(content="浜松の話です"),
            AIMessage(content="前の回答: トルクは 52 N·m"),
            tool_call("search", query="第2版 第3版"),
            AIMessage(content="深く調べた回答"),
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    await run_with_id(agent, ctx(FakeSearch("x")), "浜松工場について聞きます", "m1")
    await run_with_id(agent, ctx(FakeSearch("x")), "第2版と第3版の違いは", "m2")
    state, custom = await run_with_id(
        agent, ctx(FakeSearch("x"), mode="deep", redo_of="m2"), "第2版と第3版の違いは", "m3"
    )
    first_deep = model.calls[2]
    texts = [m.text for m in first_deep]
    assert all("トルクは 52 N·m" not in t for t in texts)
    assert any("浜松工場について聞きます" in t for t in texts)
    assert sum(isinstance(m, HumanMessage) and "第2版と第3版の違いは" in m.text for m in first_deep) == 1
    redo = system_steps(custom, "redo_history")
    assert len(redo) == 1 and redo[0]["input"]["redo_dropped"] == 2
    assert state["messages"][-1].text.startswith("深く調べた回答")
    # checkpoint の履歴そのものは変えない
    assert any(m.text == "前の回答: トルクは 52 N·m" for m in state["messages"])


async def test_guided_redo_leaves_out_the_turn_it_redoes() -> None:
    # 改訂の後に聞き直すとき、旧版に依った前の回答をモデルに渡さない（specs/057 R16）
    model = FakeToolModel(
        messages=script(AIMessage(content="前の回答: トルクは 45 N·m"), AIMessage(content="トルクは 52 N·m"))
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    await run_with_id(agent, ctx(FakeSearch("x")), "締付トルクは", "m1")
    state, custom = await run_with_id(agent, ctx(FakeSearch("x"), redo_of="m1"), "締付トルクは", "m2")
    assert all("45 N·m" not in m.text for m in model.calls[1])
    assert sum(isinstance(m, HumanMessage) for m in model.calls[1]) == 1
    redo = system_steps(custom, "redo_history")
    assert len(redo) == 1 and redo[0]["input"]["redo_dropped"] == 2
    assert any("45 N·m" in m.text for m in state["messages"])


async def test_foreign_words_left_after_the_rewrite_are_recorded() -> None:
    # 書き直しの後も他の言語の語が残ったら、黙って送らず記録に残す（specs/041 R18b。報告の「已过ぎている」）
    model = FakeToolModel(
        messages=script(
            tool_call("search", query="第3版"),
            AIMessage(content="期限は过ぎていて、状态は対応中です [1]"),
            AIMessage(content="期限は已过ぎていて、状態は対応中です [1]"),
        )
    )
    agent = build_agent(model, checkpointer=InMemorySaver())
    state, custom = await run(agent, ctx(FakeSearch("x"), mode="deep"), "課題の状況は？")
    left = system_steps(custom, "language_remaining")
    assert len(left) == 1 and left[0]["output"]["words"] == ["过"]
    assert "过" in state["messages"][-1].text
