import { describe, expect, it } from "vitest";
import { groupThreads } from "@/lib/chat/thread-groups";

const now = new Date(2026, 11, 22, 9, 0);
const at = (id: string, d: Date, pinned = false) => ({ id, updatedAt: d.toISOString(), pinned });

describe("groupThreads（specs/025 R61）", () => {
  it("時間の差でなく暦日で 今日・昨日 を分ける", () => {
    const g = groupThreads([at("a", new Date(2026, 11, 22, 0, 5)), at("b", new Date(2026, 11, 21, 23, 50))], now);
    expect(g.map((x) => [x.label, x.items.map((i) => i.id)])).toEqual([["今日", ["a"]], ["昨日", ["b"]]]);
  });
  it("過去 7 日・過去 30 日・月ごとに分け、別の年は年も書く", () => {
    const g = groupThreads(
      [at("a", new Date(2026, 11, 15)), at("b", new Date(2026, 11, 9)), at("c", new Date(2026, 10, 9)), at("d", new Date(2025, 10, 9))],
      now,
    );
    expect(g.map((x) => x.label)).toEqual(["過去 7 日", "過去 30 日", "11月", "2025年11月"]);
  });
  it("ピン留めは日付によらず先頭。空の区分は出さない", () => {
    const g = groupThreads([at("a", new Date(2026, 11, 22)), at("p", new Date(2025, 1, 1), true)], now);
    expect(g.map((x) => x.label)).toEqual(["ピン留め", "今日"]);
  });
  it("時計のずれで未来の時刻でも、日付が読めなくても、スレッドは消えない", () => {
    const g = groupThreads([at("a", new Date(2026, 11, 23)), { id: "x", updatedAt: "" }], now);
    expect(g.map((x) => x.label)).toEqual(["今日", "以前"]);
  });
});
