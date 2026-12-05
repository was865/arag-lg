"""質問に無い補足の削除（specs/041 R18b）。1 つの値を尋ねる質問への回答から、
本文が引用していない資料だけを根拠にした「なお」「補足」の行を落とす。"""

from arag.agent.domain.asides import drop_asides, single_question

DOCS = {1: "第3版", 2: "第3版", 3: "ペナン", 4: "第2版", 5: "台帳"}


def test_single_question() -> None:
    assert single_question("HP-300 のケーシングボルトの締付トルクはいくつですか？")
    assert single_question("旧版ではいくつでしたか？")
    for q in [
        "第2版と第3版の違いは？",
        "なぜ変わったのですか",
        "変更の経緯を教えて",
        "部品をすべて挙げて",
        "",
    ]:
        assert not single_question(q), q


def test_drops_aside_lines_that_cite_only_new_documents() -> None:
    text = (
        "締付トルクは **52 N·m** です [1]。\n\n"
        "**補足:**\n"
        "- 第3版で 45 N·m から引き上げられました [2]。\n"
        "- ペナン工場の手順書でも 52 N·m です [3]。\n"
    )
    fixed, dropped = drop_asides(text, DOCS)
    assert "ペナン" not in fixed and "引き上げられました [2]" in fixed and "**補足:**" in fixed
    assert [d["documents"] for d in dropped] == [["ペナン"]]


def test_drops_naote_paragraph_and_empty_header() -> None:
    text = "第2版では **45 N·m** でした [4]。\n\nなお、第3版では 52 N·m です [1][2]。\n"
    fixed, dropped = drop_asides(text, DOCS)
    assert fixed.strip() == "第2版では **45 N·m** でした [4]。"
    assert len(dropped) == 1
    text2 = "グリスは KG-5 です [1]。\n\n**補足:**\n- 旧版は KG-2 でした [4][5]。\n"
    fixed2, _ = drop_asides(text2, DOCS)
    assert fixed2.strip() == "グリスは KG-5 です [1]。"


def test_keeps_asides_that_share_a_document_or_have_no_citation() -> None:
    # 本文の資料も引いている・引用の無い行・本文に引用が無い回答は触らない
    mixed = "64℃でした [1]。\n\nなお、再点検でも高く交換しました [1][5]。\n"
    assert drop_asides(mixed, DOCS) == (mixed, [])
    plain = "52 N·m です [1]。\n\nなお、対角に 2 回締めます。\n"
    assert drop_asides(plain, DOCS) == (plain, [])
    uncited = "52 N·m です。\n\nなお、旧版は 45 N·m です [4]。\n"
    assert drop_asides(uncited, DOCS) == (uncited, [])
    # 補足の印の無い行は本文
    body = "52 N·m です [1]。\n- 旧版は 45 N·m [4]。\n"
    assert drop_asides(body, DOCS) == (body, [])
