import { describe, expect, it } from "vitest";
import { numberContext } from "@/lib/chat/number-context";

// 確かめられなかった数字の、回答の中の前後の文（specs/043 R8）
describe("numberContext", () => {
  it("数字の前後を切り出し、数字を分けて返す", () => {
    const ctx = numberContext("P-2011 は納期 2026-11-17 から 19 日経過しても入荷なし [5]。", "19");
    expect(ctx).toEqual({ before: "…26-11-17 から ", number: "19", after: " 日経過しても入荷なし。" });
  });

  it("別の数字の一部（2019・19.5・1,190）は同じ数字とみなさない", () => {
    expect(numberContext("2019 年と 19.5 と 1,190 個", "19")).toBeNull();
    expect(numberContext("2019 年に 19 回", "19")?.after).toBe(" 回");
  });

  it("引用の印 [n] は外して探し、前後が長ければ …で切る", () => {
    const ctx = numberContext("これはとても長い前置きの文で、その結果として在庫は 7[3] 個になりました。以上です。", "7");
    expect(ctx?.before.startsWith("…")).toBe(true);
    expect(ctx?.after).toBe(" 個になりました。以上で…");
  });

  it("回答に見つからなければ null", () => {
    expect(numberContext("在庫は 15 個", "42")).toBeNull();
  });
});
