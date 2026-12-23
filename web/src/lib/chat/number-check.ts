/** 回答の数字の照合の記録（system / number_check）を、画面で見せる形にする（specs/054）。 */
import type { ToolCall } from "@/lib/types";

/** 計算で確かめた数字と、その導き方。from は資料にある数か、「8%」「(100% − 8%)」。
 * op が calc のときは、計算ツールに渡した式 1 つ（specs/054 R10） */
export interface Derived {
  value: string;
  op: string;
  from: string[];
}

export interface NumberCheck {
  /** 照合した数字の数。1 桁の数まで数えていた古い記録（matched が無い）では null */
  checked: number | null;
  /** 資料・計算結果に見当たらない数字（回答の書き方のまま） */
  missing: string[];
  /** 正規化した値 → 導き方 */
  derived: Map<string, Derived>;
}

/** 桁区切り・全角・末尾の 0 の違いをそろえる（API の _canon と同じ） */
export function canon(token: string): string {
  const s = token.normalize("NFKC").replace(/,/g, "");
  return s.includes(".") ? s.replace(/^0+(?=\d)/, "").replace(/\.?0+$/, "") : s.replace(/^0+(?=\d)/, "");
}

export function numberCheckOf(steps: Pick<ToolCall, "name" | "input" | "output">[]): NumberCheck | null {
  const step = steps.findLast((s) => s.name === "system" && s.input.kind === "number_check");
  const out = step?.output;
  if (!step || !out) return null;
  const derived = Array.isArray(out.derived) ? (out.derived as Derived[]) : [];
  return {
    checked: typeof out.matched === "number" && typeof step.input.checked === "number" ? step.input.checked : null,
    missing: Array.isArray(out.unverified) ? out.unverified.map(String) : [],
    derived: new Map(derived.map((d) => [canon(d.value), d])),
  };
}

export interface NumberSpot {
  /** 回答に書いてあるとおりの文字 */
  text: string;
  value: string;
  kind: "missing" | "derived";
}

// 番号（HP-300・SP-320-02）と時刻は先に読み飛ばす。数の決め方は API の domain/numbers と同じ
const TOKEN = /(?<![A-Za-z0-9])[A-Za-z]+(?:-[A-Za-z0-9]+)+|(?<![\d:])\d{1,2}:\d{2}(?::\d{2})?(?![\d:])|(?<![A-Za-z0-9.])((?:\d{1,3}(?:,\d{3})+|[\d０-９]+)(?:[.．][\d０-９]+)?)/g;

/** 文を、印を付ける数字とそれ以外に分ける。印を付ける数字が無ければ、文をそのまま 1 つで返す。 */
export function splitNumbers(text: string, check: NumberCheck): (string | NumberSpot)[] {
  const missing = new Set(check.missing.map(canon));
  const out: (string | NumberSpot)[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (!m[1]) continue;
    const value = canon(m[1]);
    const kind = missing.has(value) ? "missing" : check.derived.has(value) ? "derived" : null;
    if (!kind) continue;
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push({ text: m[1], value, kind });
    last = m.index + m[1].length;
  }
  if (last < text.length || !out.length) out.push(text.slice(last));
  return out;
}

/** 3 桁ごとに区切る（小数の部分と、「8%」などの書き方はそのまま） */
const grouped = (v: string): string => (/^\d+(\.\d+)?$/.test(v) ? v.replace(/^\d+/, (n) => n.replace(/\B(?=(\d{3})+$)/g, ",")) : v);

const SIGN: Record<string, string> = { sum: " + ", diff: " − ", product: " × " };

/** 計算ツールに渡した式を、読みやすい記号と桁にする（「1280000 * 0.92」→「1,280,000 × 0.92」）。符号の - はそのまま */
const readable = (expr: string): string =>
  expr
    .replace(/(?<![\d.,A-Za-z])\d{4,}(?:\.\d+)?(?![\dA-Za-z])/g, grouped)
    .replace(/\s*\*\*\s*/g, "^")
    .replace(/\s*\*\s*/g, " × ")
    .replace(/\s*\/\s*/g, " ÷ ")
    .replace(/(?<=[\d)])\s*-\s*/g, " − ")
    .replace(/(?<=[\d)])\s*\+\s*/g, " + ");

/** 「210,000 = 1,490,000 − 1,280,000」 */
export function formula(d: Derived): string {
  if (d.op === "calc") return `${grouped(String(d.value))} = ${readable(String(d.from[0] ?? ""))}`;
  const parts = d.from.map((x) => grouped(String(x)));
  const right = parts.length === 1 ? parts[0].replace(/^\((.*)\)$/, "$1") : parts.join(SIGN[d.op] ?? " + ");
  return `${grouped(String(d.value))} = ${right}`;
}
