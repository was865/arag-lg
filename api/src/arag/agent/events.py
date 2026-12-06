"""run のイベント（SSE の契約。specs/005-agent R10）。OpenAPI に出して TS 型を生成する。"""

from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, TypeAdapter

from arag.agent.steps import Step

NoAnswerReason = Literal[
    "no_sources",
    "no_relevant_sources",
    "step_budget_exhausted",
    "tool_failed",
    "generation_failed",
    "empty_generation",
    # 深く調べるの予算を使い切った（specs/039 R6）
    "budget",
]


class CitationRef(BaseModel):
    source_id: str
    section_id: str


class RecordView(BaseModel):
    """社内システムの結果（specs/032 R20）。行は出典パネルに出す分だけ。"""

    system: str
    server: str
    tool: str
    args: dict[str, Any]
    fetched_at: str
    basis: str = ""
    title: str = ""
    columns: list[str]
    rows: list[list[Any]]
    total: int
    truncated: bool = False
    restricted: list[str] = []
    note: str | None = None


class FigureRef(BaseModel):
    """出典の箇所に添える原図（specs/044 R3）。画像は /v1/documents/{id}/assets/{name}。"""

    name: str
    caption: str = ""


class SourceSection(BaseModel):
    id: str
    n: int
    heading: str
    body: str
    block_type: str
    page: int | None = None
    record: RecordView | None = None
    figures: list[FigureRef] = []


class SourceView(BaseModel):
    id: str
    title: str
    sections: list[SourceSection]
    score: float | None = None
    # 社内システムの出典なら "system"（specs/032）。文書は無し
    kind: Literal["system"] | None = None


class RunStarted(BaseModel):
    type: Literal["run.started"] = "run.started"
    run_id: str
    thread_id: str
    message_id: str
    model_id: str


class StepEvent(BaseModel):
    type: Literal["step"] = "step"
    step: Step


class AnswerDelta(BaseModel):
    type: Literal["answer.delta"] = "answer.delta"
    text: str


class AnswerReset(BaseModel):
    type: Literal["answer.reset"] = "answer.reset"


class SourcesEvent(BaseModel):
    type: Literal["sources"] = "sources"
    citation_map: dict[str, CitationRef]
    sources: list[SourceView]


class RunCompleted(BaseModel):
    type: Literal["run.completed"] = "run.completed"
    message_id: str
    answer: str
    tokens_in: int
    tokens_out: int
    duration_ms: int
    no_answer_reason: NoAnswerReason | None = None
    citation_map: dict[str, CitationRef]
    sources: list[SourceView]
    # 続けて聞く質問の候補。完了の後に `followups` で届ける（specs/028 T24）ので、ここは空
    suggestions: list[str] = []
    # true なら、この後に `followups` が届く（ストリームはそこで閉じる）。false ならここで閉じる
    followups_pending: bool = False
    # 「深く調べる」の勧め（specs/039 R3・R4）。suggest: 回答の上・fallback: 回答の下
    deep_offer: Literal["suggest", "fallback"] | None = None


class FollowupsEvent(BaseModel):
    """続けて聞く質問の候補（specs/028 T24）。run.completed の後に届き、ストリームはここで閉じる。"""

    type: Literal["followups"] = "followups"
    message_id: str
    suggestions: list[str] = []


class RunFailed(BaseModel):
    type: Literal["run.failed"] = "run.failed"
    code: str
    message: str


class RunQueued(BaseModel):
    """深く調べるの実行が、同時の枠の空きを待っている（specs/039 R14）。position は 1 から。"""

    type: Literal["run.queued"] = "run.queued"
    position: int


class RunCancelled(BaseModel):
    type: Literal["run.cancelled"] = "run.cancelled"
    message_id: str


RunEvent = Annotated[
    RunStarted
    | StepEvent
    | AnswerDelta
    | AnswerReset
    | SourcesEvent
    | RunCompleted
    | FollowupsEvent
    | RunFailed
    | RunCancelled
    | RunQueued,
    Field(discriminator="type"),
]
RUN_EVENT = TypeAdapter(RunEvent)
TERMINAL = frozenset({"run.completed", "run.failed", "run.cancelled"})


def closes_stream(typ: str, ev: dict[str, Any]) -> bool:
    """このイベントでストリームを閉じるか。

    候補を後から送る完了（followups_pending）は閉じず、followups で閉じる（specs/028 T24）。
    """
    if typ == "followups":
        return True
    return typ in TERMINAL and not ev.get("followups_pending")
