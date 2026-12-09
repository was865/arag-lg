import { describe, expect, it } from "vitest";
import { hideSlots } from "./slots";

describe("hideSlots", () => {
  it("差し込みを隠す（計算の入れ子・書きかけの末尾も）", () => {
    expect(hideSlots("在庫は {{3|P-1043|現在庫}} 個")).toBe("在庫は … 個");
    expect(hideSlots("不足 {{calc|{{3|P-2011|発注点}}-{{3|P-2011|現在庫}}}} 個")).toBe("不足 … 個");
    expect(hideSlots("在庫は {{3|P-10")).toBe("在庫は …");
    expect(hideSlots("在庫は 3 個 [3]")).toBe("在庫は 3 個 [3]");
  });
});
