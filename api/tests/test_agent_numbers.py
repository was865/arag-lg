"""回答の数字の照合（specs/026 R15）。"""

from arag.agent.domain.numbers import numbers_in, ungrounded

SRC = ["| P-1042 | SK-300 | 18400 | 6 | 10 |", "保存は五年間。再点検は十四日以内。不良率 0.8 %。合計 = 73600"]


def test_numbers_written_differently_still_match() -> None:
    answer = (
        "単価は 18,400 円（1万8,400円）[1]。再点検は 14 日以内、不良率は ０．８０％、合計 73,600 円 [2]。"
    )
    assert ungrounded(answer, SRC) == []


def test_numbers_not_in_sources_are_listed_in_order() -> None:
    assert ungrounded("単価は ¥17,800、送料 2,100 円です[1]。在庫 6。", SRC) == ["17,800", "2,100"]


def test_citation_marks_list_heads_and_single_digits_are_ignored() -> None:
    answer = "次の 3 点です[12]。\n1. 在庫を見る[15]\n2) 発注する\n12. 記録する"
    assert ungrounded(answer, SRC) == []


def test_numbers_from_the_question_and_models_count_as_known() -> None:
    assert ungrounded("HP-300 は 2026 年の 45 N·m です", ["HP-300 の 2026 年版", "45 N·m"]) == []
    assert ungrounded("45 N·m から 52 N·m", ["45 N·m"]) == ["52"]


def test_number_extraction() -> None:
    assert numbers_in("1,2 と 1,200 と 3.50") == {"1", "2", "1200", "3.5"}
    assert "250" in numbers_in("二百五十", kanji=True) and "30" in numbers_in("三〇", kanji=True)


def test_numbers_right_after_japanese_text_are_read() -> None:
    # 「温度64」「9月2日」の数字は、前が日本語でも数として拾う（hm43・hm63 の誤検知）
    assert "64" in numbers_in("軸受温度64℃") and "2" in numbers_in("9月2日")
    assert ungrounded("軸受温度は64℃でした[1]", ["軸受温度64℃（要注意）"]) == []
    assert ungrounded("前回は9月12日の点検です", ["前回 9月2日"]) == ["12"]
    # 型番の中の数字は今までどおり数えない
    assert numbers_in("SK300 と v1.25") == set()


# ── 回答の中の内訳から出せる合計・差（specs/026 T24、hm22） ──

PM04 = [
    "| 2026-09-02 | PM-04 | 30 |\n| 2026-09-12 | PM-04 | 25 |\n| 2026-09-19 | PM-04 | 80 |\n| 合計 | | 600 |"
]


def test_sum_of_grounded_numbers_in_the_answer_is_derived() -> None:
    from arag.agent.domain.numbers import check_numbers

    answer = "停止時間は合計 135 分です。\n- 30 分 [1]\n- 25 分 [1]\n- 80 分 [1]"
    assert ungrounded(answer, PM04) == []
    res = check_numbers(answer, PM04)
    assert res.missing == []
    assert res.derived == [{"value": "135", "op": "sum", "from": ["30", "25", "80"]}]


def test_sum_is_not_derived_when_a_part_is_not_grounded() -> None:
    # 70 は資料に無いので材料にしない → 135 も 70 も未確認のまま
    answer = "合計 135 分です（30 分・25 分・70 分）"
    assert ungrounded(answer, PM04) == ["135", "70"]


def test_difference_of_two_grounded_numbers_is_derived() -> None:
    from arag.agent.domain.numbers import check_numbers

    res = check_numbers("80 分と 25 分で、差は 55 分です", PM04)
    assert res.missing == [] and res.derived == [{"value": "55", "op": "diff", "from": ["80", "25"]}]


def test_no_rescue_when_answer_has_more_than_twelve_grounded_numbers() -> None:
    src = [" ".join(str(n) for n in range(10, 23))]  # 10〜22 の 13 個
    answer = " ".join(str(n) for n in range(10, 23)) + " の合計は 21 + 22 = 43"
    assert ungrounded(answer, src) == ["43"]


def test_small_products_are_not_derived() -> None:
    # 25 × 30 = 750 は 1,000 未満なので未確認のまま（calculate を使わせる。specs/054 R2）
    assert ungrounded("25 分 × 30 回 = 750 分", PM04) == ["750"]


def test_heading_section_numbers_are_ignored() -> None:
    # 見出しの節番号（「#### 1.1 月次点検」）は数として照合しない（specs/041。Qwen4 の PM-04 の報告）
    answer = "#### 1.1 月次点検\n在庫 6 [1]\n### 2.2 発注\n## 3. 記録\n1.25 倍です"
    assert ungrounded(answer, SRC) == ["1.25"]


