"""run の実行（specs/005-agent R2・R12・R20〜R25、design §1）。

`runs` 表をキューにして取り出し、create_agent を流し、イベントを Redis Stream に書き、
終了時に messages / citations を 1 トランザクションで保存する。
"""

import asyncio
import contextlib
import inspect
import json
import os
import socket
import time
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field, replace
from datetime import UTC, date, datetime, timedelta
from typing import Any, Protocol

from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, AIMessageChunk, HumanMessage, ToolMessage
from redis.asyncio import Redis
from sqlalchemy import func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from arag.agent.adapters.redis_stream import EventSink, events_key, is_cancelled, redis_client
from arag.agent.config import AgentCfg
from arag.agent.context import Completion, DeepBudget, RunContext, RunHooks, SearchFn
from arag.agent.domain.citations import CitationRegistry, Cited, FinalCitations, finalize_citations
from arag.agent.domain.thinking import ThinkSplitter
from arag.agent.figures import attach_figures, figure_sections, load_figures
from arag.agent.flow import NO_ANSWER_TEXT
from arag.agent.followups import HISTORY_TURNS, TIMEOUT_SEC, Followups, excerpts, suggest
from arag.agent.graph import build_agent
from arag.agent.mcp_tools import HealthCache, build_tool, prepare
from arag.agent.model_switch import ModelChainError
from arag.agent.service import RUNS_CHANNEL, delete_messages_from
from arag.agent.steps import Step, record_system, tag_node
from arag.audit import AuditEvent, write_audit
from arag.auth.principal import Principal
from arag.db.models import Citation, Message, Run, Thread
from arag.logging import get_logger
from arag.mcp.live import put_health
from arag.mcp.registry import ToolSpec, catalog_key, load_held, load_tools
from arag.secrets import SecretBox
from arag.storage import Storage

log = get_logger("arag.agent.runner")

RUNNER_LOST = "回答の生成が中断されました。もう一度お試しください。"


class ImageReader(Protocol):
    async def read(self, image: bytes, question: str) -> str: ...


@dataclass
class ResolvedModels:
    id: str
    model: BaseChatModel
    utility: BaseChatModel | None = None
    fallback: BaseChatModel | None = None
    label: str = ""
    fallback_label: str = ""
    utility_label: str = ""
    # 従量で課金されるモデルか（specs/039 R28。ローカルなら深く調べるにトークンの予算を持たせない）
    metered: bool = True


@dataclass
class RunnerDeps:
    sessionmaker: async_sessionmaker[AsyncSession]
    redis: Redis
    checkpointer: Any
    search: SearchFn
    # 同期・非同期どちらでもよい（本番は実行ごとに DB の目録を読む）
    resolve_models: Callable[[str | None], ResolvedModels | Awaitable[ResolvedModels]]
    events_ttl_sec: int = 3600
    cancel_poll_sec: float = 0.5
    agent_cache: dict[str, Any] = field(default_factory=dict)
    # 社内システム（MCP。specs/032）。None なら文書だけで答える（テストなど）
    mcp: "McpDeps | None" = None
    # 質問に添えた画像（specs/017）。画像の保存先と、画像を文章にする読み手（未設定なら読めない扱い）
    storage: Storage | None = None
    image_reader: ImageReader | None = None
    # 続けて聞く候補の作成の打ち切り（ARAG_FOLLOWUPS_TIMEOUT_SEC、specs/028 T25）
    followups_timeout_sec: float = TIMEOUT_SEC
    # 引用の刈り込み（ARAG_CITATION_PRUNE、specs/026 T31）
    citation_prune: bool = True
    # 評価の再現のために固定する「今日」（ARAG_TODAY）。None なら実際の日付
    today: date | None = None
    # 社内システムの値を差し込みで書かせる（ARAG_GROUNDED_VALUES、specs/046）
    grounded_values: bool = True
    # 履歴を要約する閾値（概算のトークン。ARAG_SUMMARIZE_AT_TOKENS、specs/045 R9）
    summarize_at_tokens: int = 24_000
    # 深く調べるの予算（ARAG_DEEP_BUDGET_*、specs/039 R6）
    deep_budget: DeepBudget = field(default_factory=DeepBudget)

    def agent_for(self, m: ResolvedModels, tools: list[ToolSpec] | None = None) -> Any:
        # 社内システムのツールの目録が変わったら作り直す（登録の変更を次の実行から効かせる）
        key = f"{m.id}:{catalog_key(tools)}" if tools else m.id
        if key not in self.agent_cache:
            self.agent_cache[key] = build_agent(
                m.model,
                utility=m.utility,
                fallback=m.fallback,
                model_label=m.label or m.id,
                fallback_label=m.fallback_label or "代替モデル",
                checkpointer=self.checkpointer,
                summarize_at_tokens=self.summarize_at_tokens,
                extra_tools=[build_tool(t) for t in tools or []],
            )
        return self.agent_cache[key]


@dataclass
class McpDeps:
    """社内システム（MCP）の設定（specs/032）。"""

    identity_key: str
    box: SecretBox | None
    timeout_sec: float = 10.0
    # 1 ターンで社内システムを呼べるモデルの応答の回数（並べて呼んだ分は 1 回。specs/045 R1）
    max_calls: int = 6
    # 1 回の応答で並べて呼べる件数
    max_parallel: int = 10
    # 深く調べるの 1 ターンの回数（全体の予算で止めるので広くとる。specs/039）
    deep_max_calls: int = 30
    max_rows: int = 50
    max_chars: int = 8000
    health: HealthCache = field(default_factory=HealthCache)


def mcp_call_limit(mcp: McpDeps, mode: str) -> int:
    """このターンで社内システムを呼べる回数（深く調べるは別の上限）。"""
    return mcp.deep_max_calls if mode == "deep" else mcp.max_calls


