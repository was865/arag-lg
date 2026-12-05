"""模擬のサーバに共通の部品: 利用者の身元・時計・DB・結果の形（specs/032 design §2）。"""

import os
import sqlite3
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import jwt

JST = timezone(timedelta(hours=9))
ISSUER = "arag"


# ── 身元 ──


class IdentityError(Exception):
    """身元が無い・署名が合わない・期限切れ・宛先が違う。"""


@dataclass(frozen=True)
class Identity:
    user_id: str
    depts: frozenset[str]
    # 呼び出し側が指定した基準日（評価の前提の日付。specs/043 R4）。無ければ None
    as_of: date | None = None

    def in_any(self, depts: frozenset[str]) -> bool:
        return bool(self.depts & depts)


def identity_key() -> str:
    key = os.environ.get("ARAG_MCP_IDENTITY_KEY", "")
    if not key:
        raise IdentityError("ARAG_MCP_IDENTITY_KEY が設定されていません")
    return key


def verify_identity(authorization: str | None, *, audience: str, key: str) -> Identity:
    """`Authorization: Bearer <JWT>` から身元を取り出す（HS256・`aud`・`exp`・`iss`）。"""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise IdentityError("身元（Bearer）がありません")
    token = authorization.split(" ", 1)[1].strip()
    try:
        claims = jwt.decode(
            token,
            key,
            algorithms=["HS256"],
            audience=audience,
            issuer=ISSUER,
            options={"require": ["sub", "aud", "exp", "iss"]},
        )
    except jwt.PyJWTError as e:
        raise IdentityError(f"身元を確かめられません: {e}") from e
    depts = claims.get("depts") or []
    if not isinstance(depts, list) or not all(isinstance(d, str) for d in depts):
        raise IdentityError("depts が文字列の一覧ではありません")
    raw = claims.get("as_of")
    try:
        as_of = date.fromisoformat(raw) if raw else None
    except (TypeError, ValueError) as e:
        raise IdentityError("as_of が YYYY-MM-DD ではありません") from e
    return Identity(user_id=str(claims["sub"]), depts=frozenset(depts), as_of=as_of)


def issue_identity(
    user_id: str, depts: list[str], *, audience: str, key: str, ttl_s: int = 60, as_of: str | None = None
) -> str:
    """テストと手元の確かめ用（本番の発行は api 側）。"""
    now = datetime.now(UTC)
    claims: dict[str, Any] = {
        "sub": user_id,
        "depts": depts,
        "aud": audience,
        "iss": ISSUER,
        "iat": now,
        "exp": now + timedelta(seconds=ttl_s),
    }
    if as_of is not None:
        claims["as_of"] = as_of
    return jwt.encode(claims, key, algorithm="HS256")


# ── 時計 ──


# 評価の題（eval/suites/harukaze_systems など）が前提にする「今日」。評価は MOCK_TODAY にこれを渡して動かす
EVAL_TODAY = "2026-11-18"


# 要求ごとの基準日（身元の as_of。specs/043 R4）
_AS_OF: ContextVar[date | None] = ContextVar("mock_as_of", default=None)


@contextmanager
def as_of_scope(as_of: date | None) -> Iterator[None]:
    """この中の today()・now() を基準日にする（None なら何もしない）。"""
    token = _AS_OF.set(as_of)
    try:
        yield
    finally:
        _AS_OF.reset(token)


def today() -> date:
    """模擬の「今日」。順に、要求の基準日（身元の as_of）→ MOCK_TODAY → 実際の今日（JST）。

    以前は既定で 2026-11-18 に固定していたが、画面で「最新にする」で取り直しても「16 日前」と出るなど、
    ふだんの操作やデモで不自然だった（specs/032）。評価は題集の前提の日付を身元で渡す（specs/043）。"""
    if (req := _AS_OF.get()) is not None:
        return req
    fixed = os.environ.get("MOCK_TODAY", "").strip()
    return date.fromisoformat(fixed) if fixed else datetime.now(JST).date()


def now() -> datetime:
    """取得の時刻: 日付は模擬の今日、時:分は実際の時刻（JST）。"""
    real = datetime.now(JST)
    return datetime.combine(today(), real.time().replace(second=0, microsecond=0), tzinfo=JST)


# ── DB ──


