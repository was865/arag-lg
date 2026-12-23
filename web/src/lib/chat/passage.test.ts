import { describe, expect, it } from "vitest";
import { claimAt, claimsAt, contextAt, digitGroups, findPassage as find, findPassages, foldTable, isNote, keyTerms, lookAt, markRanges, passageRows, proseLines, rowText } from "@/lib/chat/passage";

const findPassage = (rows: Parameters<typeof find>[0], claim: string, context?: string[]) => find(rows, claim, context).index;

describe("claimAt（印の付いた文）", () => {
  const text = "## 締付\n\n- ケーシングは **52 N·m** で締めます [1]。\n- 湿度は 70% 未満です [2]。作業の前に確かめます [1]\n\n| 部位 | 値 |\n|---|---|\n| 軸受 | 21 N·m [1][3] |";
  it("印の前の文だけを、記号を落として返す", () => {
    expect(claimAt(text, 1, 0)).toBe("ケーシングは 52 N·m で締めます");
    expect(claimAt(text, 2, 0)).toBe("湿度は 70% 未満です");
  });
  it("同じ番号は出てくる順で区別する。前の印より後ろだけを取る", () => {
    expect(claimAt(text, 1, 1)).toBe("作業の前に確かめます");
  });
  it("表は行の全体を返す。続いた印はどちらも同じ文を指す", () => {
    expect(claimAt(text, 1, 2)).toBe("軸受 21 N·m");
    expect(claimAt(text, 3, 0)).toBe("軸受 21 N·m");
  });
  it("句点の後ろに付いた印は、その前の文を指す", () => {
    expect(claimAt("甲は 10 日です。乙は 30 日です。[1]", 1, 0)).toBe("乙は 30 日です。");
  });
  it("見つからなければ空", () => {
    expect(claimAt(text, 9, 0)).toBe("");
  });
});

describe("claimsAt（印だけの行は、その前のまとまりを指す）", () => {
  const list = "着用の規定は以下の通りです。\n\n- **安全靴**\n  - JIS T 8101 適合品を常に着用\n- **保護めがね**\n  - 機械加工エリアで着用\n\n[1]";
  it("箇条書きの後ろに印だけがあれば、項目のそれぞれを、親の項目の名前を添えて返す", () => {
    expect(claimsAt(list, 1, 0)).toEqual(["安全靴 JIS T 8101 適合品を常に着用", "保護めがね 機械加工エリアで着用"]);
  });
  it("表の後ろなら、見出しと罫線を除いた行", () => {
    expect(claimsAt("| 機種 | 価格 |\n|---|---|\n| HP-300 | 128 |\n| HP-320 | 149 |\n\n[1][2]", 2, 0)).toEqual(["HP-300 128", "HP-320 149"]);
  });
  it("自分の印を持つ項目は含めない", () => {
    expect(claimsAt("- 甲は 10 日 [2]\n- 乙は 20 日\n\n[1]", 1, 0)).toEqual(["乙は 20 日"]);
  });
  it("段落の後ろなら、その段落の文", () => {
    expect(claimsAt("甲は 10 日です。乙は 20 日です。\n\n[1]", 1, 0)).toEqual(["甲は 10 日です。", "乙は 20 日です。"]);
  });
  it("文に付いた印は、今までどおりその文だけ", () => {
    expect(claimsAt("- 甲は 10 日 [2]\n- 乙は 20 日 [1]", 1, 0)).toEqual(["乙は 20 日"]);
    expect(claimsAt("[1]", 1, 0)).toEqual([]);
    expect(claimsAt("甲", 1, 0)).toEqual([]);
  });
  it("何についてかの手がかりは、まとまりより前の行から取る", () => {
    expect(contextAt("**HP-320**\n\n- 質量は 94 kg\n- シールは SK-300\n\n[1]", 1, 0, "質問")).toEqual(["**HP-320**", "質問"]);
  });
});

describe("lookAt（印から、原本で探すもの）", () => {
  const text = "HP-300 は 86 kg です [1]";
  it("印の文と手がかりを返す。文が渡されていれば、それを使う", () => {
    expect(lookAt(text, "質量は？", { n: 1, occ: 0 })).toEqual({ claims: ["HP-300 は 86 kg です"], context: ["質量は？"] });
    expect(lookAt(text, "質量は？", { n: 1, occ: 0, claim: "HP-300 86 kg" }).claims).toEqual(["HP-300 86 kg"]);
  });
});