class _Turn:
    """ストリームから組み立てる 1 ターン分の表示用の状態。"""

    def __init__(self) -> None:
        self.answer = ""
        self.steps: dict[str, dict[str, Any]] = {}
        self.tokens_in = 0
        self.tokens_out = 0
        self.t0 = time.monotonic()
        self.t1: float | None = None

    def stop(self) -> None:
        """回答を確定した時点で止める（後から作る続けて聞く候補の時間を所要時間に含めない。T24）。"""
        self.t1 = time.monotonic()

    @property
    def duration_ms(self) -> int:
        return round(((self.t1 or time.monotonic()) - self.t0) * 1000)


def _uuids(v: list[str] | None) -> list[uuid.UUID] | None:
    return None if v is None else [uuid.UUID(x) for x in v]


def _sources_event(reg: CitationRegistry) -> dict[str, Any]:
    """生成中の出典（登録した全資料・登録順の番号）。確定時は _final_sources で置き換える。"""
    cmap, sources = reg.sources()
    return {"citation_map": {str(k): v for k, v in cmap.items()}, "sources": sources}


async def _final_sources(deps: RunnerDeps, fin: FinalCitations) -> dict[str, Any]:
    """確定した出典。引用した節の原図を添える（specs/044 R3。失敗しても回答は出す）。"""
    sections = figure_sections(fin)
    figures: dict[uuid.UUID, list[dict[str, str]]] = {}
    if sections:
        try:
            async with deps.sessionmaker() as s:
                figures = await load_figures(s, sections)
        except Exception as e:  # 原図は添え物。読めなくても回答は止めない
            log.warning("answer_figures_failed", error=type(e).__name__)
    attach_figures(fin, figures)
    return {"citation_map": {str(k): v for k, v in fin.cmap.items()}, "sources": fin.sources}


async def _repair_dangling_tool_calls(agent: Any, config: dict[str, Any]) -> None:
    """取消・異常終了で応答の無いツール呼び出しが残っていたら閉じる（次のモデル呼び出しが失敗するため）。"""
    state = await agent.aget_state(config)
    msgs = state.values.get("messages", []) if state.values else []
    answered = {m.tool_call_id for m in msgs if isinstance(m, ToolMessage)}
    fix = [
        ToolMessage(content="（取り消されました）", tool_call_id=tc["id"], name=tc["name"], status="error")
        for m in msgs
        if isinstance(m, AIMessage)
        for tc in m.tool_calls
        if tc["id"] not in answered
    ]
    if fix:
        await agent.aupdate_state(config, {"messages": fix}, as_node="investigate")


def build_context(deps: RunnerDeps, req: dict[str, Any]) -> RunContext:
    """run の要求（runs.request）から実行文脈を作る（specs/037 R12）。"""
    pr = req["principal"]
    return RunContext(
        principal=Principal(user_id=pr["user_id"], role=pr.get("role", "member"), email=pr.get("email")),
        sessionmaker=deps.sessionmaker,
        search=deps.search,
        question=req["query"],
        user_question=req["query"],
        kb_ids=_uuids(req.get("kb_ids")),
        document_ids=_uuids(req.get("document_ids")),
        include_archived=bool(req.get("include_archived")),
        cfg=AgentCfg.clamped(req.get("agent_cfg")),
        mode="deep" if req.get("mode") == "deep" else "guided",
        redo_of=req.get("redo_of"),
        as_of=deps.today,
        budget=_budget_for(deps.deep_budget, req),
        citation_prune=deps.citation_prune,
        grounded_values=deps.grounded_values,
    )


def _budget_for(budget: DeepBudget, req: dict[str, Any]) -> DeepBudget:
    """今月の残りに合わせて減らしたトークンの予算（039 R15。下限の 20k より小さくてもよい）。"""
    left = req.get("budget_tokens")
    if left is None or budget.tokens is None:
        return budget
    return replace(budget, tokens=max(1, min(budget.tokens, int(left))))


