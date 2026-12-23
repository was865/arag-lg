"""最終回答の下書きの確認（差し戻し）の規則（specs/026 ④・031・032・037 R8〜R10）。

規則の層: LangChain のメッセージではなく、このターンを写した値（Draft）を受け取る。
規則は RULES に並べた順に確かめ、最初に当てはまった 1 つで差し戻す。種類を足すときは RULES に 1 行足す。
効き目を比べてから足す（止めた構成との比較。specs/048。調べ残し・章の見出し・数字・
省略の読み残し・理由の裏付けは、比べて効き目が無かったので消した）。
"""

from __future__ import annotations

import re
from collections.abc import Callable, Collection
from dataclasses import dataclass, field
from functools import cached_property
from typing import TYPE_CHECKING, Any

from arag.agent.domain.numbers import NumberCheck, check_numbers, numbers_in
from arag.agent.domain.system_questions import (
    asks_current,
    current_note,
    missed_systems,
    system_missed_note,
)
from arag.agent.domain.tool_output import ToolOutput

if TYPE_CHECKING:
    from arag.agent.context import McpRun, Primer
    from arag.agent.domain.citations import CitationRegistry

# 差し戻しの依頼に添える（書き直しで出典番号が落ちて引用が付かなくなるのを防ぐ）。
# 「[n]」と書くと小さいモデルがそのまま写すので、実際の数字の例で示す
KEEP_CITATIONS = "書き直すときも、根拠にした資料の出典番号（[3] など、実際の番号）を残してください。"
# 下書きが「資料に無い」「見つからない」などと認めているか（日本語・英語。引用の付け忘れの確認で除く）
GAP = re.compile(
    r"記載(されていない|されていません|がない|がありません|はありません)|見つかりません|見つからな|見当たりません|見当たらな|不明|"
    r"確認(することは|することが|が|は)?でき(ません|ない|なかった)|"
    r"分かりません|わかりません|確認(する|が)必要|情報(が)?不足|計算(することは|は)?でき(ません|ない)|"
    r"特定(することは|することが|は)?でき(ません|ない)|答え(することは|することが|ることは|ることが)?でき(ません|ない)|"
    r"not (mentioned|found|available|specified)|no information|could not find|unknown",
    re.IGNORECASE,
)
SEARCH_TOOLS = {"search", "keyword_search"}
TABLE_NOTE = (
    "この質問は、表の行を条件で選ぶ・数える・集計する必要があります。目で比べたり暗算したりすると誤ります。"
    "回答する前に table_query を使ってください（source に表のある資料の出典番号、where に行の条件、"
    "必要なら compute に行ごとの計算式）。その結果どおりに答えてください。" + KEEP_CITATIONS
)
PHANTOM_NOTE = (
    "この下書きの出典番号 {marks} の資料は、このターンにありません"
    "（ツールを呼んで得た結果だけに番号があります）。"
    "社内システムの記録（課題・作業指示・発注・在庫・不良率など）を書くなら、先にそのツールを呼んで確かめてください。"
    "呼ばずに分からない点は、確かめていないと書き、値を作らないでください。" + KEEP_CITATIONS
)
UNCITED_NOTE = (
    "この下書きには、根拠にした資料の番号が 1 つも付いていません。"
    "内容は変えずに、事実・数字を書いた文の末尾に、その値が書かれた資料の番号を付けて"
    '（<資料 n="3"> を根拠にしたら [3]）、回答をもう一度書いてください。'
)
SLOTS_NOTE = (
    "この下書きの差し込み {slots} は、資料の表に無い行・列を指していたので、値を入れられませんでした。"
    "差し込みは {{{{n|行|列}}}} で、n は資料の番号、行はその表の 1 列目の値、列は列の名前をそのまま書きます。"
    "表を見直して書き直してください。表に無い値なら「確かめられなかった」と書いてください。"
)
LANGUAGE_NOTE = (
    "この日本語の回答には、他の言語の語（{words}）が混ざっています。"
    "内容は変えずに、その語を日本語の言い方に直して、回答をもう一度書いてください。" + KEEP_CITATIONS
)
# 日本語の質問かどうか（仮名があるか）
_KANA = re.compile(r"[\u3041-\u309f\u30a0-\u30ff]")
_HAN = re.compile(r"[\u4e00-\u9fff]")
# 日本語の文に挟まった英単語（小文字 4 字以上。前後のどちらかが日本語の字）
_JA_CHAR = r"[\u3041-\u30ff\u4e00-\u9fff、。]"
_EN_WORD = re.compile(
    rf"(?:(?<={_JA_CHAR})|(?<={_JA_CHAR} ))([a-z]{{4,}})(?![A-Za-z0-9_./@-])"
    rf"|(?<![A-Za-z0-9_./@-])([a-z]{{4,}})(?= ?{_JA_CHAR})"
)
# 資料の中の表の行（Markdown）
_TABLE_ROW = re.compile(r"^\s*\|.*\|\s*$\n\s*\|[\s:\-|]+\|\s*$", re.MULTILINE)
# 件数（「14 件」「50件」）と、同じ文の出典の印
_COUNT = re.compile(r"\d[\d,]*\s*件")
_SENTENCE = re.compile(r"[^。\n]+")
_MARK_N = re.compile(r"\[(\d+)\]")


