import { describe, expect, it } from "vitest";
import { formula, numberCheckOf, splitNumbers } from "@/lib/chat/number-check";

const step = (output: Record<string, unknown>, checked = 3) => ({ name: "system" as const, input: { kind: "number_check", checked }, output });

const check = numberCheckOf([
  step({
    matched: 2,
    unverified: ["17,800"],
    derived: [{ value: "210000", op: "diff", from: ["1490000", "1280000"] }],
  }, 4),
])!;

describe("numberCheckOf", () => {
  it("照合の記録を読む", () => {
    expect(check.missing).toEqual(["17,800"]);
    expect(check.checked).toBe(4);
    expect(check.derived.get("210000")).toEqual({ value: "210000", op: "diff", from: ["1490000", "1280000"] });
  });

  it("matched の無い古い記録では、件数を出さない（1 桁の数まで数えていたため）", () => {
    expect(numberCheckOf([step({ unverified: [], derived: null }, 9)])).toMatchObject({ checked: null, missing: [] });
  });

  it("照合の記録が無ければ null。2 度あれば最後のもの", () => {
    expect(numberCheckOf([])).toBeNull();
    expect(numberCheckOf([step({ unverified: ["1"] }), step({ unverified: ["22"] })])?.missing).toEqual(["22"]);
  });
});

describe("splitNumbers", () => {
  it("見当たらない数字と計算で確かめた数字だけを分ける（桁区切りの違いは同じとみなす）", () => {
    expect(splitNumbers("差は 210,000 円、単価は 17800 円、在庫は 12 個", check)).toEqual([
      "差は ",
      { text: "210,000", value: "210000", kind: "derived" },
      " 円、単価は ",
      { text: "17800", value: "17800", kind: "missing" },
      " 円、在庫は 12 個",
    ]);
  });

  it("番号・時刻・別の数の一部には付けない", () => {
    const c = numberCheckOf([step({ matched: 0, unverified: ["300", "51", "19"], derived: [] })])!;
    expect(splitNumbers("HP-300 は 13:51 に 2019 年の 19.5 と 1,190", c)).toEqual(["HP-300 は 13:51 に 2019 年の 19.5 と 1,190"]);
    expect(splitNumbers("SP-320-02 の 300 台", c)).toHaveLength(3);
  });
});

describe("formula", () => {
  it("式にする。桁は区切る", () => {
    expect(formula({ value: "210000", op: "diff", from: ["1490000", "1280000"] })).toBe("210,000 = 1,490,000 − 1,280,000");
    expect(formula({ value: "135", op: "sum", from: ["30", "25", "80"] })).toBe("135 = 30 + 25 + 80");
    expect(formula({ value: "1177600", op: "product", from: ["1280000", "(100% − 8%)"] })).toBe("1,177,600 = 1,280,000 × (100% − 8%)");
    expect(formula({ value: "0.92", op: "product", from: ["(100% − 8%)"] })).toBe("0.92 = 100% − 8%");
  });

  it("計算ツールの式は、読みやすい記号と桁にする（R10）", () => {
    const calc = (value: string, expr: string) => formula({ value, op: "calc", from: [expr] });
    expect(calc("17664000", "1280000 * 15 * 0.92")).toBe("17,664,000 = 1,280,000 × 15 × 0.92");
    expect(calc("26.25", "(1200-950)/950*100")).toBe("26.25 = (1,200 − 950) ÷ 950 × 100");
    expect(calc("5000", "round(avg(4000, 6000), 1)")).toBe("5,000 = round(avg(4,000, 6,000), 1)");
    expect(calc("1200", "1,280 + -80")).toBe("1,200 = 1,280 + -80");
    expect(calc("1024", "2**10")).toBe("1,024 = 2^10");
  });
});
