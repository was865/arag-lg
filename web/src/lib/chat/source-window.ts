/** 原本の窓（specs/053）の位置の計算。座標はすべて左上が原点。 */
import type { Rect } from "@/lib/library/inspect";

/** pdf.js の文字の層の 1 片のうち、使うものだけ */
export interface PdfTextItem {
  str: string;
  transform: number[];
  width: number;
}

interface Run extends Rect {
  /** 行の文字列の中での始まり */
  start: number;
  text: string;
}

export interface PdfLine extends Rect {
  text: string;
  /** 離れた片が並ぶ行（表の行）。行の取り違えを避ける規則を、表と同じにする */
  cells: boolean;
  runs: Run[];
}

const inside = (r: Rect, boxes: Rect[], slack = 4): boolean => {
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  return boxes.some((b) => x >= b.left - slack && x <= b.left + b.width + slack && y >= b.top - slack && y <= b.top + b.height + slack);
};

/**
 * 文字の層から、枠の中の行を組み立てる。表の行は離れた片に分かれているので、高さがそろうものを 1 行にまとめる。
 * viewport は scale 1 の変換行列（PDF の座標 → 左上が原点の座標）。
 */
export function pdfLines(items: PdfTextItem[], viewport: number[], boxes: Rect[]): PdfLine[] {
  const runs = items
    .filter((i) => i.str.trim())
    .map((i) => {
      const [, , c = 0, d = 0, e = 0, f = 0] = i.transform;
      const height = Math.hypot(c, d);
      return {
        text: i.str,
        start: 0,
        left: viewport[0] * e + viewport[2] * f + viewport[4],
        top: viewport[1] * e + viewport[3] * f + viewport[5] - height * 0.88,
        width: i.width,
        height,
      };
    })
    .filter((r) => inside(r, boxes))
    .sort((a, b) => a.top + a.height / 2 - (b.top + b.height / 2));
  const groups: Run[][] = [];
  for (const r of runs) {
    const last = groups.at(-1)?.[0];
    const same = last && Math.abs(last.top + last.height / 2 - (r.top + r.height / 2)) < Math.min(last.height, r.height) * 0.5;
    if (same) groups.at(-1)!.push(r);
    else groups.push([r]);
  }
  return groups.map((g) => {
    g.sort((a, b) => a.left - b.left);
    let text = "";
    let right = -Infinity;
    let cells = false;
    for (const r of g) {
      if (text && r.left - right > r.height * 1.5) cells = true;
      if (text && r.left - right > r.height * 0.25) text += " ";
      r.start = text.length;
      text += r.text;
      right = Math.max(right, r.left + r.width);
    }
    const top = Math.min(...g.map((r) => r.top));
    return { text, cells, runs: g, left: g[0].left, top, width: right - g[0].left, height: Math.max(...g.map((r) => r.top + r.height)) - top };
  });
}

/** 文字の幅の目安（全角 1・半角 0.5）。片の中の位置を割り出すのに使う */
const advance = (s: string): number => [...s].reduce((sum, c) => sum + (/[\u0020-\u00ff\uff61-\uff9f]/.test(c) ? 0.5 : 1), 0);

/** 行の中の文字の範囲を、紙の上の四角にする。 */
export function rangeRects(line: PdfLine, ranges: [number, number][]): Rect[] {
  const out: Rect[] = [];
  for (const [from, to] of ranges) {
    for (const r of line.runs) {
      const a = Math.max(from, r.start) - r.start;
      const b = Math.min(to, r.start + r.text.length) - r.start;
      if (a >= b) continue;
      const unit = r.width / (advance(r.text) || 1);
      out.push({ left: r.left + advance(r.text.slice(0, a)) * unit, top: r.top, width: advance(r.text.slice(a, b)) * unit, height: r.height });
    }
  }
  return out;
}

const MARGIN = 14;
const clamp = (v: number, max: number): number => Math.min(Math.max(v, 0), Math.max(0, max));

/**
 * 面のどこを窓に見せるか（面をずらす量）。縦は見たい行を中央に、横は行の始めを左端に置き、
 * 印（key）が窓の右へはみ出すときだけ、印が入るところまで送る。
 */
export function panTo(
  view: { width: number; height: number },
  sheet: { width: number; height: number },
  line: Rect,
  key?: Rect,
): { x: number; y: number } {
  const left = line.left - MARGIN;
  const right = key ? key.left + key.width + MARGIN : 0;
  const x = right - left > view.width ? Math.min(right - view.width, key!.left - MARGIN) : left;
  return {
    x: clamp(x, sheet.width - view.width),
    y: clamp(line.top + line.height / 2 - view.height / 2, sheet.height - view.height),
  };
}