@dataclass(frozen=True, slots=True)
class Review:
    """下書きを差し戻す理由。kind は記録と画面で種類を見分けるのに使う。"""

    kind: str
    trigger: str
    note: str
    label: str


@dataclass(frozen=True)
class ToolResult:
    """このターンのツールの結果 1 件。"""

    name: str
    text: str
    ok: bool = True
    out: ToolOutput = field(default_factory=lambda: ToolOutput(""))
    # 社内システム（MCP）のツールか
    mcp: bool = False


@dataclass
class Draft:
    """確認に渡す、このターンの写し（middleware がメッセージと実行文脈から作る）。"""

    answer: str
    # 利用者の質問（画像の説明を足す前。無ければこのターンの最初の発言）
    question: str
    results: list[ToolResult]
    registry: CitationRegistry
    primer: Primer | None = None
    primer_searches: int = 0
    mcp: McpRun | None = None
    # このターンに呼んだ社内システムのツール（要約で結果が消えても数える）
    mcp_called: set[str] = field(default_factory=set)
    # 数字の照合で資料と並べて見る文（質問・今日の日付）
    number_sources: list[str] = field(default_factory=list)
    # 引用を必須にする設定か（引用の付け忘れを差し戻す）
    require_citations: bool = False
    # 表に無い行・列を指した差し込み（specs/046）
    slot_errors: list[dict[str, Any]] = field(default_factory=list)

    @cached_property
    def materials(self) -> list[str]:
        """このターンにモデルへ渡した資料（ツールの結果と最初の検索結果）。"""
        out = [r.text for r in self.results if r.ok]
        if self.primer and self.primer.text:
            out.append(self.primer.text)
        return out

    @property
    def own_searches(self) -> int:
        return sum(1 for r in self.results if r.name in SEARCH_TOOLS)

    @property
    def searches(self) -> int:
        """このターンの検索の回数（システムが最初に行った分を含む）。"""
        return self.own_searches + self.primer_searches

    @cached_property
    def current(self) -> bool:
        """今の値・社内システムにある記録を問う質問か。"""
        return self.mcp is not None and asks_current(self.question)

    @cached_property
    def checked(self) -> bool:
        """社内システムを（失敗せずに）確かめたか。"""
        return any(r.mcp and r.ok for r in self.results)

    @property
    def exhausted(self) -> bool:
        """社内システムの上限に達した（もう呼べないので、呼ぶよう差し戻さない。specs/045 R5）。"""
        return bool(getattr(self.mcp, "exhausted", False))

    @cached_property
    def numbers(self) -> NumberCheck:
        # 出典の台帳（社内システムの結果と取得の時点を含む）も照合先に入れる。
        # 履歴の要約でツールの結果のメッセージが消えても照合できる（specs/045 R7）
        ledger: list[str] = []
        for c in self.registry.items():
            ledger.append(c.text)
            if c.record:
                ledger.append(f"{c.record.get('basis') or ''} {c.record.get('fetched_at') or ''}")
        # 計算ツールの結果は、資料と分けて渡す（式を記録に残す。specs/054 R10）
        calcs = [r.text for r in self.results if r.ok and r.name == "calculate"]
        materials = [m for m in self.materials if m not in calcs]
        return check_numbers(self.answer, [*materials, *ledger, *self.number_sources], calcs)


