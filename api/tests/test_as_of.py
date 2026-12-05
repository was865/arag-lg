"""基準日（specs/043 R1〜R5）。"""

from datetime import date

import jwt
import pytest

from arag.agent.context import RunContext
from arag.agent.middleware import system_prompt
from arag.agent.service import check_as_of
from arag.auth.principal import Principal
from arag.errors import ApiError
from arag.mcp.client import Caller, Endpoint, auth_headers
from arag.settings import Settings

from .agent_fakes import FakeSearch, null_sessionmaker

KEY = "test-key-0123456789abcdef0123456789"


def _ctx(**kw: object) -> RunContext:
    return RunContext(
        principal=Principal(user_id="u"), sessionmaker=null_sessionmaker, search=FakeSearch(), **kw
    )  # type: ignore[arg-type]


def test_prompt_uses_as_of_as_today() -> None:
    assert "今日は 2026年11月18日（Wed）" in system_prompt(_ctx(as_of=date(2026, 11, 18)))


def test_prompt_uses_real_today_without_as_of() -> None:
    assert "今日は 2026年11月18日" not in system_prompt(_ctx())


def _claims(caller: Caller) -> dict[str, object]:
    h = auth_headers(Endpoint("erp", "http://x/mcp", "identity"), caller, KEY)
    return jwt.decode(h["Authorization"].split()[1], options={"verify_signature": False})


def test_identity_carries_as_of_only_when_set() -> None:
    assert _claims(Caller("u", (), as_of="2026-11-18"))["as_of"] == "2026-11-18"
    assert "as_of" not in _claims(Caller("u", ()))


def test_as_of_only_with_dev_auth() -> None:
    check_as_of(Settings(auth_mode="dev"), date(2026, 11, 18))
    check_as_of(Settings(auth_mode="jwt"), None)
    with pytest.raises(ApiError) as e:
        check_as_of(Settings(auth_mode="jwt"), date(2026, 11, 18))
    assert e.value.status == 403
