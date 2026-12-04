"""深く調べるだけで使うツール（specs/039 R7〜R10）。"""

from typing import Any, Literal

from langchain.tools import ToolRuntime, tool
from langchain_core.messages import ToolMessage
from langgraph.types import Command
from pydantic import BaseModel, Field

from arag.agent.context import RunContext
from arag.agent.domain import notes as note_rules
from arag.agent.domain import plan as plan_rules
from arag.agent.ops import op_compare_documents, op_grep_sections, op_list_filtered

Runtime = ToolRuntime[RunContext]


class PlanItem(BaseModel):
    text: str = Field(description="調べる項目（短く）")
    status: Literal["todo", "doing", "done", "dropped"] = Field(
        default="todo", description="todo: まだ / doing: 調べている / done: 済み / dropped: やめた"
    )
    note: str = Field(default="", description="dropped にした理由（例: 権限が無く見られない）。短く")


@tool
def update_plan(items: list[PlanItem], runtime: Runtime) -> Command[Any]:
    """調べる計画を立てる・直す。今の計画をまるごと渡す（前の計画は置き換わる）。

    調べ始める前に項目を並べ、調べ終えた項目は done、やめた項目は dropped にして理由を note に書き、渡し直す。
    項目は調べることだけにする（「回答を書く」「報告書にまとめる」は入れない）。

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


@tool
def read_note(ref: str, runtime: Runtime, start: int = 0, length: int = note_rules.READ_LENGTH) -> str:
    """退避した長いツールの結果（note:1 など）を読み直す。

    Args:
        ref: 退避の参照（例 "note:1"）
        start: 読み始める位置（字）
        length: 読む長さ（字。既定 4000）
    """
    notes = (runtime.state or {}).get("notes") or {}
    return note_rules.read(notes, ref, start, length)


@tool(response_format="content_and_artifact")
async def compare_documents(a: str, b: str, runtime: Runtime) -> tuple[str, dict[str, Any]]:
    """2 つの文書（版の違う手順書など）の章を見出しで突き合わせる。

    増えた・消えた・変わった章と、変わった行を返す。

    Args:
        a: 前の文書（文書名・文書 ID・出典番号）
        b: 後の文書（文書名・文書 ID・出典番号）
    """
    out = await op_compare_documents(runtime.context, a, b)
    return out.text, out.artifact()


@tool(response_format="content_and_artifact")
async def grep_sections(
    pattern: str, runtime: Runtime, document_ids: list[str] | None = None
) -> tuple[str, dict[str, Any]]:
    """範囲の文書の本文を正規表現で探し、当てはまる章を漏れなく挙げる（網羅の列挙に使う。100 件まで）。

    型番・条項番号・用語が出てくる箇所を全部集めたいときに使う（意味で探すときは search）。

    Args:
        pattern: 正規表現（大文字小文字は区別しない。200 字まで。例 "SK-?300"、"保存期間|保管期間"）
        document_ids: 文書を絞るときの文書 ID か出典番号
    """
    out = await op_grep_sections(runtime.context, pattern, document_ids)
    return out.text, out.artifact()


@tool(response_format="content_and_artifact")
async def list_documents(
    runtime: Runtime,
    query: str | None = None,
    kind: str | None = None,
    registered_after: str | None = None,
    folder: str | None = None,
) -> tuple[str, dict[str, Any]]:
    """検索範囲の文書の一覧（名前・ID・ページ数・登録日）。名前・形式・登録日・フォルダで絞れる。

    関わる文書を洗い出すときに使う（文書名しか見ないので、内容は search・grep_sections で探す）。

    Args:
        query: 文書名の一部
        kind: 形式（拡張子。例 "pdf"、"docx"、"xlsx"、"pptx"）
        registered_after: この日以降に登録した文書（例 "2026-10-01"）
        folder: フォルダ名の一部
    """
    out = await op_list_filtered(runtime.context, query, kind, registered_after, folder)
    return out.text, out.artifact()


EXPLORE_TOOLS = [update_plan, read_note, compare_documents, grep_sections]
# 導く流れの list_documents を、絞り込みのある版に替える（導く流れのツールの説明は変えない）
EXPLORE_LIST = list_documents
# 退避しないツール（読み直し・計画・聞き返しの結果を退避すると読めなくなる）
NOT_NOTED = {"read_note", "update_plan", "ask_user", "calculate"}
