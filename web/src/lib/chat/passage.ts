/**
 * 「回答の文」と「引用した箇所の行」の対応（specs/053 R3）。モデルを呼ばず、文字の一致だけで決める。
 * 一致が無ければ「対応なし」と返す（根拠でない所を根拠のように見せない）。
 */
import { citationMarkerNumber, citationMarkerPattern } from "@/lib/citation-markers";
import { parseSectionBody } from "@/components/sources/parse-section-body";
import { parseTableHtml } from "@/components/sources/parse-table-html";

// ── 回答の文 ─────────────────────────────────────────────────────────────

/** これより短い断片（「と」「および」など）は文と見なさず、行の始めからを取る */
const MIN_CLAIM = 4;

function plain(line: string): string {
  return line
    .replace(citationMarkerPattern(), "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/^\s*(?:[-*+]|\d+[.)]|>|#{1,6})\s+/, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** occ 回目（0 始まり）に出てくる番号 n の印の位置。無ければ -1 */
function markIndex(text: string, n: number, occ: number): number {
  let seen = 0;
  for (const m of text.matchAll(citationMarkerPattern())) {
    if (Number(citationMarkerNumber(m)) === n && seen++ === occ) return m.index;
  }
  return -1;
}

/** 番号の印で区切る（split が番号を結果に混ぜないよう、取り出しの括弧を外す） */
const splitAtMarks = (s: string): string[] => s.split(new RegExp(citationMarkerPattern().source.replace(/\((?!\?)/g, "(?:"), "g"));

/** 回答の Markdown で、occ 回目（0 始まり）に出てくる番号 n の印が付いている文。表なら行の全体。 */
export function claimAt(text: string, n: number, occ: number): string {
  const index = markIndex(text, n, occ);
  if (index < 0) return "";
  const start = text.lastIndexOf("\n", index - 1) + 1;
  const end = text.indexOf("\n", index);
  const line = text.slice(start, end < 0 ? undefined : end);
  if (/^\s*\|/.test(line)) return plain(line.replace(/\|/g, " "));
  // 印の前のうち、ひとつ前の印より後ろ。隣り合う印（[1][2]）は同じ文を指すので飛ばす
  const parts = splitAtMarks(text.slice(start, index));
  let part = "";
  while (parts.length && plain(part).replace(/^[、。,.\s]+/, "").length < MIN_CLAIM) part = parts.pop()! + part;
  const sentences = plain(part).split(/(?<=[。！？])/).map((s) => s.trim()).filter((s) => s.length > 1);
  return sentences.at(-1) ?? "";
}

const LIST_ITEM = /^(\s*)(?:[-*+]|\d+[.)])\s+/;
const TABLE_LINE = /^\s*\|/;
/** 表の罫線（|---|---|） */
const TABLE_RULE = /^[\s|:-]+$/;

/**
 * 印だけの行（箇条書きや表の後ろに「[1]」だけがある）なら、その印が指す前のまとまり。
 * start は、まとまりの始まる位置。文に付いた印なら null。
 */
function blockBefore(text: string, index: number): { start: number; lines: string[] } | null {
  const lineStart = text.lastIndexOf("\n", index - 1) + 1;
  const lineEnd = text.indexOf("\n", index);
  const line = text.slice(lineStart, lineEnd < 0 ? undefined : lineEnd);
  if (/[\p{L}\p{N}]/u.test(line.replace(citationMarkerPattern(), ""))) return null;
  const before = text.slice(0, lineStart).split("\n");
  before.pop(); // 印の行の直前の改行の後ろ（空）
  while (before.length && !before.at(-1)!.trim()) before.pop();
  const last = before.at(-1);
  if (last == null) return { start: 0, lines: [] };
  const inBlock = TABLE_LINE.test(last)
    ? (l: string) => TABLE_LINE.test(l)
    : LIST_ITEM.test(last) || /^\s+\S/.test(last)
      ? (l: string) => LIST_ITEM.test(l) || /^\s+\S/.test(l) || !l.trim()
      : (l: string) => l.trim() !== "";
  const lines: string[] = [];
  while (before.length && inBlock(before.at(-1)!)) lines.unshift(before.pop()!);
  return { start: before.length ? before.join("\n").length + 1 : 0, lines: lines.filter((l) => l.trim()) };
}

/** まとまりの中の文。項目には親の項目の名前を添える。自分の印を持つ行は含めない（その印の根拠なので） */
function blockClaims(lines: string[]): string[] {
  const marked = (l: string) => citationMarkerPattern().test(l);
  if (lines.some((l) => TABLE_LINE.test(l))) {
    const rule = lines.findIndex((l) => TABLE_RULE.test(l));
    return lines.slice(rule + 1).filter((l) => !marked(l)).map((l) => plain(l.replace(/\|/g, " ")));
  }
  if (!lines.some((l) => LIST_ITEM.test(l))) {
    return lines.filter((l) => !marked(l)).flatMap((l) => plain(l).split(/(?<=[。！？])/)).map((x) => x.trim()).filter((x) => x.length > 1);
  }
  const out: string[] = [];
  const parents: { indent: number; text: string }[] = [];
  lines.forEach((l, i) => {
    const indent = /^\s*/.exec(l)![0].length;
    while (parents.length && parents.at(-1)!.indent >= indent) parents.pop();
    const next = lines[i + 1];
    const own = plain(l);
    if (next && LIST_ITEM.test(next) && /^\s*/.exec(next)![0].length > indent) parents.push({ indent, text: own });
    else if (!marked(l)) out.push([...parents.map((p) => p.text), own].join(" "));
  });
  return out;
}

/** 印が指す文。印だけの行なら、その前の箇条書き・表・段落の、それぞれの文。 */
export function claimsAt(text: string, n: number, occ: number): string[] {
  const index = markIndex(text, n, occ);
  if (index < 0) return [];
  const block = blockBefore(text, index);
  return block ? blockClaims(block.lines) : [claimAt(text, n, occ)].filter(Boolean);
}

/**
 * その文が何についてのものか（文に主語が無いときの手がかり）。
 * 前に出た、型番を含むいちばん近い行 → 質問 の順に返す。
 */
export function contextAt(text: string, n: number, occ: number, question: string): string[] {
  const index = markIndex(text, n, occ);
  const start = index < 0 ? 0 : (blockBefore(text, index)?.start ?? text.lastIndexOf("\n", index - 1) + 1);
  const near = text.slice(0, start).split("\n").reverse().find((line) => codes(line).length > 0);
  return near ? [near, question] : [question];
}

/** 本文の 1 つの印: 番号と、同じ番号の何度目か */
export interface EvidenceRef {
  n: number;
  occ: number;
  /** 印の無い表の行・項目を見ているとき、その文（根拠は、まとまりに付いた印の箇所で探す） */
  claim?: string;
}

/** 原本で探すもの */
export interface Look {
  /** 印が指す回答の文 */
  claims: string[];
  /** その文が何についてのものか（contextAt） */
  context: string[];
}

export function lookAt(answer: string, question: string, ref: EvidenceRef): Look {
  return { claims: ref.claim ? [ref.claim] : claimsAt(answer, ref.n, ref.occ), context: contextAt(answer, ref.n, ref.occ, question) };
}

// ── 数字・型番 ───────────────────────────────────────────────────────────

/** 比べるための形（NFKC・小文字・桁区切りなし）と、その各文字が元の何文字目か。 */
function normalize(text: string): { s: string; at: number[] } {
  const chars: string[] = [];
  const at: number[] = [];
  let i = 0;
  for (const ch of text) {
    for (const c of ch.normalize("NFKC").toLowerCase().replace(/[‐‑‒–—−]/g, "-")) {
      chars.push(c);
      at.push(i);
    }
    i += ch.length;
  }
  const keep = chars.map((c, k) => !(c === "," && /\d/.test(chars[k - 1] ?? "") && /\d/.test(chars[k + 1] ?? "")));
  return { s: chars.filter((_, k) => keep[k]).join(""), at: at.filter((_, k) => keep[k]) };
}

// 型番（hp-300・kg-5・x02）か、数字（小数・単位 1 文字まで）
const TERM_RE = /[a-z]+(?:[-_][a-z]+)*[-_]?\d[a-z0-9]*(?:[-_][a-z0-9]+)*|\d+(?:\.\d+)?([%℃年月日回時分秒人件台個本枚週名条項号階円版kgmltvawh])?/g;

// 日付（2026-12-09・2026/12/9・12月9日・12/9）。月日として読めるものだけ
const DATE_RE = /(?<![\d.\/-])(?:(\d{4})(?:年|[/-]))?(0?[1-9]|1[0-2])(?:月|[/-])(0?[1-9]|[12]\d|3[01])(?:日|(?![\d./-]))/g;
const TIME_RE = /(?<![\d:])\d{1,2}:\d{2}(?![\d:])/g;

interface DateHit {
  year: string;
  day: string;
  from: number;
  to: number;
}

function dates(s: string): DateHit[] {
  return [...s.matchAll(DATE_RE)].map((m) => ({
    year: m[1] ?? "",
    day: `${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`,
    from: m.index,
    to: m.index + m[0].length,
  }));
}

/**
 * 文の中の、原本で探す目印。1 桁の数字は、単位が付いているときだけ（どこにでもあるため）。
 * 日付は `@年-月-日` の 1 つの目印にする（月や日の数字だけで、関係の無い数に印を付けない）。
 */
export function keyTerms(claim: string): string[] {
  const { s } = normalize(claim);
  const hits: { at: number; term: string }[] = [];
  // 見つけた日付・時刻は空白で塗りつぶし、数字として読み直さない
  let rest = s;
  const take = (from: number, to: number, term: string) => {
    hits.push({ at: from, term });
    rest = rest.slice(0, from) + " ".repeat(to - from) + rest.slice(to);
  };
  for (const d of dates(s)) take(d.from, d.to, `@${d.year}-${d.day}`);
  for (const m of s.matchAll(TIME_RE)) take(m.index, m.index + m[0].length, m[0]);
  for (const m of rest.matchAll(TERM_RE)) {
    const unit = m[1] ?? "";
    const value = unit ? m[0].slice(0, -unit.length) : m[0];
    const term = value.length > 1 && !/[年月日]/.test(unit) ? value : unit ? m[0] : "";
    if (term) hits.push({ at: m.index, term });
  }
  return [...new Set(hits.sort((a, b) => a.at - b.at).map((h) => h.term))];
}

/** 型番（英字と数字の組）だけ。どの行の話かを決めるのに使う */
const codes = (text: string): string[] => keyTerms(text).filter((t) => /^[a-z]/.test(t));

/** 目印と一致する所（元の文字の位置）。長い数字・型番の一部は一致と見なさない。 */
export function markRanges(text: string, terms: string[]): [number, number][] {
  const { s, at } = normalize(text);
  const hits: [number, number][] = [];
  const push = (from: number, to: number) => {
    const last = at[to - 1];
    hits.push([at[from], last + (text.codePointAt(last)! > 0xffff ? 2 : 1)]);
  };
  for (const term of terms) {
    if (term.startsWith("@")) {
      const [year, day] = [term.slice(1, -6), term.slice(-5)];
      for (const d of dates(s)) if (d.day === day && (!year || !d.year || d.year === year)) push(d.from, d.to);
      continue;
    }
    for (let i = s.indexOf(term); i >= 0; i = s.indexOf(term, i + 1)) {
      const before = s.slice(Math.max(0, i - 2), i);
      const after = s.slice(i + term.length, i + term.length + 2);
      const digit = /^\d/.test(term);
      if (digit ? /[\d.a-z]$|[a-z]-$/.test(before) : /[a-z0-9]$/.test(before)) continue;
      if (/\d$/.test(term) && /^\d|^\.\d/.test(after)) continue;
      push(i, i + term.length);
    }
  }
  hits.sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const h of hits) {
    const prev = out.at(-1);
    if (prev && h[0] <= prev[1]) prev[1] = Math.max(prev[1], h[1]);
    else out.push(h);
  }
  return out;
}

// ── 引用した箇所の行 ─────────────────────────────────────────────────────

export type PassageRow =
  | { kind: "text"; text: string }
  /** table: 何番目の表か（続く行をまとめて描くため） */
  | {
      kind: "row";
      table: number;
      header: boolean;
      cells: string[];
      /** 1 件の記録を縦に並べた行（cells は項目の名前と値） */
      field?: boolean;
    }
  | { kind: "image"; src: string; alt: string };

/** これより長い行は、文ごとに分ける（段落の全部に印が付かないように） */
const LONG_LINE = 60;

/** 表の罫線だけの行（解析のときに 2 つの表がつながると、本文の行として残る） */
export const isRule = (cells: string[]): boolean => cells.some((c) => c.includes("--")) && cells.every((c) => /^[-:\s]*$/.test(c));

/** 文の行と、元の文字の位置。長い行は文ごとに分け、表の文字（| 区切り）は表の行として読む */
export function proseLines(text: string): { from: number; to: number; cells?: string[] }[] {
  const out: { from: number; to: number; cells?: string[] }[] = [];
  let at = 0;
  for (const line of text.split("\n")) {
    const cells = TABLE_LINE.test(line) ? line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()) : undefined;
    let from = at;
    for (const part of !cells && line.length > LONG_LINE ? line.split(/(?<=。)/) : [line]) {
      if (part.trim() && !(cells && isRule(cells))) out.push({ from, to: from + part.length, ...(cells ? { cells } : {}) });
      from += part.length;
    }
    at += line.length + 1;
  }
  return out;
}

