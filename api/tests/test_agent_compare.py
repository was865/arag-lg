"""章の突き合わせと正規表現の検査（specs/039 R10）。"""

from arag.agent.domain.compare import Part, check_pattern, compare, snippet


def test_compare_matches_by_heading_and_reports_changes() -> None:
    a = [
        Part("1 適用範囲", "HP-300 に適用する。"),
        Part("2 締付トルク", "M10 は 48 N·m。\nM12 は 80 N·m。"),
        Part("3 旧手順", "古い手順。"),
    ]
    b = [
        Part("1 適用範囲", "HP-300 に適用する。"),
        Part("2 締め付けトルク", "M10 は 52 N·m。\nM12 は 80 N·m。"),
        Part("4 新しい点検", "点検を足す。"),
    ]
    c = compare(a, b)
    assert c.same == 1 and c.removed == [2] and c.added == [2]
    [(i, j, lines)] = c.changed
    assert (i, j) == (1, 1)
    assert "- M10 は 48 N·m。" in lines and "+ M10 は 52 N·m。" in lines
    assert lines[0].startswith("見出し: 2 締付トルク → 2 締め付けトルク")


def test_check_pattern_rejects_nested_and_long() -> None:
    assert check_pattern(r"SK-?300") is None
    assert check_pattern(r"(a+)+$") is not None
    assert check_pattern("x" * 201) is not None
    assert check_pattern("[") is not None
    assert check_pattern("  ") is not None


def test_snippet_shows_context_around_match() -> None:
    text = "あ" * 300 + "SK-300 の発注点" + "い" * 300
    s = snippet(text, "sk-300", width=10)
    assert s.startswith("…") and "SK-300 の発注点" in s and s.endswith("…")
