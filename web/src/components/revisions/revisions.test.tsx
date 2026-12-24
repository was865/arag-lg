// 改訂の表示（specs/057）: 変わった文と、色に頼らない印を確かめる。
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RevisionNotice } from "@/components/revisions/answer-notice";
import { ChangeRow } from "@/components/revisions/changes";

const row = {
  kind: "changed" as const,
  segments: [
    { op: "same" as const, text: "トルクは " },
    { op: "del" as const, text: "45" },
    { op: "ins" as const, text: "52" },
  ],
};
const html = (rows: number, ask = true) =>
  renderToStaticMarkup(
    <RevisionNotice
      revised={{
        message_id: "m",
        items: [{ numbers: [1], old: { id: "2", filename: "手順書_第2版" }, current: { id: "3", filename: "手順書_第3版" }, rows: Array(rows).fill(row) }],
      }}
      onAskAgain={ask ? () => {} : undefined}
      onShowChanges={() => {}}
    />,
  );

describe("RevisionNotice", () => {
  it("変わった文と、前後の版の名前を出す", () => {
    expect(html(1)).toMatch(/<del[^>]*>45<\/del><ins[^>]*>52<\/ins>/);
    expect(html(1)).toContain("手順書_第2版 → 手順書_第3版");
    expect(html(1)).toContain("改訂版で聞き直す");
  });
  it("多いときは 3 つまで出し、残りの数を書く", () => {
    expect(html(5).match(/<del/g)).toHaveLength(3);
    expect(html(5)).toContain("ほか 2 か所");
  });
  it("生成中は聞き直しを出さない", () => {
    expect(html(1, false)).not.toContain("聞き直す");
  });
});

it("増えた文は、読み上げでも分かる", () => {
  expect(renderToStaticMarkup(<ChangeRow row={{ kind: "added", segments: [{ op: "ins", text: "x" }] }} />)).toContain("追加された文");
});
