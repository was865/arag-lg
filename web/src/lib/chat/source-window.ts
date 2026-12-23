/** 原本の窓（specs/053）の位置の計算。座標はすべて左上が原点。 */
import { findPassages, markRanges, type Look, type PassageRow, type Passages } from "@/lib/chat/passage";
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
  // とても大きなページは、PDF の単位が 1/72 インチより大きい（UserUnit）。字の大きさも同じ倍率にそろえる
  const unit = Math.hypot(viewport[2], viewport[3]);
  const runs = items
    .filter((i) => i.str.trim())
    .map((i) => {
      const [, , c = 0, d = 0, e = 0, f = 0] = i.transform;
      const height = Math.hypot(c, d) * unit;
      return {
        text: i.str,
        start: 0,
        left: viewport[0] * e + viewport[2] * f + viewport[4],
        top: viewport[1] * e + viewport[3] * f + viewport[5] - height * 0.88,
        width: i.width * unit,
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
/** 箇所が分からないときに、ページの幅に合わせて大きくする限度 */
const WHOLE_MAX = 1.5;
/** シートの字を、始めからこの高さ（px）より小さくしない */
const READABLE = 9;
/** 1 枚の絵に描く高さの目安（px） */
const TILE = 2400;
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

// ── 文に対応する行（窓と、出典パネルの「原本」で同じ決め方を使う） ──────────

/** 引用した箇所のある 1 ページ。座標は scale 1 */
export interface SpotLines {
  page: number;
  /** 引用した箇所の枠 */
  boxes: Rect[];
  lines: PdfLine[];
  /** 本文の一致で見つけた箇所（specs/055）: 本文の行と、紙の上の各行がそのどれに当たるか */
  source?: { rows: PassageRow[]; of: number[][] };
}

/** 1 ページの中の印 */
export interface PageHits {
  page: number;
  lines: Rect[];
  marks: Rect[];
}

export interface SpotMatch {
  /** 始めに見せるページ（引用した箇所が無ければ null） */
  page: number | null;
  /** 始めに見せる行と、その行の値の印。対応する行が無ければ null（枠を見せる） */
  line: PdfLine | null;
  marks: Rect[];
  hits: PageHits[];
}

interface PageLine {
  page: number;
  line: PdfLine;
  /** 本文の行（SpotLines.source） */
  rows: number[];
}

/** 本文の行に付いた印を、紙の上の行に移す。表の行は折り返しも含めて全部、文は印のある行だけ（無ければ全部） */
function onPaper(flat: PageLine[], source: PassageRow[], found: Passages): Passages {
  const hits = new Map<number, string[]>();
  let index = -1;
  for (const [row, terms] of [...found.hits].sort((a, b) => a[0] - b[0])) {
    const r = source[row];
    const field = r.kind === "row" && r.field;
    const from = field ? source.findIndex((x) => x.kind === "row" && x.table === r.table) : row;
    const own = flat.flatMap((f, i) => (f.rows.includes(from) ? [i] : []));
    const count = (i: number) => terms.filter((t) => markRanges(flat[i].line.text, [t]).length > 0).length;
    const marked = own.filter((i) => count(i) > 0);
    for (const i of marked.length && (field || r.kind !== "row") ? marked : own) hits.set(i, [...new Set([...(hits.get(i) ?? []), ...terms])]);
    // 始めに見せるのは、目印のいちばん多い行
    if (index < 0) index = marked.reduce((a, b) => (count(b) > count(a) ? b : a), marked[0] ?? own[0] ?? -1);
  }
  return { index, hits };
}

export function matchSpots(spots: SpotLines[], look: Look | null): SpotMatch {
  const flat = spots.flatMap((spot) => spot.lines.map((line, i): PageLine => ({ page: spot.page, line, rows: spot.source?.of[i] ?? [] })));
  // 本文が分かっていれば、本文と同じ決め方で選んでから紙の上に移す（HTML整形と同じ行に印が付く）
  const source = spots[0]?.source?.rows;
  const rows = flat.map(({ line: l }): PassageRow => (l.cells ? { kind: "row", table: 0, header: false, cells: [l.text] } : { kind: "text", text: l.text }));
  const found = look ? findPassages(source ?? rows, look.claims, look.context) : { index: -1, hits: new Map<number, string[]>() };
  const { index, hits } = source ? onPaper(flat, source, found) : found;
  if (index < 0) return { page: spots[0]?.page ?? null, line: null, marks: [], hits: [] };
  const marksOf = (i: number) => rangeRects(flat[i].line, markRanges(flat[i].line.text, hits.get(i)!));
  const pages = new Map<number, PageHits>();
  for (const i of [...hits.keys()].sort((a, b) => a - b)) {
    const { page, line } = flat[i];
    const at = pages.get(page) ?? { page, lines: [], marks: [] };
    at.lines.push({ left: line.left, top: line.top, width: line.width, height: line.height });
    at.marks.push(...marksOf(i));
    pages.set(page, at);
  }
  return { page: flat[index].page, line: flat[index].line, marks: marksOf(index), hits: [...pages.values()] };
}

/**
 * 見せる行。始めが枠の左端に近いとき（ほかの行の 1 文字目を切らない）と、枠の全部が幅 room に収まるとき
 * （折り返したセルの行でも、表の 1 列目から見せる）は、枠の左端からそろえる。
 */
export function lineStart(line: Rect, boxes: Rect[], room = 0): Rect {
  const edge = Math.min(line.left, ...boxes.map((b) => b.left));
  const right = Math.max(...boxes.map((b) => b.left + b.width));
  return { left: line.left - edge < 48 || right - edge <= room ? edge : line.left, top: line.top, width: line.width, height: line.height };
}

/**
 * 「原本」の始めの大きさ。引用した箇所の幅が欄に収まるようにし（余白のために字を小さくしない）、原寸は超えない。
 * 箇所が分からなければ、ページの幅に合わせる（広い画面で大きくしすぎない）。
 */
export function fitScale(view: number, page: number, boxes: Rect[]): number {
  const whole = view / page;
  if (!boxes.length) return Math.min(whole, WHOLE_MAX);
  const left = Math.min(...boxes.map((b) => b.left));
  const right = Math.max(...boxes.map((b) => b.left + b.width));
  return Math.max(whole, Math.min(1, (view - MARGIN * 2) / (right - left)));
}

/** 表計算のシートの始めの大きさ。シートの幅は中身で決まるので、欄に合わせると字がつぶれたり、大きくなりすぎたりする */
export function sheetScale(fit: number, textHeight: number): number {
  return Math.max(READABLE / textHeight, Math.min(1, fit));
}

/** ページの縦の一部。座標は scale 1 */
export interface Tile {
  top: number;
  height: number;
}

/**
 * ページを、1 度に描く高さに切り分ける。長いシートは 1 ページが何万 px にもなり、1 枚の絵にできない。
 * 切る所は大きさが倍になるまで変えない（拡大のたびに全部を描き直さない）。
 */
export function tilesOf(height: number, scale: number): Tile[] {
  const step = TILE / 2 ** Math.ceil(Math.log2(scale));
  if (height <= step * 1.5) return [{ top: 0, height }];
  return Array.from({ length: Math.ceil(height / step) }, (_, i) => ({ top: i * step, height: Math.min(step, height - i * step) }));
}

/** 切り分けた範囲に始まりがある文字の片だけを選ぶ */
export function itemsIn<T extends { transform: number[] }>(items: T[], viewport: number[], tile: Tile): T[] {
  return items.filter(({ transform: [, , , , e = 0, f = 0] }) => {
    const y = viewport[1] * e + viewport[3] * f + viewport[5];
    return y >= tile.top && y < tile.top + tile.height;
  });
}

/** 面の高さ y にあるページ（1 始まり）。tops は各ページの上端 */
export function pageAt(tops: number[], y: number): number {
  const next = tops.findIndex((t) => t > y);
  return Math.max(1, next < 0 ? tops.length : next);
}

/** 大きさを変えた後に、同じ所を指す高さ。was・now は前と後の各ページの上端（ページの間の空きは拡大しない） */
export function keepAt(was: number[], now: number[], ratio: number, y: number): number {
  const i = pageAt(was, y) - 1;
  return (now[i] ?? 0) + (y - (was[i] ?? 0)) * ratio;
}
