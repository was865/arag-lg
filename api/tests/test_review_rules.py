"""確認（差し戻し）の規則の登録（specs/037 R8〜R10）。LangChain のメッセージを使わずに確かめる。"""

from arag.agent.context import Primer, RunStats
from arag.agent.domain.citations import CitationRegistry
from arag.agent.domain.review_rules import REVIEW_LABELS, RULES, Draft, ToolResult, pick
from arag.agent.domain.tool_output import ToolOutput

TABLE = "| 部品 | 在庫 |\n|---|---|\n| A | 4 |"


def draft(answer: str, *results: ToolResult, **kw: object) -> Draft:
    return Draft(answer=answer, question="質問", results=list(results), registry=CitationRegistry(), **kw)  # type: ignore[arg-type]


def test_rules_have_unique_kinds_and_labels() -> None:
    kinds = [r.kind for r in RULES]
    assert len(kinds) == len(set(kinds))
    assert set(kinds) | {"reason"} == set(REVIEW_LABELS)
    # 今の順（specs/037 R8: 順を変えない）
    assert kinds == [
        "slots",
        "omitted",
        "current",
        "system_missed",
        "system_gap",
        "gap",
        "table",
        "structure",
        "phantom",
        "numbers",
        "uncited",
        "language",
    ]


def test_omitted_reads_structure_not_text() -> None:
    outline = ToolResult("get_outline", "章立て（中略の語なし）", out=ToolOutput("", omitted=True))
    found = pick(draft("最後の章は分かりません。", outline))
    assert found is not None and found.kind == "omitted" and found.label == "省略の読み残し"
    # 文に「中略」と書いてあっても、構造が省略なしなら差し戻さない（gap に回る）
    plain = ToolResult("get_outline", "…（中略: 第 2〜9 節は未表示", out=ToolOutput(""))
    other = pick(draft("最後の章は分かりません。", plain, primer_searches=1))
    assert other is not None and other.kind == "gap"


def test_done_kinds_are_skipped_in_order() -> None:
    primer = Primer(table=True, text=TABLE)
    d = draft("A は不明です。", primer=primer, primer_searches=1)
    assert (first := pick(d)) is not None and first.kind == "gap"
    assert (second := pick(d, ["gap"])) is not None and second.kind == "table"
    assert pick(d, ["gap", "table"]) is None


def test_weak_primer_does_not_send_back_gap() -> None:
    d = draft("資料には記載がありません。", primer=Primer(weak=True), primer_searches=1)
    assert pick(d) is None


def test_structure_is_counted_as_its_own_kind() -> None:
    """章の見出しの確認は数字の確認と別に数える（以前は数字の確認に数えていた）。"""
    d = draft("第2章: 架空の見出し です", primer=Primer(text="第1章 はじめに"))
    found = pick(d)
    assert found is not None and found.kind == "structure"
    stats = RunStats()
    stats.count_review(found.kind)
    assert stats.reviewed("structure") == 1 and stats.reviewed("numbers") == 0 and stats.reviews == 1


def test_language_sends_back_chinese_and_english_words_in_japanese_answer() -> None:
    """日本語の回答に混ざった簡体字・英単語を差し戻す（specs/041。Qwen4 の「总结」「besides」）。"""
    d = Draft(
        answer="点検の结果、besides 交換が必要です [1]。",
        question="点検の結果は？",
        results=[ToolResult("search", "点検の結果: 交換が必要")],
        registry=CitationRegistry(),
    )
    found = pick(d)
    assert found is not None and found.kind == "language" and found.label == "言語の確認"
    assert "结" in found.trigger and "besides" in found.trigger
    assert "结" in found.note and "[3]" in found.note