/** 1 件だけの表は、これだけ列があれば項目と値の縦の並びにする（社内システムの記録など。窓は狭い） */
const WIDE = 4;

/** 引用した箇所の本文を、印を付ける単位（文・表の行）に分ける。 */
export function passageRows(body: string): PassageRow[] {
  const out: PassageRow[] = [];
  let table = -1;
  for (const seg of parseSectionBody(body)) {
    if (seg.kind === "text") {
      for (const { from, to } of proseLines(seg.text)) {
        const text = plain(seg.text.slice(from, to));
        if (text) out.push({ kind: "text", text });
      }
    } else if (seg.kind === "table") {
      table++;
      const rows = (parseTableHtml(seg.html)?.rows ?? []).map((row) => ({
        header: row.cells.every((c) => c.header),
        cells: row.cells.flatMap((c) => [
          c.lines.map((l) => l.map((x) => x.text).join("")).join(" ").trim(),
          ...Array<string>(c.colspan - 1).fill(""),
        ]),
      })).filter((row) => !isRule(row.cells));
      if (singleRecord(rows)) {
        rows[0].cells.forEach((name, k) => out.push({ kind: "row", table, header: false, field: true, cells: [name, rows[1].cells[k] ?? ""] }));
      } else for (const row of rows) out.push({ kind: "row", table, ...row });
    } else if (seg.kind === "image") out.push({ kind: "image", src: seg.src, alt: seg.alt });
  }
  return out;
}