def counts_from_documents(registry: CitationRegistry, answer: str) -> bool:
    """件数を書いた文に文書の出典が付いているか（文書の表の行を目で数えた件数。3100 の試走）。"""
    for sentence in _SENTENCE.findall(answer):
        if not _COUNT.search(sentence):
            continue
        for n in _MARK_N.findall(sentence):
            cited = registry.get(int(n))
            if cited is not None and cited.kind != "system":
                return True
    return False


def _not_japanese(c: str) -> bool:
    """日本語の字集合（cp932）に無い漢字。簡体字（总・结・决・时 など）がここに入る。"""
    try:
        c.encode("cp932")
    except UnicodeEncodeError:
        return True
    return False


def foreign_words(answer: str, question: str, materials: list[str]) -> list[str]:
    """日本語の回答に混ざった他の言語の語（簡体字の字・英単語）。資料・質問にある語は除く（specs/041）。"""
    if not _KANA.search(question):
        return []
    pool = "\n".join([question, *materials])
    lower = pool.lower()
    out: list[str] = []
    for m in _HAN.finditer(answer):
        c = m.group(0)
        if _not_japanese(c) and c not in pool and c not in out:
            out.append(c)
    for m in _EN_WORD.finditer(answer):
        w = m.group(1) or m.group(2)
        if w not in lower and w not in out:
            out.append(w)
    return out


# ── 規則（当てはまれば (きっかけ, 依頼の文)） ──

Found = tuple[str, str] | None


def _slots(d: Draft) -> Found:
    # 差し込みが表に無い行・列を指した（specs/046 R5）
    if d.slot_errors:
        shown = "・".join(str(e["slot"]) for e in d.slot_errors[:6])
        note = SLOTS_NOTE.format(slots=shown)
        # 指した資料の表の列を示す（名前を少し変えて書くと、書き直しでも同じ誤りを繰り返す）
        cols: dict[str, list[Any]] = {}
        for e in d.slot_errors[:6]:
            n = re.match(r"\{\{\s*(\d+)\s*\|", str(e["slot"]))
            if n and e.get("columns"):
                cols.setdefault(n.group(1), e["columns"])
        if cols:
            note += "".join(f"資料 {n} の列: {'・'.join(map(str, c))}。" for n, c in cols.items())
        return f"値を入れられない差し込み {shown}", note
    return None


def _current(d: Draft) -> Found:
    # 今の値を問われたのに、ある時点の文書だけで答えた（specs/032 R15）
    if d.current and d.mcp is not None and d.mcp.usable and not d.checked and not d.exhausted:
        return "今の値を社内システムで確かめていない", current_note(d.mcp.down, review=True)
    return None


def _system_missed(d: Draft) -> Found:
    # 複数のシステムにまたがる質問で、呼んでいないシステムにしか無い記録（内線など）を文書の値で答えた
    if not (d.checked and d.mcp is not None and d.mcp.usable) or d.exhausted:
        return None
    if missed := missed_systems(d.question, d.mcp, d.mcp_called):
        why = "・".join(f"{label}の {tool}（{term}）" for label, tool, term in missed) + "を確かめていない"
        return why, system_missed_note(missed)
    return None


