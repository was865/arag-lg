"""自律の調査（深く調べる。specs/039 R5〜R16）の部分グラフ。

導く流れ（`investigate`）と同じツールの実装・ステップの記録・要約・モデルの切り替えを使い、次を替える:
最初の検索をしない・確認の規則で差し戻さない・回数ではなく予算で区切る・計画と結果の退避を状態に持つ。
空の生成のやり直しは、見張り（guard）を通らないので、この中の middleware で 1 度だけ行う。
"""

import time
from collections.abc import Awaitable, Callable
from typing import Annotated, Any, NotRequired, cast

from langchain.agents import create_agent
from langchain.agents.middleware import (
    AgentMiddleware,
    AgentState,
    ExtendedModelResponse,
    ModelRequest,
    ModelResponse,
)
from langchain.agents.middleware.types import ToolCallRequest
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, AnyMessage, SystemMessage, ToolMessage
from langgraph.types import Command

from arag.agent.context import RunContext
from arag.agent.domain import notes as note_rules
from arag.agent.domain import plan as plan_rules
from arag.agent.explore_tools import EXPLORE_TOOLS, NOT_NOTED
from arag.agent.middleware import (
    RecordedSummarization,
    StepMiddleware,
    compact_prior,
    empty_detail,
    is_empty,
    record_compact,
    record_empty,
    record_model_call,
    system_prompt,
    tool_title,
    turn_start,
    usable_tools,
)
from arag.agent.model_switch import ModelSwitchMiddleware
from arag.agent.steps import record_system
from arag.agent.tools import TOOLS
from arag.prompts import load_prompt

# 導く流れのシステムの文のうち、ツールの使い分けから後ろ（資料の扱い・回答の決まり）をそのまま使う
SHARED_FROM = "## ツールの使い分け"


class ExploreState(AgentState[Any]):
    """自律の調査の状態（checkpoint に入る）。

    runner の停止から続けるときと、聞き返しの後に続けるときに使う。
    """

    # 計画: [{id, text, status: todo|doing|done|dropped}]（R7）
    plan: NotRequired[Annotated[list[dict[str, Any]], note_rules.last]]
    # 退避したツールの結果: {n: {tool, args, text, artifact}}（R8。並行のツールの退避を合わせる）
    notes: NotRequired[Annotated[dict[str, dict[str, Any]], note_rules.merge]]
    # 使った予算: {tokens, calls, started_at}（R6。再開しても時間を数え直さない）
    budget_used: NotRequired[dict[str, Any]]
    # 外側の流れの質問の理解（検索語を参考としてシステムの文に入れる。読むだけ）
    understanding: NotRequired[dict[str, Any] | None]


def explore_prompt(
    ctx: RunContext, understanding: dict[str, Any] | None, plan: list[dict[str, Any]] | None = None
) -> str:
    """自律の調査のシステムの文。導く流れの文から「進め方」を替え、理解の検索語を参考に添える。"""
    base = system_prompt(ctx)
    shared = base[base.index(SHARED_FROM) :] if SHARED_FROM in base else base
    systems = ctx.mcp.systems if ctx.mcp is not None else []
    head = load_prompt("agent_explore").format(
        today=_today(base),
        grounds="社内の文書と社内システムの結果" if systems else "社内の文書",
    )
    hint = ""
    if understanding and understanding.get("queries"):
        qs = "・".join(f"「{q}」" for q in understanding["queries"])
        hint = f"\n\n## 参考\n\n- 質問を整理した検索語の案: {qs}（使うかどうかは自分で決める）"
    if plan:
        # 要約で古いメッセージが消えても計画を見失わないよう、呼ぶたびに今の計画を添える
        hint += f"\n\n## 今の計画\n\n{plan_rules.render(plan)}"
    return f"{head}{hint}\n\n{shared}"


def _today(base: str) -> str:
    # system_prompt が書いた日付をそのまま使う（同じ時刻の表記にそろえる）
    mark = "今日は "
    i = base.find(mark)
    return base[i + len(mark) : base.find(" です", i)] if i >= 0 else ""


