import { describe, expect, it } from "vitest";
import { renderMarkdown } from "@/lib/chat/export-render";
import { digitCommas } from "@/lib/tex";

describe("digitCommas（specs/053 R20）", () => {
  it("桁区切りだけを、空きの出ない書き方にする", () => {
    expect(digitCommas("1,280,000 \\times 0.92")).toBe("1{,}280{,}000 \\times 0.92");
    expect(digitCommas("\\frac{1,200}{950.5}")).toBe("\\frac{1{,}200}{950.5}");
  });
  it("値を並べる区切りはそのまま", () => {
    for (const s of ["f(1, 200)", "x_{1,2}", "(1,2,300)", "1,2000", "(a,b)"]) expect(digitCommas(s)).toBe(s);
  });
  it("数式の中だけに効き、桁区切りの後ろに空きが出ない", () => {
    const html = renderMarkdown("本文 1,280 と $1,280 \\times 2$");
    expect(html).toContain("本文 1,280 と");
    expect(html).toContain("<mn>1,280</mn>");
    expect(html).not.toMatch(/mpunct">,<\/span><span class="mspace"/);
  });
});
