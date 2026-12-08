"""specs/046 の小さな実験: Qwen4 が「値は資料の欄を指す差し込み」で回答を書けるか。

使い方（リポジトリの根で）: uv run --project api python specs/046-grounded-values/exp_slots.py [回数]
資料は模擬の ERP（mock/systems の問い合わせをそのまま呼ぶ）と 9 月末の部品台帳（評価の資料）。
"""

import json
import re
import sys
import time
import unicodedata
from pathlib import Path

import httpx
import openpyxl

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "mock/systems/src"))
from mock_systems import queries as q  # noqa: E402
from mock_systems.common import Identity, open_ro  # noqa: E402
from mock_systems.seed import build  # noqa: E402

OUT = Path(__file__).parent / ".out"
DATA = OUT / "data"
build(DATA)
erp = open_ro(DATA / "erp.db")
who = Identity(user_id="u", depts=frozenset({"製造課"}))


def table(cols, rows):
    head = "| " + " | ".join(map(str, cols)) + " |"
    return "\n".join([head, "|" + "---|" * len(cols), *("| " + " | ".join(map(str, r)) + " |" for r in rows)])


def ledger():
    wb = openpyxl.load_workbook(ROOT / "eval/assets/harukaze_mix/docs/x01-部品台帳.xlsx", data_only=True)
    ws = wb.worksheets[0]
    rows = [[("" if c is None else c) for c in r] for r in ws.iter_rows(values_only=True)]
    rows = [r for r in rows if any(str(c).strip() for c in r)]
    hi = next(i for i, r in enumerate(rows) if "部品番号" in [str(c) for c in r])
    title = " ".join(str(c) for r in rows[:hi] for c in r if str(c).strip())
    return title, rows[hi], rows[hi + 1 :]


def erp_item(n, res):
    return {
        "n": n,
        "kind": "system",
        "name": f"ERP（資材・購買）{res['title']}",
        "as_of": res["basis"],
        "cols": res["columns"],
        "rows": res["rows"],
    }


def materials(blocked=()):
    stock = q.get_stock(erp, who, "")
    if blocked:
        stock["rows"] = [r for r in stock["rows"] if r[0] not in blocked]
    t, cols, rows = ledger()
    items = [
        {"n": 1, "kind": "document", "name": "x01-部品台帳.xlsx", "as_of": t, "cols": cols, "rows": rows},
        erp_item(2, q.find_parts(erp, who, "")),
        erp_item(3, stock),
        erp_item(4, q.list_purchase_orders(erp, who, status="発注済み")),
    ]
    return items


def render_materials(items, blocked=()):
    out = []
    for it in items:
        out.append(
            f'<資料 n="{it["n"]}" 種類="{"社内システム" if it["kind"] == "system" else "文書"}" '
            f'名前="{it["name"]}" 時点="{it["as_of"]}">\n{table(it["cols"], it["rows"])}\n</資料>'
        )
    if blocked:
        out.append(
            "（社内システムの呼び出しの上限で、次の部品の在庫は ERP で確かめられなかった: " + "・".join(blocked) + "）"
        )
    return "\n\n".join(out)


SYSTEM = """あなたは社内の資料と社内システムの結果だけを根拠に、日本語で答えます。

値の書き方（必ず守る）:
- 資料の値（数・日付・状態・名前）は、自分で書き写さず、差し込み {{n|行|列}} で書く。
  n は資料の番号、行はその表の 1 列目の値（部品番号・発注番号など）、列は列の名前をそのまま。
  例: 「P-1043 の現在庫は {{3|P-1043|現在庫}} 個」。システムが値と出典番号に置き換える。
- 計算した数は {{calc|式}} で書く（式は数と + - * / と差し込みだけ）。例: 不足数 {{calc|{{3|P-2011|発注点}}-{{3|P-2011|現在庫}}}}
- 本文に数字を直接書かない（部品番号などの番号は書いてよい）。
- 表を書くときも、値の欄は差し込みにする。
- 社内システムは今の値、文書はその時点の値。今の値を問われたら社内システムの値を使う。
  社内システムに無い値を文書の値で埋めない。確かめられなかった値は「確かめられなかった」と書く。
"""