# ── 積・百分率（specs/054 R1〜R4） ──

PRICE = [
    "HP-300 の標準価格は 1,280,000 円（税別）。10 台以上で標準価格から 8% 引き。",
    "12 台まとめて注文すると？",
]


def test_price_after_discount_is_derived_from_percent() -> None:
    from arag.agent.domain.numbers import check_numbers

    res = check_numbers("8% 引きなので 1,280,000 円 × 0.92 = 1,177,600 円です[1]", PRICE)
    assert res.missing == []
    assert res.derived == [
        {"value": "0.92", "op": "product", "from": ["(100% − 8%)"]},
        {"value": "1177600", "op": "product", "from": ["1280000", "(100% − 8%)"]},
    ]


def test_derived_number_becomes_material_for_the_next() -> None:
    from arag.agent.domain.numbers import check_numbers

    answer = "1 台あたり 102,400 円、12 台で 1,228,800 円の割引です（標準価格 1,280,000 円の 8%）[1]"
    res = check_numbers(answer, PRICE)
    assert res.missing == []
    assert res.derived == [
        {"value": "102400", "op": "product", "from": ["1280000", "8%"]},
        {"value": "1228800", "op": "product", "from": ["102400", "12"]},
    ]


def test_single_digit_quantity_times_price_is_derived() -> None:
    from arag.agent.domain.numbers import check_numbers

    src = ["| SK-300 | 18,400 | 6 | 10 |", "| 6309ZZ | 3,980 | 9 | 12 |", "不足 4", "不足 3"]
    answer = "4 個 × 18,400 = 73,600、3 個 × 3,980 = 11,940、合計 85,540 円"
    res = check_numbers(answer, src)
    assert res.missing == []
    assert res.derived[-1] == {"value": "85540", "op": "sum", "from": ["73600", "11940"]}


def test_wrong_product_stays_missing() -> None:
    # 1,280,000 × 12 × 0.92 は 14,131,200（保存してある回答にあった誤り）
    assert ungrounded("8% 引きで 1,280,000 × 12 × 0.92 = 14,150,400 円", PRICE) == ["14,150,400"]


def test_small_product_and_ungrounded_percent_are_not_derived() -> None:
    # 1,000 未満は偶然に一致しやすいので積では救わない。資料に無い割引率も材料にしない
    assert ungrounded("12 と 8 で 96 個", PRICE) == ["96"]
    assert ungrounded("5% 引きで 1,216,000 円（1,280,000 円から）", PRICE) == ["1,216,000"]


def test_checked_counts_only_what_was_compared() -> None:
    from arag.agent.domain.numbers import check_numbers

    # 1 桁の 3・型番の 300・時刻・2 度目の 1,280,000 は数えない
    answer = "HP-300 は 3 種類。13:51 時点で 1,280,000 円、12 台でも 1,280,000 円。送料 777 円"
    res = check_numbers(answer, PRICE)
    assert (res.matched, res.missing, res.checked) == (2, ["777"], 3)


def test_calculator_result_keeps_its_expression() -> None:
    from arag.agent.domain.numbers import check_numbers

    # 計算ツールの結果にだけ在る数は、資料に在った数と分けて、式を残す（specs/054 R10）
    calcs = ["1280000 * 15 * 0.92 = 17664000", "計算できませんでした: 式を読めませんでした"]
    res = check_numbers("15 台で 17,664,000 円（単価 1,280,000 円）[1]", [*PRICE, "15 台"], calcs)
    assert res.missing == []
    assert res.derived == [{"value": "17664000", "op": "calc", "from": ["1280000 * 15 * 0.92"]}]
    assert (res.matched, res.checked) == (2, 3)


def test_calculator_result_also_in_sources_is_a_match() -> None:
    from arag.agent.domain.numbers import check_numbers

    # 資料にも在る数・計算していない式・負の結果（符号が式と合わない）は、これまでどおり「在った」とする
    calcs = ["640000 * 2 = 1280000", "4500 = 4500", "33 - 45 = -12"]
    res = check_numbers("1,280,000 円、4,500 円、12 個の不足", ["標準価格 1,280,000 円"], calcs)
    assert (res.matched, res.missing, res.derived) == (3, [], [])


def test_calculator_result_used_by_another_calculation_keeps_its_expression() -> None:
    from arag.agent.domain.numbers import check_numbers

    calcs = ["1280000 * 0.92 = 1177600", "1177600 * 15 = 17664000"]
    res = check_numbers("1 台 1,177,600 円、15 台で 17,664,000 円", [*PRICE, "15 台"], calcs)
    assert [(d["value"], d["from"]) for d in res.derived] == [
        ("1177600", ["1280000 * 0.92"]),
        ("17664000", ["1177600 * 15"]),
    ]
