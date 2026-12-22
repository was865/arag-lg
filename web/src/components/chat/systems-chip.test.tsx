import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SystemsChipView } from "@/components/chat/systems-chip";
import { LocaleProvider } from "@/i18n/context";
import { ja } from "@/i18n/locales/ja";
import type { SystemStatus } from "@/lib/chat/api";

function render(node: React.ReactNode) {
  return renderToStaticMarkup(
    <LocaleProvider locale="ja" dict={ja}>
      {node}
    </LocaleProvider>,
  );
}

function sys(name: string, label: string, state: SystemStatus["state"]): SystemStatus {
  return { name, label, state, ms: 12, checked_at: "2026-12-06T01:00:00Z" } as SystemStatus;
}

describe("入力欄の社内システムの札（specs/042 R4）", () => {
  const ok = [sys("erp", "ERP（資材・購買）", "ok"), sys("names", "社員名簿", "ok")];

  it("止まっているものがあるとき、札には名前を並べず「N 件停止」だけを出す", () => {
    const html = render(<SystemsChipView systems={[...ok, sys("maint", "保全システム", "down")]} />);
    expect(html).toContain("1 件停止");
    expect(html).not.toContain("保全システム 停止</span>");
    // 名前は title・読み上げに残す
    expect(html).toContain('title="社内システム 3 件: 保全システム 停止"');
  });
  it("全部が止まっているときは、同じ数を 2 度書かない", () => {
    const html = render(<SystemsChipView systems={[sys("erp", "ERP", "down"), sys("maint", "保全システム", "down")]} />);
    expect(html).toContain("2 件停止");
    expect(html).not.toMatch(/tabular-nums[^>]*>2</);
  });
  it("遅いだけのときは「N 件遅い」", () => {
    const html = render(<SystemsChipView systems={[...ok, sys("maint", "保全システム", "slow"), sys("issues", "課題", "slow")]} />);
    expect(html).toContain("2 件遅い");
  });
  it("すべて応答ありなら数だけ", () => {
    const html = render(<SystemsChipView systems={ok} />);
    expect(html).not.toContain("件停止");
    expect(html).not.toContain("件遅い");
  });
});
