"""自律の調査（深く調べる。specs/039 R5〜R16）のサブグラフ。

導く流れ（`investigate`）と同じツールの実装・ステップの記録・要約・モデルの切り替えを使い、次を替える:
最初の検索をしない・確認の規則で差し戻さない・回数ではなく予算で区切る・計画と結果の退避を状態に持つ。
空の生成のやり直しは、見張り（guard）を通らないので、この中の middleware で 1 度だけ行う。
"""

import asyncio
import time
from collections.abc import Awaitable, Callable
from dataclasses import replace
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
from langchain.tools import ToolRuntime, tool
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, AnyMessage, HumanMessage, SystemMessage, ToolMessage
from langchain_core.tools import BaseTool
from langgraph.types import Command

from arag.agent.context import RunContext, RunHooks, RunStats
from arag.agent.domain import notes as note_rules
from arag.agent.domain import plan as plan_rules
from arag.agent.domain.citations import CitationRegistry, cited_numbers, renumber
from arag.agent.domain.review_rules import LANGUAGE_NOTE, Review, foreign_words
from arag.agent.explore_tools import EXPLORE_LIST, EXPLORE_TOOLS, NOT_NOTED
from arag.agent.middleware import (
    RecordedSummarization,
    StepMiddleware,
    compact_prior,
    count_calls,
    discard_reason,
    empty_detail,
    finish_send_back,
    is_empty,
    open_send_back,
    record_compact,
    record_discarded,
    record_empty,
    record_model_call,
    system_prompt,
    tool_title,
    turn_start,
    usable_tools,
)
from arag.agent.model_switch import ModelSwitchMiddleware
from arag.agent.ops import _doc_ids_for_search
from arag.agent.plan_close import close_plan
from arag.agent.steps import record_system
from arag.agent.tools import ASK_USER, TOOLS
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
    ctx: RunContext,
    understanding: dict[str, Any] | None,
    plan: list[dict[str, Any]] | None = None,
    notes: dict[str, dict[str, Any]] | None = None,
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
    if ctx.child:
        hint += CHILD_NOTE
    if plan:
        # 要約で古いメッセージが消えても計画を見失わないよう、呼ぶたびに今の計画を添える
        hint += f"\n\n## 今の計画\n\n{plan_rules.render(plan)}"
    if notes:
        # 前のターン（聞き返しの前）の結果や、要約で消えた結果も読み直せるよう、退避の一覧を添える（R8・R11）
        hint += "\n\n## 退避した結果（read_note で読める）\n\n" + note_rules.listing(notes)
    return f"{head}{hint}\n\n{shared}"


def rounds_since_plan(msgs: list[AnyMessage]) -> int:
    """最後に計画を直してから、ツールを呼んだモデルの応答の数（計画を一度も立てていなければ 0）。"""
    rounds, seen = 0, False
    for m in msgs:
        if not isinstance(m, AIMessage) or not m.tool_calls:
            continue
        if any(tc["name"] == "update_plan" for tc in m.tool_calls):
            rounds, seen = 0, True
        elif seen:
            rounds += 1
    return rounds


def record_plan_stale(emit: Any, calls: int, rounds: int, plan: list[dict[str, Any]]) -> None:
    c = plan_rules.counts(plan)
    record_system(
        emit,
        f"system-plan-stale-{calls}",
        "plan_stale",
        "計画の更新を求めた",
        f"計画を直さないままツールを {rounds} 回呼んだため、済んだ項目を更新するよう求めた",
        input={"rounds": rounds, "plan_done": c["done"], "plan_items": len(plan)},
        output={"note": plan_rules.stale_note(rounds).strip()},
    )


async def close_unfinished(
    ctx: RunContext, emit: Any, msgs: list[AnyMessage], plan: list[dict[str, Any]], calls: int
) -> list[dict[str, Any]]:
    """済んでいない項目を、補助モデルにツールの記録と突き合わせて締める。補助モデルが無い・子の調査では締めない。"""
    model = ctx.utility_model
    if model is None or ctx.child:
        return plan
    left = plan_rules.unfinished(plan)
    got = await close_plan(model, ctx.user_question or ctx.question, left, msgs)
    closed = plan if got.done is None else plan_rules.close(plan, got.done)
    names = [it["text"] for it in left if got.done and it["id"] in got.done]
    record_system(
        emit,
        f"system-plan-close-{calls}",
        "plan_close",
        "計画を閉じた",
        (
            f"済まないまま回答した {len(left)} 項目をツールの記録と突き合わせた（済み {len(names)} 項目）"
            if got.done is not None
            else "計画を閉じようとしたが、判断を読めなかった"
        ),
        duration_ms=max(1, got.ms),
        input={"plan_items": len(plan), "left": [it["text"] for it in left], "tool_calls": len(got.calls)},
        output={"closed": names, "why": got.why, "plan": closed}
        | ({"error": got.error} if got.error else {})
        | ({"raw": got.raw} if got.done is None and got.raw else {}),
    )
    return closed


