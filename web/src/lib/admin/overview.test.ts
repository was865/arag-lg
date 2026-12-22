import { describe, expect, it } from "vitest";
import { attentionItems, sectionCounts, unknownSources, usageSentence, type AdminStatus } from "@/lib/admin/overview";

const model = (over: object) => ({ label: "Qwen", enabled: true, available: true, ...over });
const server = (over: object) => ({ label: "ERP", name: "erp", enabled: true, auth_kind: "identity", pending_review: 0, ...over });
const status = (over: Partial<AdminStatus> = {}): AdminStatus => ({
  openFeedback: 0,
  llm: { encryption_ready: true, models: [model({})] },
  mcp: { identity_ready: true, servers: [server({})] },
  systems: [{ name: "erp", label: "ERP", state: "ok" }],
  ...over,
});

describe("対応が必要なこと（specs/051 R6・R7）", () => {
  it("問題が無ければ空で、取れなかったものも無い", () => {
    expect(attentionItems(status())).toEqual([]);
    expect(unknownSources(status())).toEqual([]);
  });
  it("止まっているものをまとめて 1 行にし、名前を添える", () => {
    const items = attentionItems(
      status({ systems: [{ name: "erp", label: "ERP", state: "down" }, { name: "cmms", label: "保全", state: "down" }] }),
    );
    expect(items).toMatchObject([{ key: "systems-down", count: 2, detail: "ERP、保全", href: "/admin/systems", section: "connections" }]);
    expect(items[0].text).toBe("社内システム 2 件が停止しています");
  });
  it("報告・審査待ち・遅いシステムを出す", () => {
    const s = status({
      openFeedback: 3,
      mcp: { identity_ready: true, servers: [server({ pending_review: 2 })] },
      systems: [{ name: "erp", label: "ERP", state: "slow" }],
    });
    expect(attentionItems(s).map((i) => i.key)).toEqual(["feedback", "tools-pending", "systems-slow"]);
  });
  it("使えるモデルが 1 つも無いときは、個々のモデルより先にそれを言う", () => {
    const s = status({ llm: { encryption_ready: true, models: [model({ available: false }), model({ enabled: false })] } });
    expect(attentionItems(s).map((i) => i.key)).toEqual(["no-model"]);
  });
  it("一部だけ使えないときは名前を出し、無効にしたモデルは数えない", () => {
    const s = status({
      llm: { encryption_ready: true, models: [model({}), model({ label: "X", available: false }), model({ enabled: false, available: false })] },
    });
    expect(attentionItems(s)).toMatchObject([{ key: "models-unusable", count: 1, detail: "X" }]);
  });
  it("身元の鍵は、それを使う有効なシステムがあるときだけ言う", () => {
    expect(attentionItems(status({ mcp: { identity_ready: false, servers: [server({})] } })).map((i) => i.key)).toEqual(["identity-key"]);
    expect(attentionItems(status({ mcp: { identity_ready: false, servers: [server({ auth_kind: "none" })] } }))).toEqual([]);
  });
  it("取れなかったもの（null）は名前を出す。読み込み中（undefined）は出さない", () => {
    expect(unknownSources(status({ systems: null, llm: undefined }))).toEqual(["社内システムの接続"]);
  });
  it("入口ごとの件数を数える（R9）", () => {
    const s = status({ openFeedback: 3, mcp: { identity_ready: true, servers: [server({ pending_review: 2 })] }, systems: [{ name: "erp", label: "ERP", state: "down" }] });
    expect(sectionCounts(attentionItems(s))).toEqual({ feedback: 3, connections: 3 });
  });
});

describe("利用状況の文（R8）", () => {
  it("件数と割合を 1 つの文で言う", () => {
    expect(usageSentence(30, { questions: 2308, answered_rate: 0.977 })).toEqual(["この 30 日の質問は 2,308 件。", "97.7% に回答しました。"]);
  });
  it("質問が無い・割合が無いとき", () => {
    expect(usageSentence(7, { questions: 0, answered_rate: null })).toEqual(["この 7 日の質問はまだありません。"]);
    expect(usageSentence(7, { questions: 2, answered_rate: null })).toEqual(["この 7 日の質問は 2 件。"]);
  });
});