/** 1 件の記録だけの横長の表か（行ではなく、項目を選ぶ） */
export const singleRecord = (rows: { header: boolean; cells: string[] }[]): boolean =>
  rows.length === 2 && rows[0].header && !rows[1].header && rows[0].cells.length >= WIDE;

/**
 * 長い表のうち、窓に見せる行の範囲（[始め, 終わり)）。target は表の中の行（無ければ -1）。
 * 離れた行を見せるときも、列の名前が分かるよう始めの 2 行（表題・見出し）を残す。
 */
export function foldTable(count: number, target: number): [number, number][] {
  const fits = 10;
  if (count <= fits || target < fits - 3) return [[0, Math.min(count, fits)]];
  return [[0, 2], [target - 2, Math.min(count, target + 4)]];
}

export const rowText = (r: PassageRow): string => (r.kind === "row" ? r.cells.join(" ") : r.kind === "text" ? r.text : r.alt);

/** 値の無い項目（「HP-400」と空のセル）と見分ける長さ */
const NOTE_MIN = 12;

/**
 * 表の中の注記の行か（表題・条件など、1 つのセルにだけ文がある行。specs/053 R22）。columns は表の列の数。
 * 残りのセルが空のときは、値の無い項目かもしれないので、文が長いときだけ。
 */