def can_continue(ctx: RunContext) -> bool:
    """調べ残しを調べに戻れるか: ターンに 1 度・予算や繰り返しでツールを外していない・子の調査でない。"""
    st = ctx.stats
    return not (st.plan_continued or st.budget_final or st.repeat_final or ctx.child)


def record_plan_continue(emit: Any, left: list[dict[str, Any]], draft_chars: int, calls: int) -> None:
    record_system(
        emit,
        f"system-plan-continue-{calls}",
        "plan_continue",
        "調べ残しを調べに戻った",
        f"計画の {len(left)} 項目を調べないまま回答を書いたため、回答を採らず、残りを調べるよう求めた",
        input={"draft_chars": draft_chars},
        output={"left": [it["text"] for it in left], "note": plan_rules.continue_note(left).strip()},
    )


def drop_turn(msgs: list[AnyMessage], start: int, message_id: str) -> tuple[list[AnyMessage], int]:
    """前のターンのうち、質問のメッセージ ID が message_id のターン（質問から次の質問の前まで）を外す。"""
    i = next(
        (k for k, m in enumerate(msgs[:start]) if isinstance(m, HumanMessage) and m.id == message_id), None
    )
    if i is None:
        return msgs, 0
    j = next((k for k in range(i + 1, start) if isinstance(msgs[k], HumanMessage)), start)
    return msgs[:i] + msgs[j:], j - i


def record_redo(emit: Any, dropped: int) -> None:
    record_system(
        emit,
        "system-redo-history",
        "redo_history",
        "調べ直す元のターンを外した",
        "深く調べるの勧めから調べ直すため、元の質問と前の回答をモデルに渡さなかった",
        input={"redo_dropped": dropped},
        output={},
    )


def record_unread(emit: Any, draft_chars: int, calls: int, *, again: bool, dropped: int) -> None:
    record_system(
        emit,
        f"system-deep-unread-{calls}",
        "deep_unread",
        "資料を調べずに書いた回答を差し戻した",
        "深く調べるで 1 度もツールを呼ばずに回答を書いたため、回答を採らず、"
        "前のターンを外して資料を調べてから書くよう求めた",
        input={"draft_chars": draft_chars, "history_dropped": dropped},
        output={
            "result": "answered_without_reading" if again else "read",
            "note": plan_rules.UNREAD_NOTE.strip(),
        },
    )


