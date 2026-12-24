"""ファイル名からの改訂の候補（specs/057 R4）。"""

from datetime import UTC, datetime, timedelta

import pytest

from arag.revisions.candidates import Named, find_candidates, name_key

T0 = datetime(2026, 1, 1, tzinfo=UTC)


def _docs(*names: str) -> list[Named]:
    return [Named(id=i, filename=n, created_at=T0 + timedelta(days=i)) for i, n in enumerate(names)]


def _pairs(*names: str) -> list[tuple[str, str]]:
    return [(a.filename, b.filename) for a, b in find_candidates(_docs(*names))]


@pytest.mark.parametrize(
    ("older", "newer"),
    [
        ("HP-300分解手順書_第2版.docx", "HP-300分解手順書_第3版.docx"),
        ("規程 第二版.pdf", "規程 第三版.pdf"),
        ("spec_v1.2.pdf", "spec_v1.10.pdf"),
        ("spec-rev3.pdf", "spec-rev4.pdf"),
        ("就業規則.docx", "就業規則_改訂2.docx"),
        ("手順書_第２版.docx", "手順書_第3版.pdf"),
        ("就業規則.docx", "就業規則.docx"),
    ],
)
def test_versions_of_the_same_name(older: str, newer: str) -> None:
    assert _pairs(older, newer) == [(older, newer)]


def test_order_follows_the_version_not_the_upload() -> None:
    assert _pairs("a_第3版.docx", "a_第2版.docx") == [("a_第2版.docx", "a_第3版.docx")]


def test_three_versions_make_a_chain() -> None:
    assert _pairs("a_v1.pdf", "a_v3.pdf", "a_v2.pdf") == [("a_v1.pdf", "a_v2.pdf"), ("a_v2.pdf", "a_v3.pdf")]


@pytest.mark.parametrize(
    "names",
    [
        ("月次報告_2026-09.pptx", "月次報告_2026-10.pptx"),
        ("部品台帳_2026-09末.xlsx", "部品台帳_2026-10末.xlsx"),
        ("仕様書_HP-300.pdf", "仕様書_HP-320.pdf"),
        ("価格表_2026上期.xlsx", "価格表_2026下期.xlsx"),
        # 同じ版を別の形式で置いただけ
        ("手順書_第3版.docx", "手順書_第3版.pdf"),
    ],
)
def test_not_revisions(names: tuple[str, str]) -> None:
    assert _pairs(*names) == []


def test_key_keeps_model_numbers() -> None:
    assert name_key("HP-300分解手順書_第2版.docx") == ("hp-300分解手順書", (2,))