async def execute_run(
    deps: RunnerDeps, run_id: uuid.UUID, *, on_answered: Callable[[], None] | None = None
) -> str:
    """claim 済み（running）の run を最後まで実行し、終了状態を返す。

    on_answered は完了を送った直後（続けて聞く候補を作る前）に呼ぶ。
    runner はそこで同時実行の枠を返す（specs/028 T26）。
    """
    async with deps.sessionmaker() as s:
        run = await s.get(Run, run_id)
        assert run is not None
        req = dict(run.request)
        thread_id, message_id, model_id = run.thread_id, run.message_id, run.model_id
        waited = (run.started_at - run.created_at).total_seconds() if run.started_at else 0.0
    sink = EventSink(deps.redis, str(run_id), ttl_sec=deps.events_ttl_sec)
    turn = _Turn()
    ctx = build_context(deps, req)
    principal, cfg = ctx.principal, ctx.cfg
    checkpoint_id: str | None = None
    status, code, err = "completed", None, ""
    done = _Done()
    try:
        got = deps.resolve_models(model_id)
        models = await got if inspect.isawaitable(got) else got
    except Exception as e:
        models, status, code, err = None, "failed", "model_unavailable", str(e)
    await sink.emit(
        {
            "type": "run.started",
            "run_id": str(run_id),
            "thread_id": str(thread_id),
            "message_id": str(message_id),
            "model_id": models.id if models else (model_id or ""),
        }
    )
    if models is not None:
        resolved = models
        # 書き換え（CRAG）は utility が無ければ会話モデルで行う
        ctx.utility_model = models.utility or models.model
        if not models.metered:
            # ローカルのモデルは費用が掛からないので、深く調べるにトークンの予算を持たせない（R28）
            ctx.budget = replace(ctx.budget, tokens=None)
        mcp_tools: list[ToolSpec] = []
        if deps.mcp is not None:
            try:
                async with deps.sessionmaker() as s:
                    mcp_tools = await load_tools(s)
                    ctx.mcp = await prepare(
                        s,
                        mcp_tools,
                        user_id=principal.user_id,
                        use_systems=cfg.use_systems,
                        identity_key=deps.mcp.identity_key,
                        box=deps.mcp.box,
                        health=deps.mcp.health,
                        timeout_sec=deps.mcp.timeout_sec,
                        max_calls=mcp_call_limit(deps.mcp, ctx.mode),
                        max_parallel=deps.mcp.max_parallel,
                        max_rows=deps.mcp.max_rows,
                        max_chars=deps.mcp.max_chars,
                        held=await load_held(s),
                    )
            except Exception:
                # 社内システムの準備に失敗しても、文書だけで答える
                log.exception("mcp_prepare_failed", run_id=str(run_id))
                mcp_tools, ctx.mcp = [], None
        agent = deps.agent_for(models, mcp_tools)
        base = {"configurable": {"thread_id": str(thread_id)}}
        if req.get("branch"):
            if req.get("branch_checkpoint_id"):
                base["configurable"]["checkpoint_id"] = req["branch_checkpoint_id"]
            else:  # 先頭のターンからやり直すときは状態を空にする
                await deps.checkpointer.adelete_thread(str(thread_id))

        # グラフのノードから呼ぶ入出力（specs/029。確定 → 保存と完了、続けて聞く候補、添付画像）
        async def completed(c: Completion) -> None:
            src = await _final_sources(deps, c.citations)
            # 子の調査のトークン（親のストリームの外で数えた分。specs/039 R9）
            turn.tokens_in += ctx.stats.child_tokens_in
            turn.tokens_out += ctx.stats.child_tokens_out
            turn.answer = c.answer
            for st in c.steps:  # 確定のノードのステップ（ストリームより先に保存するため）
                turn.steps[st["id"]] = st
            turn.stop()
            await asyncio.shield(
                _persist(
                    deps,
                    run_id,
                    thread_id,
                    message_id,
                    # 「深く調べる」の勧め（039 R3・R4）は読み直した後も出すので、メッセージの request に残す
                    {**req, "deep_offer": c.deep_offer} if c.deep_offer else req,
                    resolved.id,
                    "completed",
                    None,
                    "",
                    c.answer,
                    c.reason,
                    turn,
                    src,
                    c.citations.items,
                    ctx,
                    checkpoint_id,
                    c.suggestions,
                )
            )
            done.completion, done.src = c, src
            await sink.emit(
                {
                    "type": "run.completed",
                    "message_id": str(message_id),
                    "answer": c.answer,
                    "tokens_in": turn.tokens_in,
                    "tokens_out": turn.tokens_out,
                    "duration_ms": turn.duration_ms,
                    "no_answer_reason": c.reason,
                    **src,
                    # 聞き返しの選択肢（specs/031 R7）。続けて聞く候補はこの後に届く
                    "suggestions": c.suggestions,
                    "followups_pending": c.followups,
                    **({"deep_offer": c.deep_offer} if c.deep_offer else {}),
                }
            )
            if on_answered is not None:
                on_answered()  # runner の枠を空ける（続けて聞く候補はその後。specs/028 T26）

        async def followups() -> list[str]:
            assert done.completion is not None
            done.followups_started = True  # 失敗しても _deliver_followups が最後に followups を送る
            return await _deliver_followups(
                deps, sink, turn, resolved, ctx, req, thread_id, message_id, done.completion.answer, done.src
            )

        ctx.hooks = RunHooks(completed=completed, followups=followups)
        if isinstance(img := req.get("image"), dict):
            ctx.hooks.read_image = _image_reader(deps, img)
            ctx.hooks.image_id = str(img["id"])
        try:
            before = await agent.aget_state(base)
            # 深く調べるが runner の停止で中断したときは、最後の checkpoint から続ける（specs/039 R12）
            resume = ctx.mode == "deep" and int(req.get("resume_count", 0)) > 0 and bool(before.next)
            if not resume:
                await _repair_dangling_tool_calls(agent, base)
                before = await agent.aget_state(base)
            checkpoint_id = (before.config or {}).get("configurable", {}).get("checkpoint_id")
            if resume:
                checkpoint_id = req.get("start_checkpoint_id") or checkpoint_id
                await _resumed(deps, sink, turn, run_id, int(req["resume_count"]), before.next)
            elif ctx.mode == "deep":
                await _remember_start(deps, run_id, req, checkpoint_id)
            if ctx.mode == "deep":
                await _record_deep_start(sink, turn, waited, ctx.budget)
            if not models.metered:
                await _record_crowded(deps, sink, turn, run_id, models.id)
            config = {
                **base,
                "max_concurrency": cfg.parallel_tools,
                "recursion_limit": cfg.max_steps * 3 + 10
                if ctx.mode != "deep"
                else ctx.budget.calls * 3 + 40,
            }
            stream = _stream(
                agent, config, ctx, sink, turn, None if resume else req["query"], str(message_id)
            )
            if ctx.mode == "deep":
                # 予算の時間で回答を求めるが、止まらないときの上限（予算の時間 + 60 秒）
                await asyncio.wait_for(stream, timeout=ctx.budget.seconds + DEEP_GRACE_SEC)
            else:
                await stream
            if done.completion is None:
                raise RuntimeError("回答を確定する前に流れが終わりました")
        except asyncio.CancelledError:
            status = "cancelled"
        except TimeoutError:
            log.warning("deep_timeout", run_id=str(run_id))
            status, code, err = "failed", "timeout", "深く調べるの上限時間を超えました"
        except Exception as e:
            log.exception("run_failed", run_id=str(run_id))
            status, code, err = "failed", "generation_failed", f"{type(e).__name__}: {e}"[:500]
            if isinstance(e, ModelChainError):
                # どのモデルがなぜ使えなかったかを利用者に見せる（402 だけが残って原因が分からない、を防ぐ）
                turn.answer = e.user_message()

    if done.completion is not None:
        # 完了は保存して送り済み。続けて聞く候補の前に止まったら、候補なしでストリームを閉じる
        if status != "completed":
            log.warning("stopped_after_completed", run_id=str(run_id), status=status, error=err or None)
        if done.completion.followups and not done.followups_started:
            await sink.emit({"type": "followups", "message_id": str(message_id), "suggestions": []})
        return "completed"

    # 確定まで届かなかった（取消・失敗・モデルなし）。流した分の回答と引用を保存する
    fin = finalize_citations(turn.answer, ctx.registry)
    answer = fin.answer
    reason: str | None = None
    if status == "failed":
        reason = "generation_failed"
        answer = answer or NO_ANSWER_TEXT["generation_failed"]
    src = await _final_sources(deps, fin)
    turn.stop()
    await asyncio.shield(
        _persist(
            deps,
            run_id,
            thread_id,
            message_id,
            req,
            models.id if models else model_id,
            status,
            code,
            err,
            answer,
            reason,
            turn,
            src,
            fin.items,
            ctx,
            checkpoint_id,
        )
    )
    if status == "cancelled":
        await sink.emit({"type": "run.cancelled", "message_id": str(message_id)})
    else:
        await sink.emit({"type": "run.failed", "code": code or "generation_failed", "message": answer})
    return status


