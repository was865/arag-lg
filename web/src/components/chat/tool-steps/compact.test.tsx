/** 「詳細」の行の整理と社内システムの呼び出しの中身（specs/042 R8〜R14） */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LocaleProvider } from "@/i18n/context";
import { ja } from "@/i18n/locales/ja";
import type { FlowRoute } from "@/lib/chat/flow";
import type { ToolCall } from "@/lib/types";
import { CardSteps } from "./staged";
import { SlowestContext } from "./shared";
import { SystemCallView } from "./system-call";

function r(node: React.ReactNode) {
  return renderToStaticMarkup(
    <LocaleProvider locale="ja" dict={ja}>
      {node}
    </LocaleProvider>,
  );
}

let n = 0;
function step(p: Partial<ToolCall>): ToolCall {
  n += 1;
  return { id: `x${n}`, name: "retrieve", label: "", status: "done", durationMs: 10, input: {}, output: null, summary: "", ...p };
}
const decide = (summary: string) => step({ name: "system", label: "モデルの応答", input: { kind: "model_call" }, summary, durationMs: 1310 });
const queries = [
  { lang: "sql", text: "SELECT * FROM parts WHERE part_no LIKE '%P-1042%' OR name LIKE '%P-1042%' ORDER BY part_no", ms: null, rows: null },
  { lang: "sql", text: "SELECT COALESCE(SUM(qty), 0) FROM stock_moves WHERE part_no = 'P-1042'", ms: 0.4, rows: 1, purpose: "在庫の数（入出庫の合計）" },
];
const stock = (part: string) =>
  step({
    name: "system_query",
    rawName: "erp__get_stock",
    label: "社内システム: ERP（資材・購買）",
    input: { part },
    summary: "ERP（資材・購買）・1 行",
    durationMs: 27,
    output: {
      server: "erp",
      tool: "get_stock",
      system: "ERP（資材・購買）",
      args: { part },
      rtt_ms: 26,
      columns: ["部品番号", "現在庫"],
      rows: [[part, 15]],
      total: 1,
      result: "<資料 n=\"3\">…</資料>",
      trace: { ms: 1.3, calls: 4, queries },
    },
  });

function route(steps: ToolCall[]): FlowRoute {
  return {
    stops: [{ key: "explore", node: "explore", label: "深く調べる", round: 1, stepIds: steps.map((s) => s.id), durationMs: 100, current: false }],
  } as unknown as FlowRoute;
}

describe("カードの見方の行（specs/042 R8〜R10）", () => {
  const understand = step({ name: "understand", label: "質問の理解", summary: "「部品台帳」で検索" });
  const d1 = decide("ツールを選んだ: get_stock");
  const s1 = stock("P-1042");
  const d2 = decide("ツールを選んだ: get_stock");
  const budget = step({ name: "system", label: "予算の消費", input: { kind: "budget_status" }, summary: "予算の 25% を超えた", durationMs: 0 });
  const s2 = stock("P-1043");
  const s3 = stock("P-2010");
  const s4 = stock("P-4002");
  const all = [understand, d1, s1, d2, budget, s2, s3, s4];
  const html = r(<CardSteps route={route(all)} steps={all} expandedMap={{}} onToggleStep={() => {}} t={ja} />);

  it("モデルの応答を単独の行にせず、選んだ動作の行に「判断」として添える", () => {
    expect(html).not.toContain(">ツールを選んだ: get_stock<");
    // まとめた行には、束ねた応答の時間の合計
    expect(html).toContain("判断 2.62s");
  });
  it("同じツールの呼び出しを 1 行にまとめ、引数の範囲と回数を出す", () => {
    expect(html).toContain("get_stock ×4");
    expect(html).toContain("P-1042〜P-4002");
    expect(html.match(/data-step="x\d+"/g)?.length).toBeLessThan(4);
  });
  it("内部の名前（understand）は行に出さず title に移す", () => {
    expect(html).not.toContain(">understand<");
    expect(html).toContain('title="understand"');
  });
  it("予算などのシステムの処理は段階の末尾に「システムの処理 1 件」でまとめる", () => {
    expect(html).toContain("システムの処理");
    expect(html).not.toContain("予算の 25% を超えた");
  });
});

