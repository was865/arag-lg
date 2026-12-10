"""エージェントの組み立て（specs/005-agent design §3、specs/029）。

外側の agent graph（`flow.build_graph`）に、調査のサブグラフ（create_agent）を入れて返す。
ストリームは `subgraphs=True` で受ける（サブグラフの中のステップと本文の断片を受けるため）。
"""

from typing import Any

from langchain_core.language_models import BaseChatModel
from langchain_core.tools import BaseTool
from langgraph.checkpoint.base import BaseCheckpointSaver

from arag.agent.explore import build_explore
from arag.agent.flow import build_graph, build_investigate


def build_agent(
    model: BaseChatModel,
    *,
    utility: BaseChatModel | None = None,
    fallback: BaseChatModel | None = None,
    model_label: str = "会話モデル",
    fallback_label: str = "代替モデル",
    checkpointer: BaseCheckpointSaver[Any] | None = None,
    summarize_at_tokens: int = 24_000,
    extra_tools: list[BaseTool] | None = None,
) -> Any:
    """extra_tools は社内システム（MCP）のツール（specs/032）。利用者ごとの絞り込みは middleware が行う。"""
    common: dict[str, Any] = {
        "utility": utility,
        "fallback": fallback,
        "model_label": model_label,
        "fallback_label": fallback_label,
        "extra_tools": extra_tools,
    }
    # 要約の閾値は導く流れも深く調べるも同じ（概算のトークン。日本語は実際より少なく数えるので、
    # 文脈 128k のモデルでも 2 倍にはしない。specs/045 R9）
    investigate = build_investigate(model, summarize_at_tokens=summarize_at_tokens, **common)
    explore = build_explore(model, summarize_at_tokens=summarize_at_tokens, **common)
    return build_graph(investigate, explore, checkpointer=checkpointer)
