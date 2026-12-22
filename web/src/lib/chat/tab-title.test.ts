import { describe, expect, it } from "vitest";
import { tabTitle } from "@/lib/chat/tab-title";

describe("tabTitle（specs/025 R60）", () => {
  it("スレッドの題を先に出す。題が無ければ製品名だけ", () => {
    expect(tabTitle({ title: "在庫の確認" })).toBe("在庫の確認 — ARag");
    expect(tabTitle({ title: "" })).toBe("ARag");
  });
  it("生成中と、隠れている間に終わったことを題の前に出す", () => {
    expect(tabTitle({ title: "在庫", status: "running" })).toBe("回答中… 在庫 — ARag");
    expect(tabTitle({ title: "在庫", status: "finished" })).toBe("回答済み: 在庫 — ARag");
  });
  it("長い題は切る", () => {
    expect(tabTitle({ title: "あ".repeat(80) })).toBe(`${"あ".repeat(40)}… — ARag`);
  });
});
