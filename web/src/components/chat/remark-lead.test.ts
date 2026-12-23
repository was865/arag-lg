import { describe, expect, it } from "vitest";
import { LEAD_MAX, remarkLead } from "@/components/chat/remark-lead";

type Tree = Parameters<ReturnType<typeof remarkLead>>[0];
const lead = (children: Tree["children"]) => {
  const tree: Tree = { type: "root", children };
  remarkLead()(tree);
  return tree.children?.map((c) => Boolean(c.data?.hProperties?.className));
};
const p = (value: string): Tree => ({ type: "paragraph", children: [{ type: "text", value }] });

describe("remarkLead（結論の段落。specs/053 R13）", () => {
  it("最初の短い段落だけに付ける", () => {
    expect(lead([p("52 N·m です。"), p("次の段落")])).toEqual([true, false]);
  });
  it("長い段落・見出し・一覧で始まる回答には付けない", () => {
    expect(lead([p("あ".repeat(LEAD_MAX + 1))])).toEqual([false]);
    expect(lead([{ type: "heading", children: [{ type: "text", value: "見出し" }] }, p("短い")])).toEqual([false, false]);
  });
});
