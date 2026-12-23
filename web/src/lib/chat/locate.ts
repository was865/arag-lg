/**
 * 引用した本文が、PDF のどの行にあるかを文字の一致で探す（specs/055 R8）。
 * Office を変換した PDF には、解析のときの位置が無いので、これで決める。一致が足りなければ何も返さない。
 */
import { passageRows, rowText, type PassageRow } from "@/lib/chat/passage";
import type { PdfLine, SpotLines } from "@/lib/chat/source-window";

export interface PageLines {
  page: number;
  lines: PdfLine[];
}

/** 比べる片の長さ。折り返し・結合したセル・箇条書きの番号の違いがあっても、残りの片で一致を量れる */
const GRAM = 3;
/** 引用した本文（長ければ始めの MEASURE 字ぶん）のうち、これだけの割合が見つかれば確かとする */
const ENOUGH = 0.4;
const MEASURE = 200;
const SLACK = 1.2;

const bare = (s: string): string => s.normalize("NFKC").toLowerCase().replace(/[\s|]+/g, "").replace(/[‐‑‒–—−]/g, "-");

function grams(s: string): string[] {
  if (s.length <= GRAM) return s ? [s] : [];
  return Array.from({ length: s.length - GRAM + 1 }, (_, i) => s.slice(i, i + GRAM));
}

interface Row {
  page: number;
  line: PdfLine;
}

/** 本文の片が、それぞれ何回出るか */
function count(parts: string[]): Map<string, number> {
  const n = new Map<string, number>();
  for (const g of parts) n.set(g, (n.get(g) ?? 0) + 1);
  return n;
}

/**
 * 本文にいちばんよく一致する、続いた行の並び。本文と同じくらいの長さの窓を上から動かし、重なる片が
 * いちばん多い所を選ぶ（似た行の続く台帳でも、その行の並びだけが全部重なる）。同じなら先にある方。
 */
function best(rows: Row[], text: string): { sum: number; rows: Row[] } {
  const quota = count(grams(text));
  const own = rows.map((r) => bare(r.line.text));
  const parts = own.map(grams);
  const seen = new Map<string, number>();
  let shared = 0;
  let length = 0;
  let from = 0;
  let top = { shared: 0, from: 0, to: 0 };
  for (let to = 0; to < rows.length; to++) {
    length += own[to].length;
    for (const g of parts[to]) {
      const n = (seen.get(g) ?? 0) + 1;
      seen.set(g, n);
      if (n <= (quota.get(g) ?? 0)) shared++;
    }
    // 本文に無い行（頁の見出しなど）が挟まる分だけ、窓に余裕を持たせる
    while (from < to && length - own[from].length >= text.length * SLACK) {
      for (const g of parts[from]) {
        const n = seen.get(g) ?? 0;
        seen.set(g, n - 1);
        if (n <= (quota.get(g) ?? 0)) shared--;
      }
      length -= own[from].length;
      from++;
    }
    if (shared > top.shared) top = { shared, from, to: to + 1 };
  }
  // 窓の中で、よく一致する行から順に本文の片を割り当て、半分も当たらない行は外す
  const fit = (i: number) => parts[i].filter((g) => quota.has(g)).length / Math.max(1, parts[i].length);
  const kept = new Set<number>();
  let sum = 0;
  const inside = rows.map((_, i) => i).slice(top.from, top.to);
  for (const { i } of inside.map((i) => ({ i, f: fit(i) })).sort((a, b) => b.f - a.f)) {
    const need = count(parts[i]);
    let found = 0;
    for (const [g, n] of need) found += Math.min(n, quota.get(g) ?? 0);
    if (!parts[i].length || found / parts[i].length < 0.5) continue;
    for (const [g, n] of need) quota.set(g, Math.max(0, (quota.get(g) ?? 0) - n));
    kept.add(i);
    sum += (own[i].length * found) / parts[i].length;
  }
  return { sum, rows: inside.filter((i) => kept.has(i)).map((i) => rows[i]) };
}

/** 1 行に文がいくつか入るとき、行のこれだけの割合か、文のほとんどが入っていれば、その文の行とする */
const PART = 0.25;
const MOST = 0.8;

/**
 * 紙の上の行が、本文のどの行（passageRows の番号）のものか。折り返した行は同じ番号になり、
 * 短い文が続く行には番号がいくつも付く。分からなければ空。
 */
function sourceRows(lines: PdfLine[], rows: PassageRow[]): number[][] {
  // 項目と値の並びにした 1 件の記録は、紙の上では 1 つの行なので、始めの項目にまとめる
  const at = rows.map((r, i) => (r.kind === "row" && r.field ? rows.findIndex((x) => x.kind === "row" && x.table === r.table) : i));
  const texts = new Map<number, string>();
  rows.forEach((r, i) => r.kind !== "image" && texts.set(at[i], (texts.get(at[i]) ?? "") + bare(rowText(r))));
  const known = [...texts].map(([row, text]) => ({ row, prose: rows[row].kind === "text", parts: new Set(grams(text)) }));
  let last = 0;
  return lines.map((line) => {
    const parts = grams(bare(line.text));
    const own = known.map((k) => {
      const shared = parts.filter((g) => k.parts.has(g)).length;
      return { ...k, share: shared / Math.max(1, parts.length), whole: shared / Math.max(1, k.parts.size) };
    });
    let top = { row: -1, share: 0.5 };
    for (const { row, share } of own) {
      // 同じくらい一致する行がいくつもあれば、前の行に続くもの
      if (share > top.share || (share === top.share && top.row < last && row >= last)) top = { row, share };
    }
    if (top.row >= 0) last = top.row;
    return own.filter((k) => k.row === top.row || (k.prose && (k.share >= PART || k.whole >= MOST))).map((k) => k.row);
  });
}

/** hint は、分かっているページ（スライド・シートの番号）。そこに無ければ全部のページから探す。 */
export function locate(pages: PageLines[], body: string, hint: number | null): SpotLines[] {
  const source = passageRows(body);
  const text = bare(source.filter((r) => r.kind !== "image").map(rowText).join(""));
  if (!text) return [];
  const rows = pages.flatMap((p) => p.lines.map((line): Row => ({ page: p.page, line })));
  const need = Math.min(text.length, MEASURE) * ENOUGH;
  const near = hint == null ? null : best(rows.filter((r) => r.page === hint), text);
  const hit = near && near.sum >= need ? near : best(rows, text);
  if (hit.sum < need) return [];
  const of = sourceRows(hit.rows.map((r) => r.line), source);
  return [...new Set(hit.rows.map((r) => r.page))].map((page) => {
    const own = hit.rows.flatMap((r, i) => (r.page === page ? [i] : []));
    const lines = own.map((i) => hit.rows[i].line);
    const left = Math.min(...lines.map((l) => l.left));
    const top = Math.min(...lines.map((l) => l.top));
    const right = Math.max(...lines.map((l) => l.left + l.width));
    const bottom = Math.max(...lines.map((l) => l.top + l.height));
    return { page, lines, boxes: [{ left, top, width: right - left, height: bottom - top }], source: { rows: source, of: own.map((i) => of[i]) } };
  });
}