describe("proseLines（出典パネルの文の行と、元の文字の位置）", () => {
  it("改行で分け、長い行は文ごとに分ける。空の行は捨てる", () => {
    const long = "あ".repeat(40) + "。" + "い".repeat(40) + "。";
    const text = `一行目\n\n${long}`;
    const lines = proseLines(text);
    expect(lines.map((l) => text.slice(l.from, l.to))).toEqual(["一行目", "あ".repeat(40) + "。", "い".repeat(40) + "。"]);
  });
  it("表の文字（| 区切り）は表の行として返し、罫線は捨てる", () => {
    const lines = proseLines("| 機種 | 価格 |\n|---|---|\n| HP-320 | 149 |");
    expect(lines.map((l) => l.cells)).toEqual([["機種", "価格"], ["HP-320", "149"]]);
  });
});

describe("findPassages（いくつもの文に対応する行）", () => {
  it("文ごとに行を選んでまとめる。目印は、その文の行にだけ付ける", () => {
    const rows = passageRows("- 安全靴（JIS T 8101 適合品）は工場内で常に着用\n- 保護めがねは機械加工エリアで着用\n- 8101 号室に保管");
    const r = findPassages(rows, ["保護めがね 機械加工エリアで着用", "安全靴 JIS T 8101 適合品を工場内で常に着用"]);
    expect(r.index).toBe(0);
    expect([...r.hits.keys()].sort()).toEqual([0, 1]);
    expect(r.hits.get(0)).toContain("8101");
    expect(r.hits.get(1)).toEqual([]);
  });
  it("対応が無ければ空", () => {
    expect(findPassages(passageRows("関係の無い文"), ["HP-300 は 86 kg"])).toEqual({ index: -1, hits: new Map() });
  });
});

describe("contextAt（何についての文か）", () => {
  it("前に出た、型番を含むいちばん近い行と、質問を順に返す", () => {
    const text = "HP-300 は 86 kg です [1]。\n\n**HP-320**\n\n- 質量は 94 kg です [2]";
    expect(contextAt(text, 2, 0, "ポンプの質量は？")).toEqual(["**HP-320**", "ポンプの質量は？"]);
    expect(contextAt(text, 1, 0, "質問")).toEqual(["質問"]);
  });
});

describe("foldTable（長い表の、窓に見せる行）", () => {
  it("短い表と、始めに近い行はそのまま", () => {
    expect(foldTable(8, 7)).toEqual([[0, 8]]);
    expect(foldTable(30, 4)).toEqual([[0, 10]]);
  });
  it("離れた行は、始めの 2 行（列の名前）と、その前後だけを見せる", () => {
    expect(foldTable(30, 20)).toEqual([[0, 2], [18, 24]]);
    expect(foldTable(30, 29)).toEqual([[0, 2], [27, 30]]);
  });
  it("見せたい行が無ければ始めだけ", () => {
    expect(foldTable(300, -1)).toEqual([[0, 10]]);
  });
});

describe("keyTerms / markRanges（数字・型番の一致）", () => {
  it("数字と型番を取り出す。1 桁の数字は目印にしない", () => {
    expect(keyTerms("HP-300 の標準価格は 1,280,000 円、納期は 6 週")).toEqual(["hp-300", "1280000"]);
  });
  it("単位の付いた 1 桁の数字は取る", () => {
    expect(keyTerms("8% 引き、3年分")).toEqual(["8%", "3年"]);
  });
  it("桁区切りと全角半角の違いを越えて、元の文字の位置を返す", () => {
    expect(markRanges("価格 1,280,000 円", ["1280000"])).toEqual([[3, 12]]);
    expect(markRanges("ＨＰ－３００ を使う", ["hp-300"])).toEqual([[0, 6]]);
  });
  it("日付と時刻はひとまとまりで比べる（月や日の数字だけでは一致と見なさない）", () => {
    const terms = keyTerms("2026年12月9日 13:02 の時点で、10月に 12 個を廃棄");
    expect(terms).toEqual(["@2026-12-09", "13:02", "10月", "12"]);
    expect(markRanges("2026-12-09 に取得", terms)).toEqual([[0, 10]]);
    expect(markRanges("12/9 と 2026/10/31", ["@2026-12-09"])).toEqual([[0, 4]]);
    expect(markRanges("2026-10-31 廃棄 -12", keyTerms("2026年12月9日 取得"))).toEqual([]);
    expect(keyTerms("50/60 Hz")).toEqual(["50", "60"]);
  });
  it("長い数字の一部には印を付けない", () => {
    expect(markRanges("1520 と 52.5 と 52 N·m", ["52"])).toEqual([[14, 16]]);
    expect(markRanges("HP-3000", ["hp-300"])).toEqual([]);
  });
});