export function isNote(cells: string[], columns: number): boolean {
  const [first = "", ...rest] = cells;
  if (columns < 2 || !first.trim() || rest.some((c) => c.trim())) return false;
  return rest.length === 0 || first.trim().length >= NOTE_MIN;
}

/** 注記の行の番号（見出しは除く） */
function noteRows(rows: PassageRow[]): number[] {
  const columns = new Map<number, number>();
  for (const r of rows) if (r.kind === "row") columns.set(r.table, Math.max(columns.get(r.table) ?? 0, r.cells.length));
  return rows.flatMap((r, i) => (r.kind === "row" && !r.header && !r.field && isNote(r.cells, columns.get(r.table)!) ? [i] : []));
}

/** 原本の数（1280000）を 3 桁ごとに分ける。文が桁区切りを付けて書いた数だけ（番号は区切らない。specs/053 R24） */
export function digitGroups(text: string, claims: string[]): string[] {
  if (!/^\d{4,}$/.test(text)) return [text];
  const grouped = text.replace(/\B(?=(\d{3})+$)/g, ",");
  return claims.some((c) => c.normalize("NFKC").includes(grouped)) ? grouped.split(",") : [text];
}

/** 言葉の重なりを比べる単位。漢字・カタカナを含む 2 文字の並びと、英単語 */
function grams(text: string): Set<string> {
  const { s } = normalize(text);
  const out = new Set<string>(s.match(/[a-z]{3,}/g) ?? []);
  for (const run of s.match(/[\u3040-\u30ff\u3400-\u9fff々]+/g) ?? []) {
    for (let i = 0; i + 1 < run.length; i++) {
      const g = run.slice(i, i + 2);
      if (/[^\u3040-\u309f]/.test(g)) out.add(g);
    }
  }
  return out;
}

