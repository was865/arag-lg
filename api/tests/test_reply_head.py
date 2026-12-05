"""差し戻しへの返事の前置きを回答から外す（specs/041 R18g）。"""

from arag.agent.domain.reply_head import strip_reply_head


def test_reply_paragraph_and_rule_are_removed() -> None:
    text = (
        "失礼しました。「約 1.5 か月」という数字は資料になく、私の推測でした。以下、訂正した回答です。"
        "\n\n---\n\n## 結論\n\n食い違いはありません [1]。"
    )
    out, head = strip_reply_head(text)
    assert out == "## 結論\n\n食い違いはありません [1]。"
    assert head is not None and head.startswith("失礼しました")


def test_short_apology_line_is_removed() -> None:
    text = "すみません、根拠がありませんでした。訂正します。\n\n部品台帳と ERP は一致しています [1]。"
    out, head = strip_reply_head(text)
    assert out == "部品台帳と ERP は一致しています [1]。" and head


def test_answer_without_reply_is_kept() -> None:
    text = "第3版の締付トルクは 52 N·m です [1]。\n\n第2版は 45 N·m でした [2]。"
    assert strip_reply_head(text) == (text, None)


def test_reply_alone_is_kept() -> None:
    """前置きだけで本文が無いなら外さない（外すと空になる）。"""
    text = "申し訳ありません。資料に記載が見つかりませんでした。"
    assert strip_reply_head(text) == (text, None)


def test_long_first_paragraph_is_kept() -> None:
    """本文の段落の途中に「訂正」があるだけなら外さない。"""
    text = "第3版では締付トルクを 52 N·m に訂正し、" + "あ" * 200 + " [1]。\n\n以上です。"
    assert strip_reply_head(text) == (text, None)


def test_cited_first_paragraph_is_kept() -> None:
    text = "ご指摘の点は第5条に書かれています [1]。\n\n連絡先は内線 2417 です [1]。"
    assert strip_reply_head(text) == (text, None)
