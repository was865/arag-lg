"""回答を書いた後の計画の締め（specs/039 R26）。

小さいモデルは調べ終えた項目を「済み」に直さないまま回答を書くことがある。回答はそのまま残し、
済んでいない項目と、この調査で呼んだツールの記録を補助モデルに渡して、実際に調べた項目だけを済みにする。
システムが推し量って済みにはしない（判断はモデル。判断と理由は記録に残す）。
"""

import asyncio
import json
import time
from dataclasses import dataclass, field
from typing import Any

from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, AnyMessage, HumanMessage, SystemMessage, ToolMessage
from langgraph.constants import TAG_NOSTREAM

from arag.agent.domain import plan as plan_rules
from arag.prompts import load_prompt

TIMEOUT_SEC = 20.0
RESULT_CHARS = 200
MAX_LINES = 40


@dataclass(slots=True)
class PlanClose:
    done: list[int] | None  # 読めなければ None（計画は変えない）
    why: str = ""
    raw: str = ""
    error: str = ""
    ms: int = 0
    calls: list[str] = field(default_factory=list)


def tool_lines(msgs: list[AnyMessage]) -> list[str]:
    """この調査で呼んだツールと結果の冒頭（計画のツールは除く）。"""
    results = {m.tool_call_id: m.text for m in msgs if isinstance(m, ToolMessage)}
    lines: list[str] = []
    for m in msgs:
        if not isinstance(m, AIMessage):
            continue
        for tc in m.tool_calls:
            if tc["name"] == "update_plan":
                continue
            args = json.dumps(tc.get("args") or {}, ensure_ascii=False)[:160]
            got = " ".join((results.get(tc.get("id") or "") or "（結果なし）").split())[:RESULT_CHARS]
            lines.append(f"- {tc['name']}({args}) → {got}")
    return lines[-MAX_LINES:]


async def close_plan(
    model: BaseChatModel, question: str, left: list[dict[str, Any]], msgs: list[AnyMessage]
) -> PlanClose:
    calls = tool_lines(msgs)
    items = "\n".join(f"{it['id']}. {it['text']}" for it in left)
    body = (
        f"質問:\n{question.strip()}\n\n済みになっていない項目:\n{items}\n\n"
        f"呼んだツールと結果の冒頭:\n{chr(10).join(calls) or '（なし）'}"
    )
    t0 = time.perf_counter()
    try:
        out = await asyncio.wait_for(
            model.ainvoke(
                [SystemMessage(load_prompt("plan_close")), HumanMessage(body)],
                # model のノードの中で呼ぶので、回答の本文として流さない
                config={"tags": [TAG_NOSTREAM]},
            ),
            timeout=TIMEOUT_SEC,
        )
    except Exception as e:
        ms = round((time.perf_counter() - t0) * 1000)
        return PlanClose(None, error=f"{type(e).__name__}: {e}"[:200], ms=ms, calls=calls)
    ms = round((time.perf_counter() - t0) * 1000)
    done = plan_rules.parse_close(out.text)
    why = ""
    try:
        data = json.loads(out.text[out.text.index("{") : out.text.rindex("}") + 1])
        why = str(data.get("why") or "")[:300] if isinstance(data, dict) else ""
    except ValueError:
        pass
    ids = {it["id"] for it in left}
    return PlanClose(
        None if done is None else [n for n in done if n in ids],
        why=why,
        raw=out.text[:500],
        error="" if done is not None else "JSON を読めない",
        ms=ms,
        calls=calls,
    )
