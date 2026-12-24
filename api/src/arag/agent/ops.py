"""ツールの中身（specs/005-agent R14〜R17）。@tool の包みは tools.py。

どの関数も利用者の閲覧範囲と run の検索範囲（RunContext）の中だけを見る。
"""

import re
import time
import unicodedata
import uuid
from dataclasses import replace
from typing import Any, NamedTuple

from langchain_core.messages import HumanMessage, SystemMessage

from arag.agent.context import Emit, RunContext
from arag.agent.documents import Listing
from arag.agent.domain.citations import format_material, wrap_material
from arag.agent.domain.table import (
    EXAMPLES,
    Table,
    TableError,
    describe_tables,
    error_hint,
    merge_parts,
    parse_tables,
    run_query,
)
from arag.agent.domain.table import render as render_table
from arag.agent.domain.table import summarize as summarize_table
from arag.agent.domain.tool_output import ToolOutput
from arag.agent.model_load import ensure_loaded
from arag.agent.steps import Step, StepClock, record_system
from arag.db.models import Document, Section
from arag.logging import get_logger
from arag.prompts import load_prompt
from arag.search.hooks import candidates_hook, stage_hook
from arag.search.schemas import SearchHit, SearchRequest, SearchResult

log = get_logger("arag.agent.ops")

LIST_MAX = 50
OUTLINE_MAX = 200
# 長い文書の章立ては先頭と末尾を出し、間は start で読む（specs/031 R1）
OUTLINE_HEAD = 120
OUTLINE_TAIL = 60
# 省略したことを示す語（モデルへの案内。確認は ToolOutput.omitted で判断する。specs/031 R5・037 R6）
OUTLINE_OMITTED = "…（中略: "
DOC_OMITTED = "（長いため先頭の "
SECTION_MAX_CHARS = 6000
# read_document が 1 回で渡す本文の上限（文字）。超えた分は get_outline / read_section で続きを読む
DOC_READ_MAX_CHARS = 12000
_UUID = re.compile(r"[0-9a-fA-F-]{32,36}")


def _uuids(values: list[str] | None) -> list[uuid.UUID]:
    out: list[uuid.UUID] = []
    for v in values or []:
        try:
            out.append(uuid.UUID(str(v).strip()))
        except ValueError:
            continue
    return out


def _ref_number(ref: str) -> int | None:
    m = re.fullmatch(r"\s*\[?\s*(\d{1,4})\s*\]?\s*", ref)
    return int(m.group(1)) if m else None


def _doc_ids_for_search(ctx: RunContext, refs: list[str] | None) -> tuple[list[uuid.UUID] | None, list[str]]:
    """モデルが指定した文書（ID または出典番号）を run の範囲と重ねる。解決できなかった指定も返す。

    出典番号はターンごとに振るので、前のターンの番号を渡されることがある。全部解決できなければ絞らない。
    """
    if not refs:
        return ctx.document_ids, []
    ids: list[uuid.UUID] = []
    unknown: list[str] = []
    for r in refs:
        n = _ref_number(r)
        c = ctx.registry.get(n) if n is not None else None
        if c is not None:
            ids.append(c.document_id)
        elif found := _uuids([r]):
            ids.extend(found)
        else:
            unknown.append(r)
    if not ids:
        return ctx.document_ids, unknown
    if ctx.document_ids is not None:
        allowed = set(ctx.document_ids)
        ids = [i for i in ids if i in allowed]
    return ids, unknown


def _render_hits(ctx: RunContext, query: str, hits: list[SearchHit]) -> str:
    if not hits:
        return (
            f"検索「{query}」に一致する資料は見つかりませんでした。"
            "別の言い方・正式名称・型番や条項番号で検索するか、list_documents で文書を確かめてください。"
        )
    parts = [f"検索「{query}」の結果 {len(hits)} 件（[n] が出典番号）:"]
    for h in hits:
        n = ctx.registry.add_hit(h)
        c = ctx.registry.get(n)
        assert c is not None
        parts.append(format_material(n, c))
    return "\n\n".join(parts)


# 検索結果のどれも関連度が低いときの前置き
LOW_RELEVANCE_NOTE = "注意: どの資料も質問との関連度が低い"


# キーワード検索が 0 件で意味検索に切り替えたときの前置き
KEYWORD_FALLBACK_NOTE = "注意: 語をすべて含む資料が無かったため、意味の近い資料を示します。"
# 型番・番号だけに絞って見つかったときの前置き（後ろに語の説明が続く）
KEYWORD_RELAX_NOTE = "注意: すべての語を含む資料が無かったため、型番・番号だけで探しました。"

# 型番・条項番号などの「そのまま出るはずの語」（数字を含む・英大文字の略語）
_CODE = re.compile(r"\d|^[A-Z][A-Z0-9_.\-]+$")


def code_terms(terms: list[str]) -> list[str]:
    return [t for t in terms if _CODE.search(t)]


def diversify(hits: list[SearchHit], *, k: int, per_document: int) -> list[SearchHit]:
    """スコア順のまま、1 文書 per_document 件までで k 件選ぶ。足りなければ残りから順に埋める。"""
    if per_document <= 0:
        return hits[:k]
    count: dict[Any, int] = {}
    picked: list[SearchHit] = []
    rest: list[SearchHit] = []
    for h in hits:
        if len(picked) < k and count.get(h.document_id, 0) < per_document:
            count[h.document_id] = count.get(h.document_id, 0) + 1
            picked.append(h)
        else:
            rest.append(h)
    chosen = {id(h) for h in picked + rest[: k - len(picked)]}
    return [h for h in hits if id(h) in chosen]


async def _run_search(ctx: RunContext, req: SearchRequest) -> SearchResult:
    """検索して、1 文書に偏らないよう top_k 件に絞る（多めに取ってから選ぶ）。"""
    k, per = req.top_k, ctx.cfg.per_document
    if per > 0:
        req = req.model_copy(update={"top_k": min(k * 2, req.candidate_k)})
    res = await ctx.search(ctx.principal, req)
    if per > 0:
        hits = diversify(res.hits, k=k, per_document=per)
        shown = {h.document_id for h in hits}
        old = [o for o in res.old_versions if o.current_id in shown]
        res = res.model_copy(update={"hits": hits, "old_versions": old})
    return res


