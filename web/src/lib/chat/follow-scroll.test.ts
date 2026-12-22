import { describe, expect, it } from "vitest";
import { followAfterScroll } from "@/lib/chat/follow-scroll";

describe("followAfterScroll（specs/025 R57）", () => {
  it("少しでも上へ送ったら、下端の近くでも追従を止める", () => {
    expect(followAfterScroll({ following: true, top: 970, lastTop: 1000, distance: 30 })).toBe(false);
  });
  it("中身が縮んで下端に丸められただけなら止めない", () => {
    expect(followAfterScroll({ following: true, top: 900, lastTop: 1000, distance: 0 })).toBe(true);
  });
  it("下へ送っている途中は、下端に着くまで今の状態のまま", () => {
    expect(followAfterScroll({ following: false, top: 1000, lastTop: 900, distance: 80 })).toBe(false);
    expect(followAfterScroll({ following: true, top: 1000, lastTop: 900, distance: 80 })).toBe(true);
  });
  it("下端まで戻したら追従を再開する", () => {
    expect(followAfterScroll({ following: false, top: 1000, lastTop: 900, distance: 10 })).toBe(true);
  });
});