class ExplorePolicyMiddleware(AgentMiddleware[ExploreState, RunContext]):
    """自律の調査のモデル呼び出し: システムの文・前のターンの資料の圧縮・社内システムの絞り込み・
    空の生成のやり直し（ターンに 1 度）。ツールは強制しない。"""

    state_schema = ExploreState

    async def awrap_model_call(
        self,
        request: ModelRequest[RunContext],
        handler: Callable[[ModelRequest[RunContext]], Awaitable[ModelResponse[Any]]],
    ) -> ModelResponse[Any]:
        ctx = request.runtime.context
        state = cast(dict[str, Any], request.state)
        msgs = list(request.messages)
        start = turn_start(msgs)
        compact = compact_prior(msgs, start)
        calls = sum(1 for m in msgs[start:] if isinstance(m, AIMessage)) + 1
        ctx.stats.model_calls = calls
        emit = request.runtime.stream_writer
        first = calls == 1
        if first:
            record_compact(emit, msgs, compact, start)
        overrides: dict[str, Any] = {"messages": compact}
        if (tools := usable_tools(ctx, emit, request.tools, first)) is not None:
            overrides["tools"] = tools
        prompt = explore_prompt(ctx, state.get("understanding"), state.get("plan"))
        req = request.override(system_message=SystemMessage(prompt), **overrides)
        t0 = time.perf_counter()
        response = await handler(req)
        last = cast(AnyMessage | None, response.result[-1] if response.result else None)
        record_model_call(ctx, emit, t0, last)
        if is_empty(last) and not ctx.stats.empty_retries:
            # 空の生成（本文もツール呼び出しも無い）: 1 度だけやり直す（specs/026 R25 と同じ記録）
            ctx.stats.empty_retries += 1
            detail = empty_detail(last)
            t0 = time.perf_counter()
            response = await handler(req)
            last = cast(AnyMessage | None, response.result[-1] if response.result else None)
            record_model_call(ctx, emit, t0, last)
            ok = not is_empty(last)
            if not ok:
                ctx.stats.empty_failed = True
            record_empty(ctx, emit, {**detail, "retried": True}, {"result": "retried_ok" if ok else "failed"})
        return response


# 使った割合がこれを超えたら、ツールを外して回答を求める（残り 15%。specs/039 design）
BUDGET_FINAL = 0.85
# 使った割合がこれを超えるたびに記録する
BUDGET_MARKS = (0.25, 0.5, 0.75)
BUDGET_FINAL_NOTE = (
    "\n\n予算が残りわずかです。新しい調査を始めず、集めたもので回答を書く。"
    "調べきれなかった点は、調べきれなかったと回答に書く。"
)


class BudgetMiddleware(AgentMiddleware[ExploreState, RunContext]):
    """深く調べるの予算（specs/039 R6）。呼ぶたびに残りを伝え、残りが少なければツールを外して回答を求め、
    使ったトークンとツールの呼び出し数を状態（budget_used）に足す。時間は始めた時刻から数える。"""

    state_schema = ExploreState

    async def awrap_model_call(
        self,
        request: ModelRequest[RunContext],
        handler: Callable[[ModelRequest[RunContext]], Awaitable[ModelResponse[Any]]],
    ) -> ModelResponse[Any] | ExtendedModelResponse[Any]:
        ctx = request.runtime.context
        budget = ctx.budget
        emit = request.runtime.stream_writer
        state = cast(dict[str, Any], request.state)
        now = time.time()
        used: dict[str, Any] = dict(state.get("budget_used") or {})
        if not used.get("started_at"):
            used = {"tokens": 0, "calls": 0, "started_at": now, "marks": []}
        before = budget.used_fraction(used, now=now)
        prompt = request.system_message.text if request.system_message is not None else ""
        prompt += f"\n\n## 残りの予算\n\n- {budget.remaining_text(used, now=now)}"
        overrides: dict[str, Any] = {}
        if before >= BUDGET_FINAL:
            prompt += BUDGET_FINAL_NOTE
            overrides["tools"] = []
            if not ctx.stats.budget_final:
                ctx.stats.budget_final = True
                record_system(
                    emit,
                    "system-budget-final",
                    "budget_final",
                    "予算の残りわずか",
                    f"予算の {before:.0%} を使ったため、ツールを外して集めたもので回答を求めた",
                    input=_budget_input(budget, used, now),
                    output={"note": BUDGET_FINAL_NOTE.strip()},
                )
        response = await handler(request.override(system_message=SystemMessage(prompt), **overrides))
        last = response.result[-1] if response.result else None
        if isinstance(last, AIMessage):
            usage: dict[str, Any] = dict(last.usage_metadata or {})
            used["tokens"] = int(used.get("tokens", 0)) + int(
                usage.get("total_tokens") or (usage.get("input_tokens", 0) + usage.get("output_tokens", 0))
            )
            used["calls"] = int(used.get("calls", 0)) + len(last.tool_calls)
        after = budget.used_fraction(used, now=time.time())
        marks = list(used.get("marks") or [])
        for m in BUDGET_MARKS:
            if after >= m and m not in marks:
                marks.append(m)
                record_system(
                    emit,
                    f"system-budget-{int(m * 100)}",
                    "budget_status",
                    "予算の消費",
                    f"予算の {m:.0%} を超えた（{budget.remaining_text(used, now=time.time())} が残り）",
                    input=_budget_input(budget, used, time.time()),
                    output={"mark": m},
                )
        used["marks"] = marks
        return ExtendedModelResponse(response, Command(update={"budget_used": used}))