def test_language_keeps_words_from_materials_and_english_answers() -> None:
    # 資料・質問にある語（技術の用語・固有名）は混ざりとみなさない
    ok = Draft(
        answer="dense と sparse の検索を併用し、仕入先の J. Carter が担当です [1]。",
        question="検索の方式は？",
        results=[ToolResult("search", "dense / sparse の混合検索。担当 J. Carter")],
        registry=CitationRegistry(),
    )
    assert pick(ok) is None
    # 英語の質問への英語の回答は見ない
    en = Draft(
        answer="The torque becomes 52 N·m besides the O-ring change [1].",
        question="What is the torque?",
        results=[ToolResult("search", "52 N·m")],
        registry=CitationRegistry(),
    )
    assert pick(en) is None
    # 日本語の常用の漢字（JIS にある字）は混ざりとみなさない
    kanji = Draft(
        answer="判断の過程を総括すると、決定は妥当です。",
        question="結論は？",
        results=[],
        registry=CitationRegistry(),
    )
    assert pick(kanji) is None


def test_uncited_answer_is_sent_back() -> None:
    """資料があるのに引用の番号を 1 つも付けずに答えた（Qwen4 の hm41・hm52。specs/041 R18c）。"""
    from arag.agent.domain.citations import Cited

    reg = CitationRegistry()
    reg._add(
        "k",
        lambda n: Cited(
            n=n,
            item_id=None,
            document_id=None,
            document_name="点検票",
            section_id=None,  # type: ignore[arg-type]
            heading_path="",
            page=None,
            block_type="text",
            text="軸受温度 61℃",
        ),
    )
    d = Draft(
        answer="要注意は軸受温度で、測定値は 61℃ です。",
        question="要注意の項目は？",
        results=[],
        registry=reg,
        require_citations=True,
    )
    found = pick(d)
    assert found is not None and found.kind == "uncited" and found.label == "引用の付け忘れ"
    # 「見つからない」答え・引用を求めない設定・資料の無いターンは差し戻さない
    assert (
        pick(
            Draft(
                answer="資料には記載がありません。",
                question="q",
                results=[],
                registry=reg,
                require_citations=True,
            )
        )
        is None
    )
    assert pick(Draft(answer=d.answer, question="q", results=[], registry=reg)) is None
    assert (
        pick(
            Draft(
                answer=d.answer, question="q", results=[], registry=CitationRegistry(), require_citations=True
            )
        )
        is None
    )


def test_phantom_citations_are_sent_back() -> None:
    """このターンに無い出典番号を書いた（社内システムを呼ばずに記録を作った。
    Qwen4 の p01・p03。specs/041 R18d）。"""
    from arag.agent.domain.citations import Cited

    reg = CitationRegistry()
    for i in range(3):
        reg._add(
            f"k{i}",
            lambda n: Cited(  # type: ignore[arg-type]
                n=n,
                item_id=None,
                document_id=None,
                document_name="d",
                section_id=None,
                heading_path="",
                page=None,
                block_type="text",
                text="x",
            ),
        )
    from types import SimpleNamespace

    mcp = SimpleNamespace(usable={"erp__get_stock": object()})
    answer = "Q-001 は完了 [2]。11 月の不良率は 0.4% [10][11]。"
    d = Draft(answer=answer, question="q", results=[], registry=reg, mcp=mcp)  # type: ignore[arg-type]
    found = pick(d)
    assert found is not None and found.kind == "phantom" and found.label == "無い出典番号の確認"
    assert "[10]" in found.trigger and "[11]" in found.trigger and "[2]" not in found.trigger
    ok = Draft(answer="Q-001 は完了 [2]。", question="q", results=[], registry=reg, mcp=mcp)  # type: ignore[arg-type]
    assert pick(ok) is None
    # 社内システムの無いターンの番号の書き損じは差し戻さない（整形で消す）
    assert pick(Draft(answer=answer, question="q", results=[], registry=reg)) is None


def test_slots_note_names_the_table_columns() -> None:
    # 書き直しで同じ列の名前を繰り返さないよう、指した資料の表の列を示す（specs/046、2026-12-09 の hm16）
    err = {"slot": "{{8|P-1042|仕入先}}", "reason": "unknown", "columns": ["部品番号", "標準単価（円）"]}
    found = pick(draft("単価は {{8|P-1042|仕入先}} 円", slot_errors=[err]))
    assert found is not None and found.kind == "slots"
    assert "資料 8 の列: 部品番号・標準単価（円）" in found.note