def open_ro(path: Path) -> sqlite3.Connection:
    """読み取り専用で開く（書けない。R6）。発行した SQL は呼び出しごとに記録する（specs/036 R3）。"""
    con = sqlite3.connect(f"file:{path}?mode=ro", uri=True, check_same_thread=False)
    con.row_factory = sqlite3.Row
    con.set_trace_callback(_sql_trace)
    return con


# 呼び出しごとの SQL の記録（specs/036 R3・R5）
MAX_QUERIES = 30
MAX_TEXT = 4000
_LOG: ContextVar[list[dict[str, Any]] | None] = ContextVar("mock_query_log", default=None)


def _sql_trace(statement: str) -> None:
    log = _LOG.get()
    if log is not None and len(log) < MAX_QUERIES:
        log.append({"lang": "sql", "text": statement.strip()[:MAX_TEXT], "ms": None, "rows": None})


# SQL の用途の一言（specs/042 R13）。問い合わせの側が文の一部と用途を登録し、記録に添える
_PURPOSES: list[tuple[str, str]] = []


def describe(fragment: str, purpose: str) -> None:
    """fragment を含む SQL に用途の一言を付ける（先に登録したものが優先）。"""
    _PURPOSES.append((fragment, purpose))


def purpose_of(sql: str) -> str | None:
    return next((p for f, p in _PURPOSES if f in sql), None)


class _Rows:
    """読み終えた行（cursor の代わり。行数と時間を測るため先に読み切る）。"""

    def __init__(self, rows: list[sqlite3.Row]) -> None:
        self._rows = rows

    def __iter__(self) -> Any:
        return iter(self._rows)

    def fetchone(self) -> sqlite3.Row | None:
        return self._rows[0] if self._rows else None

    def fetchall(self) -> list[sqlite3.Row]:
        return self._rows


class _TracedCon:
    """execute ごとに、trace に残った文へ用途・行数・時間を足す接続（specs/042 R14）。"""

    def __init__(self, con: sqlite3.Connection, log: list[dict[str, Any]]) -> None:
        self._con, self._log = con, log

    def execute(self, sql: str, params: Any = ()) -> _Rows:
        n = len(self._log)
        t0 = time.perf_counter()
        rows = self._con.execute(sql, params).fetchall()
        ms = round((time.perf_counter() - t0) * 1000, 2)
        if len(self._log) > n:
            self._log[n].update(ms=ms, rows=len(rows), purpose=purpose_of(sql))
        return _Rows(rows)

    def __getattr__(self, name: str) -> Any:
        return getattr(self._con, name)


def traced(fn: Callable[..., dict[str, Any]], *args: Any, **kw: Any) -> dict[str, Any]:
    """fn を呼び、発行した SQL（値を埋め込んだ文）と用途・行数・時間を trace に足して返す。"""
    log: list[dict[str, Any]] = []
    if args and isinstance(args[0], sqlite3.Connection):
        args = (_TracedCon(args[0], log), *args[1:])
    token = _LOG.set(log)
    t0 = time.perf_counter()
    try:
        out = fn(*args, **kw)
    finally:
        _LOG.reset(token)
    trace = {"backend": "sqlite", "ms": round((time.perf_counter() - t0) * 1000, 1), "calls": len(log), "queries": log}
    return {**out, "trace": trace}


def like(term: str) -> str:
    return "%" + term.replace("%", "").replace("_", "").strip() + "%"


# ── 結果 ──


def table(
    system: str,
    title: str,
    columns: list[str],
    rows: list[list[Any]],
    *,
    basis: str,
    restricted: list[str] | None = None,
    note: str | None = None,
) -> dict[str, Any]:
    """ツールの結果: 列名付きの行・件数・取得の時刻・時点の説明。"""
    out: dict[str, Any] = {
        "system": system,
        "title": title,
        "fetched_at": now().isoformat(timespec="minutes"),
        "basis": basis,
        "columns": columns,
        "rows": rows,
        "total": len(rows),
    }
    if restricted:
        out["restricted"] = restricted
    if note:
        out["note"] = note
    return out


def forbidden(system: str, message: str) -> dict[str, Any]:
    """権限が無いという返事（R16。api はこれを mcp_denied として記録する）。"""
    return {
        "system": system,
        "error": "forbidden",
        "message": message,
        "fetched_at": now().isoformat(timespec="minutes"),
    }


def current_basis(system: str) -> str:
    return f"{system} の現在の値（{now():%Y-%m-%d %H:%M} 取得）"