def _budget_input(budget: Any, used: dict[str, Any], now: float) -> dict[str, Any]:
    return {
        "limit": {"tokens": budget.tokens, "seconds": budget.seconds, "calls": budget.calls},
        "used": {
            "tokens": used.get("tokens", 0),
            "seconds": round(now - float(used.get("started_at") or now), 1),
            "calls": used.get("calls", 0),
        },
    }


class NoteMiddleware(AgentMiddleware[ExploreState, RunContext]):
    """大きなツールの結果を状態（notes）に退避し、モデルには要約と参照（note:n）を渡す（specs/039 R8）。

    ツールのステップ（StepMiddleware）より外側に置くので、記録には本文がそのまま残る。"""

    state_schema = ExploreState

    async def awrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], Awaitable[ToolMessage | Command[Any]]],
    ) -> ToolMessage | Command[Any]:
        result = await handler(request)
        name = request.tool_call["name"]
        if name in NOT_NOTED or not isinstance(result, ToolMessage) or result.status == "error":
            return result
        text = result.text
        if len(text) < note_rules.NOTE_MIN_CHARS:
            return result
        ctx = cast(RunContext, request.runtime.context)
        notes = (request.state or {}).get("notes") or {}
        n = note_rules.next_number(notes, ctx.notes_used)
        ctx.notes_used = n
        record_system(
            request.runtime.stream_writer,
            f"system-note-{n}",
            "note_saved",
            "結果の退避",
            f"{tool_title(name, ctx)}の結果 {len(text):,} 字を退避し、モデルには資料の一覧と参照 "
            f"{note_rules.ref(n)} を渡した",
            input={"tool": name, "chars": len(text)},
            output={"ref": note_rules.ref(n)},
        )
        body = {
            "tool": name,
            "args": dict(request.tool_call["args"]),
            "text": text,
            "artifact": result.artifact,
        }
        short = result.model_copy(update={"content": note_rules.digest(name, text, n)})
        return Command(update={"notes": {str(n): body}, "messages": [short]})


def build_explore(
    model: BaseChatModel,
    *,
    utility: BaseChatModel | None = None,
    fallback: BaseChatModel | None = None,
    model_label: str = "会話モデル",
    fallback_label: str = "代替モデル",
    summarize_at_tokens: int = 12_000,
    extra_tools: list[Any] | None = None,
) -> Any:
    """自律の調査の部分グラフ（create_agent。checkpointer は外側のものを使う）。"""
    fallbacks = [] if fallback is None else [(fallback_label, fallback)]
    middleware: list[Any] = [
        RecordedSummarization(
            utility or model, trigger=("tokens", summarize_at_tokens), keep=("messages", 12)
        ),
        ExplorePolicyMiddleware(),
        BudgetMiddleware(),
        ModelSwitchMiddleware(model_label, fallbacks),
        NoteMiddleware(),
        StepMiddleware(),
    ]
    return create_agent(
        model,
        tools=[*TOOLS, *EXPLORE_TOOLS, *(extra_tools or [])],
        middleware=middleware,
        context_schema=RunContext,
        name="explore",
    )