def _hits_output(res: SearchResult) -> dict[str, Any]:
    old = [{"title": o.document_name, "current": o.current_name} for o in res.old_versions]
    return {
        "hits": [
            {"title": h.document_name, "heading": h.heading_path, "score": round(h.score, 3)}
            for h in res.hits
        ],
        "degraded": res.degraded,
        "stages": [s.model_dump() for s in res.trace.stages],
        # 検索の対象から外した旧版（specs/057 R8）
        **({"old_versions": old} if old else {}),
    }


def _old_versions_note(res: SearchResult) -> str:
    """旧版があることと、その読み方。旧版の値を今の値として答えないよう、別の版だと分かる言い方にする。"""
    if not res.old_versions:
        return ""
    names = "、".join(
        f"「{o.document_name}」（ID: {o.document_id}。改訂版は「{o.current_name}」）"
        for o in res.old_versions
    )
    return (
        f"\n\n注意: 次の旧版は検索の対象から外しています: {names}。"
        "質問が旧版の内容や版の違いを尋ねているときだけ、search の document_ids に ID を指定して読むこと。"
    )


def _best(res: SearchResult) -> float:
    return max((h.score for h in res.hits), default=0.0)


_MODE_NAME = {"hybrid": "ハイブリッド（dense + sparse）", "dense": "dense のみ", "keyword": "sparse のみ"}


class StageEmitter:
    """検索の内部の段（embedding → 候補 → 絞り込み → rerank）を、終わった順に子ステップとして送る。

    `search.service.stage_hook` に `on_stage` を掛けて使う。
    rerank は検索が終わってから、残った上位を足して送り直す。
    """

    def __init__(
        self, emit: Emit, parent_id: str, step_id: str, query: str, *, mode: str, candidate_k: int
    ) -> None:
        self.emit, self.parent_id, self.step_id, self.query = emit, parent_id, step_id, query
        self.mode, self.candidate_k = mode, candidate_k
        self.seen: dict[str, Any] = {}
        self.cands: list[dict[str, Any]] = []

    def _put(
        self,
        name: str,
        label: str,
        summary: str,
        took: int,
        inp: dict[str, Any],
        out: dict[str, Any] | None = None,
    ) -> None:
        step = Step(
            id=f"{self.step_id}:{name}",
            name=name,
            parent_id=self.parent_id,
            label=label,
            status="done",
            duration_ms=took,
            input=inp,
            output=out,
            summary=summary,
        )
        self.emit({"type": "step", "step": step.model_dump()})

    def on_candidates(self, hits: list[dict[str, Any]]) -> None:
        # 融合スコア（RRF）は小さい値なので、最高を 1 にした相対値で見せる
        top = max((h["score"] for h in hits), default=0.0) or 1.0
        self.cands = [{**h, "score": round(h["score"] / top, 3)} for h in hits]

    def on_stage(self, st: Any) -> None:
        self.seen[st.name] = st
        q = {"query": self.query}
        if st.name == "embed":
            if self.mode == "keyword":
                self._put("embed", "検索語の解析", "語句検索のために語に分けた", st.ms, q)
            else:
                self._put("embed", "クエリの embedding", "dense と sparse の両方のベクトルにした", st.ms, q)
        elif st.name == "query":
            self._candidates(st.ms)
        elif st.name == "hydrate":
            self._candidates(self.seen["query"].ms + st.ms)
        elif st.name == "rerank" and st.count:
            self._put(
                "rerank",
                "再ランキング",
                f"{st.count} 件を rerank した",
                st.ms,
                {"candidates": st.count},
            )

    def _candidates(self, took: int, mode: str | None = None) -> None:
        q, h = self.seen["query"], self.seen.get("hydrate")
        text = f"{_MODE_NAME[mode or self.mode]}で候補 {q.count} 件"
        if h and h.count is not None and h.count != q.count:
            text += f" → 閲覧できる本文 {h.count} 件"
        self._put(
            "candidates",
            "候補の取得",
            text,
            took,
            {
                "mode": mode or self.mode,
                "candidate_k": self.candidate_k,
                "score": "融合スコア（最高を 1 とした相対値）",
            },
            {"hits": self.cands} if self.cands else None,
        )

    def finish(self, res: SearchResult) -> None:
        """縮退（embedding・rerank に接続できなかった）と、rerank の最終の上位を足して送り直す。"""
        if "dense" in res.degraded and "embed" in self.seen:
            st = self.seen["embed"]
            self._put(
                "embed",
                "クエリの embedding",
                "embedding に接続できず、語句検索だけで続行",
                st.ms,
                {"query": self.query},
                {"degraded": True},
            )
            if "query" in self.seen:
                self._candidates(
                    self.seen["query"].ms + (self.seen["hydrate"].ms if "hydrate" in self.seen else 0),
                    "keyword",
                )
        r = self.seen.get("rerank")
        if r is None:
            return
        if "rerank" in res.degraded:
            self._put(
                "rerank",
                "再ランキング",
                "rerank に接続できず、検索の順位のまま",
                r.ms,
                {"candidates": self.seen["query"].count},
                {"selected": []},
            )
        elif r.count:
            selected = [
                {
                    "id": str(i),
                    "score": round(x.score, 3),
                    "title": f"{x.document_name} — {x.heading_path}" if x.heading_path else x.document_name,
                }
                for i, x in enumerate(res.hits, start=1)
            ]
            self._put(
                "rerank",
                "再ランキング",
                f"{r.count} 件を rerank → 上位 {len(res.hits)} 件（最高 {_best(res):.2f}）",
                r.ms,
                {"candidates": r.count, "top_n": len(res.hits)},
                {"selected": selected},
            )


async def _search_traced(
    ctx: RunContext, emit: Emit, parent_id: str, step_id: str, req: SearchRequest
) -> SearchResult:
    """検索を行い、内部の段を終わった順に送る。"""
    se = StageEmitter(emit, parent_id, step_id, req.query, mode=req.mode, candidate_k=req.candidate_k)
    token, token2 = stage_hook.set(se.on_stage), candidates_hook.set(se.on_candidates)
    try:
        res = await _run_search(ctx, req)
    finally:
        stage_hook.reset(token)
        candidates_hook.reset(token2)
    se.finish(res)
    return res


_JA = re.compile(r"[\u3040-\u30ff\u4e00-\u9fff]")


