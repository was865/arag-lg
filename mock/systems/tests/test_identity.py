import time

import jwt
import pytest

from mock_systems.common import ISSUER, IdentityError, issue_identity, verify_identity

from .conftest import KEY


def test_roundtrip() -> None:
    tok = issue_identity("u1", ["保全課"], audience="erp", key=KEY)
    ident = verify_identity(f"Bearer {tok}", audience="erp", key=KEY)
    assert ident.user_id == "u1"
    assert ident.depts == frozenset({"保全課"})


@pytest.mark.parametrize(
    "header",
    [
        None,
        "Basic abc",
        f"Bearer {issue_identity('u1', [], audience='cmms', key=KEY)}",  # 宛先が違う
        f"Bearer {issue_identity('u1', [], audience='erp', key='other-key-0123456789abcdef0123456')}",  # 署名が違う
        "Bearer "
        + jwt.encode({"sub": "u1", "aud": "erp", "iss": ISSUER, "exp": int(time.time()) - 5}, KEY),  # 期限切れ
    ],
)
def test_rejects(header: str | None) -> None:
    with pytest.raises(IdentityError):
        verify_identity(header, audience="erp", key=KEY)


def test_today_is_the_real_date_unless_fixed(monkeypatch) -> None:  # type: ignore[no-untyped-def]
    # MOCK_TODAY が無ければ実際の今日（画面で取り直した時刻が「16 日前」にならない）。評価は固定する
    from datetime import date, datetime

    from mock_systems.common import JST, today

    monkeypatch.delenv("MOCK_TODAY", raising=False)
    assert today() == datetime.now(JST).date()
    monkeypatch.setenv("MOCK_TODAY", "")
    assert today() == datetime.now(JST).date()
    monkeypatch.setenv("MOCK_TODAY", "2026-11-18")
    assert today() == date(2026, 11, 18)


def test_identity_carries_as_of() -> None:
    """身元の基準日（specs/043 R4）。無ければ None、形が違えば拒む。"""
    from datetime import date

    tok = issue_identity("u1", [], audience="erp", key=KEY, as_of="2026-11-18")
    assert verify_identity(f"Bearer {tok}", audience="erp", key=KEY).as_of == date(2026, 11, 18)
    assert (
        verify_identity(f"Bearer {issue_identity('u1', [], audience='erp', key=KEY)}", audience="erp", key=KEY).as_of
        is None
    )
    with pytest.raises(IdentityError):
        verify_identity(
            f"Bearer {issue_identity('u1', [], audience='erp', key=KEY, as_of='11/18')}", audience="erp", key=KEY
        )


def test_request_as_of_wins_over_mock_today(monkeypatch) -> None:  # type: ignore[no-untyped-def]
    from datetime import date

    from mock_systems.common import as_of_scope, today

    monkeypatch.setenv("MOCK_TODAY", "2026-12-01")
    with as_of_scope(date(2026, 11, 18)):
        assert today() == date(2026, 11, 18)
    assert today() == date(2026, 12, 1)
    with as_of_scope(None):
        assert today() == date(2026, 12, 1)
