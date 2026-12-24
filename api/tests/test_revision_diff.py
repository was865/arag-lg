"""版の比較（specs/057 R11・R13）。"""

from arag.revisions.diff import Part, changed_passages, compare_versions, diff_units, split_units

_BODY = (
    "ケーシングボルト（M12）を対角の順に締める。締付トルクは {} N·m とする。\n"
    "| 部品 | 数量 |\n| Oリング | 2 個 |"
)
OLD, NEW = _BODY.format(45), _BODY.format(52)


def _text(segments: list[dict[str, str]], *ops: str) -> str:
    return "".join(s["text"] for s in segments if s["op"] in ops)


def test_units_are_sentences_and_table_rows() -> None:
    assert split_units(OLD) == [
        "ケーシングボルト（M12）を対角の順に締める。",
        "締付トルクは 45 N·m とする。",
        "| 部品 | 数量 |",
        "| Oリング | 2 個 |",
    ]


def test_table_rules_are_not_units() -> None:
    assert split_units("| a | b |\n|---|:--:|\n| 1 | 2 |") == ["| a | b |", "| 1 | 2 |"]


def test_only_the_changed_part_is_marked() -> None:
    rows = diff_units(split_units(OLD), split_units(NEW))
    assert [r.kind for r in rows] == ["changed"]
    assert _text(rows[0].segments, "same", "del") == "締付トルクは 45 N·m とする。"
    assert _text(rows[0].segments, "same", "ins") == "締付トルクは 52 N·m とする。"
    assert _text(rows[0].segments, "del") == "45"


def test_width_and_spacing_are_not_changes() -> None:
    rows = diff_units(["締付トルクは 45 N·m とする。"], ["締付トルクは４５N·mとする。"])
    assert rows == []


def test_added_and_removed_sentences() -> None:
    rows = diff_units(
        ["グリスを塗る。", "周囲を清掃して終える。"], ["グリスを塗る。", "漏れの有無を 10 分間みる。"]
    )
    assert [(r.kind, _text(r.segments, "same", "del", "ins")) for r in rows] == [
        ("removed", "周囲を清掃して終える。"),
        ("added", "漏れの有無を 10 分間みる。"),
    ]


def test_changed_passages_show_the_current_sentence() -> None:
    rows = changed_passages([OLD], split_units(NEW))
    assert [(r.kind, _text(r.segments, "del"), _text(r.segments, "ins")) for r in rows] == [
        ("changed", "45", "52")
    ]


def test_changed_passages_is_empty_when_the_passage_survives_anywhere() -> None:
    assert changed_passages([OLD], split_units("まえがき。\n" + OLD)) == []


def test_changed_passages_reports_removed_sentences_only_from_the_citation() -> None:
    rows = changed_passages(["周囲を清掃して終える。"], split_units("別の話題について述べる章。"))
    assert [r.kind for r in rows] == ["removed"]


def test_compare_versions_pairs_sections_despite_the_version_in_headings() -> None:
    old = [Part("手順書（第2版） > 1. 分解", "電源を切る。"), Part("手順書（第2版） > 2. 組立", OLD)]
    new = [
        Part("手順書（第3版） > 1. 分解", "電源を切る。"),
        Part("手順書（第3版） > 2. 組立", NEW),
        Part("手順書（第3版） > 3. 確認", "漏れをみる。"),
    ]
    d = compare_versions(old, new)
    assert d.same_sections == 1
    assert [(s.kind, s.heading) for s in d.sections] == [
        ("changed", "手順書（第3版） > 2. 組立"),
        ("added", "手順書（第3版） > 3. 確認"),
    ]