def rewrite_message(question: str, query: str, hits: list[SearchHit]) -> str:
    heads = "\n".join(f"- {h.document_name} > {h.heading_path}" for h in hits[:3]) or "（なし）"
    msg = f"質問: {question}\n直前の検索クエリ: {query}\n上位の資料:\n{heads}"
    if not _JA.search(question):
        # 日本語の rerank は英日の組で点が低く出る。小さいモデルは指示が無いと英語のまま言い換える
        msg += "\n\n質問は日本語以外です。日本語に訳した検索クエリを出力してください。"
    return msg


async def _rewrite(ctx: RunContext, emit: Emit, query: str, res: SearchResult) -> str | None:
    if ctx.utility_model is None:
        return None
    await ensure_loaded(ctx, emit, ctx.utility_model)
    msg = rewrite_message(ctx.question, query, res.hits)
    out = await ctx.utility_model.ainvoke([SystemMessage(load_prompt("agent_rewrite")), HumanMessage(msg)])
    text = str(out.content if isinstance(out.content, str) else out.text).strip().strip("「」\"'")
    text = text.splitlines()[0].strip() if text else ""
    return text if text and text != query else None


async def op_search(
    ctx: RunContext,
    emit: Emit,
    call_id: str,
    query: str,
    *,
    document_ids: list[str] | None = None,
    block_types: list[str] | None = None,
    mode: str = "hybrid",
    must_contain: list[str] | None = None,
    step_tag: str = "",
    label: str = "検索",
    running: str = "検索中",
    next_on_empty: str | None = None,
    rewrite: bool = True,
) -> ToolOutput:
    """step_tag は同じ呼び出しで 2 回検索するときのステップ ID の区別（親は call_id のまま）。

    rewrite=False なら、関連が低くてもクエリを書き換えない（今の値は社内システムで確かめる。specs/045 R12）。
    """
    sid = f"{call_id}:{step_tag}" if step_tag else call_id
    docs, unknown = _doc_ids_for_search(ctx, document_ids)
    base: dict[str, Any] = {
        "kb_ids": ctx.kb_ids,
        "document_ids": docs,
        "include_archived": ctx.include_archived,
        "block_types": block_types or None,
        "mode": mode,
        "top_k": ctx.cfg.top_k,
        "candidate_k": max(ctx.cfg.candidate_k, ctx.cfg.top_k),
        "must_contain": must_contain,
    }
    t0 = time.perf_counter()
    # 内部の段（embedding → 候補 → rerank）を終わった順に送り、結果の行は最後に出す
    res = await _search_traced(ctx, emit, call_id, f"{sid}:search", SearchRequest(query=query, **base))
    clock = StepClock(
        emit,
        Step(
            id=f"{sid}:search",
            name="retrieve",
            parent_id=call_id,
            label=label,
            status="running",
            input={"query": query, "mode": mode},
            summary=running,
        ),
    )
    clock.t0 = t0
    if must_contain and not res.hits:
        # 何が足りなかったのか・次に何をするのかを画面で分かるようにする
        words = "".join(f"「{t}」" for t in must_contain)
        detail: dict[str, Any] = {**_hits_output(res), "terms": must_contain}
        if next_on_empty:
            detail["fallback"] = next_on_empty
        clock.done(f"0 件（{words}をすべて含む箇所なし）", detail)
    else:
        clock.done(f"{len(res.hits)} 件（最高スコア {_best(res):.2f}）", _hits_output(res))
    used = query
    if not rewrite and ctx.cfg.max_retrieve_retries and _is_low(ctx, res, mode):
        record_system(
            emit,
            f"system-rewrite-skipped-{sid}",
            "rewrite_skipped",
            "クエリの書き換えを省いた",
            "今の値を問う質問なので、関連の低い検索のクエリを書き換えず、値は社内システムで確かめる",
            input={"query": query, "best": round(_best(res), 3), "threshold": ctx.cfg.grade_threshold},
        )
    # 関連度による再検索（R17）。rerank が効いていないとき（縮退）はスコアが比較できないので行わない
    tries = 0
    while rewrite and tries < ctx.cfg.max_retrieve_retries and _is_low(ctx, res, mode):
        tries += 1
        rw = StepClock(
            emit,
            Step(
                id=f"{sid}:rewrite{tries}",
                name="rewrite_query",
                parent_id=call_id,
                label="クエリの書き換え",
                status="running",
                input={"query": used},
                summary="関連の高い資料が無いため書き換えています",
            ),
        )
        try:
            new_q = await _rewrite(ctx, emit, used, res)
        except Exception as e:
            log.warning("rewrite_failed", error=str(e)[:200])
            rw.done("書き換えに失敗しました", error=True)
            break
        if not new_q:
            rw.done("書き換えられませんでした")
            break
        rw.done(f"「{new_q}」で再検索", {"rewritten": new_q})
        t1 = time.perf_counter()
        res2 = await _search_traced(
            ctx, emit, call_id, f"{sid}:search{tries}", SearchRequest(query=new_q, **base)
        )
        again = StepClock(
            emit,
            Step(
                id=f"{sid}:search{tries}",
                name="retrieve",
                parent_id=call_id,
                label="再検索",
                status="running",
                input={"query": new_q},
                summary="再検索しています",
            ),
        )
        again.t0 = t1
        better = _best(res2) > _best(res)
        adopted = "採用" if better else "元の結果を採用"
        again.done(f"{len(res2.hits)} 件（最高スコア {_best(res2):.2f}）・{adopted}", _hits_output(res2))
        if better:
            res, used = res2, new_q
    out = _render_hits(ctx, used, res.hits) + _old_versions_note(res)
    if unknown:
        out = (
            f"注意: 文書の指定 {', '.join(unknown)} はこのターンの出典番号・文書 ID ではないため無視しました"
            f"{'（文書を絞らずに検索）' if docs == ctx.document_ids else ''}。"
            "出典番号はターンごとに振り直されます。\n\n" + out
        )
    low = bool(res.hits) and _is_low(ctx, res, mode)
    if low:
        # 小さいモデルは無関係な資料でも答えを組み立てがちなので、関連の薄さを明示する
        out = (
            f"{LOW_RELEVANCE_NOTE}（最高スコア {_best(res):.2f}）。"
            "質問に直接答える記述が無ければ、資料からは見つからなかったと（質問と同じ言語で）答えること。"
            "言葉が似ているだけの無関係な資料を根拠にしない。\n\n" + out
        )
    return ToolOutput(out, materials=len(res.hits), weak=not res.hits or low)