def _table(d: Draft) -> Found:
    # 表の行を目で比べると誤る（在庫 4・発注点 4 を「下回る」と答えるなど）
    if d.primer is None or not d.primer.table:
        return None
    # 今の値を社内システムで確かめた回答では、文書の表は時点の比較に添えるだけなので計算させない。
    # ただし文書の表から件数を数えて書いたら数え直させる（検索で拾った行だけを数えて少なく答える）
    if d.current and d.checked and not counts_from_documents(d.registry, d.answer):
        return None
    if any(r.name == "table_query" for r in d.results):
        return None
    if any(_TABLE_ROW.search(t) for t in d.materials):
        return "表の集計を計算していない", TABLE_NOTE
    return None


def _phantom(d: Draft) -> Found:
    # このターンに無い出典番号を書いた（ツールを呼ばずに記録を作った。Qwen4 の p01・p03。specs/041 R18d）
    # 社内システムを使えるターンだけ（文書だけのターンの番号の書き損じは、整形で消して記録する）
    known = set(d.registry.numbers())
    if not known or d.mcp is None or not d.mcp.usable:
        return None
    marks = sorted({int(n) for n in _MARK_N.findall(d.answer)} - known)
    if not marks:
        return None
    shown = "".join(f"[{n}]" for n in marks[:8])
    return f"無い出典番号 {shown}", PHANTOM_NOTE.format(marks=shown)


def _uncited(d: Draft) -> Found:
    # 資料があるのに番号を付けずに答えた（Qwen4 の hm41・hm52。specs/041 R18c）。「見つからない」答えは除く
    if not d.require_citations or not len(d.registry) or _MARK_N.search(d.answer):
        return None
    if d.primer is not None and d.primer.kind == "chat":
        return None
    if GAP.search(d.answer):
        return None
    # 資料の値（2 桁以上の数・英数字の型番）を書いた回答だけ（値の無い答え・雑談は見ない）
    pool = "\n".join(c.text for c in d.registry.items())
    known = numbers_in(pool, kanji=True)
    nums = {v for v in numbers_in(d.answer) if len(v.replace(".", "")) >= 2} - numbers_in(d.question)
    if not nums & known:
        return None
    return "引用の番号が無い", UNCITED_NOTE


def _language(d: Draft) -> Found:
    # 日本語の回答に中国語・英語の語が混ざった（Qwen4 の「总结」「besides」。specs/041）
    if words := foreign_words(d.answer, d.question, d.materials):
        shown = "・".join(words[:8])
        return f"他の言語の語 {shown}", LANGUAGE_NOTE.format(words=shown)
    return None


@dataclass(frozen=True)
class ReviewRule:
    kind: str
    label: str
    check: Callable[[Draft], Found]


RULES: tuple[ReviewRule, ...] = (
    ReviewRule("slots", "差し込みの確認", _slots),
    ReviewRule("current", "今の値の確認", _current),
    ReviewRule("system_missed", "残りのシステムの確認", _system_missed),
    ReviewRule("table", "表の集計の確認", _table),
    ReviewRule("phantom", "無い出典番号の確認", _phantom),
    ReviewRule("uncited", "引用の付け忘れ", _uncited),
    ReviewRule("language", "言語の確認", _language),
)
# 記録・画面に出す確認の表示名（種類 → 名前）
REVIEW_LABELS: dict[str, str] = {r.kind: r.label for r in RULES}


def pick(draft: Draft, done: Collection[str] = ()) -> Review | None:
    """当てはまる最初の規則で差し戻す。done はこのターンで済んだ種類（種類ごとに 1 度まで）。"""
    for rule in RULES:
        if rule.kind in done:
            continue
        if (found := rule.check(draft)) is not None:
            return Review(rule.kind, found[0], found[1], rule.label)
    return None
