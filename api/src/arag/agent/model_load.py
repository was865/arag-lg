"""会話のモデルの読み込みの待ち（`model_load`）と、応答のモデル名の食い違い（`model_mismatch`）の記録。

specs/041 R9・R10。

入口（llama-swap）は頼まれたモデルを読み込むまで要求を止めて待たせる。そのまま呼ぶと、待ち時間がモデルの応答の時間に
紛れ、補助モデルの呼び出しは時間切れで落ちる。そこで呼ぶ前に入口に尋ね、載っていなければ読み込みを頼んで済むまで待ち、
その間を「モデルを読み込み中」のステップとして送る。入口でない口（vLLM・外部 API）では何もしない。
"""

import time
from typing import Any

from langchain_core.messages import AIMessage

from arag import model_entry
from arag.agent.context import RunContext
from arag.agent.steps import Step, StepClock, record_system

LOAD_KIND = "model_load"
MISMATCH_KIND = "model_mismatch"


async def ensure_loaded(ctx: RunContext, emit: Any, model: Any) -> None:
    """モデルが入口に載っていなければ読み込みを頼み、待った時間を記録する。読み込みの失敗は記録して先へ進む
    （続く呼び出しが失敗として扱われ、モデルの切り替えか run の失敗になる）。"""
    t = model_entry.target_of(model)
    if t is None:
        return
    loaded = await model_entry.running(t)
    if loaded is None or loaded.state == "ready":
        return
    ctx.stats.model_loads += 1
    clock = StepClock(
        emit,
        Step(
            id=f"system-model-load-{ctx.stats.model_loads}",
            name="system",
            label="モデルの読み込み",
            status="running",
            input={"kind": LOAD_KIND, "model": t.name},
            summary=f"モデルを読み込み中（{t.name}）",
        ),
    )
    out: dict[str, Any] = {"state_before": loaded.state or "not_loaded", "loaded_before": loaded.others}
    try:
        await model_entry.load(t)
    except Exception as e:
        reason = f"{type(e).__name__}: {e}"[:300]
        clock.done(f"{t.name} の読み込みに失敗した", out | {"error": reason}, error=True)
        return
    waited = time.perf_counter() - clock.t0
    clock.done(f"{t.name} の読み込みを {waited:.1f} 秒待った", out | {"waited_ms": round(waited * 1000)})


def requested_name(model: Any) -> str | None:
    """頼んだモデルの名前（ChatOpenAI は model_name、ほかは model）。"""
    for key in ("model_name", "model"):
        v = getattr(model, key, None)
        if isinstance(v, str) and v:
            return v
    return None


def check_served(ctx: RunContext, emit: Any, model: Any, msg: Any) -> None:
    """応答が返したモデルの名前が頼んだ名前と違えば記録する（run の中で同じ組は 1 度）。

    版の付いた名前（gpt-4o → gpt-4o-2024-08-06）は同じと見なす。
    """
    if not isinstance(msg, AIMessage):
        return
    served = msg.response_metadata.get("model_name")
    asked = requested_name(model)
    if not isinstance(served, str) or not served or not asked:
        return
    if served == asked or served.startswith(asked):
        return
    if (asked, served) in ctx.stats.model_mismatches:
        return
    ctx.stats.model_mismatches.add((asked, served))
    record_system(
        emit,
        f"system-model-mismatch-{len(ctx.stats.model_mismatches)}",
        MISMATCH_KIND,
        "モデル名の食い違い",
        f"{asked} を頼んだが、応答は {served} が返した",
        input={"requested": asked},
        output={"served": served},
    )