def _is_low(ctx: RunContext, res: SearchResult, mode: str) -> bool:
    return mode == "hybrid" and "rerank" not in res.degraded and _best(res) < ctx.cfg.grade_threshold


async def op_keyword_search(
    ctx: RunContext, emit: Emit, call_id: str, terms: list[str], *, document_ids: list[str] | None = None
) -> ToolOutput:
    """全語の完全一致 → 型番・番号だけ → 意味検索、の順に広げる。各段は子ステップとして見せる。"""
    terms = [t.strip() for t in terms if t.strip()][:10]
    if not terms:
        return ToolOutput("検索語を 1 つ以上指定してください。", failed=True)
    query = " ".join(terms)
    codes = code_terms(terms)
    relax = bool(codes) and len(codes) < len(terms)
    out = await op_search(
        ctx,
        emit,
        call_id,
        query,
        document_ids=document_ids,
        mode="keyword",
        must_contain=terms,
        next_on_empty="codes" if relax else "semantic",
    )
    if out.materials:
        return out
    if relax:
        # 「MX-17」「異常時の対応」のように説明的な語が混ざると全語一致しにくい。型番だけで探し直す
        dropped = "".join(f"「{t}」" for t in terms if t not in codes)
        out = await op_search(
            ctx,
            emit,
            call_id,
            query,
            document_ids=document_ids,
            mode="keyword",
            must_contain=codes,
            step_tag="c",
            label="型番のみで再検索",
            running=f"{dropped}を除外し、型番のみで検索中",
            next_on_empty="semantic",
        )
        if out.materials:
            note = (
                f"{KEYWORD_RELAX_NOTE}{dropped}は資料に無い言い回しかもしれません。"
                f"一般的な規定や手順も要るなら、{dropped}の内容を search で調べてください。"
            )
            return replace(out.prefixed(note), fallback="codes")
    # 表記ゆれ（「ISO認証」と「ISO 27001認証」など）で 0 件になりやすいので、意味検索で補う
    alt = await op_search(
        ctx,
        emit,
        call_id,
        query,
        document_ids=document_ids,
        step_tag="h",
        label="セマンティック検索で補完",
        running="完全一致なし。セマンティック検索中",
    )
    return replace(alt.prefixed(KEYWORD_FALLBACK_NOTE), fallback="semantic")


def _newer(r: Listing) -> str:
    return f"、旧版。改訂版は「{r.newer}」" if r.newer else ""


async def op_list_documents(ctx: RunContext, query: str | None = None) -> ToolOutput:
    return ToolOutput(await _list_documents(ctx, query))


async def _list_documents(ctx: RunContext, query: str | None) -> str:
    rows = await ctx.docs.list_documents(query, LIST_MAX + 1)
    if rows is None:
        return "検索範囲に文書がありません。"
    if not rows:
        if not query:
            return "検索範囲に文書がありません。"
        # 小さいモデルは内容の語で文書名を探して諦めがちなので、本文の検索へ誘導する
        return f"「{query}」を名前に含む文書はありません。文書の内容を探すときは search を使ってください。"
    lines = [f"文書 {min(len(rows), LIST_MAX)} 件{'（先頭 50 件）' if len(rows) > LIST_MAX else ''}:"]
    for r in rows[:LIST_MAX]:
        pages = f"{r.page_count} ページ、" if r.page_count else ""
        state = "" if r.status == "ready" else f"、{r.status}"
        lines.append(f"- {r.filename}（ID: {r.id}、{pages}{r.created_at:%Y-%m-%d}{state}{_newer(r)}）")
    return "\n".join(lines)


async def _visible_document(ctx: RunContext, ref: str) -> Document | None:
    n = _ref_number(ref)
    cited = ctx.registry.get(n) if n is not None else None
    ids = [cited.document_id] if cited else _uuids([ref])
    if not ids:
        return None
    return await ctx.docs.document(ids[0])


_TOC_HEADING = re.compile(r"^(目次|もくじ|contents|tableofcontents)$", re.IGNORECASE)


def _is_toc(heading: str | None) -> bool:
    """「目 次」「Contents」のような、文書の中の目次の節か（空白・全角の違いは無視する）。"""
    flat = re.sub(r"\s+", "", unicodedata.normalize("NFKC", heading or ""))
    return bool(_TOC_HEADING.match(flat))


# 章立ての文の、目次の節の案内から ID を取る
TOC_SECTION_ID = re.compile(r"目次の節「[^」]*」（[^）]*?ID: ([0-9a-f-]{36})）")


def _outline_line(i: int, sec: Any) -> str:
    indent = "  " * max(0, sec.level - 1)
    page = f"p.{sec.page_start}、" if sec.page_start else ""
    head = sec.heading_path or "（見出しなし）"
    return f"{indent}- {i}. {head}（{page}{sec.token_len} トークン、ID: {sec.id}）"


def _chapters(secs: list[Any]) -> list[tuple[str, int, int, int | None]]:
    """見出しの最上位（「第2章 運用 > 2.1 節」の「第2章 運用」）ごとの (名前, 最初の節, 最後の節, ページ)。

    下に節を持つ最上位が 2 つ以上あるときだけ返す（見出しが平らな文書では節の一覧と同じなので出さない）。
    """
    parts: list[list[Any]] = []
    for i, sec in enumerate(secs, start=1):
        top = (sec.heading_path or "").split(" > ")[0]
        if parts and parts[-1][0] == top:
            parts[-1][2] = i
        else:
            parts.append([top, i, i, sec.page_start])
    nested = [p for p in parts if p[0] and p[2] > p[1]]
    if len(nested) < 2:
        return []
    return [(p[0], p[1], p[2], p[3]) for p in parts if p[0] and p[2] > p[1]]


