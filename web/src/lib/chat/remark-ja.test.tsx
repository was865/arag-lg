import { describe, expect, it } from "vitest";
import { renderMarkdown } from "@/lib/chat/export-render";

describe("remarkJa（モデルが書く Markdown の癖を直す）", () => {
  it("表のセルの <br> を改行にする", () => {
    const html = renderMarkdown("| a | b |\n|---|---|\n| 工具<br>グリス | x<BR/>y |");
    expect(html).toMatch(/工具<br\/>\s*グリス/);
    expect(html).toMatch(/x<br\/>\s*y/);
    expect(html).not.toContain("&lt;");
  });
  it("括弧の直後にかなが続く太字も太字にする", () => {
    expect(renderMarkdown("結論は、**在庫はありません（ゼロ）**です。")).toContain("結論は、<strong>在庫はありません（ゼロ）</strong>です。");
  });
  it("1 行に 2 つあってもそれぞれ太字にする", () => {
    const html = renderMarkdown("部番**「A」**と**「B」**です");
    expect(html).toContain("<strong>「A」</strong>と<strong>「B」</strong>");
  });
  it("ふつうの太字・コードの中・閉じていない ** は変えない", () => {
    expect(renderMarkdown("**太字** です")).toContain("<strong>太字</strong> です");
    expect(renderMarkdown("`**（a）**b`")).toContain("<code>**（a）**b</code>");
    expect(renderMarkdown("**太字** と **（まだ")).toContain("<strong>太字</strong> と **（まだ");
    expect(renderMarkdown("途中 **（まだ")).toContain("途中 **（まだ");
  });
  it("<br> のほかの HTML は通さない", () => {
    expect(renderMarkdown("a<script>alert(1)</script><br onclick=x>b")).not.toMatch(/<script|<br onclick/);
  });
});