def record_plan_unfinished(
    emit: Any, plan: list[dict[str, Any]], left: list[dict[str, Any]], calls: int
) -> None:
    c = plan_rules.counts(plan)
    record_system(
        emit,
        f"system-plan-unfinished-{calls}",
        "plan_unfinished",
        "計画が済まないまま回答",
        f"計画 {len(plan)} 項目のうち {len(left)} 項目が済みにならないまま、回答を書いた",
        input={"plan_done": c["done"], "plan_dropped": c["dropped"], "plan_items": len(plan)},
        output={"left": [it["text"] for it in left]},
    )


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
    ) -> ModelResponse[Any] | ExtendedModelResponse[Any]:
        ctx = request.runtime.context
        state = cast(dict[str, Any], request.state)
        msgs = list(request.messages)
        start = turn_start(msgs)
        compact = compact_prior(msgs, start)
        calls = count_calls(ctx, msgs, start, again=False)
        ctx.stats.model_calls = calls
        emit = request.runtime.stream_writer
        first = calls == 1
        if first:
            record_compact(emit, msgs, compact, start)
        if ctx.redo_of:
            # 勧めから調べ直す元のターン（質問と前の回答）は渡さない。写す元・引きずられる元を外す（R32）
            compact, dropped = drop_turn(compact, start, ctx.redo_of)
            if first and dropped:
                record_redo(emit, dropped)
        overrides: dict[str, Any] = {"messages": compact}
        if (tools := usable_tools(ctx, emit, request.tools, first)) is not None:
            overrides["tools"] = tools
        plan = list(state.get("plan") or [])
        prompt = explore_prompt(ctx, state.get("understanding"), plan, state.get("notes"))
        rounds = rounds_since_plan(msgs[start:])
        if plan_rules.is_stale(plan, rounds) and not (ctx.stats.budget_final or ctx.stats.repeat_final):
            # 計画を直さないまま調べ続けている: 更新を求める（続くあいだ毎回。記録は続き始めの 1 度）
            prompt += plan_rules.stale_note(rounds)
            if rounds == plan_rules.STALE_AFTER:
                record_plan_stale(emit, calls, rounds, plan)
        req = request.override(system_message=SystemMessage(prompt), **overrides)
        t0 = time.perf_counter()
        response = await handler(req)
        last = cast(AnyMessage | None, response.result[-1] if response.result else None)
        record_model_call(ctx, emit, t0, last)
        if is_empty(last) and not ctx.stats.empty_retries:
            # 空の生成（本文もツール呼び出しも無い）: 1 度だけやり直す（specs/026 R25 と同じ記録）
            ctx.stats.empty_retries += 1
            detail = empty_detail(last)
            final = ctx.stats.budget_final or ctx.stats.repeat_final
            if final:
                # ツールを外した後の空: 履歴の末尾がツールの結果のままだと書けないことがあるので、依頼を足す
                req = req.override(messages=[*compact, HumanMessage(ANSWER_NOW)])
                detail["asked_to_answer"] = True
            t0 = time.perf_counter()
            response = await handler(req)
            last = cast(AnyMessage | None, response.result[-1] if response.result else None)
            record_model_call(ctx, emit, t0, last)
            ok = not is_empty(last)
            if not ok:
                ctx.stats.empty_failed = True
            record_empty(ctx, emit, {**detail, "retried": True}, {"result": "retried_ok" if ok else "failed"})
        answered = isinstance(last, AIMessage) and not last.tool_calls and not is_empty(last)
        unread = (
            first and not plan and not state.get("notes")
        )  # 聞き返しの後の続き（計画・退避した結果がある）は除く
        if answered and unread and not (ctx.stats.budget_final or ctx.stats.repeat_final or ctx.child):
            # 1 度も資料を調べずに回答を書いた（勧めから深く調べるに入り、前の回答を写したなど）:
            # 採らず、調べてから書くよう求める（specs/039 R31。ターンの最初の呼び出しだけ）
            draft = len(last.text) if last is not None else 0
            t0 = time.perf_counter()
            text = req.system_message.text if req.system_message is not None else ""
            # 前のターン（写せる元の回答）は渡さず、このターンの質問だけで調べ直させる
            turn = msgs[start:]
            response = await handler(
                req.override(system_message=SystemMessage(text + plan_rules.UNREAD_NOTE), messages=turn)
            )
            last = cast(AnyMessage | None, response.result[-1] if response.result else None)
            record_model_call(ctx, emit, t0, last)
            answered = isinstance(last, AIMessage) and not last.tool_calls and not is_empty(last)
            record_unread(emit, draft, calls, again=answered, dropped=len(compact) - len(turn))
        if answered and plan_rules.unfinished(plan):
            # 回答を書いた: 済んでいない項目が残れば、補助モデルに呼んだツールと突き合わせて締める（R26）
            closed = await close_unfinished(ctx, emit, msgs[start:], plan, calls)
            left = plan_rules.unfinished(closed)
            if left and can_continue(ctx):
                # 予算があれば、この回答は採らず、残りを調べてから書くよう求める（R27。ターンに 1 度）
                ctx.stats.plan_continued = True
                record_plan_continue(emit, left, len(last.text) if last is not None else 0, calls)
                t0 = time.perf_counter()
                text = req.system_message.text if req.system_message is not None else ""
                response = await handler(
                    req.override(system_message=SystemMessage(text + plan_rules.continue_note(left)))
                )
                last = cast(AnyMessage | None, response.result[-1] if response.result else None)
                record_model_call(ctx, emit, t0, last)
                if isinstance(last, AIMessage) and not last.tool_calls and not is_empty(last):
                    # 調べずにまた回答を書いた: それを採り、残りを記録する
                    record_plan_unfinished(emit, closed, left, calls)
            elif left:
                # それでも残った項目を記録に残す（画面は「調べたことを確かめられないまま」と出す）
                record_plan_unfinished(emit, closed, left, calls)
            if closed != plan:
                response = await fix_language(ctx, emit, req, handler, msgs[start:], response)
                return ExtendedModelResponse(response, Command(update={"plan": closed}))
        return await fix_language(ctx, emit, req, handler, msgs[start:], response)


