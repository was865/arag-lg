import { describe, expect, it } from "vitest";
import { locate, type PageLines } from "@/lib/chat/locate";
import { matchSpots, type PdfLine } from "@/lib/chat/source-window";

/** 1 行 10pt の高さで、上から並べたページ */
const page = (n: number, texts: string[]): PageLines => ({
  page: n,
  lines: texts.map((text, i): PdfLine => ({ text, cells: false, runs: [], left: 50, top: 100 + i * 20, width: 200, height: 10 })),
});

const MANUAL = [
  page(1, ["HP-300 ポンプ分解・組立手順書（第 3 版）", "1. 準備", "• 工具: トルクレンチ（20〜100 N·m）、軸受プーラー", "2. 分解", "1. 電源を遮断し、ロックアウト・タグアウトを行う。", "2. 吸込側・吐出側の弁を閉じ、ポンプ内の液を抜く。"]),
  page(2, ["3. カップリングガードを外し、電動機とポンプの軸を", "切り離す。", "3. 組立", "6. 軸受にグリス KG-5 を充填する。"]),
];
const text = (spots: ReturnType<typeof locate>) => spots.map((s) => [s.page, s.lines.map((l) => l.text)]);

describe("locate（引用した本文を、変換した PDF の行から探す。specs/055 R8）", () => {
  it("続いた行を、折り返しとページをまたいで見つけ、ページごとの枠にする", () => {
    const body = "2. 分解\n\n1. 電源を遮断し、ロックアウト・タグアウトを行う。\n2. 吸込側・吐出側の弁を閉じ、ポンプ内の液を抜く。\n3. カップリングガードを外し、電動機とポンプの軸を切り離す。";
    const spots = locate(MANUAL, body, null);
    expect(spots.map((s) => s.page)).toEqual([1, 2]);
    expect(spots[0].lines.at(-1)?.text).toContain("吸込側");
    expect(spots[1].lines.map((l) => l.text)).toEqual(["3. カップリングガードを外し、電動機とポンプの軸を", "切り離す。"]);
    expect(spots[0].boxes).toEqual([{ left: 50, top: spots[0].lines[0].top, width: 200, height: spots[0].lines.length * 20 - 10 }]);
  });
  it("表は、セルの区切りと全角・半角の違いを無視して比べる", () => {
    const sheet = page(1, ["部品台帳（2026年9月30日現在）", "部品番号 名称 適用機種 在庫", "P-1042 シールキット SK-300 HP-300 / HP-320 6", "P-2010 軸受 6308ZZ HP-300 22", "P-2011 軸受 6309ZZ HP-320 9"]);
    const body = "<table><tr><th>部品番号</th><th>名称</th><th>適用機種</th><th>在庫</th></tr><tr><td>P-2010</td><td>軸受　6308ZZ</td><td>ＨＰ-300</td><td>22</td></tr><tr><td>P-2011</td><td>軸受 6309ZZ</td><td>HP-320</td><td>9</td></tr></table>";
    expect(text(locate([sheet], body, null))).toEqual([[1, ["P-2010 軸受 6308ZZ HP-300 22", "P-2011 軸受 6309ZZ HP-320 9"]]]);
  });
  it("同じ文が何度も出るときは、分かっているページを先に探す", () => {
    const pages = [1, 2, 3].map((n) => page(n, ["安全の注意", "回転中の機械に手を入れない", `ページ ${n}`]));
    expect(locate(pages, "回転中の機械に手を入れない", 3).map((s) => s.page)).toEqual([3]);
    expect(locate(pages, "回転中の機械に手を入れない", null).map((s) => s.page)).toEqual([1]);
    // 番号がずれていても、ほかのページから見つける
    expect(locate(MANUAL, "軸受にグリス KG-5 を充填する。", 1).map((s) => s.page)).toEqual([2]);
  });
  it("似た行が長く続く台帳でも、引用した行だけを選ぶ", () => {
    const row = (i: number) => [`P-${5000 + i}`, `軸受 ${6200 + (i % 40)}ZZ`, i % 3 ? "共通" : "HP-300", String(18000 + i * 7), String((i * 13) % 97), "個", "10", `S-${20 + (i % 27)}`, "通常"];
    const sheet = page(1, ["部品番号 名称 適用機種 標準単価 在庫 単位 発注点 仕入先コード 状態", ...Array.from({ length: 600 }, (_, i) => row(i).join(" "))]);
    const body = [401, 402, 403, 404].map((i) => `| ${row(i).join(" | ")} |`).join("\n");
    expect(text(locate([sheet], body, 1))).toEqual([[1, [401, 402, 403, 404].map((i) => row(i).join(" "))]]);
  });
  it("十分に一致する所が無ければ、何も返さない", () => {
    expect(locate(MANUAL, "この図は、工場の配置を上から見たものです。中央に組立ラインがあります。", 1)).toEqual([]);
    expect(locate(MANUAL, "", 1)).toEqual([]);
    expect(locate([], "分解", null)).toEqual([]);
  });
});

