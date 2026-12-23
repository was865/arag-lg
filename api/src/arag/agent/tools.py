"""エージェントのツール（specs/005-agent R14）。中身は ops.py。"""

from typing import Any

from langchain.tools import ToolRuntime, tool

from arag.agent.context import RunContext
from arag.agent.domain.calc import CalcError, evaluate
from arag.agent.domain.tool_output import ToolOutput
from arag.agent.ops import (
    op_get_outline,
    op_keyword_search,
    op_list_documents,
    op_read_document,
    op_read_section,
    op_search,
    op_table_query,
)

Runtime = ToolRuntime[RunContext]
# 資料を返すツールは、モデルに渡す文と構造（ToolOutput.artifact）を分けて返す（specs/037 R5）
Result = tuple[str, dict[str, Any]]


def _emit(runtime: Runtime) -> Any:
    return runtime.stream_writer


def _result(out: ToolOutput) -> Result:
    return out.text, out.artifact()


@tool(response_format="content_and_artifact")
async def search(query: str, runtime: Runtime, document_ids: list[str] | None = None) -> Result:
    """社内文書を意味と語の両方で検索し、関連する箇所を出典番号 [n] 付きで返す。

    Args:
        query: 単独で意味が通る検索文（日本語でも英語でもよい）
        document_ids: 特定の文書に絞るときの文書 ID か出典番号（例 ["3"]）
    """
    return _result(
        await op_search(
            runtime.context, _emit(runtime), runtime.tool_call_id or "", query, document_ids=document_ids
        )
    )


@tool(response_format="content_and_artifact")
async def keyword_search(terms: list[str], runtime: Runtime, document_ids: list[str] | None = None) -> Result:
    """型番・条項番号・製品名など、すべての語をそのまま含む箇所を探す（完全一致）。

    内容（「異常時の対応」「保存期間」など）は search で調べる。terms に説明的な語句を入れると一致しにくい。

    Args:
        terms: 資料にそのまま出る語だけ（例 ["MX-17"]、["第12条"]、["MX-17", "N9"]）
        document_ids: 特定の文書に絞るときの文書 ID か出典番号
    """
    return _result(
        await op_keyword_search(
            runtime.context, _emit(runtime), runtime.tool_call_id or "", terms, document_ids=document_ids
        )
    )


@tool(response_format="content_and_artifact")
async def list_documents(runtime: Runtime, query: str | None = None) -> Result:
    """検索範囲の文書の一覧（名前・ID・ページ数・登録日）。どんな文書があるか分からないときに使う。

    Args:
        query: 文書名の一部で絞り込む（省略可）
    """
    return _result(await op_list_documents(runtime.context, query))


@tool(response_format="content_and_artifact")
async def get_outline(document: str, runtime: Runtime, start: int | None = None) -> Result:
    """文書の章立て（見出しの階層・ページ・セクション ID。節には 1 からの番号）を返す。

    長い文書は先頭と末尾の節を返し、間は「中略」になる。中略の部分は start を渡して読む。

    Args:
        document: 文書名（の一部）・文書 ID・出典番号（例 "3"）
        start: この番号の節から続きを返す（中略の部分を読むとき。省略可）
    """
    return _result(await op_get_outline(runtime.context, document, start))


@tool(response_format="content_and_artifact")
async def read_section(section: str, runtime: Runtime) -> Result:
    """章（セクション）の本文を読む。検索で見つけた箇所の前後や、章全体を確かめるときに使う。

    Args:
        section: セクション ID（get_outline の結果）か出典番号（その箇所を含む章を読む）
    """
    return _result(await op_read_section(runtime.context, section))


@tool(response_format="content_and_artifact")
async def read_document(document: str, runtime: Runtime) -> Result:
    """文書を検索を通さずに先頭から読む（章ごとに出典番号が付く）。文書が決まっていて、その中身を確かめたいときに使う。

    長い文書は先頭から上限まで。続きは get_outline と read_section で読む。

    Args:
        document: 文書名（の一部）・文書 ID・出典番号
    """
    return _result(await op_read_document(runtime.context, document))


