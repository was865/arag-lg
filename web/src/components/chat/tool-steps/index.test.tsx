import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ToolSteps } from "@/components/chat/tool-steps";
import { SystemFields, systemFieldValue } from "@/components/chat/tool-steps/system-fields";
import { LocaleProvider } from "@/i18n/context";
import { ja } from "@/i18n/locales/ja";
import type { ToolCall } from "@/lib/types";

function step(p: Partial<ToolCall>): ToolCall {
  return { id: "x", name: "retrieve", label: "検索", status: "done", durationMs: 10, input: {}, output: null, summary: "", ...p };
}

function render(steps: ToolCall[]) {
  return renderToStaticMarkup(
    <LocaleProvider locale="ja" dict={ja}>
      <ToolSteps steps={steps} variant="card" expandedMap={{}} onToggleStep={() => {}} />
    </LocaleProvider>,
  );
}

describe("ToolSteps（システムの処理）", () => {
  const steps = [
    step({ id: "sys-1", name: "system", label: "ツールの使用を必須に", input: { kind: "force_tool" } }),
    step({ id: "s", name: "retrieve", label: "検索", summary: "資料 6 件" }),
    step({ id: "sys-2", name: "system", label: "回答の整形", input: { kind: "citation_cleanup" } }),
  ];

  it("システムの処理は流れの行にせず、末尾の 1 組に件数と名前だけを出す", () => {
    const html = render(steps);
    expect(html).toContain("システムの処理");
    expect(html).toContain("2 件");
    expect(html).toContain("ツールの使用を必須に・回答の整形");
    // 畳んだ組は閉じている（行の中身はまだ出さない）
    expect(html).toMatch(/aria-expanded="false"[^>]*>(?:(?!<\/button>)[\s\S])*システムの処理/);
    // エージェントの段階は先に並ぶ
    expect(html.indexOf("資料 6 件")).toBeLessThan(html.indexOf("システムの処理"));
  });

  it("システムの処理が無ければ組を出さない", () => {
    expect(render([steps[1]!])).not.toContain("システムの処理");
  });
});

describe("systemFieldValue（システムの処理の値）", () => {
  it("内訳から確かめた数字は式として読める形にする", () => {
    expect(
      systemFieldValue([
        { value: "135", op: "sum", from: ["30", "25", "80"] },
        { value: "55", op: "diff", from: ["80", "25"] },
      ]),
    ).toBe("135 = 30 + 25 + 80, 55 = 80 − 25");
    expect(systemFieldValue([])).toBe("—");
    expect(systemFieldValue(["12", "34"])).toBe("12, 34");
    expect(systemFieldValue(3)).toBe("3");
    // 続けて聞く: 残した候補の根拠の語句と、落とした候補の理由（specs/028 T23）
    expect(systemFieldValue([{ question: "単価は？", evidence: "18,400 円" }])).toBe("単価は？（「18,400 円」）");
    expect(
      systemFieldValue([{ question: "担当者は？", reason: "no_evidence", evidence: "佐伯" }], {
        no_evidence: "資料に根拠が無い",
      }),
    ).toBe("担当者は？（資料に根拠が無い: 「佐伯」）");
    // 質問に無い補足の削除（specs/041 R18b）: 消した行と、その行が引いた資料
    expect(systemFieldValue([{ line: "ペナン工場でも 52 N·m です [3]", documents: ["e01-Penang.docx"] }])).toBe(
      "「ペナン工場でも 52 N·m です [3]」（e01-Penang.docx）",
    );
    // 引用の刈り込み（specs/026 T31）
    expect(
      systemFieldValue([{ sentence: "締付トルクは 52 N·m です", removed: [2, 3], kept: [1], values: ["52"] }], {}, {
        removed: "外した",
        kept: "残した",
        values: "値",
      }),
    ).toBe("「締付トルクは 52 N·m です」外した [2][3]・残した [1]（値: 52）");
    // 番号は保存のときに振り直されるので、資料の名前があれば番号に添える
    expect(
      systemFieldValue(
        [
          {
            sentence: "締付トルクは 52 N·m です",
            removed: [2],
            kept: [1],
            values: ["52"],
            documents: { "1": "w03-手順書.docx", "2": "w04-議事録.docx" },
          },
        ],
        {},
        { removed: "外した", kept: "残した", values: "値" },
      ),
    ).toBe("「締付トルクは 52 N·m です」外した [2] w04-議事録.docx・残した [1] w03-手順書.docx（値: 52）");
    // 質問に出た値は判断に使わなかったことを添える（specs/026 T34）
    expect(
      systemFieldValue(
        [{ sentence: "HP-300 は 52 N·m", removed: [2], kept: [1], values: ["52"], ignored: ["300", "HP-300"] }],
        {},
        { removed: "外した", kept: "残した", values: "値", ignored: "質問の値（判断に使わない）" },
      ),
    ).toBe("「HP-300 は 52 N·m」外した [2]・残した [1]（値: 52／質問の値（判断に使わない）: 300・HP-300）");
  });
});

