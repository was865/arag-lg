import { describe, expect, it } from "vitest";
import { fitScale, itemsIn, keepAt, lineStart, matchSpots, pageAt, panTo, pdfLines, rangeRects, sheetScale, tilesOf, type PdfTextItem } from "@/lib/chat/source-window";

// 高さ 800 のページ（PDF は左下が原点）を、左上が原点に直す行列
const VIEW = [1, 0, 0, -1, 0, 800];
const item = (str: string, x: number, y: number, width: number): PdfTextItem => ({ str, transform: [10, 0, 0, 10, x, y], width });
const BOX = [{ left: 40, top: 90, width: 400, height: 60 }];

describe("pdfLines（文字の層から行を組み立てる）", () => {
  const items = [item("45 m", 200, 680, 20), item("全揚程", 50, 680, 30), item("質量", 50, 660, 20), item("94 kg", 200, 660, 25), item("枠の外", 50, 100, 30)];
  it("高さのそろう片を左から 1 行にまとめ、枠の外は捨てる", () => {
    const lines = pdfLines(items, VIEW, BOX);
    expect(lines.map((l) => l.text)).toEqual(["全揚程 45 m", "質量 94 kg"]);
    expect(lines[0]).toMatchObject({ left: 50, width: 170, height: 10, cells: true });
    expect(lines[0].top).toBeCloseTo(111.2);
  });
  it("行の中の範囲を、片の幅から割り出した四角にする", () => {
    const [line] = pdfLines(items, VIEW, BOX);
    const [r] = rangeRects(line, [[4, 6]]); // 「45」
    expect(r.left).toBeCloseTo(200);
    expect(r.width).toBeCloseTo(10);
  });
});

describe("panTo（窓に見せる所）", () => {
  const view = { width: 300, height: 200 };
  const sheet = { width: 600, height: 800 };
  it("行を縦の中央に、行の始めを左端に置く", () => {
    expect(panTo(view, sheet, { left: 50, top: 395, width: 400, height: 10 })).toEqual({ x: 36, y: 300 });
  });
  it("印が右へはみ出すときは、印が入るまで送る", () => {
    const { x } = panTo(view, sheet, { left: 50, top: 395, width: 400, height: 10 }, { left: 400, top: 395, width: 30, height: 10 });
    expect(x).toBe(144);
  });
  it("紙の外は見せない。紙が窓より小さければ動かさない", () => {
    expect(panTo(view, sheet, { left: 0, top: 0, width: 10, height: 10 })).toEqual({ x: 0, y: 0 });
    expect(panTo(view, { width: 200, height: 100 }, { left: 50, top: 90, width: 10, height: 10 })).toEqual({ x: 0, y: 0 });
  });
});

describe("matchSpots（文に対応する行を、ページをまたいで選ぶ。specs/053 R25）", () => {
  const spot = (page: number, items: PdfTextItem[]) => ({ page, boxes: BOX, lines: pdfLines(items, VIEW, BOX) });
  const spots = [
    spot(2, [item("質量", 50, 680, 20), item("94 kg", 200, 680, 25)]),
    spot(3, [item("全揚程", 50, 680, 30), item("45 m", 200, 680, 20)]),
  ];
  it("対応する行のページ・行・値の印を返す", () => {
    const m = matchSpots(spots, { claims: ["全揚程は 45 m です"], context: [] });
    expect(m.page).toBe(3);
    expect(m.line).toMatchObject({ left: 50, width: 170 });
    expect(m.hits.map((h) => h.page)).toEqual([3]);
    expect(m.hits[0].marks[0].left).toBeCloseTo(200);
  });
  it("文がいくつもあれば、それぞれのページに印を付ける", () => {
    const m = matchSpots(spots, { claims: ["全揚程は 45 m です", "質量は 94 kg です"], context: [] });
    expect(m.page).toBe(2);
    expect(m.hits.map((h) => h.page)).toEqual([2, 3]);
  });
  it("対応が無ければ、引用した箇所の始めのページと枠だけ", () => {
    expect(matchSpots(spots, { claims: ["色は青"], context: [] })).toMatchObject({ page: 2, line: null, hits: [] });
    expect(matchSpots([], null)).toMatchObject({ page: null, line: null, hits: [] });
  });
});

