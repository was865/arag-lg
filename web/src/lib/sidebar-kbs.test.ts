import { describe, expect, it } from "vitest";
import { foldKbs, foldable } from "@/lib/sidebar-kbs";

const kbs = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `k${i}` }));
const ids = (r: ReturnType<typeof foldKbs>) => r.shown.map((k) => k.id);

describe("foldKbs（サイドバーのナレッジベース。specs/053 R14）", () => {
  it("6 個までは全部出す", () => {
    expect(foldKbs(kbs(6), null, false)).toMatchObject({ hidden: 0 });
    expect(foldable(6)).toBe(false);
  });
  it("7 個からは最初の 5 個だけ。開けば全部", () => {
    const r = foldKbs(kbs(12), null, false);
    expect(ids(r)).toEqual(["k0", "k1", "k2", "k3", "k4"]);
    expect(r.hidden).toBe(7);
    expect(foldKbs(kbs(12), null, true)).toMatchObject({ hidden: 0 });
  });
  it("開いているナレッジベースは畳んでも残す", () => {
    const r = foldKbs(kbs(12), "k9", false);
    expect(ids(r).at(-1)).toBe("k9");
    expect(r.hidden).toBe(6);
  });
});
