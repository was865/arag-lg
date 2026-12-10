"""回答の値の差し込み（specs/046 R1〜R4）。"""

from arag.agent.domain.slots import EMPTY, MISSING, Table, fill, has_slots

STOCK = Table(
    3,
    ["部品番号", "名称", "現在庫", "発注点", "未入荷の発注数"],
    [
        ["P-1043", "メカニカルシール MS-30", 3, 4, 4],
        ["P-2011", "軸受 6309ZZ", 7, 12, 6],
    ],
)
PO = Table(
    4,
    ["発注番号", "部品番号", "数量", "納期", "入荷日"],
    [["PO-2026-0433", "P-1043", 4, "2026-11-28", ""]],
    restricted=["仕入単価（円）"],
)
TABLES = {3: STOCK, 4: PO}


def test_values_and_marks_per_line() -> None:
    got = fill("P-1043 の現在庫は {{3|P-1043|現在庫}} 個、発注点は {{3|P-1043|発注点}} 個です。", TABLES)
    assert got.text == "P-1043 の現在庫は 3 個、発注点は 4 個です [3]。"
    assert got.filled == 2 and not got.missing


def test_table_row_gets_one_mark_in_last_cell() -> None:
    got = fill("| P-2011 | {{3|P-2011|現在庫}} | {{3|P-2011|発注点}} |", TABLES)
    assert got.text == "| P-2011 | 7 | 12 [3] |"


def test_calc_and_empty_value() -> None:
    got = fill(
        "不足は {{calc|{{3|P-2011|発注点}}-{{3|P-2011|現在庫}}}} 個。入荷日は {{4|PO-2026-0433|入荷日}}。",
        TABLES,
    )
    assert got.text == f"不足は 5 個。入荷日は {EMPTY} [3][4]。"


def test_wrong_source_number_is_redirected() -> None:
    got = fill("納期 {{3|PO-2026-0433|納期}}", TABLES)
    assert got.text == "納期 2026-11-28 [4]"
    assert got.redirected == [{"slot": "3|PO-2026-0433|納期", "to": 4}]


def test_missing_values_say_why() -> None:
    blocked = [{"tool": "get_stock", "args": {"part": "P-3120, P-4001"}}]
    got = fill(
        "P-4001: {{3|P-4001|現在庫}}。単価: {{4|PO-2026-0433|仕入単価（円）}}。"
        "X: {{3|P-9999|現在庫}}。崩れ {{3|P-1043}}",
        TABLES,
        blocked,
    )
    assert MISSING["limit"] in got.text and MISSING["restricted"] in got.text
    assert [m["reason"] for m in got.missing] == ["limit", "restricted", "unknown", "unknown"]
    # 書き誤り（差し戻す対象）は、上限・権限で無いものだけ
    assert len(got.errors) == 2
    assert "{{" not in got.text


def test_text_without_slots_is_unchanged() -> None:
    assert not has_slots("在庫は 3 個です [3]。")
    assert fill("在庫は 3 個です [3]。", TABLES).text == "在庫は 3 個です [3]。"


PARTS = Table(
    8,
    ["部品番号", "名称", "標準単価（円）", "発注点"],
    [["P-1042", "シールキット SK-300", 18400, 10]],
)


def test_column_without_unit_suffix_matches() -> None:
    # 列の名前の末尾の単位（「（円）」）を落として書いても、1 つに決まれば入れる（2026-12-09 の hm16）
    got = fill("標準単価は {{8|P-1042|標準単価}} 円です。", {8: PARTS})
    assert got.text == "標準単価は 18400 円です [8]。"
    assert got.filled == 1 and not got.missing


def test_unit_suffix_is_not_matched_when_ambiguous() -> None:
    t = Table(9, ["部品番号", "単価（円）", "単価（ドル）"], [["P-1", 100, 1]])
    got = fill("{{9|P-1|単価}}", {9: t})
    assert got.missing and got.missing[0]["reason"] == "unknown"


def test_missing_value_drops_the_unit_after_it() -> None:
    # 値が無いときに「確かめられなかった 円」と単位だけ残さない
    got = fill("単価は {{8|P-1042|仕入先}} 円です。在庫は {{8|P-9999|発注点}}個。", {8: PARTS})
    assert "確かめられなかった 円" not in got.text and "確かめられなかった個" not in got.text
    assert got.text == f"単価は {MISSING['unknown']}です。在庫は {MISSING['unknown']}。"


def test_missing_entry_names_the_table_columns() -> None:
    # 差し戻しで正しい列の名前を示せるよう、資料の表の列を添える
    got = fill("{{8|P-1042|仕入先}}", {8: PARTS})
    assert got.missing[0]["columns"] == ["部品番号", "名称", "標準単価（円）", "発注点"]


ORDERS = Table(5, ["発注番号", "数量（個）", "納期"], [["PO-2026-0433", 4, "2026-11-28"]])


def test_unit_of_the_column_is_put_in_with_the_value() -> None:
    # 単位も値の一部: 列の名前に単位があれば、値と一緒にシステムが入れ、モデルが書いた助数詞は替える
    # （発注 1 件・4 個を「4 件」と書いた。2026-12-10）
    assert (
        fill("未入荷は {{5|PO-2026-0433|数量}} 件あります。", {5: ORDERS}).text
        == "未入荷は 4 個あります [5]。"
    )
    assert fill("数量は {{5|PO-2026-0433|数量}}です。", {5: ORDERS}).text == "数量は 4 個です [5]。"
    assert fill("数量は {{5|PO-2026-0433|数量（個）}} 個。", {5: ORDERS}).text == "数量は 4 個 [5]。"
    # 単位の無い列は今までどおり（モデルが書いた語を残す）
    assert fill("納期は {{5|PO-2026-0433|納期}} です。", {5: ORDERS}).text == "納期は 2026-11-28 です [5]。"
