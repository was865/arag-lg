"""深く調べるだけで使うツール（specs/039 R7〜R10）。"""

from typing import Any, Literal

from langchain.tools import ToolRuntime, tool
from langchain_core.messages import ToolMessage
from langgraph.types import Command
from pydantic import BaseModel, Field

from arag.agent.context import RunContext
from arag.agent.domain import plan as plan_rules

Runtime = ToolRuntime[RunContext]


class PlanItem(BaseModel):
    text: str = Field(description="調べる項目（短く）")
    status: Literal["todo", "doing", "done", "dropped"] = Field(
        default="todo", description="todo: まだ / doing: 調べている / done: 済み / dropped: やめた"
    )


@tool
def update_plan(items: list[PlanItem], runtime: Runtime) -> Command[Any]:
    """調べる計画を立てる・直す。今の計画をまるごと渡す（前の計画は置き換わる）。

    調べ始める前に項目を並べ、調べ終えた項目は done、やめた項目は dropped にして渡し直す。

    Args:
        items: 計画の項目（上から順に。20 個まで）
    """
    before = list((runtime.state or {}).get("plan") or [])
    after = plan_rules.normalize([i.model_dump() if isinstance(i, BaseModel) else dict(i) for i in items])
    d = plan_rules.diff(before, after)
    c = plan_rules.counts(after)
    cid = runtime.tool_call_id or ""
    # 記録（ステップの出力）に、今の計画と前との差を出す（specs/039 R7・R16）
    runtime.context.tool_extras[cid] = {
        "plan": after,
        "diff": d,
        "summary": f"計画 {len(after)} 項目（済み {c['done']}・調べ中 {c['doing']}・まだ {c['todo']}）",
    }
    text = f"計画を更新しました（{len(after)} 項目、済み {c['done']}）。\n{plan_rules.render(after)}"
    return Command(
        update={"plan": after, "messages": [ToolMessage(content=text, tool_call_id=cid, name="update_plan")]}
    )


EXPLORE_TOOLS = [update_plan]
