"""問い合わせと権限（R2・R4・R16）。"""

from mock_systems import queries as q

from .conftest import who


def _col(res, name):  # type: ignore[no-untyped-def]
    i = res["columns"].index(name)
    return [r[i] for r in res["rows"]]


def test_stock_now_differs_from_ledger(con) -> None:  # type: ignore[no-untyped-def]
    res = q.get_stock(con("erp"), who("製造課"), "SK-300")
    assert _col(res, "現在庫（個）") == [15]
    assert _col(res, "発注点との比較") == ["発注点を満たしている"]
    assert "取得" in res["basis"]
    res = q.get_stock(con("erp"), who(), "6309ZZ")
    assert _col(res, "現在庫（個）") == [7]
    assert _col(res, "未入荷の数量（個）") == [6]
    assert _col(res, "発注点との比較") == ["発注点を下回っている"]


def test_stock_all_and_many_parts(con) -> None:  # type: ignore[no-untyped-def]
    # 全部品を 1 回で（specs/045 R3）
    res = q.get_stock(con("erp"), who(), "")
    assert len(res["rows"]) == 8
    assert _col(res, "部品番号")[0] == "P-1042"
    # 複数の部品をカンマ・空白で
    res = q.get_stock(con("erp"), who(), "P-1043, P-2011 KG-2")
    assert _col(res, "部品番号") == ["P-1043", "P-2011", "P-4002"]
    assert _col(res, "現在庫（個）") == [3, 7, 0]


def test_obsolete_part(con) -> None:  # type: ignore[no-untyped-def]
    res = q.get_stock(con("erp"), who(), "KG-2")
    assert _col(res, "現在庫（個）") == [0]
    assert _col(res, "発注点との比較") == ["廃止（発注しない）"]


def test_unit_cost_only_for_purchasing(con) -> None:  # type: ignore[no-untyped-def]
    res = q.list_purchase_orders(con("erp"), who("製造課"), part="6309ZZ")
    assert "仕入単価（円）" not in res["columns"]
    assert res["restricted"] == ["仕入単価（円）"]
    assert "3850" not in str(res)
    res = q.list_purchase_orders(con("erp"), who("購買課"), part="6309ZZ")
    assert _col(res, "仕入単価（円）") == [3850]
    assert "restricted" not in res


def test_overdue_and_open_orders(con) -> None:  # type: ignore[no-untyped-def]
    res = q.list_purchase_orders(con("erp"), who(), status="未入荷")
    assert _col(res, "発注番号") == ["PO-2026-0433", "PO-2026-0436"]
    assert _col(res, "状態") == ["発注済み", "発注済み（納期を過ぎて未入荷）"]


def test_work_orders_forbidden_outside_maintenance(con) -> None:  # type: ignore[no-untyped-def]
    res = q.list_work_orders(con("cmms"), who("購買課"))
    assert res["error"] == "forbidden"
    res = q.list_work_orders(con("cmms"), who("保全課"), status="未完了")
    assert _col(res, "作業指示番号") == ["WO-1107", "WO-1109"]


def test_work_records_with_procedure(con) -> None:  # type: ignore[no-untyped-def]
    res = q.list_work_records(con("cmms"), who(), equipment="AL-01", since="2026-10-01", until="2026-10-31")
    assert _col(res, "使った手順書") == ["HP-300分解手順書 第3版"]


def test_people_never_show_private_phone(con) -> None:  # type: ignore[no-untyped-def]
    res = q.find_people(con("directory"), who("保全課"), "保全課")
    assert "090-" not in str(res)
    assert "高梨 誠" in _col(res, "氏名")
    assert _col(q.find_people(con("directory"), who(), "高梨誠"), "内線") == ["2417"]
    assert _col(q.find_people(con("directory"), who(), "保全課長"), "氏名") == ["高梨 誠"]


def test_issues(con) -> None:  # type: ignore[no-untyped-def]
    res = q.search_issues(con("tickets"), who(), "品質会議", status="未完了")
    assert _col(res, "課題番号") == ["Q-003"]
    # 空白で区切った語は、すべてを含む課題（「PM-04 異音」で「PM-04 の異音」が当たる）
    assert _col(q.search_issues(con("tickets"), who(), "PM-04 異音"), "課題番号") == ["Q-004"]
    # 一覧に最新の経過（最後のコメント）を添える
    assert "0.4%" in _col(res, "最新の経過")[0]
    res = q.get_issue(con("tickets"), who(), "q-002")
    assert res["issue"]["状態"] == "完了"
    assert len(res["rows"]) == 2


def test_traced_call_returns_the_sql_it_ran(con) -> None:  # type: ignore[no-untyped-def]
    """呼び出しごとに発行した SQL（値を埋め込んだ文）を trace に返す（specs/036 R3）。"""
    from mock_systems.common import traced

    res = traced(q.list_work_records, con("cmms"), who("製造課"), equipment="PM-04")
    qs = res["trace"]["queries"]
    assert qs and all(x["lang"] == "sql" for x in qs)
    assert any("PM-04" in x["text"] for x in qs) and not any("?" in x["text"] for x in qs)
    assert res["trace"]["backend"] == "sqlite" and isinstance(res["trace"]["ms"], (int, float))


def test_traced_queries_carry_purpose_rows_and_time(con) -> None:  # type: ignore[no-untyped-def]
    """SQL ごとに用途の一言・返した行数・時間を添える（specs/042 R13・R14）。"""
    from mock_systems.common import traced

    res = traced(q.get_stock, con("erp"), who("資材係"), part="P-1042")
    qs = res["trace"]["queries"]
    assert res["rows"] and len(qs) >= 3
    first, total = qs[0], qs[1]
    assert first["purpose"] == "部品を番号・名前・適用機種で探す" and first["rows"] == 1
    assert total["purpose"] == "在庫の数（入出庫の合計）" and total["rows"] == 1
    assert all(isinstance(x["ms"], (int, float)) for x in qs)
    # 値を埋め込んだ文のまま（従来どおり）
    assert "'%P-1042%'" in first["text"]


def test_purchase_orders_by_supplier(con) -> None:  # type: ignore[no-untyped-def]
    """仕入先（名前の一部・コード）で発注を絞る（specs/046 の試走。Aster Seals の未入荷）。"""
    for term in ("Aster Seals", "aster", "S-07"):
        res = q.list_purchase_orders(con("erp"), who(), supplier=term, status="発注済み")
        assert _col(res, "発注番号") == ["PO-2026-0433"], term
    assert q.list_purchase_orders(con("erp"), who(), supplier="無い会社")["rows"] == []
