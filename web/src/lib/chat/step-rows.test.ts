import { describe, expect, it } from "vitest";
import { compactRows, groupArgs, systemCallSummary } from "@/lib/chat/step-rows";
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