@dataclass
class _Done:
    """確定のノードが保存と完了の送信を済ませたか（その後の取消・失敗では、保存し直さない）。"""

    completion: Completion | None = None
    src: dict[str, Any] = field(default_factory=dict)
    followups_started: bool = False


def _image_reader(deps: RunnerDeps, img: dict[str, Any]) -> Callable[[str], Awaitable[str]]:
    """添付画像を文章にする（R4）。読めなければ例外（read_image のノードが記録して、回答は止めない。R5）。"""

    async def read(question: str) -> str:
        if deps.image_reader is None or deps.storage is None:
            raise RuntimeError("画像の読み取りが設定されていません")
        data = await deps.storage.read(img["key"])
        description = (await deps.image_reader.read(data, question)).strip()
        if not description:
            raise RuntimeError("画像から何も読み取れませんでした")
        img["description"] = description
        return description

    return read


async def _deliver_followups(
    deps: RunnerDeps,
    sink: EventSink,
    turn: _Turn,
    models: ResolvedModels,
    ctx: RunContext,
    req: dict[str, Any],
    thread_id: uuid.UUID,
    message_id: uuid.UUID,
    answer: str,
    src: dict[str, Any],
) -> list[str]:
    """完了の後に候補を作り、保存済みのメッセージに候補と記録のステップを足して、followups で届ける。

    どの場合も最後に followups を送る（ストリームはそこで閉じる）。失敗しても回答には触れない。
    """
    suggestions: list[str] = []
    try:
        history = await _recent_turns(deps, thread_id, int(req["ordinal"]))
        suggestions, step = await _followups(
            sink, turn, models, ctx, req["query"], answer, src, history, limit_sec=deps.followups_timeout_sec
        )
        await asyncio.shield(_save_followups(deps, message_id, suggestions, step))
    except Exception:
        log.exception("followups_failed", message_id=str(message_id))
        suggestions = []
    finally:
        await sink.emit({"type": "followups", "message_id": str(message_id), "suggestions": suggestions})
    return suggestions


async def _save_followups(
    deps: RunnerDeps, message_id: uuid.UUID, suggestions: list[str], step: dict[str, Any]
) -> None:
    """保存済みのメッセージに候補を入れ、候補の作成のステップを記録の末尾に足す（履歴・報告の詳細でも見える）。"""
    async with deps.sessionmaker() as s, s.begin():
        msg = await s.get(Message, message_id, with_for_update=True)
        if msg is None:  # 待つ間に作り直された（同じターンからの再生成）
            return
        msg.suggestions = suggestions
        msg.steps = [*[x for x in (msg.steps or []) if x.get("id") != step["id"]], step]


async def _recent_turns(deps: RunnerDeps, thread_id: uuid.UUID, ordinal: int) -> list[tuple[str, str]]:
    """このターンより前の直近のターンの質問と回答（古い順。続けて聞く候補が会話で既に出たことを避けるため）。"""
    async with deps.sessionmaker() as s:
        rows = (
            await s.execute(
                select(Message.query, Message.answer_text)
                .where(Message.thread_id == thread_id, Message.ordinal < ordinal)
                .order_by(Message.ordinal.desc())
                .limit(HISTORY_TURNS)
            )
        ).all()
    return [(q, a) for q, a in reversed(rows)]


async def _followups(
    sink: EventSink,
    turn: _Turn,
    models: ResolvedModels,
    ctx: RunContext,
    question: str,
    answer: str,
    src: dict[str, Any],
    history: list[tuple[str, str]] | None = None,
    limit_sec: float = TIMEOUT_SEC,
) -> tuple[list[str], dict[str, Any]]:
    """続けて聞く質問の候補を作り、作ったこと（モデル・時間・結果か失敗の理由）を記録に残す（R4・R5）。"""
    model = models.utility or models.model
    label = models.utility_label if models.utility else (models.label or models.id)
    titles = [s["title"] for s in src.get("sources", [])]
    docs = excerpts(ctx.registry.items())
    try:
        out = await suggest(model, question, answer, titles, docs, history=history or [], limit_sec=limit_sec)
    except asyncio.CancelledError:
        # 完了の後の取消は、回答をそのまま残し、候補だけ諦める
        task = asyncio.current_task()
        if task is not None:
            task.uncancel()
        out = Followups(error="取り消された")
    output: dict[str, Any] = {}
    if out.evidence:
        output["evidence"] = list(out.evidence)
    if out.dropped:
        output["dropped"] = list(out.dropped)
    if out.questions:
        output["questions"] = list(out.questions)
        summary = f"{len(out.questions)} 個の候補を作った"
    else:
        output["error"] = out.error or "候補が無かった"
        if out.raw:
            output["raw"] = out.raw
        # 出せる候補が無かっただけのときは、失敗のように書かない
        summary = f"候補を作れなかった（{out.error}）" if out.error else output["error"]
    events: list[dict[str, Any]] = []
    record_system(
        tag_node(events.append, "followups"),
        "system-followups",
        "followups",
        "続けて聞く質問の作成",
        summary,
        duration_ms=out.ms,
        input={
            "model": label,
            "titles": titles,
            "excerpts": len(docs),
            "excerpt_chars": sum(len(d) for d in docs),
            "history_turns": len(history or []),
            "timeout_sec": limit_sec,
        },
        output=output,
    )
    step: dict[str, Any] = {}
    for ev in events:
        step = ev["step"]
        turn.steps[step["id"]] = step
        await sink.emit(ev)
    return list(out.questions), step


