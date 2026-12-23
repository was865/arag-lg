import { describe, expect, it } from "vitest";
import { applyEvent, newTurn } from "@/lib/chat/turn";
import { deepProgress, isDeepTurn } from "@/lib/chat/deep";
import type { ToolCall } from "@/lib/types";

function step(p: Partial<ToolCall>): ToolCall {
  return { id: "x", name: "system", label: "", status: "done", durationMs: 0, input: {}, output: null, summary: "", ...p };
}

describe("deepProgress（specs/039）", () => {
  it("通常のターンには出さない", () => {
    expect(deepProgress(newTurn("q"))).toBeNull();
  });

  it("最後の計画・最後の予算・動いている子の調査を拾う（子の中の計画は数えない）", () => {
    const t = {
      ...newTurn("q", {}, undefined, "deep"),
      steps: [
        step({ id: "p1", name: "update_plan", output: { plan: [{ text: "a", status: "doing" }] } }),
        step({ id: "b1", input: { kind: "budget_status", limit: { tokens: 200, seconds: 600, calls: 80 }, used: { tokens: 50, seconds: 60, calls: 10 } } }),
        step({ id: "p2", name: "update_plan", output: { plan: [{ text: "a", status: "done" }, { text: "b", status: "todo" }] } }),
        step({ id: "d1", name: "delegate", status: "running" }),
        step({ id: "d1/p", name: "update_plan", parentId: "d1", output: { plan: [{ text: "子", status: "todo" }] } }),
      ],
    };
    const p = deepProgress(t)!;
    expect(p.plan.map((x) => `${x.text}:${x.status}`)).toEqual(["a:done", "b:todo"]);
    expect(p.budget?.fraction).toBe(0.25);
    expect(p.budget?.final).toBe(false);
    expect(p.delegates).toBe(1);
  });

  it("計画が済まないまま回答した記録から、残った項目を拾う（specs/039 R22）", () => {
    const t = {
      ...newTurn("q", {}, undefined, "deep"),
      steps: [
        step({ id: "p1", name: "update_plan", output: { plan: [{ text: "a", status: "done" }, { text: "b", status: "todo" }] } }),
        step({ id: "u", input: { kind: "plan_unfinished" }, output: { left: ["b"] } }),
      ],
    };
    expect(deepProgress(t)!.unfinished).toEqual(["b"]);
    expect(deepProgress({ ...t, steps: t.steps.slice(0, 1) })!.unfinished).toEqual([]);
  });

  it("社内システムが拒んだ・伏せた・応答しなかった呼び出しを「確認できなかったもの」に集める（specs/039 R30）", () => {
    const t = {
      ...newTurn("q", {}, undefined, "deep"),
      steps: [
        step({ id: "d1", input: { kind: "mcp_denied", system: "保全システム", tool: "list_work_orders" }, output: { message: "作業指示は保全課・製造課の人だけが見られます。この利用者には見る権限がありません。" } }),
        step({ id: "d2", input: { kind: "mcp_denied", system: "保全システム", tool: "list_work_orders" }, output: { message: "作業指示は保全課・製造課の人だけが見られます。この利用者には見る権限がありません。" } }),
        step({ id: "r", input: { kind: "mcp_denied", system: "ERP", tool: "get_stock" }, output: { restricted: ["仕入単価（円）"] } }),
        step({ id: "u", input: { kind: "mcp_unavailable", server: "tickets", tool: "search_issues" }, output: { error: "x" } }),
      ],
    };
    expect(deepProgress(t)!.unseen).toEqual([
      "保全システム: 作業指示は保全課・製造課の人だけが見られます",
      "ERP: 仕入単価（円）は権限が無く伏せられた",
      "tickets: search_issues は応答が無く確かめられなかった",
    ]);
  });

  it("やめた項目の理由を読む（specs/039 R29）", () => {
    const t = {
      ...newTurn("q", {}, undefined, "deep"),
      steps: [step({ id: "p", name: "update_plan", output: { plan: [{ text: "a", status: "dropped", note: "権限が無い" }, { text: "b", status: "todo" }] } })],
    };
    expect(deepProgress(t)!.plan).toEqual([
      { text: "a", status: "dropped", note: "権限が無い" },
      { text: "b", status: "todo" },
    ]);
  });

  it("回答の後に閉じた計画（plan_close）を最後の計画とする", () => {
    const t = {
      ...newTurn("q", {}, undefined, "deep"),
      steps: [
        step({ id: "p1", name: "update_plan", output: { plan: [{ text: "a", status: "done" }, { text: "b", status: "doing" }] } }),
        step({ id: "c", input: { kind: "plan_close" }, output: { closed: ["b"], plan: [{ text: "a", status: "done" }, { text: "b", status: "done" }] } }),
      ],
    };
    expect(deepProgress(t)!.plan.map((x) => x.status)).toEqual(["done", "done"]);
  });

  it("ローカルのモデル（トークンの予算が無い）は、始まりの記録の上限から時間で出す（specs/039 R28）", () => {
    const t = {
      ...newTurn("q", {}, undefined, "deep"),
      createdAt: "2026-12-04T05:00:00.000Z",
      steps: [step({ id: "q", input: { kind: "deep_queued" }, output: { waited_sec: 4, limit: { seconds: 600, calls: 80 } } })],
    };
    const b = deepProgress(t)!.budget!;
    expect(b.metered).toBe(false);
    expect(b.seconds).toBe(600);
    expect(b.fraction).toBe(0);
    // 経過は送った時刻＋待った秒から数える
    expect(deepProgress(t)!.startedAt).toBe(Date.parse("2026-12-04T05:00:04.000Z"));
  });

  it("従量のモデルはトークンを含む予算の割合を出す", () => {
    const t = {
      ...newTurn("q", {}, undefined, "deep"),
      steps: [
        step({ id: "q", input: { kind: "deep_queued" }, output: { waited_sec: 0, limit: { tokens: 200, seconds: 600, calls: 80 } } }),
        step({ id: "b", input: { kind: "budget_status", limit: { tokens: 200, seconds: 600, calls: 80 }, used: { tokens: 100, seconds: 60, calls: 10 } } }),
      ],
    };
    const b = deepProgress(t)!.budget!;
    expect(b.metered).toBe(true);
    expect(b.fraction).toBe(0.5);
  });

  it("順番を待っている間は順番を出し、始まったら消す", () => {
    let t = newTurn("q");
    t = applyEvent(t, { type: "run.queued", position: 2 });
    expect(isDeepTurn(t)).toBe(true);
    expect(deepProgress(t)?.queue).toBe(2);
    t = applyEvent(t, { type: "step", step: { id: "s", name: "system", label: "", status: "done", input: { kind: "deep_queued" }, output: null, summary: "", parent_id: null, duration_ms: 0, node: "explore" } });
    expect(t.queuePosition).toBeUndefined();
  });
});
