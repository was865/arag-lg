import { describe, expect, it } from "vitest";
import { destinationView, extraTags } from "@/lib/chat/destination";

describe("モデルの処理場所（specs/056 R1・R2）", () => {
  it("社内・外部は言葉にし、分からないものは断定しない", () => {
    expect(destinationView("internal")?.label).toBe("社内で処理");
    expect(destinationView("external")?.label).toBe("外部に送信");
    expect(destinationView("external")?.hint).toContain("外部のサービス");
    expect(destinationView(null)).toBeNull();
    expect(destinationView(undefined)).toBeNull();
  });

  it("処理場所を言うタグは重ねて出さず、ほかのタグは残す", () => {
    expect(extraTags(["local"], "internal")).toEqual([]);
    expect(extraTags(["cloud", "高精度"], "external")).toEqual(["高精度"]);
    // 処理場所を言葉で出せないときは、タグをそのまま見せる
    expect(extraTags(["gpu"], null)).toEqual(["gpu"]);
  });
});
