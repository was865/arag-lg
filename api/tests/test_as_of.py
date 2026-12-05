"""評価の「今日」（ARAG_TODAY、specs/043 R1）。"""

from datetime import date

from arag.agent.context import RunContext
from arag.agent.middleware import system_prompt
from arag.auth.principal import Principal

from .agent_fakes import FakeSearch, null_sessionmaker


def _ctx(**kw: object) -> RunContext:
    return RunContext(
        principal=Principal(user_id="u"), sessionmaker=null_sessionmaker, search=FakeSearch(), **kw
    )  # type: ignore[arg-type]


def test_prompt_uses_fixed_today() -> None:
    assert "今日は 2026年11月18日（Wed）" in system_prompt(_ctx(as_of=date(2026, 11, 18)))


def test_prompt_uses_real_today_without_fixed_date() -> None:
    assert "今日は 2026年11月18日" not in system_prompt(_ctx())