describe("passageRows / findPassage（対応する行）", () => {
  const docx = "- Work only when the workshop humidity is below 70% RH.\n- Use grease KG-5 and seal kit SK-300.\n- Casing bolts are tightened to 52 N·m in two passes.";
  const xlsx = "| 標準価格表 |  |  |\n|---|---|---|\n| 機種 | 標準価格 | 納期 |\n| HP-300 | 1280000 | 6 |\n| HP-320 | 1490000 | 8 |";
  it("文は 1 行ずつ、表は行ごとに分ける", () => {
    expect(passageRows(docx).map((r) => r.kind)).toEqual(["text", "text", "text"]);
    const rows = passageRows(xlsx);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({ kind: "row", header: true });
    expect(rows[2]).toMatchObject({ kind: "row", header: false, cells: ["HP-300", "1280000", "6"] });
  });
  it("つながった表の罫線だけの行は捨てる", () => {
    expect(passageRows("| 甲 | 乙 |\n|---|---|\n| a | b |\n| 注: 予備 | |\n|-----|-----|\n| c | d |").map((r) => r.kind === "row" && r.cells[0])).toEqual(["甲", "a", "注: 予備", "c"]);
  });
  it("1 件だけの横長の表は、項目と値の縦の並びにする", () => {
    const erp = "| 部品番号 | 部品名 | 在庫 | 発注点 | 最後の入出庫 |\n|---|---|---|---|---|\n| P-4002 | グリス KG-2 | 0 | 0 | 2026-10-31 廃棄 -12 |";
    const rows = passageRows(erp);
    expect(rows).toHaveLength(5);
    expect(rows[2]).toMatchObject({ kind: "row", header: false, field: true, cells: ["在庫", "0"] });
    // 全体が 1 つの物の記録なので、型番ではなく項目の名前と値で選ぶ
    const r = find(rows, "2026年12月9日の時点で、グリス KG-2（部品番号 P-4002）の在庫は 0 です");
    expect(r.index).toBe(2);
    expect(r.terms).toContain("0");
    expect(findPassage(rows, "2026年10月31日に 12 個を廃棄した記録があります")).toBe(4);
    expect(findPassage(rows, "担当者は田中です")).toBe(-1);
  });
  it("数字が一致する行を選ぶ（言語が違っても）", () => {
    expect(findPassage(passageRows(docx), "ケーシングのボルトは 52 N·m で締めます")).toBe(2);
    expect(findPassage(passageRows(xlsx), "HP-300 の標準価格は 1,280,000 円です")).toBe(2);
  });
  it("数字が無くても、言葉の重なりで選ぶ", () => {
    const body = "点検の記録は設備ごとに残す。\n要注意と判定した設備は、保全課長が再点検を指示する。\n記録は電子で保存する。";
    expect(findPassage(passageRows(body), "再点検は保全課長が指示します")).toBe(1);
  });
  const stock = "| 部品番号 | 名称 | 在庫 | 発注点 |\n|---|---|---|---|\n| P-1001 | 軸受 | 22 | 12 |\n| P-1002 | 羽根車 | 9 | 12 |\n| P-4002 | グリス KG-2 | 12 | 0 |";
  it("表は、前の文か質問に出た型番の行に限る（別の部品の同じ数字を選ばない）", () => {
    const r = find(passageRows(stock), "在庫は 12 個でした", ["グリス KG-2 の在庫"]);
    expect(r.index).toBe(3);
    expect(r.terms).toEqual(["12", "kg-2"]);
  });
  it("型番の手がかりが表に無く、同じ数字の行がいくつもあれば選ばない", () => {
    expect(findPassage(passageRows(stock), "12 個でした")).toBe(-1);
    expect(findPassage(passageRows(stock), "12 個でした", ["ZZ-9 について"])).toBe(-1);
  });
  const price = "| 機種 | 標準価格 | 納期（週） |\n|---|---|---|\n| HP-300 | 1280000 | 6 |\n| HP-320 | 1490000 | 8 |\n| HP-300 シール更新パック | 52000 | 2 |";
  it("型番がいくつも出る文は、それぞれの行を選ぶ。型番だけのセルの行を優先する", () => {
    const r = find(passageRows(price), "HP-300 と HP-320 の標準価格および納期は以下の通りです");
    expect(r.indexes).toEqual([1, 2]);
    expect(r.index).toBe(1);
  });
  it("回答の表の行も、同じ型番の行に対応させる", () => {
    expect(find(passageRows(price), "HP-320 1,490,000 円 8 週").indexes).toEqual([2]);
  });
  it("文の中の型番を、前の文より優先する", () => {
    expect(findPassage(passageRows(stock), "P-1002 の発注点は 12 です", ["グリス KG-2"])).toBe(2);
  });
  it("文章は同じ点なら前の行。対応が無ければ -1（根拠でない行を選ばない）", () => {
    expect(findPassage(passageRows("甲 52 N·m\n乙 52 N·m"), "52 N·m")).toBe(0);
    expect(findPassage(passageRows(docx), "これは無関係な文です")).toBe(-1);
  });
});