LANGUAGE_KIND = "language"


async def fix_language(
    ctx: RunContext,
    emit: Any,
    req: ModelRequest[RunContext],
    handler: Callable[[ModelRequest[RunContext]], Awaitable[ModelResponse[Any]]],
    turn: list[AnyMessage],
    response: ModelResponse[Any],
) -> ModelResponse[Any]:
    """日本語の回答に他の言語の語が混ざったら、ツール無しで 1 度だけ書き直させる（specs/041）。

    導く流れの確認（review_rules の language）と同じ見直しのステップで記録する。
    書き直しで引用が消えた・依頼への返事になったときは、元の回答を採る。
    """
    last = cast(AnyMessage | None, response.result[-1] if response.result else None)
    if ctx.child or ctx.stats.reviewed(LANGUAGE_KIND) or LANGUAGE_KIND in ctx.cfg.review_off:
        return response
    if not isinstance(last, AIMessage):
        return response
    if last.tool_calls or is_empty(last):
        return response
    question = (
        ctx.user_question or next((m.text for m in turn if isinstance(m, HumanMessage)), "") or ctx.question
    )
    materials = [str(m.text) for m in turn if isinstance(m, ToolMessage)]
    words = foreign_words(last.text, question, materials)
    if not words:
        return response
    shown = "・".join(words[:8])
    review = Review(LANGUAGE_KIND, f"他の言語の語 {shown}", LANGUAGE_NOTE.format(words=shown), "言語の確認")
    send_back = open_send_back(ctx, emit, review, last.text, 0)
    redo_req = req.override(messages=[*req.messages, last, HumanMessage(send_back["note"])], tools=[])
    t0 = time.perf_counter()
    try:
        redo = await handler(redo_req)
    except Exception as e:
        finish_send_back(emit, send_back, None, error=str(e), ctx=ctx)
        return response
    out = cast(AnyMessage | None, redo.result[-1] if redo.result else None)
    record_model_call(ctx, emit, t0, out)
    finish_send_back(emit, send_back, out, ctx=ctx)
    if not isinstance(out, AIMessage) or out.tool_calls or is_empty(out):
        return response
    if reason := discard_reason(last.text, out.text):
        record_discarded(ctx, emit, reason, LANGUAGE_KIND, out.text)
        return response
    return redo


# 使った割合がこれを超えたら、ツールを外して回答を求める（残り 15%。specs/039 design）
BUDGET_FINAL = 0.85
# 使った割合がこれを超えるたびに記録する
BUDGET_MARKS = (0.25, 0.5, 0.75)
BUDGET_FINAL_NOTE = (
    "\n\n予算が残りわずかです。新しい調査を始めず、集めたもので回答を書く。"
    "調べきれなかった点は、調べきれなかったと回答に書く。"
)


# 同じ呼び出しがこの回数続いたら、ツールを外して回答を求める（予算を空回りで使い切らない）
REPEAT_STOP = 3
REPEAT_FINAL_NOTE = (
    "\n\n同じ呼び出しを繰り返していて、調査が進んでいません。新しい調査を始めず、集めたもので回答を書く。"
    "調べきれなかった点は、調べきれなかったと回答に書く。"
)
# ツールを外した後の空の応答をやり直すときに足す依頼
ANSWER_NOW = "ここまでに集めた結果で、質問への回答を書いてください（ツールはもう使えません）。"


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
        # 子の調査が使った分も数える（specs/039 R9。状態の budget_used には足さない）
        view = _with_children(used, ctx)
        before = budget.used_fraction(view, now=now)
        prompt = request.system_message.text if request.system_message is not None else ""
        prompt += f"\n\n## 残りの予算\n\n- {budget.remaining_text(view, now=now)}"
        overrides: dict[str, Any] = {}
        stats = ctx.stats
        if not stats.budget_final and (stats.repeat_final or stats.duplicate_streak >= REPEAT_STOP):
            prompt += REPEAT_FINAL_NOTE
            overrides["tools"] = []
            if not stats.repeat_final:
                stats.repeat_final = True
                record_system(
                    emit,
                    "system-repeat-final",
                    "repeat_final",
                    "繰り返しで調査を終えた",
                    f"同じ呼び出しを {stats.duplicate_streak} 回続けたため、"
                    "ツールを外して集めたもので回答を求めた",
                    input={"streak": stats.duplicate_streak, **_budget_input(budget, view, now)},
                    output={"note": REPEAT_FINAL_NOTE.strip()},
                )
        elif before >= BUDGET_FINAL:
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
                    input=_budget_input(budget, view, now),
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
        after = budget.used_fraction(_with_children(used, ctx), now=time.time())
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