def format_outline(
    filename: str,
    secs: list[Any],
    start: int | None = None,
    *,
    head: int = OUTLINE_HEAD,
    tail: int = OUTLINE_TAIL,
    chapter: int | None = None,
) -> str:
    """章立ての文（specs/031 R1〜R3）。節には 1 からの番号を付ける。

    長い文書は、先頭 OUTLINE_HEAD 節と末尾 OUTLINE_TAIL 節を出し、間を「中略」として番号の範囲と
    続きの読み方（start）を示す（「最後の章」が見えないまま「分からない」と答えないように）。
    start を渡すと、その番号から OUTLINE_MAX 節を出す。文書の中に目次の節があれば先頭で案内する。
    """
    total = len(secs)
    lines = [f"「{filename}」の章立て（{total} 節）。read_section にセクション ID を渡すと本文を読めます:"]
    toc = next((i for i, sec in enumerate(secs) if _is_toc(sec.heading_path)), None)
    if toc is not None:
        sec = secs[toc]
        page = f"p.{sec.page_start}、" if sec.page_start else ""
        lines.append(
            f"（この文書には目次の節「{sec.heading_path}」（{page}ID: {sec.id}）があります。"
            "章の全体の構成は、この節を read_section で読むと分かります）"
        )
    if start is None and total > head + tail and (parts := _chapters(secs)):
        # 中略の間の章も見えるよう、見出しの最上位（章）の一覧を先に出す（specs/031 T20）
        lines.append("章の一覧（見出しの最上位。節の番号の範囲と始まりのページ）:")
        lines += [f"- {name}（第 {a}〜{b} 節" + (f"、p.{p}〜" if p else "") + "）" for name, a, b, p in parts]
        if chapter is not None:
            # 質問が指す章（「第2章の最後の節」）は、中略の間でもその章の節を全部出す
            pat = re.compile(rf"^第\s*{chapter}\s*章")
            hit = next((x for x in parts if pat.match(x[0])), None)
            if hit is not None:
                lines.append(f"第{chapter}章の節（第 {hit[1]}〜{hit[2]} 節）:")
                lines += [_outline_line(i, secs[i - 1]) for i in range(hit[1], hit[2] + 1)]
        lines.append("節の一覧:")
    if start is not None:
        first = min(max(1, start), max(1, total))
        shown = secs[first - 1 : first - 1 + OUTLINE_MAX]
        lines += [_outline_line(first + k, sec) for k, sec in enumerate(shown)]
        last = first - 1 + len(shown)
        if last < total:
            lines.append(
                f"{OUTLINE_OMITTED}第 {last + 1}〜{total} 節は未表示。"
                f"続きは get_outline に start={last + 1}）"
            )
        return "\n".join(lines)
    if total <= head + tail:
        lines += [_outline_line(k + 1, sec) for k, sec in enumerate(secs)]
        return "\n".join(lines)
    tail_from = total - tail
    lines += [_outline_line(k + 1, sec) for k, sec in enumerate(secs[:head])]
    lines.append(
        f"{OUTLINE_OMITTED}第 {head + 1}〜{tail_from} 節は未表示。"
        f"読むには get_outline に start={head + 1} を渡す。以下は末尾の {tail} 節）"
    )
    lines += [_outline_line(tail_from + k + 1, sec) for k, sec in enumerate(secs[tail_from:])]
    return "\n".join(lines)


def outline_omits(
    total: int, start: int | None, *, head: int = OUTLINE_HEAD, tail: int = OUTLINE_TAIL
) -> bool:
    """format_outline が節を省く（中略を入れる）か。"""
    if start is not None:
        first = min(max(1, start), max(1, total))
        return first - 1 + OUTLINE_MAX < total
    return total > head + tail


async def recent_documents(ctx: RunContext, limit: int = 3) -> list[str]:
    """検索範囲の中で、この利用者が最近登録した文書の名前（新しい順）。「この資料」の候補に使う。"""
    return await ctx.docs.recent(ctx.principal.user_id, limit)


async def op_get_outline(
    ctx: RunContext,
    document: str,
    start: int | None = None,
    *,
    head: int = OUTLINE_HEAD,
    tail: int = OUTLINE_TAIL,
    chapter: int | None = None,
) -> ToolOutput:
    doc, why = await _find_document(ctx, document)
    if doc is None:
        return ToolOutput(why, failed=True)
    secs = await ctx.docs.sections(doc.content_hash)
    if not secs:
        return ToolOutput(f"「{doc.filename}」には章立てがありません。", target=doc.filename)
    return ToolOutput(
        format_outline(doc.filename, secs, start, head=head, tail=tail, chapter=chapter),
        omitted=outline_omits(len(secs), start, head=head, tail=tail),
        target=doc.filename,
    )


class DocRead(NamedTuple):
    """read_document の読んだ結果。text は資料タグ付きの本文、truncated は上限で打ち切ったか。"""

    text: str
    truncated: bool
    document: str
    sections: int


async def _find_document(ctx: RunContext, ref: str) -> tuple[Document | None, str]:
    """文書 ID・出典番号・文書名（の一部）から文書を 1 つ決める。決められないときは理由を返す。"""
    doc = await _visible_document(ctx, ref)
    if doc is not None:
        return doc, ""
    name = ref.strip()
    if not name or _ref_number(name) is not None or _uuids([name]):
        return None, f"文書「{ref}」は見つかりません（文書名・文書 ID・出典番号のどれかを指定してください）。"
    rows = await ctx.docs.documents_named(name, 6)
    if rows is None:
        return None, "検索範囲に文書がありません。"
    if len(rows) == 1:
        return rows[0], ""
    if not rows:
        return None, f"「{ref}」を名前に含む文書は見つかりません。list_documents で文書名を確かめてください。"
    names = "、".join(f"「{d.filename}」" for d in rows[:5])
    return (
        None,
        f"「{ref}」に当てはまる文書が複数あります（{names}）。文書名を詳しく書くか、ID を指定してください。",
    )


async def read_document(ctx: RunContext, ref: str, *, budget: int = DOC_READ_MAX_CHARS) -> DocRead | str:
    """文書を先頭から章ごとに読む（検索を通さない）。読んだ章は出典番号を付けて引用できる。

    budget を超える分は読まず、続きの章を案内する。失敗したときは理由の文を返す。
    """
    doc, why = await _find_document(ctx, ref)
    if doc is None:
        return why
    secs = await ctx.docs.sections(doc.content_hash)
    if not secs:
        return f"「{doc.filename}」には読める本文がありません。"
    parts: list[str] = []
    used = 0
    rest: list[Section] = []
    for i, sec in enumerate(secs):
        text = sec.text[:SECTION_MAX_CHARS]
        if parts and used + len(text) > budget:
            rest = secs[i:]
            break
        used += len(text)
        num = ctx.registry.add_section(
            document_id=doc.id,
            document_name=doc.filename,
            section_id=sec.id,
            heading_path=sec.heading_path,
            page=sec.page_start,
            text=text,
        )
        c = ctx.registry.get(num)
        assert c is not None
        parts.append(format_material(num, c))
    out = "\n\n".join(parts)
    if rest:
        heads = "、".join(f"「{r.heading_path or '（見出しなし）'}」" for r in rest[:5])
        out += (
            f"\n\n{DOC_OMITTED}{len(parts)} 節まで。残り {len(rest)} 節: {heads}"
            f"{' ほか' if len(rest) > 5 else ''}。"
            f"続きは get_outline（start={len(parts) + 1}）で章を見て read_section で読む）"
        )
    return DocRead(out, bool(rest), doc.filename, len(parts))