describe("注記の行（specs/053 R22〜R24）", () => {
  const PRICES = [
    "| 標準価格表（2026年度下期） | | | |",
    "|---|---|---|---|",
    "| 機種 | 標準価格（円・税別） | 保守契約 年額 | 納期（週） |",
    "| HP-300 | 1280000 | 96000 | 6 |",
    "| HP-320 | 1490000 | 112000 | 8 |",
    "| 割引条件 |",
    "|---|",
    "| ・同一機種を10台以上まとめて注文した場合、標準価格から 8% 引き |",
    "| ・保守契約を3年分一括で前払いした場合、保守契約の年額から 5% 引き |",
  ].join("\n");
  const rows = passageRows(PRICES);
  const at = (part: string) => rows.findIndex((r) => rowText(r).includes(part));

  it("選んだ行に無い数字が注記にあり、言葉も重なれば、注記の行にも印を引く", () => {
    const p = findPassages(rows, ["HP-320 の標準価格は 1,490,000 円、同一機種を 10 台以上注文するので 8% 引きになります"]);
    expect([...p.hits.keys()].sort((a, b) => a - b)).toEqual([at("HP-320"), at("10台以上")]);
    expect(p.index).toBe(at("HP-320"));
    expect(markRanges(rowText(rows[at("10台以上")]), p.hits.get(at("10台以上"))!).length).toBe(2);
  });
  it("数字が 2 つ合えば、言い方が短くてもよい", () => {
    const p = findPassages(rows, ["標準価格表（2026年度下期）：HP-300 の標準価格および10台以上注文時の8%割引条件"]);
    expect([...p.hits.keys()].sort((a, b) => a - b)).toEqual([at("HP-300"), at("10台以上")]);
  });
  it("数字だけ、言葉だけの一致では引かない", () => {
    expect([...findPassages(rows, ["HP-320 の納期は 8 週、標準価格は 1,490,000 円、温度差は 5% です"]).hits.keys()]).toEqual([at("HP-320")]);
    expect([...findPassages(rows, ["HP-320 の標準価格は 1,490,000 円で、同一機種をまとめて注文した場合の割引があります"]).hits.keys()]).toEqual([at("HP-320")]);
  });
  it("注記の行を見分ける。値の無い短い項目は注記にしない", () => {
    expect(isNote(["・同一機種を10台以上まとめて注文した場合", "", ""], 3)).toBe(true);
    expect(isNote(["割引条件"], 4)).toBe(true);
    expect(isNote(["HP-400", "", ""], 3)).toBe(false);
    expect(isNote(["HP-300", "1280000"], 2)).toBe(false);
    expect(isNote(["・1 列だけの表"], 1)).toBe(false);
  });
  it("回答が桁区切りで書いた数だけ、3 桁ごとに分ける", () => {
    expect(digitGroups("1280000", ["価格は 1,280,000 円"])).toEqual(["1", "280", "000"]);
    expect(digitGroups("20260901", ["伝票 20260901"])).toEqual(["20260901"]);
    expect(digitGroups("HP-300", ["HP-300"])).toEqual(["HP-300"]);
  });
});
