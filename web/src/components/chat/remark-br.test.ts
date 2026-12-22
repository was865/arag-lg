import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { createElement } from "react";
import { remarkBr } from "@/components/chat/remark-br";

const html = (md: string) =>
  renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm, remarkBr] }, md));

describe("remarkBr", () => {
  it("表のセルの <br> を改行にする（文字のまま出さない）", () => {
    const out = html("| 項目 | 第3版 |\n|---|---|\n| 工具 | トルクレンチ<br>治具 J-14 |\n");
    expect(out).toMatch(/トルクレンチ<br\/>\s*治具 J-14/);
    expect(out).not.toContain("&lt;br");
  });

  it("<br/> と <BR /> も改行にする", () => {
    expect(html("a<br/>b")).toMatch(/a<br\/>\s*b/);
    expect(html("a<BR />b")).toMatch(/a<br\/>\s*b/);
  });

  it("ほかの HTML は今までどおり描かない", () => {
    const out = html("a<b>太字</b><script>x</script>b");
    expect(out).not.toContain("<b>");
    expect(out).not.toContain("<script>");
  });
});