/** 数字の一致が無いとき、文の言葉がこれだけ重なっていれば対応すると見なす */
const MIN_OVERLAP = 0.3;

/** 注記の言葉のうち、これだけが文に出ていれば、その注記の話と見なす */
const NOTE_OVERLAP = 0.4;
/** 数字が 2 つ以上合うとき（「10 台以上」と「8%」）は、言い方が短くてもよい */
const NOTE_OVERLAP_SURE = 0.25;

/** 表の行で、2 番目との差がこれより小さければ「どの行か分からない」とする */
const MIN_LEAD = 0.15;

const share = (part: Set<string>, whole: Set<string>): number => (part.size ? [...part].filter((g) => whole.has(g)).length / part.size : 0);

/** 1 件の記録の項目（名前と値）が、文に対応する度合い。型番は記録の全体を指すだけなので、値の一致に数えない */
function fieldScore([name = "", value = ""]: string[], claim: string, words: Set<string>): { score: number; terms: string[] } {
  const number = /^-?\d+$/.test(value.trim()) ? [value.trim().replace("-", "")] : [];
  const terms = [...number.filter((t) => markRanges(claim, [t]).length > 0), ...keyTerms(claim).filter((t) => !/^[a-z]/.test(t) && markRanges(value, [t]).length > 0)];
  const overlap = share(words, grams(value));
  if (!terms.length && overlap < MIN_OVERLAP) return { score: 0, terms };
  return { score: terms.length + share(grams(name), words) + overlap, terms };
}

export interface Passage {
  /** まず見せる行（無ければ -1） */
  index: number;
  /** 対応する行のすべて（文に型番がいくつもあれば、それぞれの行） */
  indexes: number[];
  /** その行の中で印を付ける目印 */
  terms: string[];
}

/**
 * 文に対応する行。まれな数字・型番の一致を重く、言葉の重なりを軽く数える。
 *
 * 表の数字は、行を取り違えると別の物の値になる。文（無ければ前の行・質問）の型番が表にあれば、その型番の行に限り、
 * それでも 1 行に決まらなければ選ばない。
 */