@tool(response_format="content_and_artifact")
async def table_query(
    source: str, runtime: Runtime, where: str = "", compute: str = "", table: int = 1
) -> Result:
    """資料の表から、条件に合う行を選び、行数と合計を正確に求める。表の行を選ぶ・数える・合計するときは、
    目で比べたり暗算したりせず、必ずこれを使う。

    Args:
        source: 表のある資料の出典番号（例 "1"）・セクション ID・文書名・文書 ID
        where: 行の条件。列名と比較で書く（例 "在庫 < 発注点"、"単価 >= 10000 and \"HP-300\" in 適用機種"）。
            省略すると全行（全行を数えるときは省略する）
        compute: 行ごとに計算する式（例 "(発注点 - 在庫) * 単価"）。結果と合計・平均が返る。
            集計関数 max(列)・min(列)・sum(式)・avg(式)・count() も使え、該当行全体の値が返る
            （max / min はその値の行も）。省略可
        table: 資料に表が複数あるときの番号（1 から）
    """
    return _result(
        await op_table_query(
            runtime.context,
            source,
            where,
            compute,
            table,
            emit=_emit(runtime),
            call_id=runtime.tool_call_id or "",
        )
    )


@tool
async def calculate(expression: str) -> str:
    """数の計算をする。資料の値の合計・差・平均・割合などは、暗算せずに必ずこれで計算してから答える。

    Args:
        expression: 計算式。数・+ - * / ( ) と sum・avg・min・max・round・abs が使える
            （例 "30 + 25 + 80"、"(1200 - 950) / 950 * 100"、"round(avg(3, 4, 8), 1)"）
    """
    try:
        return f"{expression} = {evaluate(expression)}"
    except CalcError as e:
        return f"計算できませんでした: {e}"


@tool(return_direct=True)
def ask_user(question: str, options: list[str]) -> str:
    """利用者に聞き返す。呼ぶとこのターンは終わり、question が回答として、options が選択肢として出る。

    使うのは、質問が 2 通り以上に取れて、どれを選ぶかで答えがまったく変わり、しかも両方を短く答えることも
    できないときだけ（例: 名前の似た文書が複数あり、どれのことか資料から決められない）。資料を調べれば
    決まること・両方を並べて答えられることは聞き返さず、調べて答える。

    Args:
        question: 利用者への問い（1 文。利用者の質問と同じ言語）
        options: 選択肢 2〜3 個。それぞれ、そのまま次の質問として送れる文にする
            （例 「第5章の内容を教えて」「資料の末尾の付録の内容を教えて」）
    """
    return question


TOOLS = [
    search,
    keyword_search,
    list_documents,
    get_outline,
    read_section,
    read_document,
    table_query,
    calculate,
    ask_user,
]

# 聞き返しのツール（呼ぶとターンが終わる。specs/031 R7）
ASK_USER = "ask_user"

LABELS = {
    "search": ("検索", "検索中"),
    "keyword_search": ("キーワード検索", "キーワードで検索中"),
    "list_documents": ("文書一覧", "文書一覧を取得中"),
    "get_outline": ("目次を取得", "目次を取得中"),
    "read_section": ("セクションを読む", "本文を読み込み中"),
    "read_document": ("文書を読む", "文書を読み込み中"),
    "table_query": ("表の集計", "表を集計中"),
    "calculate": ("計算", "計算中"),
    "ask_user": ("聞き返し", "聞き返しを用意中"),
    # 深く調べるだけのツール（specs/039。explore_tools.py）
    "update_plan": ("計画", "計画を更新中"),
    "read_note": ("退避した結果を読む", "退避した結果を読み込み中"),
    "delegate": ("サブエージェントの調査", "サブエージェントで調査中"),
    "compare_documents": ("文書の比較", "文書を比べています"),
    "grep_sections": ("本文の一括検索", "本文を一括で検索中"),
}
