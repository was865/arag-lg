import { describe, expect, it } from "vitest";
import { panTo, pdfLines, rangeRects, type PdfTextItem } from "@/lib/chat/source-window";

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