describe("空の生成（empty_generation）の表示", () => {
  it("結果と項目を日本語の名前で出す", () => {
    const html = renderToStaticMarkup(
      <LocaleProvider locale="ja" dict={ja}>
        <SystemFields
          data={{ kind: "empty_generation", result: "used_draft", pending_review: "gap", finish_reason: "length", reasoning_chars: 7161 }}
          t={ja}
        />
      </LocaleProvider>,
    );
    expect(html).toContain("確認前の下書きを回答にした");
    expect(html).toContain("finish_reason");
    expect(html).toContain("思考の文字数");
    expect(html).toContain("調べ残しの見直し");
  });

  it("書き直しの取り消し（rewrite_discarded）の理由と使った回答を読める名前で出す（specs/026 T29）", () => {
    const html = renderToStaticMarkup(
      <LocaleProvider locale="ja" dict={ja}>
        <SystemFields
          data={{
            kind: "rewrite_discarded",
            reason: "reply_to_request",
            review: "table",
            discarded: "了解いたしました。",
            used: "draft",
            pending_review: "table",
          }}
          t={ja}
        />
      </LocaleProvider>,
    );
    expect(html).toContain("依頼への返事だった");
    expect(html).toContain("確認の種類");
    expect(html).toContain("表の集計の確認");
    expect(html).toContain("捨てた書き直し");
    expect(html).toContain("差し戻す前の下書き");
  });
});

describe("SystemFields（確認の通過。specs/029）", () => {
  it("済んだ確認の種類を読める名前にし、空の値は出さない", () => {
    const html = renderToStaticMarkup(
      <LocaleProvider locale="ja" dict={ja}>
        <SystemFields data={{ kind: "review_passed", skip: null, done: ["table", "gap"] }} t={ja} />
      </LocaleProvider>,
    );
    expect(html).toContain("済んだ確認");
    expect(html).toContain("表の集計の確認・調べ残しの見直し");
    expect(html).not.toContain("見直さなかった理由");
  });
});

describe("深く調べるの記録（specs/039 R16）", () => {
  it("予算の消費は使った量と上限を 1 行にし、割合を % で出す", () => {
    const html = renderToStaticMarkup(
      <SystemFields
        data={{ kind: "budget_status", limit: { tokens: 200000, seconds: 600, calls: 80 }, used: { tokens: 52000, seconds: 120.5, calls: 20 }, mark: 0.25 }}
        t={ja}
      />,
    );
    expect(html).toContain("予算（使った / 上限）");
    expect(html).toContain("トークン 52,000 / 200,000・時間（秒） 120.5 / 600・呼び出し 20 / 80");
    expect(html).toContain("25%");
    expect(html).not.toContain("上限の行数");
  });

  it("計画の更新は項目を状態つきで並べ、前との差を出す", () => {
    const html = render([
      step({
        id: "p",
        name: "update_plan",
        label: "計画",
        summary: "計画 2 項目",
        input: { items: [{ text: "a" }, { text: "b" }] },
        output: {
          result: "計画を更新しました",
          plan: [
            { id: 1, text: "第2版と第3版を比べる", status: "done" },
            { id: 2, text: "ERP の在庫と突き合わせる", status: "doing" },
          ],
          diff: { added: ["ERP の在庫と突き合わせる"], removed: [], changed: ["第2版と第3版を比べる: doing → done"] },
        },
      }),
    ]);
    expect(html).toContain("計画 2 項目");
  });
});
