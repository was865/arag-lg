import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DeepOffer, DeepProgressPanel, DeepToggle } from "@/components/chat/deep";
import { LocaleProvider } from "@/i18n/context";
import { ja } from "@/i18n/locales/ja";

function r(node: React.ReactNode) {
  return renderToStaticMarkup(
    <LocaleProvider locale="ja" dict={ja}>
      {node}
    </LocaleProvider>,
  );
}

describe("深く調べるの部品（specs/039）", () => {
  it("切り替えは押した状態を aria-pressed で伝える", () => {
    expect(r(<DeepToggle on onChange={() => {}} />)).toContain('aria-pressed="true"');
    expect(r(<DeepToggle on={false} onChange={() => {}} />)).toContain('aria-pressed="false"');
  });

  it("順番待ちのあいだは順番だけを出す", () => {
    const html = r(<DeepProgressPanel progress={{ queue: 3, plan: [], budget: null, delegates: 0, unfinished: [], unseen: [] }} />);
    expect(html).toContain("順番待ち（3 番目）");
    expect(html).not.toContain("計画");
  });

  it("計画の状態・予算の割合・子の調査の数を出す", () => {
    const html = r(
      <DeepProgressPanel
        progress={{
          plan: [
            { text: "版を比べる", status: "done" },
            { text: "在庫と突き合わせる", status: "doing" },
          ],
          budget: { limit: { tokens: 100 }, used: { tokens: 46 }, fraction: 0.46, final: false, metered: true, seconds: 600 },
          delegates: 2,
          unfinished: [],
        }}
      />,
    );
    expect(html).toContain("済み 1/2");
    expect(html).toContain("在庫と突き合わせる");
    expect(html).toContain('role="status"');
    expect(html).toContain("46%");
    expect(html).toContain('aria-valuenow="46"');
    expect(html).toContain("サブエージェントの調査 2 件");
  });

  it("終わった後は済みの数を見出しに出して畳み、予算は出さない。済まなかった項目は知らせる", () => {
    const html = r(
      <DeepProgressPanel
        running={false}
        progress={{
          plan: [
            { text: "版を比べる", status: "done" },
            { text: "在庫と突き合わせる", status: "todo" },
          ],
          budget: { limit: { tokens: 100 }, used: { tokens: 46 }, fraction: 0.46, final: false, metered: true, seconds: 600 },
          delegates: 0,
          unfinished: ["在庫と突き合わせる"],
        }}
      />,
    );
    expect(html).toContain("済み 1/2");
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("版を比べる");
    expect(html).not.toContain("46%");
    expect(html).toContain("1 項目は調べないまま回答しました");
  });

  it("終わった後の調べ中の項目は回る輪にしない", () => {
    const progress = { plan: [{ text: "在庫と突き合わせる", status: "doing" as const }], budget: null, delegates: 0, unfinished: [] };
    expect(r(<DeepProgressPanel running progress={progress} />)).toContain('role="status"');
    expect(r(<DeepProgressPanel running={false} progress={progress} />)).not.toContain('role="status"');
  });

  it("ローカルのモデルは予算の割合でなく、経過と最大の時間を出す（specs/039 R28）。時刻は描画で読まない", () => {
    const now = Date.now();
    const html = r(
      <DeepProgressPanel
        progress={{
          plan: [],
          budget: { limit: { seconds: 600, calls: 80 }, used: {}, fraction: 0, final: false, metered: false, seconds: 600 },
          delegates: 0,
          unfinished: [],
          startedAt: now - 130_000,
        }}
      />,
    );
    // 経過の時計はブラウザで動き始める（prerender で時刻を固めない）。描画の時点では 0:00
    expect(html).toContain("0:00（最大 10 分）");
    expect(html).not.toContain("予算");
  });

  it("確認できなかったものを計画の下に出し、調べないまま回答した項目の数を正しく言う（specs/039 R30）", () => {
    const html = r(
      <DeepProgressPanel
        running={false}
        progress={{ plan: [{ text: "a", status: "done" }], budget: null, delegates: 0, unfinished: ["b"], unseen: ["保全システム: 作業指示は保全課・製造課の人だけが見られます"] }}
      />,
    );
    expect(html).toContain("確認できなかったもの");
    expect(html).toContain("作業指示は保全課・製造課の人だけが見られます");
    expect(html).toContain("1 項目は調べないまま回答しました");
  });

  it("調べ始めた（doing）まま残った項目は「調べ終えないまま」と言う", () => {
    const html = r(
      <DeepProgressPanel
        running={false}
        progress={{ plan: [{ text: "a", status: "doing" }, { text: "b", status: "todo" }], budget: null, delegates: 0, unfinished: ["a", "b"] }}
      />,
    );
    expect(html).toContain("1 項目は調べないまま、1 項目は調べ終えないまま回答しました");
  });

  it("やめた項目は理由を添える（specs/039 R29）", () => {
    const html = r(
      <DeepProgressPanel
        progress={{ plan: [{ text: "作業指示を調べる", status: "dropped", note: "権限が無く見られない" }], budget: null, delegates: 0, unfinished: [], unseen: [] }}
      />,
    );
    expect(html).toContain("権限が無く見られない");
  });

  it("終わった後、計画の進み具合が一度も記録されていないときは「済み 0/n」と言わない（specs/042 R11）", () => {
    const html = r(
      <DeepProgressPanel
        running={false}
        progress={{
          plan: [
            { text: "部品台帳を特定する", status: "todo" },
            { text: "ERP の在庫を取る", status: "todo" },
          ],
          budget: null,
          delegates: 0,
          unfinished: [],
        }}
      />,
    );
    expect(html).not.toContain("済み 0/2");
    expect(html).toContain("2 項目・進み具合の記録なし");
  });

  it("勧めは種類ごとの文とボタンを出す", () => {
    expect(r(<DeepOffer kind="fallback" onDeep={() => {}} />)).toContain("答えきれませんでした");
    expect(r(<DeepOffer kind="suggest" onDeep={() => {}} />)).toContain("突き合わせる質問です");
  });
});