_FILE_TOKEN = re.compile(
    r"[\w\-.（）()・]+\.(?:pdf|docx?|xlsx?|pptx?|md|txt|csv|png|jpe?g)\b|"
    r"\b[A-Za-z]{1,3}\d{1,3}[-_][^\s、。，,！？!?「」『』]+",
    re.IGNORECASE,
)
NAMED_DOCS_MAX = 2
# 名前全体の照合で当てはまった文書の数の上限
NAMED_SCAN_MAX = 20


def named_document_refs(question: str) -> list[str]:
    """質問に書かれた文書名らしい語（ファイル名、または p03-… のような番号付きの名前）。"""
    out: list[str] = []
    for m in _FILE_TOKEN.finditer(unicodedata.normalize("NFKC", question)):
        tok = m.group(0).strip(".-_")
        if len(tok) >= 4 and tok not in out:
            out.append(tok)
    return out


def _flat_name(text: str) -> str:
    """文書名の照合用: 全角・半角をそろえ、大文字小文字と空白の違いを無くす。"""
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", text)).lower()


# 拡張子を除いた名前で照合するときの最短の長さ（短い名前は本文の語と偶然に一致する）
NAME_STEM_MIN = 8


def filename_in_question(filename: str, question: str) -> bool:
    """文書名（拡張子つき、または十分長い拡張子なしの名前）が、質問にそのまま書かれているか（specs/031 R10）。

    「Architect-Professional-学習ハンドブック（iPad 版）.pdf」のように空白・全角の括弧を含む名前は、
    語の切り出し（named_document_refs）では取れないので、見える文書の名前の側から探す。
    """
    q, name = _flat_name(question), _flat_name(filename)
    if not name:
        return False
    if name in q:
        return True
    stem = name.rsplit(".", 1)[0] if "." in name else name
    return len(stem) >= NAME_STEM_MIN and stem in q


async def find_named_documents(ctx: RunContext, question: str) -> list[tuple[str, str]]:
    """質問に書かれた名前で、見える文書を決める（文書 ID・ファイル名）。1 件に決まる名前だけ。"""
    refs = named_document_refs(question)
    found: list[tuple[str, str]] = []
    # 名前全体が書かれた文書（空白や全角の括弧を含む名前も）
    candidates = await ctx.docs.named_in(_flat_name(question), NAME_STEM_MIN, NAMED_SCAN_MAX)
    if candidates is None:
        return []
    whole = [(i, f) for i, f in candidates if filename_in_question(f, question)]
    # 長い名前を先に（「a.pdf」と「a.pdf 改訂版」のような包含では長い方が質問の名前）
    for doc_id, filename in sorted(whole, key=lambda r: -len(r[1])):
        if not any(filename_in_question(filename, f) or filename_in_question(f, filename) for _, f in found):
            found.append((doc_id, filename))
    for ref in refs:
        rows = await ctx.docs.documents_named(ref, 2) or []
        if len(rows) == 1 and str(rows[0].id) not in {i for i, _ in found}:
            found.append((str(rows[0].id), rows[0].filename))
    return found[:NAMED_DOCS_MAX]


async def op_read_document(ctx: RunContext, document: str) -> ToolOutput:
    got = await read_document(ctx, document)
    if isinstance(got, str):
        return ToolOutput(got, failed=True)
    return ToolOutput(got.text, materials=got.sections, omitted=got.truncated, target=got.document)


async def _visible_section(ctx: RunContext, ref: str) -> tuple[Section, Document] | None:
    """出典番号かセクション ID から、利用者に見える章とその文書を得る。"""
    n = _ref_number(ref)
    cited = ctx.registry.get(n) if n is not None else None
    sec_ids = [cited.section_id] if cited else _uuids([ref])
    if not sec_ids:
        return None
    got = await ctx.docs.section(sec_ids[0])
    if got is None:
        return None
    sec, docs = got
    if not docs:
        return None
    return sec, next((d for d in docs if cited and d.id == cited.document_id), docs[0])


async def op_read_section(ctx: RunContext, section: str) -> ToolOutput:
    found = await _visible_section(ctx, section)
    if found is None:
        return ToolOutput(
            f"セクション「{section}」は見つかりません（セクション ID か出典番号を指定してください）。",
            failed=True,
        )
    sec, doc = found
    text = sec.text
    note = ""
    if len(text) > SECTION_MAX_CHARS:
        text = text[:SECTION_MAX_CHARS]
        note = f"\n（長いため先頭 {SECTION_MAX_CHARS} 文字のみ。続きは search で該当箇所を探してください）"
    num = ctx.registry.add_section(
        document_id=doc.id,
        document_name=doc.filename,
        section_id=sec.id,
        heading_path=sec.heading_path,
        page=sec.page_start,
        text=text,
    )
    c = ctx.registry.get(num)
    assert c is not None
    heading = sec.heading_path or ""
    return ToolOutput(format_material(num, c) + note, materials=1, target=f"{doc.filename} {heading}".strip())


class _Failure(NamedTuple):
    """table_query の失敗（モデルに返す文）。"""

    text: str


REPEAT_BLOCKED_NOTE = (
    "同じ指定では失敗する（前回この指定で失敗した: {error}）。"
    "式を変えるか、表の値を書き写して calculate を使ってください。"
)