describe("fitScale（始めの大きさ。R26）", () => {
  it("引用した箇所の幅が欄に収まる大きさ。ページの全体より小さくはしない", () => {
    expect(fitScale(330, 600, [{ left: 60, top: 0, width: 420, height: 10 }])).toBeCloseTo((330 - 28) / 420);
    expect(fitScale(330, 600, [{ left: 0, top: 0, width: 600, height: 10 }])).toBeCloseTo(330 / 600);
  });
  it("狭い箇所でも原寸より大きくしない。箇所が分からなければページの幅", () => {
    expect(fitScale(330, 600, [{ left: 60, top: 0, width: 100, height: 10 }])).toBe(1);
    expect(fitScale(330, 600, [])).toBeCloseTo(330 / 600);
    expect(fitScale(900, 600, [])).toBe(1.5);
  });
});

describe("pageAt（今のページ）", () => {
  it("見ている所の中央にあるページ", () => {
    expect(pageAt([0, 800, 1600], 0)).toBe(1);
    expect(pageAt([0, 800, 1600], 900)).toBe(2);
    expect(pageAt([0, 800, 1600], 5000)).toBe(3);
    expect(pageAt([], 10)).toBe(1);
  });
});

describe("keepAt（大きさを変えても、見ている所を保つ。R26）", () => {
  it("ページの中の同じ所を指す。ページの間の空きは拡大しない", () => {
    // 高さ 800 の 2 ページ、空き 10。1.5 倍にする
    expect(keepAt([10, 820], [10, 1220], 1.5, 820 + 100)).toBe(1220 + 150);
    expect(keepAt([10, 820], [10, 1220], 1.5, 10)).toBe(10);
  });
});

describe("長いシートの見せ方（specs/055 R9）", () => {
  it("シートは、欄の幅に合わせて字をつぶさない。小さなシートを大きくしすぎない", () => {
    expect(sheetScale(0.46, 10)).toBe(0.9);
    expect(sheetScale(0.95, 10)).toBe(0.95);
    expect(sheetScale(8, 10)).toBe(1);
  });
  it("箇所が分からないページは、広い画面でも大きくしすぎない", () => {
    expect(fitScale(420, 600, [])).toBeCloseTo(0.7);
    expect(fitScale(1800, 600, [])).toBe(1.5);
  });
  it("ふつうのページは切らず、長いページだけをすき間なく切り分ける", () => {
    expect(tilesOf(842, 0.8)).toEqual([{ top: 0, height: 842 }]);
    const tiles = tilesOf(45015, 0.9);
    expect(tiles).toHaveLength(19);
    expect(tiles.reduce((y, t) => (t.top === y ? y + t.height : NaN), 0)).toBe(45015);
    // 倍になるまで同じ所で切る
    expect(tilesOf(45015, 0.6)).toEqual(tiles);
    expect(tilesOf(45015, 1.1)).toHaveLength(38);
  });
  it("文字の片は、ちょうど 1 つの範囲に入る", () => {
    const items = [10, 1190, 1200, 2399].map((y) => ({ transform: [10, 0, 0, 10, 50, 3000 - y] }));
    const at = (top: number) => itemsIn(items, [1, 0, 0, -1, 0, 3000], { top, height: 1200 }).length;
    expect([at(0), at(1200), at(2400)]).toEqual([2, 2, 0]);
  });
  it("単位の大きいページ（UserUnit）でも、字の大きさと位置の倍率がそろう", () => {
    const [line] = pdfLines([{ str: "P-5010", transform: [3, 0, 0, 3, 10, 90], width: 9 }], [4, 0, 0, -4, 0, 400], [{ left: 0, top: 0, width: 400, height: 400 }]);
    expect([line.left, line.width, line.height]).toEqual([40, 36, 12]);
  });
});

describe("lineStart（見せる行の左端）", () => {
  const box = [{ left: 60, top: 0, width: 400, height: 90 }];
  const cell = { left: 200, top: 40, width: 80, height: 10 };
  it("枠の左端に近い行・枠の全部が収まるときは、枠の左端から", () => {
    expect(lineStart({ ...cell, left: 80 }, box).left).toBe(60);
    expect(lineStart(cell, box, 420).left).toBe(60);
  });
  it("収まらなければ、その行の始めから", () => {
    expect(lineStart(cell, box).left).toBe(200);
    expect(lineStart(cell, box, 380).left).toBe(200);
  });
});
