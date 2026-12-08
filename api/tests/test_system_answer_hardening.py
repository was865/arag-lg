"""社内システムの回答の取りこぼしと時点の混同（specs/045）。規則の層だけで確かめる。"""

from types import SimpleNamespace
from typing import Any

from arag.agent.domain.citations import CitationRegistry, Cited
from arag.agent.domain.numbers import check_numbers
from arag.agent.domain.review_rules import Draft, pick
from arag.agent.domain.system_questions import own_words

# 9 月末の台帳（文書）と ERP の今の値（社内システム）。3100 の試走（2026-12-07）のまま
LEDGER = (
    "| 部品番号 | 名称 | 在庫 | 発注点 | 状態 |\n"
    "|---|---|---|---|---|\n"
    "| P-1043 | メカニカルシール MS-30 | 5 | 4 | 通常 |\n"
    "| P-4001 | グリス KG-5（400g） | 35 | 20 | 通常 |\n"
    "| P-4002 | グリス KG-2（400g） | 12 | 0 | 廃止予定 |"
)
PARTS = (
    "| 部品番号 | 名称 | 適用機種 | 標準単価（円） | 発注点 | 仕入先コード | 状態 |\n"
    "|---|---|---|---|---|---|---|\n"
    "| P-1043 | メカニカルシール MS-30 | HP-300 | 24800 | 4 | S-07 | 通常 |\n"
    "| P-4001 | グリス KG-5（400g） | 共通 | 1480 | 20 | S-11 | 通常 |\n"
    "| P-4002 | グリス KG-2（400g） | 共通 | 1450 | 0 | S-11 | 廃止 |"
)
STOCK = (
    "| 部品番号 | 名称 | 現在庫 | 発注点 | 発注点との比較 | 未入荷の発注数 | 最後の入出庫 |\n"
    "|---|---|---|---|---|---|---|\n"
    "| P-1043 | メカニカルシール MS-30 | 3 | 4 | 発注点を下回っている | 4 | 2026-11-06 出庫 -1 |"
)


def _cited(n: int, name: str, text: str, kind: str) -> Cited:
    system = kind == "system"
    return Cited(
        n=n,
        item_id=None,  # type: ignore[arg-type]
        document_id=None,  # type: ignore[arg-type]
        document_name=name,
        section_id=None,  # type: ignore[arg-type]
        heading_path="",
        page=None,
        block_type="record" if system else "table",
        text=text,
        kind=kind,
        record={"basis": "ERP の現在の値（2026-12-07 13:51 取得）", "fetched_at": "2026-12-07T13:51:00+09:00"}
        if system
        else None,
    )


def registry() -> CitationRegistry:
    reg = CitationRegistry()
    reg._add("doc", lambda n: _cited(n, "部品台帳_2026-09末.xlsx", LEDGER, "document"))
    reg._add("parts", lambda n: _cited(n, "ERP（資材・購買）", PARTS, "system"))
    reg._add("stock", lambda n: _cited(n, "ERP（資材・購買）", STOCK, "system"))
    return reg


QUESTION = (
    "部品台帳の発注点と ERP の今の在庫を突き合わせて、"
    "発注点を下回っている部品と、発注済みかどうかを教えてください。"
)


def mcp(exhausted: bool = False) -> Any:
    tool = SimpleNamespace(
        server=SimpleNamespace(name="erp", label="ERP（資材・購買）", description="部品・在庫・発注"),
        name="get_stock",
        description="部品の現在の在庫",
    )
    return SimpleNamespace(usable={"erp__get_stock": tool}, down=[], catalog="- ERP", exhausted=exhausted)


def test_exhausted_turn_is_not_sent_back_to_systems() -> None:
    """上限に達したら社内システムを呼ぶよう差し戻さない（R5）。"""
    answer = "台帳では P-4001 の在庫は 35 です [1]。"
    d = Draft(answer=answer, question=QUESTION, results=[], registry=registry(), mcp=mcp(exhausted=True))
    found = pick(d)
    assert found is None or found.kind not in {"current", "system_missed", "system_gap"}
    d = Draft(answer=answer, question=QUESTION, results=[], registry=registry(), mcp=mcp())
    found = pick(d)
    assert found is not None and found.kind == "current"


def test_number_check_ignores_ids_and_times() -> None:
    """番号の中の数字と時刻は数えない（R7。PO-2026-0433・13:51）。"""
    answer = "ERP（2026年12月7日 13:51 取得）では PO-2026-0433 と PO-2026-0436 が発注済みで、在庫は 31 です。"
    assert check_numbers(answer, ["在庫 31", "2026-12-07"]).missing == []
    assert check_numbers("在庫は 77 です。", ["在庫 31"]).missing == ["77"]


def test_number_check_reads_registry() -> None:
    """要約で結果のメッセージが消えても、出典の台帳の値で照合する（R7）。"""
    answer = "P-1043 の現在庫は 3、標準単価は 24800 円です [2][3]。"
    d = Draft(answer=answer, question=QUESTION, results=[], registry=registry(), check_numbers=True)
    assert d.numbers.missing == []


def test_own_words_drops_pasted_quotes() -> None:
    """貼られた長い引用の語で差し戻さない（R11）。"""
    pasted = "こっちの回答間違ってるか見てみてください：\n「" + "結果は軸受の在庫です。" * 10 + "」"
    assert own_words(pasted) == "こっちの回答間違ってるか見てみてください：\n"
    assert own_words("「軸受」の在庫は？") == "「軸受」の在庫は？"
    assert own_words("見て\n```\n" + "x" * 100 + "\n```\nどう？") == "見て\n\nどう？"