export function findPassage(rows: PassageRow[], claim: string, context: string[] = []): Passage {
  const terms = keyTerms(claim);
  const words = grams(claim);
  const texts = rows.map(rowText);
  const has = (i: number, t: string) => markRanges(texts[i], [t]).length > 0;
  const found = texts.map((_, i) => terms.filter((t) => has(i, t)));
  const weight = new Map(terms.map((t) => [t, Math.log(1 + rows.length / Math.max(1, found.filter((f) => f.includes(t)).length))]));
  // 表の行を決める型番: 文 → 前の行 → 質問 の順に、表のどこかにあるもの
  const table = rows.flatMap((r, i) => (r.kind === "row" && !r.header && !r.field ? [i] : []));
  const subject = [claim, ...context].map((c) => codes(c).filter((t) => table.some((i) => has(i, t)))).find((c) => c.length > 0) ?? [];

  const fields = new Map(rows.flatMap((r, i) => (r.kind === "row" && r.field ? [[i, fieldScore(r.cells, claim, words)] as const] : [])));
  const score = (r: PassageRow, i: number, of: string[]): number => {
    if (fields.has(i)) return fields.get(i)!.score;
    if (r.kind === "image" || (r.kind === "row" && r.header)) return 0;
    if (r.kind === "row" && of.length && !of.some((t) => has(i, t))) return 0;
    const overlap = share(words, grams(texts[i]));
    if (!found[i].length && overlap < MIN_OVERLAP) return 0;
    // 型番だけのセル（その物の行）を、型番を含む別の物の名前（交換部品など）より優先する
    const own = r.kind === "row" && r.cells.some((c) => of.includes(normalize(c).s.trim())) ? 1 : 0;
    return found[i].reduce((sum, t) => sum + weight.get(t)!, 0) + overlap + own;
  };
  const pick = (of: string[]): number => {
    const [best, second] = rows
      .map((r, i) => ({ i, score: score(r, i, of) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.i - b.i);
    if (!best) return -1;
    return rows[best.i].kind === "row" && second && best.score - second.score < MIN_LEAD ? -1 : best.i;
  };

  // 文に型番がいくつもあれば（「甲と乙を比べると」）、型番ごとに行を選ぶ
  const each = subject.length > 1 ? subject.map((t) => pick([t])) : [pick(subject)];
  const indexes = [...new Set(each.filter((i) => i >= 0))].sort((a, b) => a - b);
  const index = indexes[0] ?? -1;
  if (index < 0) return { index, indexes, terms };
  // 選んだ行に無い数字を説明する注記（値引きの条件など）。数字と言葉の両方が合うものだけ（R23）
  const left = terms.filter((t) => /^\d/.test(t) && !indexes.some((i) => has(i, t)));
  if (rows[index].kind === "row" && left.length) {
    const notes = noteRows(rows).filter((i) => {
      const same = left.filter((t) => has(i, t)).length;
      return !indexes.includes(i) && same > 0 && share(grams(texts[i]), words) >= (same > 1 ? NOTE_OVERLAP_SURE : NOTE_OVERLAP);
    });
    indexes.push(...notes);
    indexes.sort((a, b) => a - b);
  }
  if (fields.has(index)) return { index, indexes, terms: fields.get(index)!.terms };
  return { index, indexes, terms: rows[index].kind === "row" ? [...new Set([...terms, ...subject])] : terms };
}

export interface Passages {
  /** まず見せる行（無ければ -1） */
  index: number;
  /** 対応する行と、その行の中で印を付ける目印 */
  hits: Map<number, string[]>;
}

/** いくつもの文（印だけの行が指す、箇条書きの項目など）に対応する行。目印は、その文の行にだけ付ける */
export function findPassages(rows: PassageRow[], claims: string[], context: string[] = []): Passages {
  const hits = new Map<number, string[]>();
  for (const claim of claims) {
    const { indexes, terms } = findPassage(rows, claim, context);
    for (const i of indexes) hits.set(i, [...new Set([...(hits.get(i) ?? []), ...terms])]);
  }
  return { index: hits.size ? Math.min(...hits.keys()) : -1, hits };
}
