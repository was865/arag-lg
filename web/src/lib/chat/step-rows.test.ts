import { describe, expect, it } from "vitest";
import { compactRows, groupArgs, mergeTargets, needsAttention, systemCallSummary } from "@/lib/chat/step-rows";
import type { ToolCall } from "@/lib/types";

let id = 0;
function step(p: Partial<ToolCall>): ToolCall {
  id += 1;
  return { id: `s${id}`, name: "retrieve", label: "", status: "done", durationMs: 10, input: {}, output: null, summary: "", ...p };
}
const decide = (summary: string, ms = 1300) =>
  step({ name: "system", label: "モデルの応答", input: { kind: "model_call", call: 1 }, summary, durationMs: ms });
const budget = () => step({ name: "system", label: "予算の消費", input: { kind: "budget_status" }, durationMs: 0 });
const stock = (part: string, rows = 1) =>
  step({
    name: "system_query",
    rawName: "erp__get_stock",
    label: "社内システム: ERP（資材・購買）",
    input: { part },
    output: { server: "erp", tool: "get_stock", system: "ERP（資材・購買）", args: { part }, columns: ["部品番号", "在庫"], rows: Array.from({ length: rows }, () => [part, 3]), total: rows },
    summary: "ERP（資材・購買）・1 行・0.0 秒",
    durationMs: 27,
  });

describe("compactRows（specs/042 R8・R9）", () => {
  it("モデルの応答は、それが選んだ動作の行に添える", () => {
    const d = decide("ツールを選んだ: 文書一覧");
    const a = step({ name: "fetch_document", label: "文書一覧" });
    const rows = compactRows([d, a]);
    expect(rows).toEqual([{ kind: "step", step: a, decide: d }]);
  });
  it("動作の後に続かないモデルの応答（回答を書いた）は、そのまま行に残す", () => {
    const a = step({ name: "retrieve" });
    const d = decide("回答を書いた");
    expect(compactRows([a, d])).toEqual([{ kind: "step", step: a }, { kind: "step", step: d }]);
  });
  it("ほかのシステムの処理は段階の末尾にまとめる。システムの処理だけの段階はそのまま", () => {
    const d = decide("ツールを選んだ: 表の集計");
    const b = budget();
    const a = step({ name: "table_query" });
    expect(compactRows([d, b, a])).toEqual([{ kind: "step", step: a, decide: d }, { kind: "system", steps: [b] }]);
    const only = [budget(), budget()];
    expect(compactRows(only)).toEqual(only.map((s) => ({ kind: "step", step: s })));
  });
  it("同じ社内システムのツールが続くときは 1 行にまとめる（間のモデルの応答・予算も含めて）", () => {
    const d1 = decide("ツールを選んだ: get_stock");
    const s1 = stock("P-1042");
    const d2 = decide("ツールを選んだ: get_stock");
    const b = budget();
    const s2 = stock("P-1043");
    const d3 = decide("ツールを選んだ: get_stock");
    const s3 = stock("P-2010");
    const rows = compactRows([d1, s1, d2, b, s2, d3, s3]);
    expect(rows).toEqual([
      { kind: "group", server: "erp", tool: "get_stock", system: "ERP（資材・購買）", steps: [s1, s2, s3], decides: [d1, d2, d3] },
      { kind: "system", steps: [b] },
    ]);
  });
  it("違うツールは別の行", () => {
    const a = stock("P-1");
    const b = { ...stock("P-2"), rawName: "erp__find_parts", output: { ...stock("P-2").output, tool: "find_parts" } };
    expect(compactRows([a, b]).map((r) => r.kind)).toEqual(["step", "step"]);
  });
});

describe("社内システムの行の言葉", () => {
  it("1 回の呼び出し: ツールと主な引数と行数（時間は右の列にだけ出す）", () => {
    expect(systemCallSummary(stock("P-1042"))).toBe("get_stock P-1042・1 行");
  });
  it("まとめた行の引数: 3 つまでは並べ、それより多いときは最初〜最後", () => {
    expect(groupArgs([stock("P-1"), stock("P-2")])).toBe("P-1・P-2");
    expect(groupArgs(["P-1042", "P-1043", "P-2010", "P-4002"].map((p) => stock(p)))).toBe("P-1042〜P-4002");
  });
});

const down = (system: string) =>
  step({ name: "system", label: "社内システムが応答しない", input: { kind: "mcp_unavailable", server: system, system }, output: { reason: "接続できません" }, durationMs: 0 });

describe("相手だけが違う同じ記録（specs/042 R20）", () => {
  it("続いていれば 1 行にまとめ、元の記録をすべて持つ", () => {
    const a = down("保全システム");
    const b = down("ERP");
    const d = decide("回答を書いた");
    expect(compactRows([a, b, d])).toEqual([{ kind: "targets", steps: [a, b], names: ["保全システム", "ERP"] }, { kind: "step", step: d }]);
  });
  it("1 件だけ・種類が違う・相手の名前が無い記録はまとめない", () => {
    const off = { ...down("名簿"), input: { kind: "mcp_off", system: "名簿" } };
    const list = [down("ERP"), off, budget(), budget()];
    expect(mergeTargets(list)).toEqual(list.map((s) => ({ kind: "step", step: s })));
  });
});

describe("注意の印（specs/042 R19）", () => {
  const sys = (kind: string, output: Record<string, unknown> | null = null) => step({ name: "system", input: { kind }, output });
  it("できなかった記録は注意、設定どおりに外したものと通過は注意にしない", () => {
    expect(needsAttention(down("ERP"))).toBe(true);
    expect(needsAttention(sys("mcp_denied"))).toBe(true);
    expect(needsAttention(sys("mcp_denied", { restricted: ["単価"] }))).toBe(false);
    expect(needsAttention(sys("mcp_off"))).toBe(false);
    expect(needsAttention(sys("guard_passed"))).toBe(false);
  });
  it("続けて聞く候補は、作る途中の失敗だけを注意にする（候補が無かっただけなら普通）", () => {
    expect(needsAttention(sys("followups", { error: "時間切れ" }))).toBe(true);
    expect(needsAttention(sys("followups", { error: "候補が無かった" }))).toBe(false);
    expect(needsAttention(sys("followups", { questions: ["a"] }))).toBe(false);
  });
});