async def _stream(
    agent: Any,
    config: dict[str, Any],
    ctx: RunContext,
    sink: EventSink,
    turn: _Turn,
    query: str | None,
    message_id: str | None = None,
) -> None:
    """query が None なら、最後の checkpoint から続ける（深く調べるの再開。specs/039 R12）。
    質問のメッセージの ID はターンのメッセージ ID にする（調べ直す元のターンを見分ける。R32）。"""
    splitters: dict[str, ThinkSplitter] = {}
    reasoning = _Reasoning(sink, turn, ctx)
    # 調査はサブグラフなので subgraphs=True で受ける（中のステップと本文の断片が届く。specs/029 T3）
    async for ns, mode, chunk in agent.astream(
        None if query is None else {"messages": [HumanMessage(query, id=message_id)]},
        config,
        context=ctx,
        stream_mode=["messages", "custom"],
        subgraphs=True,
    ):
        if mode == "custom":
            if chunk.get("type") == "step":
                step = chunk["step"]
                if ns and not step.get("node"):
                    # サブグラフの中のステップは、そのサブグラフのノード（investigate）のもの
                    step = {**step, "node": ns[0].split(":", 1)[0]}
                    chunk = {**chunk, "step": step}
                turn.steps[step["id"]] = step
                await sink.emit(chunk)
                # ツールが終わるたびに出典を送る（右パネルを先に用意できる）
                if step["status"] == "done" and step.get("parent_id") is None and len(ctx.registry):
                    await sink.emit({"type": "sources", **_sources_event(ctx.registry)})
            continue
        msg, meta = chunk
        if meta.get("langgraph_node") != "model" or not isinstance(msg, AIMessageChunk):
            continue
        if any(part.startswith("tools:") for part in ns):
            # ツールの中で動く子の調査（specs/039 R9）のモデル。回答の本文ではなく、トークンは子が数える
            continue
        if msg.usage_metadata:
            turn.tokens_in += msg.usage_metadata.get("input_tokens", 0)
            turn.tokens_out += msg.usage_metadata.get("output_tokens", 0)
        key = msg.id or ""
        if key not in splitters:  # 次のモデル呼び出し
            await reasoning.close()
            splitters[key] = ThinkSplitter()
            if turn.answer:
                # 前の呼び出しで流した回答は下書き（調べ残しの差し戻し）。この呼び出しの回答で置き換える
                turn.answer = ""
                await sink.emit({"type": "answer.reset"})
        thought, piece, reset = splitters[key].feed(msg.text)
        if reset and turn.answer:  # 回答だと思って流した分は思考だった
            turn.answer = ""
            await sink.emit({"type": "answer.reset"})
        separate = msg.additional_kwargs.get("reasoning_content")
        await reasoning.add((separate if isinstance(separate, str) else "") + thought)
        if piece:
            await reasoning.close()
            turn.answer += piece
            await sink.emit({"type": "answer.delta", "text": piece})
        if msg.tool_call_chunks:
            await reasoning.close()
            if turn.answer:
                # ツール呼び出しの前置き文は回答ではない
                turn.answer = ""
                await sink.emit({"type": "answer.reset"})
        if msg.chunk_position == "last":
            await reasoning.close()
    await reasoning.close()


# 深く調べるの上限時間の余裕（予算の時間に足す）
DEEP_GRACE_SEC = 60


async def _remember_start(
    deps: RunnerDeps, run_id: uuid.UUID, req: dict[str, Any], checkpoint_id: str | None
) -> None:
    """続きから動かし直すときも、分岐の位置（ターンの前の checkpoint）を保存できるよう覚える。"""
    if checkpoint_id is None:
        return
    async with deps.sessionmaker() as s, s.begin():
        await s.execute(
            update(Run).where(Run.id == run_id).values(request={**req, "start_checkpoint_id": checkpoint_id})
        )


async def _resumed(
    deps: RunnerDeps, sink: EventSink, turn: _Turn, run_id: uuid.UUID, count: int, nxt: tuple[str, ...]
) -> None:
    """中断の前に送ったステップを読み戻し（保存に含める）、続けたことを記録する（specs/039 R12）。"""
    try:
        entries: Any = await deps.redis.xrange(events_key(str(run_id)))
        for _id, fields in entries:
            if fields.get("type") == "step":
                step = json.loads(fields["data"])["step"]
                turn.steps[step["id"]] = step
    except Exception as e:  # 読めなくても続ける（前の記録が欠けるだけ）
        log.warning("resume_steps_unreadable", run_id=str(run_id), error=str(e)[:200])
    await _system_step(
        sink,
        turn,
        f"system-run-resumed-{count}",
        "run_resumed",
        "中断からの再開",
        f"runner の停止で中断したため、最後の checkpoint から続けた（{count} 回目。次は {'・'.join(nxt)}）",
        {"resume_count": count, "next": list(nxt), "steps_restored": len(turn.steps)},
    )


async def _record_deep_start(sink: EventSink, turn: _Turn, waited: float, budget: DeepBudget) -> None:
    """深く調べるの開始と、枠の空きを待った時間・上限を記録する（specs/039 R14・R28）。

    画面は上限（秒）から「経過 / 最大」を始めから出す。トークンの予算は従量のモデルだけ。"""
    limit: dict[str, int] = {"seconds": budget.seconds, "calls": budget.calls}
    if budget.tokens is not None:
        limit["tokens"] = budget.tokens
    await _system_step(
        sink,
        turn,
        "system-deep-queued",
        "deep_queued",
        "深く調べるの開始",
        f"同時の枠の空きを {waited:.0f} 秒待ってから始めた" if waited >= 1 else "待たずに始めた",
        {"waited_sec": round(waited, 1), "limit": limit},
    )


