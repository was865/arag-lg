import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AnswerMarkdown } from "@/components/chat/answer-markdown";
import { AgentActivity } from "@/components/chat/agent-activity";
import { LocaleProvider } from "@/i18n/context";
import { ja } from "@/i18n/locales/ja";
import { numberCheckOf } from "@/lib/chat/number-check";
import type { ToolCall } from "@/lib/types";

const r = (node: React.ReactNode) => renderToStaticMarkup(<LocaleProvider locale="ja" dict={ja}>{node}</LocaleProvider>);

const step = (output: Record<string, unknown>, checked: number): ToolCall => ({
  id: "system-number-check", name: "system", label: "数字の照合", status: "done", durationMs: 1,
  input: { kind: "number_check", checked }, output, summary: "",
});
const search: ToolCall = {
  id: "s", name: "retrieve" as ToolCall["name"], label: "検索", status: "done", durationMs: 1, input: {},
  output: { hits: [{ title: "a.pdf", heading: "", score: 0.9 }] }, summary: "",
};

describe("本文の数字の印（specs/054 R7・R8）", () => {
  const check = numberCheckOf([step({ matched: 1, unverified: ["17,800"], derived: [{ value: "210000", op: "diff", from: ["1490000", "1280000"] }] }, 3)]);
  const md = (text: string, streaming = false) =>
    r(<AnswerMarkdown text={text} onCite={() => {}} citationStyle="numbered" streaming={streaming} numbers={check} />);

  it("太字・表の中の数字にも付き、文字は変えない", () => {
    const html = md("差は **210,000 円** [1]\n\n| 単価 |\n|---|\n| 17,800 |");
    expect(html).toMatch(/<strong><span[^>]*data-number="210000"[^>]*>210,000<\/span> 円<\/strong>/);
    expect(html).toMatch(/<td><span[^>]*data-number="17800"[^>]*>17,800<\/span><\/td>/);
    expect(html).not.toContain("<button data-number");
  });

  it("計算ツールで出した数字にも、式の付いた印を付ける（R10）", () => {
    const calc = numberCheckOf([step({ matched: 0, unverified: [], derived: [{ value: "17664000", op: "calc", from: ["1280000 * 15 * 0.92"] }] }, 1)]);
    const html = r(<AnswerMarkdown text="合計は **17,664,000円** です" onCite={() => {}} citationStyle="numbered" streaming={false} numbers={calc} />);
    expect(html).toMatch(/data-number="17664000"[^>]*title="17,664,000 = 1,280,000 × 15 × 0.92"/);
  });

  it("コード・リンクの中と、生成中の回答には付けない", () => {
    expect(md("`17,800` と [17,800](https://x.test)")).not.toContain("data-number");
    expect(md("単価は 17,800 円", true)).not.toContain("data-number");
  });

  it("数式・改行の混ざる文でも描ける", () => {
    const html = md("単価 17,800 円（$17,800 \\times 1$）  \n次の行");
    expect(html.match(/data-number/g)).toHaveLength(1);
    expect(html).toContain("katex");
  });
});

describe("検索の過程の行（R6）", () => {
  const line = (...steps: ToolCall[]) => r(<AgentActivity steps={[search, ...steps]} variant="card" running={false} expandedMap={{}} onToggleStep={() => {}} />);

  it("照合した数字の数を出す", () => {
    expect(line(step({ matched: 7, unverified: [], derived: [{ value: "9", op: "sum", from: [] }] }, 8))).toContain("数字 8 個を照合");
  });
  it("見当たらない数字があれば、代わりに未確認の数を出す", () => {
    const html = line(step({ matched: 7, unverified: ["17,800"], derived: [] }, 8));
    expect(html).toContain("未確認の数字 1 個");
    expect(html).not.toContain("個を照合");
  });
  it("古い記録・照合する数字の無い回答では、済みの件数を出さない", () => {
    expect(line(step({ unverified: [], derived: [] }, 9))).not.toContain("個を照合");
    expect(line(step({ matched: 0, unverified: [], derived: [] }, 0))).not.toContain("個を照合");
  });
});