describe("行の印（specs/042 R18〜R20）", () => {
  const down = (system: string) =>
    step({ name: "system", label: "社内システムが応答しない", input: { kind: "mcp_unavailable", server: system, system }, output: { reason: `${system}に接続できません` }, durationMs: 0 });
  const steps = [down("保全システム"), down("ERP"), decide("回答を書いた")];
  const render = (open: Record<string, boolean>) => r(<CardSteps route={route(steps)} steps={steps} expandedMap={open} onToggleStep={() => {}} t={ja} />);

  it("済みの ✓ を出さず、できなかった行だけに注意の印を付ける", () => {
    const html = render({});
    expect(html).not.toContain(`aria-label="${ja.chat.statusDone}"`);
    expect(html.match(new RegExp(`aria-label="${ja.chat.statusAttention}"`, "g"))).toHaveLength(1);
  });
  it("畳んだ「システムの処理」にも、中の実行中・注意の印を出す", () => {
    const tool = step({ name: "retrieve", label: "検索" });
    const html = (sys: ToolCall) => r(<CardSteps route={route([tool, sys])} steps={[tool, sys]} expandedMap={{}} onToggleStep={() => {}} t={ja} />);
    expect(html(down("ERP"))).toContain(`aria-label="${ja.chat.statusAttention}"`);
    expect(html(step({ name: "system", label: "モデルの読み込み", input: { kind: "model_load" }, durationMs: 18400 }))).toContain("18.40s");
    expect(html(step({ name: "system", label: "モデルの読み込み", input: { kind: "model_load" }, status: "running" }))).toContain(`aria-label="${ja.chat.statusRunning}"`);
  });
  it("相手だけが違う記録は 1 行にまとめ、開くとシステムごとの理由を出す", () => {
    const closed = render({});
    expect(closed.match(/社内システムが応答しない/g)).toHaveLength(1);
    expect(closed).toContain("保全システム・ERP");
    expect(closed).not.toContain("に接続できません");
    const open = render({ [`t:${steps[0]!.id}`]: true });
    expect(open).toContain("保全システムに接続できません");
    expect(open).toContain("ERPに接続できません");
  });
});

describe("いちばん長い処理の印（specs/042 R25）", () => {
  const render = (steps: ToolCall[], id: string, open: Record<string, boolean> = {}) =>
    r(
      <SlowestContext.Provider value={{ id, totalMs: 10000 }}>
        <CardSteps route={route(steps)} steps={steps} expandedMap={open} onToggleStep={() => {}} t={ja} />
      </SlowestContext.Provider>,
    );
  const marks = (html: string) => html.match(/最長 \d+%/g) ?? [];

  it("その行だけに割合を添える", () => {
    const a = step({ label: "検索", durationMs: 1000 });
    const b = step({ label: "読む", durationMs: 6200 });
    expect(marks(render([a, b], b.id))).toEqual(["最長 62%"]);
  });
  it("動作を選んだモデルの応答が最長なら「判断」に、畳んだシステムの処理の中ならその行に添える", () => {
    const d = { ...decide("ツールを選んだ: 検索"), durationMs: 5000 };
    const a = step({ label: "検索", durationMs: 20 });
    expect(render([d, a], d.id)).toMatch(/最長 50%<\/span>判断 5\.00s/);
    const load = step({ name: "system", label: "モデルの読み込み", input: { kind: "model_load" }, durationMs: 7900 });
    expect(render([a, load], load.id)).toMatch(/最長 79%<\/span>7\.90s/);
  });
});

describe("1 つの動作に添えた判断", () => {
  it("単独の動作の行に「判断 1.31s」を出す", () => {
    const d = decide("ツールを選んだ: search");
    const sr = step({ name: "retrieve", label: "検索", summary: "5 件" });
    const html = r(<CardSteps route={route([d, sr])} steps={[d, sr]} expandedMap={{}} onToggleStep={() => {}} t={ja} />);
    expect(html).toContain("判断 1.31s");
    expect(html).not.toContain(">ツールを選んだ: search<");
  });
});

describe("社内システムの呼び出しの中身（specs/042 R12〜R14）", () => {
  const html = r(<SystemCallView step={stock("P-1042")} t={ja} />);

  it("切り替え（結果・SQL・MCP）を使わず、式 → SQL → 結果の順に 1 つの流れで出す", () => {
    expect(html).not.toContain('role="radiogroup"');
    const sql = html.indexOf("この呼び出しで実行した SQL");
    const result = html.indexOf("結果");
    expect(sql).toBeGreaterThan(0);
    expect(result).toBeGreaterThan(sql);
  });
  it("SQL は句ごとに改行し、それぞれに用途の一言を付ける（返された用途を優先し、無ければ推し量る）", () => {
    expect(html).toContain("在庫の数（入出庫の合計）");
    expect(html).toContain("parts から条件に合う行を探す");
    expect(html).toMatch(/\n {2}<\/span><span[^>]*>OR<\/span>/);
  });
  it("件数と時間が分かるものは添える", () => {
    expect(html).toContain("1 件");
    expect(html).toContain("0.4ms");
  });
  it("MCP の要求・応答とモデルに渡した文は畳んで最後に置く", () => {
    expect(html).toContain("<details");
    expect(html.indexOf("JSON-RPC")).toBeGreaterThan(html.indexOf("結果"));
  });
});