describe("見つけた箇所の印（HTML整形と同じ行に付ける。R8）", () => {
  /** 1 行に 1 つの片だけの行 */
  const drawn = (n: number, texts: string[]): PageLines => {
    const p = page(n, texts);
    for (const l of p.lines) l.runs = [{ start: 0, text: l.text, left: l.left, top: l.top, width: l.width, height: l.height }];
    return p;
  };
  const hit = (pages: PageLines[], body: string, claim: string) => {
    const m = matchSpots(locate(pages, body, null), { claims: [claim], context: [] });
    return { line: m.line?.text, lines: m.hits.map((h) => h.lines.length), marks: m.marks.length };
  };
  it("表題の日付ではなく、値のある行を選ぶ", () => {
    const sheet = drawn(1, ["部品台帳（2026年9月30日現在）　資材係", "部品番号 名称 在庫", "P-2010 軸受 6308ZZ 22", "P-2011 軸受 6309ZZ 9"]);
    const body = "| 部品台帳（2026年9月30日現在）　資材係 | | |\n|---|---|---|\n| 部品番号 | 名称 | 在庫 |\n| P-2010 | 軸受 6308ZZ | 22 |\n| P-2011 | 軸受 6309ZZ | 9 |";
    expect(hit([sheet], body, "部品台帳（2026年9月30日現在）では P-2010 の在庫は 22 個です").line).toBe("P-2010 軸受 6308ZZ 22");
  });
  it("折り返した表の行は全部に、文は印のある行だけに付ける", () => {
    const doc = drawn(1, ["番号 内容 担当", "2 シールキット SK-300 の 佐伯", "在庫を発注点まで補充する", "第 2 版からの主な変更: 締付トルクを 45 N·m から", "52 N·m に上げ、グリスを KG-5 に変更した。"]);
    const table = "| 番号 | 内容 | 担当 |\n|---|---|---|\n| 2 | シールキット SK-300 の在庫を発注点まで補充する | 佐伯 |";
    expect(hit([doc], table, "シールキット SK-300 の在庫を発注点まで補充する（担当 佐伯）")).toMatchObject({ line: "2 シールキット SK-300 の 佐伯", lines: [2] });
    const prose = "第 2 版からの主な変更: 締付トルクを 45 N·m から 52 N·m に上げ、グリスを KG-5 に変更した。";
    expect(hit([doc], prose, "グリスは KG-5 に変わりました")).toMatchObject({ line: "52 N·m に上げ、グリスを KG-5 に変更した。", lines: [1], marks: 1 });
  });
  it("1 行に 2 つの文があっても、どちらの文からも見つける", () => {
    const doc = drawn(1, ["1. 8月の品質実績", "出荷検査の不良率は 0.8%（7月 0.6%）。主な不良は HP-300 のシール部", "からの漏れで、8月の発生件数は 7 件だった。"]);
    const body = "1. 8月の品質実績\n\n出荷検査の不良率は 0.8%（7月 0.6%）。主な不良は HP-300 のシール部からの漏れで、8月の発生件数は 7 件だった。";
    expect(hit([doc], body, "8月の出荷検査の不良率は 0.8% でした").line).toContain("不良率は 0.8%");
    expect(hit([doc], body, "8月の発生件数は 7 件です").line).toContain("7 件だった");
  });
});