async def _record_crowded(
    deps: RunnerDeps, sink: EventSink, turn: _Turn, run_id: uuid.UUID, model_id: str
) -> None:
    """社内のモデルで、同じモデルの質問がほかに実行中なら数を記録する（specs/056 R7）。

    社内の推論は順に処理するので、重なると遅くなる。順番は推論サーバーの中で決まり、ここからは分からない。"""
    async with deps.sessionmaker() as s:
        others = await s.scalar(
            select(func.count())
            .select_from(Run)
            .where(Run.status == "running", Run.model_id == model_id, Run.id != run_id)
        )
    if not others:
        return
    await _system_step(
        sink,
        turn,
        "system-run-crowded",
        "run_crowded",
        "ほかの質問との重なり",
        f"同じモデルでほかに {others} 件の質問に回答中",
        {"others": others},
        # explore にすると、画面が「深く調べる」のターンと見なす
        node="understand",
    )


async def _system_step(
    sink: EventSink,
    turn: _Turn,
    sid: str,
    kind: str,
    label: str,
    summary: str,
    out: dict[str, Any],
    node: str = "explore",
) -> None:
    step = Step(
        id=sid, name="system", label=label, status="done", input={"kind": kind}, output=out, summary=summary
    ).model_dump() | {"node": node}
    turn.steps[sid] = step
    await sink.emit({"type": "step", "step": step})


class _Reasoning:
    """モデル呼び出しごとの「考えた過程」をステップとして送る（表示するかは画面の設定）。"""

    UPDATE_EVERY = 400  # 考えている途中は、この文字数ごとに送り直す

    def __init__(self, sink: EventSink, turn: _Turn, ctx: RunContext) -> None:
        self.sink, self.turn, self.ctx = sink, turn, ctx
        self.count = 0
        self.step: Step | None = None
        self.text = ""
        self.sent = 0
        self.t0 = 0.0

    async def add(self, delta: str) -> None:
        if not delta:
            return
        if self.step is None:
            self.count += 1
            self.text, self.sent, self.t0 = "", 0, time.perf_counter()
            self.step = Step(
                id=f"reasoning-{self.count}",
                name="reasoning",
                label="思考プロセス",
                status="running",
                input={"model": self.ctx.model_label} if self.ctx.model_label else {},
                node="investigate",
            )
        self.text += delta
        if self.sent == 0 or len(self.text) - self.sent >= self.UPDATE_EVERY:
            self.sent = len(self.text)
            await self._emit("running")

    async def close(self) -> None:
        if self.step is None:
            return
        await self._emit("done")
        self.step = None

    async def _emit(self, status: str) -> None:
        assert self.step is not None
        text = self.text.strip()
        step = self.step.model_copy(
            update={
                "status": status,
                "duration_ms": round((time.perf_counter() - self.t0) * 1000),
                "output": {"reasoning": text},
                "summary": f"{len(text)} 文字" if status == "done" else "思考中",
            }
        )
        d = step.model_dump()
        self.turn.steps[d["id"]] = d
        await self.sink.emit({"type": "step", "step": d})


async def _persist(
    deps: RunnerDeps,
    run_id: uuid.UUID,
    thread_id: uuid.UUID,
    message_id: uuid.UUID,
    req: dict[str, Any],
    model_id: str | None,
    status: str,
    code: str | None,
    err: str,
    answer: str,
    reason: str | None,
    turn: _Turn,
    src: dict[str, Any],
    cited: dict[int, Cited],
    ctx: RunContext,
    checkpoint_id: str | None,
    suggestions: list[str] | None = None,
) -> None:
    now = datetime.now(UTC)
    steps = list(turn.steps.values())
    async with deps.sessionmaker() as s, s.begin():
        await delete_messages_from(s, thread_id, int(req["ordinal"]))
        s.add(
            Message(
                id=message_id,
                thread_id=thread_id,
                ordinal=int(req["ordinal"]),
                query=req["query"],
                answer_text=answer,
                status=status,
                model_id=model_id,
                tokens_in=turn.tokens_in,
                tokens_out=turn.tokens_out,
                duration_ms=turn.duration_ms,
                steps=steps,
                sources=src["sources"],
                citation_map=src["citation_map"],
                no_answer_reason=reason,
                suggestions=suggestions or [],
                request={k: v for k, v in req.items() if k != "principal"},
                checkpoint_id=checkpoint_id,
                run_id=run_id,
            )
        )
        await s.flush()
        for n, c in cited.items():
            s.add(
                Citation(
                    message_id=message_id,
                    ordinal=n,
                    document_id=c.document_id,
                    chunk_id=c.item_id if c.block_type != "section" else None,
                    section_id=c.section_id,
                    document_title=c.document_name,
                    heading_path=c.heading_path,
                    snippet=c.text[:500],
                    block_type=c.block_type,
                    page=c.page,
                    score=c.score,
                )
            )
        await s.execute(update(Thread).where(Thread.id == thread_id).values(updated_at=now))
        await s.execute(
            update(Run)
            .where(Run.id == run_id)
            .values(status=status, finished_at=now, error_code=code, error=err or None)
        )
        await write_audit(
            s,
            AuditEvent(
                action="chat.run",
                resource_type="thread",
                resource_id=str(thread_id),
                result="ok" if status == "completed" else "error",
                detail={
                    "run_id": str(run_id),
                    "status": status,
                    "query_chars": len(req["query"]),
                    "tokens_in": turn.tokens_in,
                    "tokens_out": turn.tokens_out,
                    "tool_calls": ctx.stats.tool_calls,
                    "no_answer_reason": reason,
                },
            ),
            principal=ctx.principal,
        )


# --- キュー ---


def run_mode(req: dict[str, Any]) -> str:
    return "deep" if req.get("mode") == "deep" else "guided"


async def claim(session: AsyncSession, worker_id: str, kind: str | None = None) -> uuid.UUID | None:
    """待っている run を 1 つ取る。kind（guided / deep）を渡すとその種類だけ（specs/039 R14）。"""
    cond = "" if kind is None else "AND COALESCE(request->>'mode', 'guided') = :kind"
    row = await session.execute(
        text(
            f"""
            UPDATE app.runs SET status = 'running', locked_by = :w, heartbeat_at = now(), started_at = now()
            WHERE id = (
                SELECT id FROM app.runs WHERE status = 'queued' {cond} ORDER BY created_at
                FOR UPDATE SKIP LOCKED LIMIT 1
            )
            RETURNING id
            """
        ),
        {"w": worker_id, **({"kind": kind} if kind else {})},
    )
    rid = row.scalar_one_or_none()
    await session.commit()
    return rid


