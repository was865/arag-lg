import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DURATION, EASE, countAt, stackStyle } from "@/lib/motion";

const css = readFileSync(join(__dirname, "../app/globals.css"), "utf8");

/** globals.css の @theme から変数の値を読む */
function cssVar(name: string): string {
  const m = css.match(new RegExp(`--${name}:\\s*([^;]+);`));
  if (!m) throw new Error(`--${name} が globals.css に無い`);
  return m[1].trim();
}

describe("動きの値", () => {
  it("時間は 3 段と骨組みの動きで、CSS と同じ値", () => {
    expect(cssVar("duration-fast")).toBe(`${DURATION.fast * 1000}ms`);
    expect(cssVar("duration-mid")).toBe(`${DURATION.mid * 1000}ms`);
    expect(cssVar("duration-slow")).toBe(`${DURATION.slow * 1000}ms`);
    expect(cssVar("duration-glide")).toBe(`${DURATION.glide * 1000}ms`);
  });
  it("曲線は CSS と同じ値", () => {
    for (const k of ["spring", "out", "in", "glide"] as const) {
      expect(cssVar(`ease-${k}`)).toBe(`cubic-bezier(${EASE[k].join(", ")})`);
    }
  });
  it("消える時間は出る時間より短い", () => {
    expect(DURATION.exit).toBeLessThan(DURATION.mid);
  });
});

describe("stackStyle（トーストの束）", () => {
  it("いちばん新しいものは手前に原寸で出る", () => {
    expect(stackStyle(0, false)).toEqual({ y: 0, scale: 1, opacity: 1, hidden: false });
  });
  it("古いものほど上へずれて縮み、薄くなる", () => {
    const a = stackStyle(1, false);
    const b = stackStyle(2, false);
    expect(a.y).toBeLessThan(0);
    expect(b.y).toBeLessThan(a.y);
    expect(b.scale).toBeLessThan(a.scale);
    expect(b.opacity).toBeLessThan(a.opacity);
  });
  it("4 件目以降は隠す", () => {
    expect(stackStyle(3, false)).toMatchObject({ opacity: 0, hidden: true });
  });
  it("広げると全部を原寸で縦に並べる", () => {
    expect(stackStyle(3, true, 48)).toEqual({ y: -(48 + 8) * 3, scale: 1, opacity: 1, hidden: false });
  });
});

describe("countAt（数の移り変わり）", () => {
  it("始まりは旧い値、終わりは新しい値で、途中も整数", () => {
    expect(countAt(100, 140, 0)).toBe(100);
    expect(countAt(100, 140, 1)).toBe(140);
    expect(Number.isInteger(countAt(100, 140, 0.37))).toBe(true);
  });
  it("入りの形なので前半で多く進む。減るときも同じ形", () => {
    expect(countAt(0, 100, 0.5)).toBeGreaterThan(50);
    expect(countAt(100, 0, 0.5)).toBeLessThan(50);
  });
  it("範囲の外の progress は端にそろえる", () => {
    expect(countAt(3, 9, -1)).toBe(3);
    expect(countAt(3, 9, 2)).toBe(9);
  });
});