async def op_table_query(
    ctx: RunContext,
    source: str,
    where: str = "",
    compute: str = "",
    table: int = 1,
    *,
    emit: Emit | None = None,
    call_id: str = "",
) -> ToolOutput:
    """資料の表から、条件に合う行と合計を計算で求める（specs/026 R12・R13）。

    失敗した指定はターンの間覚えておき、同じ指定でもう一度呼ばれたら計算せずに止める（T12）。
    """
    key = (source.strip(), where.strip(), compute.strip(), table)
    if (prev := ctx.table_failures.get(key)) is not None:
        note = REPEAT_BLOCKED_NOTE.format(error=prev[:300])
        if emit is not None:
            record_system(
                emit,
                f"system-repeat-blocked-{len(ctx.table_failures)}",
                "repeat_blocked",
                "同じ指定の繰り返しを止めた",
                "前に失敗した table_query と同じ指定で呼ばれたため、計算せずに式を変えるよう返した",
                input={"source": key[0], "where": key[1], "compute": key[2], "table": key[3]},
                output={"note": note},
            )
        return ToolOutput(note, failed=True)
    out = await _table_query(ctx, source, where, compute, table, call_id)
    if isinstance(out, _Failure):
        ctx.table_failures[key] = out.text
        return ToolOutput(out.text, failed=True)
    return out


# 1 枚のシート・1 つの節が予算で分かれた章の見出し（「シート 1（2/12）」。ingest/chunking.py）
_PART = re.compile(r"^(?P<base>.+)（(?P<i>\d+)/(?P<n>\d+)）$")


async def _sheet_tables(ctx: RunContext, sec: Section) -> tuple[list[Table], int]:
    """章が分かれたシートの一部なら、同じシートの章を順につないだ表（と、つないだ章の数）。そうでなければその章の表。"""
    m = _PART.match(sec.heading_path)
    if m is None:
        return merge_parts([parse_tables(sec.text)]), 1
    base, n = m.group("base"), int(m.group("n"))
    names = [f"{base}（{i}/{n}）" for i in range(1, n + 1)]
    parts = await ctx.docs.sheet_sections(sec.content_hash, names)
    if len(parts) < 2:
        return merge_parts([parse_tables(sec.text)]), 1
    return merge_parts([parse_tables(p.text) for p in parts]), len(parts)


async def _table_section_of_document(ctx: RunContext, ref: str) -> tuple[Section, Document] | None:
    """文書名・文書 ID で指されたら、その文書の表のある最初の章（無ければ最初の章）。

    list_documents で文書を見つけたモデルが、そのまま表を集計できるようにする（specs/039）。"""
    if _ref_number(ref) is not None:
        return None
    doc, _ = await _find_document(ctx, ref)
    if doc is None:
        return None
    secs = await ctx.docs.sections(doc.content_hash)
    if not secs:
        return None
    return next((s for s in secs if parse_tables(s.text)), secs[0]), doc


async def _table_query(
    ctx: RunContext, source: str, where: str, compute: str, table: int, call_id: str = ""
) -> ToolOutput | _Failure:
    found = await _visible_section(ctx, source) or await _table_section_of_document(ctx, source)
    if found is None:
        return _Failure(
            f'資料「{source}」は見つかりません。source には、表のある資料の出典番号（例 "1"）・'
            "セクション ID・文書名・文書 ID のどれかを指定してください。"
        )
    sec, doc = found
    # シートが章に分かれていたら、全部の章をつないで集計する
    # （続きの章には見出しの行が無く、1 章だけでは数え違える）
    tables, joined = await _sheet_tables(ctx, sec)
    if not tables:
        return _Failure(
            f"「{doc.filename}」のこの箇所に表はありません。"
            "表のある資料の出典番号を指定するか、search で表を探してください。"
        )
    if not 1 <= table <= len(tables):
        return _Failure(
            f"table は 1〜{len(tables)} で指定してください。\n{describe_tables(tables)}\n{EXAMPLES}"
        )
    target = tables[table - 1]
    try:
        result = run_query(target, where, compute)
    except TableError as e:
        # 誤りには必ず使える列名と書き方の例を添える（R13）
        hint = EXAMPLES if "使える列" in str(e) else error_hint(target)
        return _Failure(f"表を集計できませんでした: {e}\n{hint}")
    body = render_table(result, where, compute)
    if joined > 1:
        body += f"\n（このシートは {joined} 個の章に分かれていたので、全部の章をつないで集計した）"
    if call_id:
        ctx.table_outputs[call_id] = summarize_table(result, compute)
    if len(tables) > 1:
        body += f"\n（この資料には表が {len(tables)} つあります）\n{describe_tables(tables)}"
    # 引用は章の番号にそろえる（表の結果も同じ資料の一部）
    num = ctx.registry.add_section(
        document_id=doc.id,
        document_name=doc.filename,
        section_id=sec.id,
        heading_path=sec.heading_path,
        page=sec.page_start,
        text=sec.text[:SECTION_MAX_CHARS],
    )
    c = ctx.registry.get(num)
    assert c is not None
    return ToolOutput(wrap_material(num, c, body), materials=1, rows=(len(target.rows), len(result.matched)))


def now_ms() -> int:
    return round(time.time() * 1000)


# ── 深く調べるの道具（specs/039 R10） ──

# compare_documents で並べる変わった章・増えた章・消えた章の上限
COMPARE_MAX = 30
# grep_sections の件数の上限（全体・1 文書）
GREP_MAX = 100
GREP_PER_DOC = 10


# list_documents は文書名だけを見る。名前に無い語は本文を探す
NAME_ONLY_HINT = (
    "（list_documents は文書名だけを見ます。本文に出てくる文書は search か grep_sections で探してください）"
)


