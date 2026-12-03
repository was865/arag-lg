"""自律の調査（深く調べる。specs/039 R5〜R16）の部分グラフ。

導く流れ（`investigate`）と同じツールの実装・ステップの記録・要約・モデルの切り替えを使い、次を替える:
最初の検索をしない・確認の規則で差し戻さない・回数ではなく予算で区切る・計画と結果の退避を状態に持つ。
空の生成のやり直しは、見張り（guard）を通らないので、この中の middleware で 1 度だけ行う。
"""

import time
from collections.abc import Awaitable, Callable
from typing import Any, NotRequired, cast

from langchain.agents import create_agent
from langchain.agents.middleware import AgentMiddleware, AgentState, ModelRequest, ModelResponse
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, AnyMessage, SystemMessage

from arag.agent.context import RunContext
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
    turn_start,
    usable_tools,
)
from arag.agent.model_switch import ModelSwitchMiddleware
from arag.agent.tools import TOOLS
from arag.prompts import load_prompt

# 導く流れのシステムの文のうち、ツールの使い分けから後ろ（資料の扱い・回答の決まり）をそのまま使う
SHARED_FROM = "## ツールの使い分け"


class ExploreState(AgentState[Any]):
    """自律の調査の状態（checkpoint に入る）。

    runner の停止から続けるときと、聞き返しの後に続けるときに使う。
    """

    # 計画: [{id, text, status: todo|doing|done|dropped}]（R7）
    plan: NotRequired[list[dict[str, Any]]]
    # 退避したツールの結果: {n: {tool, args, text, artifact}}（R8）
    notes: NotRequired[dict[str, dict[str, Any]]]
    # 使った予算: {tokens, calls, started_at}（R6。再開しても時間を数え直さない）
    budget_used: NotRequired[dict[str, Any]]
    # 外側の流れの質問の理解（検索語を参考としてシステムの文に入れる。読むだけ）
    understanding: NotRequired[dict[str, Any] | None]


def explore_prompt(ctx: RunContext, understanding: dict[str, Any] | None) -> str:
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
        prompt = explore_prompt(ctx, state.get("understanding"))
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
        ModelSwitchMiddleware(model_label, fallbacks),
        StepMiddleware(),
    ]
    return create_agent(
        model,
        tools=[*TOOLS, *(extra_tools or [])],
        middleware=middleware,
        context_schema=RunContext,
        name="explore",
    )
