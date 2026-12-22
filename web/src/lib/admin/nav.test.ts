import { describe, expect, it } from "vitest";
import { ADMIN_SECTIONS, locateAdmin } from "@/lib/admin/nav";

describe("管理コンソールの入口（specs/051 R1〜R3）", () => {
  it("入口は 5 つで、URL は重ならない", () => {
    expect(ADMIN_SECTIONS.map((s) => s.label)).toEqual(["概要", "フィードバック", "人と権限", "モデルとシステム", "監査ログ"]);
    const hrefs = ADMIN_SECTIONS.flatMap((s) => s.pages.map((p) => p.href));
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });
  it.each([
    ["/admin", "overview", "/admin", false],
    ["/admin/departments", "people", "/admin/departments", false],
    ["/admin/systems", "connections", "/admin/systems", false],
    ["/admin/systems/tools", "connections", "/admin/systems/tools", false],
    ["/admin/systems/tools/erp/get_stock", "connections", "/admin/systems/tools", true],
  ])("%s の場所を決める", (path, section, page, detail) => {
    const at = locateAdmin(path);
    expect([at.section.key, at.page.href, at.detail]).toEqual([section, page, detail]);
  });
  it("前方が同じだけの別のパスを取り違えない", () => {
    expect(locateAdmin("/admin/systemsx").section.key).toBe("overview");
  });
});