async def queued_deep(session: AsyncSession) -> list[uuid.UUID]:
    """枠の空きを待っている深く調べるの run（古い順）。"""
    rows = await session.execute(
        text(
            "SELECT id FROM app.runs WHERE status = 'queued' AND request->>'mode' = 'deep'"
            " ORDER BY created_at"
        )
    )
    return [r[0] for r in rows.all()]


async def reap_stale(deps: RunnerDeps, stale: timedelta, *, resume_max: int = 3) -> int:
    """心拍の途絶えた run を failed にし、待っている利用者に知らせる（R2）。

    深く調べるの run は、resume_max 回までは待ちに戻し、
    次に取った runner が最後の checkpoint から続ける（039 R12）。
    """
    resumed: list[uuid.UUID] = []
    async with deps.sessionmaker() as s, s.begin():
        cut = datetime.now(UTC) - stale
        lost = (
            await s.execute(
                select(Run.id, Run.request)
                .where(Run.status == "running", Run.heartbeat_at < cut)
                .with_for_update(skip_locked=True)
            )
        ).all()
        for rid, req in lost:
            req = dict(req or {})
            if run_mode(req) == "deep" and int(req.get("resume_count", 0)) < resume_max:
                req["resume_count"] = int(req.get("resume_count", 0)) + 1
                await s.execute(
                    update(Run)
                    .where(Run.id == rid)
                    .values(status="queued", locked_by=None, heartbeat_at=None, request=req)
                )
                resumed.append(rid)
        failed = [rid for rid, _ in lost if rid not in resumed]
        if failed:
            await s.execute(
                update(Run)
                .where(Run.id.in_(failed))
                .values(status="failed", error_code="runner_lost", finished_at=datetime.now(UTC))
            )
        if resumed:
            await s.execute(text("SELECT pg_notify(:ch, :id)"), {"ch": RUNS_CHANNEL, "id": str(resumed[0])})
    rows = failed
    for rid in rows:
        sink = EventSink(deps.redis, str(rid), ttl_sec=deps.events_ttl_sec)
        await sink.emit(
            {
                "type": "run.failed",
                "code": "runner_lost",
                "message": "回答の生成が中断されました。もう一度お試しください。",
            }
        )
    return len(rows) + len(resumed)


class Runner:
    def __init__(
        self,
        deps: RunnerDeps,
        *,
        database_url: str,
        concurrency: int = 8,
        heartbeat_sec: float = 10.0,
        stale_sec: float = 60.0,
        deep_concurrency: int = 2,
        deep_resume_max: int = 3,
    ) -> None:
        self.deps = deps
        self.database_url = database_url
        self.concurrency = concurrency
        # 深く調べるは別の枠（通常の質問を待たせない。specs/039 R14）
        self.deep_concurrency = deep_concurrency
        self.deep_resume_max = deep_resume_max
        self.deep: set[uuid.UUID] = set()
        # 待っている深く調べるの run に知らせた順番（変わったときだけ送る）
        self.queued_pos: dict[uuid.UUID, int] = {}
        self.heartbeat = heartbeat_sec
        self.stale = timedelta(seconds=stale_sec)
        self.worker_id = f"{socket.gethostname()}:{os.getpid()}:{uuid.uuid4().hex[:6]}"
        self.running: dict[uuid.UUID, asyncio.Task[str]] = {}
        # 完了を送り、続けて聞く候補を作っている run（同時実行の枠に数えない。specs/028 T26）
        self.trailing: dict[uuid.UUID, asyncio.Task[str]] = {}
        self._wake = asyncio.Event()

    async def _run_one(self, run_id: uuid.UUID) -> str:
        task = asyncio.current_task()
        assert task is not None
        inner = asyncio.create_task(execute_run(self.deps, run_id, on_answered=lambda: self._settle(run_id)))

        async def watch() -> None:
            last_beat = time.monotonic()
            while not inner.done():
                await asyncio.sleep(self.deps.cancel_poll_sec)
                if await is_cancelled(self.deps.redis, str(run_id)):
                    inner.cancel()
                    return
                if time.monotonic() - last_beat >= self.heartbeat:
                    last_beat = time.monotonic()
                    async with self.deps.sessionmaker() as s, s.begin():
                        await s.execute(
                            update(Run).where(Run.id == run_id).values(heartbeat_at=datetime.now(UTC))
                        )

        watcher = asyncio.create_task(watch())
        try:
            # execute_run は取消を自分で受け止めて保存まで行う。停止時も実行中の run は最後まで保存させる
            return await asyncio.shield(inner)
        finally:
            watcher.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await watcher

    def _settle(self, rid: uuid.UUID) -> None:
        """完了を送った run を枠から外し（候補の作成は続く）、次の run を claim させる。"""
        task = self.running.pop(rid, None)
        if task is not None and not task.done():
            self.trailing[rid] = task
        self._wake.set()

    def _forget(self, rid: uuid.UUID) -> Callable[[asyncio.Task[str]], None]:
        def cb(_t: asyncio.Task[str]) -> None:
            self.running.pop(rid, None)
            self.trailing.pop(rid, None)
            self.deep.discard(rid)
            self._wake.set()

        return cb

    def _start(self, rid: uuid.UUID) -> None:
        t = asyncio.create_task(self._run_one(rid))
        self.running[rid] = t
        t.add_done_callback(self._forget(rid))

    async def tick(self) -> int:
        """通常の質問を先に取り、深く調べるは別の枠に空きがあるときだけ取る（specs/039 R14）。"""
        started = 0
        while len(self.running) - len(self.deep & self.running.keys()) < self.concurrency:
            async with self.deps.sessionmaker() as s:
                rid = await claim(s, self.worker_id, "guided")
            if rid is None:
                break
            self._start(rid)
            started += 1
        while len(self.deep) < self.deep_concurrency:
            async with self.deps.sessionmaker() as s:
                rid = await claim(s, self.worker_id, "deep")
            if rid is None:
                break
            self.deep.add(rid)
            self.queued_pos.pop(rid, None)
            self._start(rid)
            started += 1
        await self._announce_queue()
        return started

    async def _announce_queue(self) -> None:
        """枠を待っている深く調べるの run に順番を知らせる（変わったときだけ）。"""
        async with self.deps.sessionmaker() as s:
            waiting = await queued_deep(s)
        for pos, rid in enumerate(waiting, start=1):
            if self.queued_pos.get(rid) != pos:
                self.queued_pos[rid] = pos
                sink = EventSink(self.deps.redis, str(rid), ttl_sec=self.deps.events_ttl_sec)
                await sink.emit({"type": "run.queued", "position": pos})
        for rid in set(self.queued_pos) - set(waiting):
            self.queued_pos.pop(rid, None)

    async def _listen(self, stop: asyncio.Event) -> None:
        import psycopg

        url = self.database_url.replace("postgresql+psycopg://", "postgresql://", 1)
        while not stop.is_set():
            try:
                async with await psycopg.AsyncConnection.connect(url, autocommit=True) as conn:
                    await conn.execute(f"LISTEN {RUNS_CHANNEL}")
                    async for _n in conn.notifies():
                        self._wake.set()
                        if stop.is_set():
                            return
            except Exception as e:
                log.warning("listen_failed", error=str(e)[:200])
                await asyncio.sleep(2)

    async def run(self, stop: asyncio.Event) -> None:
        listener = asyncio.create_task(self._listen(stop))
        last_reap = 0.0
        try:
            while not stop.is_set():
                if time.monotonic() - last_reap > self.heartbeat:
                    last_reap = time.monotonic()
                    await reap_stale(self.deps, self.stale, resume_max=self.deep_resume_max)
                await self.tick()
                self._wake.clear()
                with contextlib.suppress(TimeoutError):
                    await asyncio.wait_for(self._wake.wait(), timeout=1.0)
        finally:
            listener.cancel()
            tasks = [*self.running.values(), *self.trailing.values()]
            if tasks:
                log.info("waiting_running_runs", count=len(self.running), trailing=len(self.trailing))
                await asyncio.gather(*tasks, return_exceptions=True)