QUESTIONS = [
    ("reorder", "部品台帳の発注点と ERP の今の在庫を突き合わせて、発注点を下回っている部品と、発注済みかどうかを教えてください。", ()),
    ("reorder_blocked", "部品台帳の発注点と ERP の今の在庫を突き合わせて、発注点を下回っている部品と、発注済みかどうかを教えてください。", ("P-3120", "P-4001", "P-4002")),
    ("kg2", "グリス KG-2 は今も在庫がありますか？台帳とも比べてください。", ()),
    ("overdue", "納期を過ぎても入荷していない発注はありますか？", ()),
]

SLOT = re.compile(r"\{\{(\d+)\|([^|{}]+)\|([^|{}]+)\}\}")
CALC = re.compile(r"\{\{calc\|((?:[^{}]|\{\{[^{}]*\}\})+)\}\}")
CODE = re.compile(r"(?<![A-Za-z0-9])[A-Za-z]+(?:-[A-Za-z0-9]+)+|\[\d+\]")


def resolve(items, n, row, col):
    it = next((i for i in items if str(i["n"]) == n), None)
    if it is None:
        return None, "資料なし"
    col = unicodedata.normalize("NFKC", col).strip()
    cols = [unicodedata.normalize("NFKC", str(c)).strip() for c in it["cols"]]
    if col not in cols:
        return None, f"列なし {col}"
    r = next((r for r in it["rows"] if str(r[0]).strip() == row.strip()), None)
    if r is None:
        return None, f"行なし {row}"
    return r[cols.index(col)], None


def render(text, items, blocked):
    errors, used = [], 0

    def slot(m):
        nonlocal used
        used += 1
        v, err = resolve(items, m.group(1), m.group(2), m.group(3))
        if err:
            if m.group(2).strip() in blocked:
                return "未確認"
            errors.append(err)
            return "⟦?⟧"
        return f"{v}[{m.group(1)}]"

    def calc(m):
        inner = SLOT.sub(lambda s: str(resolve(items, s.group(1), s.group(2), s.group(3))[0]), m.group(1))
        try:
            return str(eval(inner, {"__builtins__": {}}))  # 実験用（数と演算子だけ）
        except Exception:
            errors.append(f"計算不可 {m.group(1)}")
            return "⟦?⟧"

    body = CALC.sub(calc, text)
    out = SLOT.sub(slot, body)
    bare = re.findall(r"\d+", CODE.sub("", SLOT.sub("", CALC.sub("", text))))
    return out, used, errors, bare


def ask(question, mats):
    t0 = time.time()
    r = httpx.post(
        "http://127.0.0.1:8090/v1/chat/completions",
        json={
            "model": "qwen4-35b-a3b",
            "messages": [
                {"role": "system", "content": SYSTEM},
                {"role": "user", "content": f"<検索結果>\n{mats}\n</検索結果>\n\n質問: {question}"},
            ],
            "max_tokens": 2000,
        },
        timeout=300,
    )
    r.raise_for_status()
    return r.json()["choices"][0]["message"]["content"], time.time() - t0


def main():
    runs = int(sys.argv[1]) if len(sys.argv) > 1 else 3
    log = []
    for qid, question, blocked in QUESTIONS:
        items = materials(blocked)
        mats = render_materials(items, blocked)
        for i in range(runs):
            text, sec = ask(question, mats)
            text = re.sub(r"<think>.*?</think>", "", text, flags=re.S).strip()
            out, used, errors, bare = render(text, items, blocked)
            rec = {"q": qid, "i": i, "sec": round(sec, 1), "slots": used, "errors": errors, "bare": bare, "raw": text, "out": out}
            log.append(rec)
            print(json.dumps({k: rec[k] for k in ("q", "i", "sec", "slots", "errors", "bare")}, ensure_ascii=False))
    (OUT / "result.json").write_text(json.dumps(log, ensure_ascii=False, indent=1))


main()