async def op_list_filtered(
    ctx: RunContext,
    query: str | None = None,
    kind: str | None = None,
    registered_after: str | None = None,
    folder: str | None = None,
) -> ToolOutput:
    from datetime import date

    after = None
    if registered_after:
        try:
            after = date.fromisoformat(registered_after.strip()[:10])
        except ValueError:
            return ToolOutput(
                "registered_after は 2026-10-01 の形で指定してください"
                f"（受け取った値: {registered_after}）。",
                failed=True,
            )
    rows = await ctx.docs.list_filtered(query, LIST_MAX + 1, kind=kind, registered_after=after, folder=folder)
    if rows is None:
        return ToolOutput("検索範囲に文書がありません。")
    cond = "・".join(
        x
        for x in (
            f"名前に「{query}」" if query else "",
            f"形式 {kind}" if kind else "",
            f"{registered_after} 以降に登録" if registered_after else "",
            f"フォルダ「{folder}」" if folder else "",
        )
        if x
    )
    if not rows:
        # 名前で探しても本文には出てくることがある（同じ呼び出しを繰り返さず、本文を探すよう案内する）
        hint = NAME_ONLY_HINT if query else ""
        return ToolOutput(f"条件（{cond or 'なし'}）に当てはまる文書はありません。{hint}")
    lines = [
        f"文書 {min(len(rows), LIST_MAX)} 件{'（先頭 50 件）' if len(rows) > LIST_MAX else ''}"
        f"（条件: {cond or 'なし'}）:"
    ]
    for r in rows[:LIST_MAX]:
        pages = f"{r.page_count} ページ、" if r.page_count else ""
        lines.append(f"- {r.filename}（ID: {r.id}、{pages}{r.created_at:%Y-%m-%d}{_newer(r)}）")
    return ToolOutput("\n".join(lines))


def _cite_section(ctx: RunContext, doc: Document, sec: Section) -> int:
    return ctx.registry.add_section(
        document_id=doc.id,
        document_name=doc.filename,
        section_id=sec.id,
        heading_path=sec.heading_path,
        page=sec.page_start,
        text=sec.text[:SECTION_MAX_CHARS],
    )


async def op_compare_documents(ctx: RunContext, a: str, b: str) -> ToolOutput:
    """2 つの文書の章を見出しで突き合わせ、増えた・消えた・変わった章と行の差を返す。"""
    from arag.agent.domain.compare import Part, compare

    doc_a, why = await _find_document(ctx, a)
    if doc_a is None:
        return ToolOutput(why, failed=True)
    doc_b, why = await _find_document(ctx, b)
    if doc_b is None:
        return ToolOutput(why, failed=True)
    secs_a = await ctx.docs.sections(doc_a.content_hash)
    secs_b = await ctx.docs.sections(doc_b.content_hash)
    if not secs_a or not secs_b:
        return ToolOutput("どちらかの文書に読める本文がありません。")
    c = compare(
        [Part(s.heading_path, s.text) for s in secs_a], [Part(s.heading_path, s.text) for s in secs_b]
    )
    head = (
        f"「{doc_a.filename}」（前）と「{doc_b.filename}」（後）の比較: "
        f"同じ章 {c.same}・変わった章 {len(c.changed)}・増えた章 {len(c.added)}・消えた章 {len(c.removed)}"
    )
    parts = [head]
    cited = 0
    if c.changed:
        parts.append("\n## 変わった章（- は前だけ、+ は後だけの行）")
        for i, j, lines in c.changed[:COMPARE_MAX]:
            na, nb = _cite_section(ctx, doc_a, secs_a[i]), _cite_section(ctx, doc_b, secs_b[j])
            cited += 2
            parts.append(f"### {secs_b[j].heading_path or '（見出しなし）'}（前 [{na}]・後 [{nb}]）")
            parts.append("\n".join(lines) or "（行の違いは空白・表記だけ）")
    if c.added:
        parts.append("\n## 後の文書にだけある章")
        for j in c.added[:COMPARE_MAX]:
            n = _cite_section(ctx, doc_b, secs_b[j])
            cited += 1
            reg = ctx.registry.get(n)
            assert reg is not None
            parts.append(wrap_material(n, reg, secs_b[j].text[:1500]))
    if c.removed:
        parts.append("\n## 前の文書にだけある章")
        for i in c.removed[:COMPARE_MAX]:
            n = _cite_section(ctx, doc_a, secs_a[i])
            cited += 1
            parts.append(f"- [{n}] {secs_a[i].heading_path or '（見出しなし）'}")
    over = (
        max(0, len(c.changed) - COMPARE_MAX)
        + max(0, len(c.added) - COMPARE_MAX)
        + max(0, len(c.removed) - COMPARE_MAX)
    )
    if over:
        parts.append(f"\n（ほか {over} 章は省略。get_outline と read_section で確かめてください）")
    return ToolOutput("\n".join(parts), materials=cited, omitted=bool(over))


async def op_grep_sections(
    ctx: RunContext, pattern: str, document_ids: list[str] | None = None
) -> ToolOutput:
    """範囲の章の本文を正規表現で探す（件数の上限つき）。"""
    from arag.agent.domain.compare import check_pattern, snippet

    if why := check_pattern(pattern):
        return ToolOutput(f"パターン「{pattern[:60]}」は使えません: {why}。", failed=True)
    ids, unknown = _doc_ids_for_search(ctx, document_ids)
    try:
        rows = await ctx.docs.grep_sections(pattern, ids, GREP_MAX)
    except Exception as e:  # 打ち切り・Postgres の正規表現として読めない
        log.warning("grep_failed", error=f"{type(e).__name__}: {e}"[:200])
        return ToolOutput(
            f"パターン「{pattern[:60]}」で探せませんでした（時間がかかりすぎたか、正規表現として読めない）。"
            "もっと具体的な語にしてください。",
            failed=True,
        )
    if rows is None:
        return ToolOutput("検索範囲に文書がありません。")
    if not rows:
        return ToolOutput(f"「{pattern}」に当てはまる箇所はありません。")
    per_doc: dict[uuid.UUID, int] = {}
    parts = []
    skipped = 0
    for sec, doc in rows:
        per_doc[doc.id] = per_doc.get(doc.id, 0) + 1
        if per_doc[doc.id] > GREP_PER_DOC:
            skipped += 1
            continue
        n = _cite_section(ctx, doc, sec)
        c = ctx.registry.get(n)
        assert c is not None
        parts.append(wrap_material(n, c, snippet(sec.text, pattern)))
    docs = len(per_doc)
    head = f"「{pattern}」に当てはまる章 {len(parts)} 件（{docs} 文書）"
    if len(rows) >= GREP_MAX:
        head += f"。上限 {GREP_MAX} 件に達したので、ほかにもある"
    if skipped:
        head += f"。1 文書 {GREP_PER_DOC} 件を超えた {skipped} 件は省略（document_ids で文書を絞ると読める）"
    if unknown:
        head += f"。文書の指定 {', '.join(unknown)} は解決できず無視した"
    return ToolOutput(
        head + ":\n\n" + "\n\n".join(parts),
        materials=len(parts),
        omitted=bool(skipped) or len(rows) >= GREP_MAX,
    )