async def main() -> None:
    import signal

    from qdrant_client import AsyncQdrantClient

    from arag.agent.adapters.checkpoint import open_checkpointer
    from arag.agent.catalog import load_catalog
    from arag.db.engine import make_engine, make_sessionmaker
    from arag.inference import build_query_image_reader
    from arag.logging import configure_logging
    from arag.search.service import build_search_deps, search
    from arag.settings import Settings
    from arag.storage import LocalStorage

    settings = Settings()
    configure_logging(settings.log_level)
    engine = make_engine(settings.database_url)
    sm = make_sessionmaker(engine)
    redis = redis_client(settings.redis_url)
    qdrant = AsyncQdrantClient(url=settings.qdrant_url)
    sdeps = build_search_deps(settings, qdrant)

    async def search_fn(p: Principal, r: Any) -> Any:
        async with sm() as s:
            return await search(s, sdeps, p, r)

    async def resolve(model_id: str | None) -> ResolvedModels:
        # 画面での目録・鍵の変更を次の実行から効かせる（specs/013-llm-keys R5）
        async with sm() as s:
            catalog = await load_catalog(s, settings)
        spec = catalog.resolve(model_id)
        util = catalog.resolve(settings.utility_model).build() if settings.utility_model else None
        fb = catalog.fallback(spec.id)
        return ResolvedModels(
            id=spec.id,
            model=spec.build(),
            utility=util,
            fallback=fb.build() if fb else None,
            label=spec.label,
            fallback_label=fb.label if fb else "",
            utility_label=settings.utility_model,
            metered=spec.metered,
        )

    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(sig, stop.set)
    async with open_checkpointer(settings.database_url) as saver:
        deps = RunnerDeps(
            sessionmaker=sm,
            redis=redis,
            checkpointer=saver,
            search=search_fn,
            resolve_models=resolve,
            events_ttl_sec=settings.run_events_ttl_sec,
            storage=LocalStorage(settings.storage_dir),
            image_reader=build_query_image_reader(settings),
            followups_timeout_sec=settings.followups_timeout_sec,
            citation_prune=settings.citation_prune,
            summarize_at_tokens=settings.summarize_at_tokens,
            grounded_values=settings.grounded_values,
            today=date.fromisoformat(settings.today) if settings.today else None,
            deep_budget=DeepBudget.clamped(
                tokens=settings.deep_budget_tokens,
                seconds=settings.deep_budget_seconds,
                calls=settings.deep_budget_calls,
            ),
            mcp=McpDeps(
                identity_key=settings.mcp_identity_key.get_secret_value(),
                box=SecretBox.from_setting(settings.secret_key.get_secret_value()),
                timeout_sec=settings.mcp_timeout_sec,
                max_calls=settings.mcp_max_calls,
                max_parallel=settings.mcp_max_parallel,
                deep_max_calls=settings.deep_mcp_max_calls,
                max_rows=settings.mcp_max_rows,
                max_chars=settings.mcp_max_chars,
                # 死活の確認の結果を api と共有する（入力欄の接続の状態。specs/033 R19）
                health=HealthCache(sink=lambda name, reason, ms: put_health(redis, name, reason, ms)),
            ),
        )
        runner = Runner(
            deps,
            database_url=settings.database_url,
            concurrency=settings.run_concurrency,
            heartbeat_sec=settings.run_heartbeat_sec,
            stale_sec=settings.run_stale_sec,
            deep_concurrency=settings.deep_concurrency,
            deep_resume_max=settings.deep_resume_max,
        )
        log.info("runner_started", worker=runner.worker_id)
        await runner.run(stop)
    await redis.aclose()
    await qdrant.close()
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
