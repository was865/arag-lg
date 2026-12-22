import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AnswerFooter, UnverifiedNumbersNotice, formatTokens } from "@/components/chat/answer-footer";
import { LocaleProvider } from "@/i18n/context";
import { ja } from "@/i18n/locales/ja";

function render() {
  return renderToStaticMarkup(
    <LocaleProvider locale="ja" dict={ja}>
      <AnswerFooter
        tokens={1234}
        durationMs={4200}
        onCopy={async () => true}
        onDownload={() => {}}
        onDownloadHtml={() => {}}
        onRegenerate={() => {}}
        onFeedback={() => {}}
        onFeedbackDetail={() => {}}
        feedback={null}
      />
    </LocaleProvider>,
  );
}

describe("AnswerFooter（specs/028 R8・R9）", () => {
  it("常に見せる操作はコピー・再生成・良い・良くない・その他の 5 つ", () => {
    const html = render();
    const labels = [...html.matchAll(/aria-label="([^"]+)"/g)].map((m) => m[1]);
    expect(labels).toEqual([ja.chat.copyTitle, ja.chat.regenerateTitle, ja.chat.feedbackUpTitle, ja.chat.feedbackDownTitle, ja.chat.moreActions]);
  });

  it("出典の札・保存のボタン・info のボタンは出さない", () => {
    const html = render();
    expect(html).not.toContain("出典");
    expect(html).not.toContain(ja.chat.saveMarkdown);
    expect(html).not.toContain("この回答の詳細");
  });
});

describe("formatTokens", () => {
  it("1000 以上は k で縮める", () => {
    expect(formatTokens(950)).toBe("950");
    expect(formatTokens(1234)).toBe("1.2k");
    expect(formatTokens(2000)).toBe("2k");
  });
});

describe("UnverifiedNumbersNotice", () => {
  function notice(numbers: string[], answer: string) {
    return renderToStaticMarkup(
      <LocaleProvider locale="ja" dict={ja}>
        <UnverifiedNumbersNotice numbers={numbers} answer={answer} />
      </LocaleProvider>,
    );
  }

  it("件数を見出しに書き、数字は回答の前後の文と一緒に出す（specs/043 R7・R8）", () => {
    const html = notice(["19"], "納期から 19 日経過しても入荷なし。");
    expect(html).toContain("資料で確かめられなかった数字（1 件）");
    expect(html).toContain("<mark");
    expect(html).toMatch(/納期から\s*<mark[^>]*>19<\/mark>\s*日経過/);
  });

  it("8 個を超えた分は「ほか N 個」にする（R9）", () => {
    const nums = Array.from({ length: 10 }, (_, i) => String(i + 101));
    const html = notice(nums, nums.join(" と "));
    expect(html).toContain("（10 件）");
    expect(html).toContain("ほか 2 個");
    expect(html).not.toContain(">110</mark>");
  });
});
