import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ExploreInput, ExploreOutput } from "@/components/chat/tool-steps/output-explore";
import { ja } from "@/i18n/locales/ja";
import type { ToolCall } from "@/lib/types";

function step(p: Partial<ToolCall>): ToolCall {
  return { id: "x", name: "update_plan", label: "", status: "done", durationMs: 1, input: {}, output: null, summary: "", ...p };
}

describe("深く調べるの道具の表示（specs/039 R16）", () => {
  it("計画は状態の名前つきで並べ、差を読める名前で出す（モデルに渡した文は出さない）", () => {
    const html = renderToStaticMarkup(
      <ExploreOutput
        t={ja}
        step={step({
          output: {
            result: "計画を更新しました（2 項目）",
            plan: [
              { id: 1, text: "版を比べる", status: "done" },
              { id: 2, text: "在庫と突き合わせる", status: "doing" },
            ],
            diff: { added: ["在庫と突き合わせる"], removed: [], changed: ["版を比べる: doing → done"] },
          },
        })}
      />,
    );
    expect(html).toContain("済み");
    expect(html).toContain("調べ中");
    expect(html).toContain("足した項目");
    expect(html).toContain("状態が変わった項目");
    expect(html).not.toContain("外した項目");
    expect(html).not.toContain("計画を更新しました");
  });

  it("子の調査は引き継いだ出典と子の使った量を出し、結果の文を見せる", () => {
    const html = renderToStaticMarkup(
      <ExploreOutput
        t={ja}
        step={step({ name: "delegate", output: { result: "子の調査「浜松」の結果:\n37 個[3]", sources: [3, 4], child_calls: 5, child_tokens: 12000 } })}
      />,
    );
    expect(html).toContain("[3][4]");
    expect(html).toContain("サブエージェントのツール呼び出し回数");
    expect(html).toContain("37 個[3]");
  });

  it("入力は日本語の項目名にし、空の値は出さない", () => {
    const html = renderToStaticMarkup(
      <ExploreInput t={ja} step={step({ name: "delegate", input: { task: "浜松の在庫", document_ids: [], budget_share: 0.2 } })} />,
    );
    expect(html).toContain("任せた調査");
    expect(html).toContain("20%");
    expect(html).not.toContain("文書の絞り込み");
    const grep = renderToStaticMarkup(<ExploreInput t={ja} step={step({ name: "grep_sections", input: { pattern: "SK-?300" } })} />);
    expect(grep).toContain("パターン");
    expect(grep).toContain("SK-?300");
  });
});