def _with_children(used: dict[str, Any], ctx: RunContext) -> dict[str, Any]:
    """子の調査の利用を足した使用量（状態には入れない。子の分は実行文脈で数える）。"""
    s = ctx.stats
    if not (s.child_tokens_in or s.child_tokens_out or s.child_calls):
        return used
    extra = s.child_tokens_in + s.child_tokens_out
    return {
        **used,
        "tokens": int(used.get("tokens", 0)) + extra,
        "calls": int(used.get("calls", 0)) + s.child_calls,
    }


def _budget_input(budget: Any, used: dict[str, Any], now: float) -> dict[str, Any]:
    return {
        # トークンの予算はローカルのモデルでは持たない（R28）ので、上限に入れない
        "limit": {"seconds": budget.seconds, "calls": budget.calls}
        | ({"tokens": budget.tokens} if budget.tokens is not None else {}),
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


CHILD_NOTE = (
    "\n\n## 任された調査\n\n"
    "あなたは大きな調査の一部を任された担当です。任された範囲だけを調べ、分かったことを出典番号付きで短くまとめる"
    "（前置き・挨拶・計画の説明は書かない）。利用者には聞き返せない。分からなかったことは分からなかったと書く。"
)
# 同時に動かす子の調査の数（run ごと）
DELEGATE_MAX = 3
# 子の調査の結果に添える出典の本文の長さ
CHILD_SOURCE_CHARS = 300


def make_delegate(child: Any) -> BaseTool:
    """子の調査のツール（specs/039 R9）。子は親の会話を持ち込まず、任された調査の結果と出典だけを返す。"""

    @tool
    async def delegate(
        task: str,
        runtime: ToolRuntime[RunContext],
        document_ids: list[str] | None = None,
        budget_share: float = 0.2,
    ) -> str:
        """小さな調査を子の担当に任せる。

        互いに関係しない調べ物（文書ごと・版ごと・システムごと）を分けて、同時に 3 つまで任せられる。
        子は親の会話を見ないので、task に何を・どの範囲で・何を返してほしいかを書く。
        結果は要約と出典番号（この調査の番号に付け直したもの）で返る。

        Args:
            task: 任せる調査（単独で意味が通る文。
                例「HP-300 分解手順書の第3版で、第2版から変わった章と値をすべて挙げる」）
            document_ids: 調べる文書を絞るときの文書 ID か出典番号
            budget_share: 残りの予算のうち子に渡す割合（0.05〜0.5。既定 0.2）
        """
        ctx = runtime.context
        cid = runtime.tool_call_id or ""
        emit = runtime.stream_writer
        state = runtime.state or {}
        share = min(0.5, max(0.05, float(budget_share)))
        budget = ctx.budget.share(state.get("budget_used") or {}, share, now=time.time())
        ids, _unknown = _doc_ids_for_search(ctx, document_ids)
        sub = replace(
            ctx,
            registry=CitationRegistry(),
            stats=RunStats(),
            tool_seen=set(),
            tool_extras={},
            table_failures={},
            table_outputs={},
            primer=None,
            primer_texts=[],
            hooks=RunHooks(),
            notes_used=0,
            budget=budget,
            child=True,
            document_ids=ids,
            document_store=ctx.document_store if ids == ctx.document_ids else None,
        )
        if ctx.delegate_slots is None:
            ctx.delegate_slots = asyncio.Semaphore(DELEGATE_MAX)
        async with ctx.delegate_slots:
            try:
                final = await asyncio.wait_for(
                    _run_child(child, sub, task, emit, cid), timeout=budget.seconds + 30
                )
            except TimeoutError:
                final = None
        s = sub.stats
        ctx.stats.child_tokens_in += s.child_tokens_in
        ctx.stats.child_tokens_out += s.child_tokens_out
        ctx.stats.child_calls += s.tool_calls
        if final is None:
            ctx.tool_extras[cid] = {"summary": "時間内に終わらなかった", "child_calls": s.tool_calls}
            return (
                f"子の調査「{task}」は時間内に終わりませんでした。"
                "範囲を狭めて任せ直すか、自分で調べてください。"
            )
        answer = final.text if isinstance(final, AIMessage) else ""
        mapping = ctx.registry.adopt(sub.registry, cited_numbers(answer))
        summary = renumber(answer, mapping).strip() or "（子の調査は結果を書けませんでした）"
        lines = []
        for n in sorted(set(mapping.values())):
            c = ctx.registry.get(n)
            if c is not None:
                body = c.text[:CHILD_SOURCE_CHARS].replace("\n", " ")
                lines.append(
                    f'<資料 n="{n}" 文書="{c.document_name}" 見出し="{c.heading_path}">\n{body}\n</資料>'
                )
        ctx.tool_extras[cid] = {
            "summary": f"サブエージェントの調査: 出典 {len(mapping)} 件・ツール {s.tool_calls} 回",
            "sources": sorted(set(mapping.values())),
            "child_calls": s.tool_calls,
            "child_tokens": s.child_tokens_in + s.child_tokens_out,
        }
        out = f"子の調査「{task}」の結果:\n{summary}"
        return out + ("\n\n子が使った資料（抜粋）:\n" + "\n".join(lines) if lines else "")

    return delegate


async def _run_child(child: Any, sub: RunContext, task: str, emit: Any, cid: str) -> AnyMessage | None:
    """子を動かし、子のステップを親の delegate の呼び出しの下に入れて送る。

    使ったトークンは sub.stats に入れる。"""
    last: dict[str, Any] = {}
    config = {"recursion_limit": sub.budget.calls * 3 + 20}
    async for mode, chunk in child.astream(
        {"messages": [HumanMessage(task)]}, config, context=sub, stream_mode=["custom", "values"]
    ):
        if mode == "values":
            last = chunk
            continue
        if chunk.get("type") != "step":
            continue
        step = chunk["step"]
        pid = step.get("parent_id")
        emit(
            {
                **chunk,
                "step": {**step, "id": f"{cid}/{step['id']}", "parent_id": f"{cid}/{pid}" if pid else cid},
            }
        )
    msgs = last.get("messages") or []
    for m in msgs:
        if isinstance(m, AIMessage) and m.usage_metadata:
            sub.stats.child_tokens_in += m.usage_metadata.get("input_tokens", 0)
            sub.stats.child_tokens_out += m.usage_metadata.get("output_tokens", 0)
    return msgs[-1] if msgs else None


def build_explore(
    model: BaseChatModel,
    *,
    utility: BaseChatModel | None = None,
    fallback: BaseChatModel | None = None,
    model_label: str = "会話モデル",
    fallback_label: str = "代替モデル",
    summarize_at_tokens: int = 24_000,
    extra_tools: list[Any] | None = None,
) -> Any:
    """自律の調査のサブグラフ（create_agent。checkpointer は外側のものを使う）。"""
    fallbacks = [] if fallback is None else [(fallback_label, fallback)]
    # 導く流れの道具のうち、list_documents だけ絞り込みのある版に替える（specs/039 R10）
    base = [EXPLORE_LIST if t.name == EXPLORE_LIST.name else t for t in TOOLS]
    # 子の調査: 同じモデルと道具（聞き返し・子の調査を除く）で、checkpoint を取らない（specs/039 R9）
    child = create_agent(
        model,
        tools=[*(t for t in base if t.name != ASK_USER), *EXPLORE_TOOLS, *(extra_tools or [])],
        middleware=_middleware(model, utility, fallbacks, model_label, summarize_at_tokens),
        context_schema=RunContext,
        name="explore_child",
        checkpointer=False,
    )
    return create_agent(
        model,
        tools=[*base, *EXPLORE_TOOLS, make_delegate(child), *(extra_tools or [])],
        middleware=_middleware(model, utility, fallbacks, model_label, summarize_at_tokens),
        context_schema=RunContext,
        name="explore",
    )


def _middleware(
    model: BaseChatModel,
    utility: BaseChatModel | None,
    fallbacks: list[tuple[str, BaseChatModel]],
    model_label: str,
    summarize_at_tokens: int,
) -> list[Any]:
    return [
        RecordedSummarization(
            utility or model,
            trigger=("tokens", summarize_at_tokens),
            keep=("messages", 12),
            summary_prompt=load_prompt("agent_summarize"),
        ),
        ExplorePolicyMiddleware(),
        BudgetMiddleware(),
        ModelSwitchMiddleware(model_label, fallbacks),
        NoteMiddleware(),
        StepMiddleware(),
    ]
