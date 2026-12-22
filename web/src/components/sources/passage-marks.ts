"use client";

/**
 * 出典パネルの引用箇所で、回答の文に対応する行と値に印を付ける（specs/053 R16）。原本の窓と同じ決め方（lib/chat/passage）。
 * 本文は表・数式・画像などの部品が描くので、描き直さず、描かれた後の文字に印を付ける:
 * 文字の印は CSS Custom Highlight（DOM を変えない）、表の行は data-hit。使えないブラウザでは文字の印だけが出ない。
 */
import { useEffect, type RefObject } from "react";
import { findPassages, markRanges, proseLines, singleRecord, type Look, type PassageRow } from "@/lib/chat/passage";

/** 文の行の印・値の印の名前（globals.css の ::highlight） */
const LINE = "source-line";
const MARK = "source-mark";

interface Spot {
  row: PassageRow;
  /** 印を付ける文字のある要素と、その中の範囲（表の行はセルごと） */
  parts: { el: Element; from: number; to: number }[];
  /** 行の全体に地の色を付ける要素（表のとき） */
  fill?: Element;
}

const textOf = (el: Element): string => el.textContent ?? "";
const whole = (el: Element) => ({ el, from: 0, to: textOf(el).length });

function spotsIn(root: Element): Spot[] {
  const out: Spot[] = [];
  let table = -1;
  for (const el of root.querySelectorAll("table, [data-prose]")) {
    table++;
    if (!(el instanceof HTMLTableElement)) {
      const text = textOf(el);
      for (const { from, to, cells } of proseLines(text)) {
        const row: PassageRow = cells ? { kind: "row", table, header: false, cells } : { kind: "text", text: text.slice(from, to) };
        out.push({ row, parts: [{ el, from, to }] });
      }
      continue;
    }
    const rows = [...el.rows].map((tr) => {
      const cells = [...tr.cells];
      return { tr, els: cells, header: cells.every((c) => c.tagName === "TH"), cells: cells.map((c) => textOf(c).trim()) };
    });
    if (singleRecord(rows)) {
      rows[0].cells.forEach((name, k) => {
        const cell = rows[1].els[k];
        if (cell) out.push({ row: { kind: "row", table, header: false, field: true, cells: [name, rows[1].cells[k]] }, parts: [whole(cell)], fill: cell });
      });
    } else {
      for (const r of rows) out.push({ row: { kind: "row", table, header: r.header, cells: r.cells }, parts: r.els.map(whole), fill: r.tr });
    }
  }
  return out;
}

/** 要素の中の文字の位置（from〜to）を、DOM の範囲にする */
function rangeIn(el: Element, from: number, to: number): Range | null {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let at = 0;
  let started = false;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const end = at + node.nodeValue!.length;
    if (!started && from < end) {
      range.setStart(node, from - at);
      started = true;
    }
    if (started && to <= end) {
      range.setEnd(node, to - at);
      return range;
    }
    at = end;
  }
  return null;
}

/** 見せる所が、縦の面と、横に長い表の中のどちらでも見えるように送る */
function reveal(scroller: HTMLElement, to: Element | Range, row: Element | Range): void {
  const target = to.getBoundingClientRect();
  const el = to instanceof Range ? to.startContainer.parentElement : to;
  const wide = el?.closest<HTMLElement>("[data-overflow-right]");
  if (wide) {
    const box = wide.getBoundingClientRect();
    if (target.right > box.right || target.left < box.left) wide.scrollLeft += target.right - box.right + 24;
  }
  const line = row.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  scroller.scrollTo({ top: Math.max(0, scroller.scrollTop + line.top - view.top - view.height / 3), behavior: "smooth" });
}

/**
 * root（引用箇所）の中の印を付け、見える所まで送る。対応する行が無ければ引用箇所の先頭へ送る。
 * view は表示の形（整形・テキスト）。変わったら付け直す。
 */
export function usePassageMarks(
  scrollerRef: RefObject<HTMLElement | null>,
  rootRef: RefObject<HTMLElement | null>,
  look: Look | null,
  key: string,
): void {
  useEffect(() => {
    const scroller = scrollerRef.current;
    const root = rootRef.current;
    if (!scroller || !root) return;
    const toTop = (): void => void scroller.scrollTo({ top: Math.max(0, root.offsetTop - 80), behavior: "smooth" });
    if (!look) return toTop();

    const spots = spotsIn(root);
    const { index, hits } = findPassages(spots.map((s) => s.row), look.claims, look.context);
    if (index < 0) return toTop();
    const lines: Range[] = [];
    const marks: Range[] = [];
    let first: Range | undefined;
    for (const [i, terms] of hits) {
      const { parts, fill } = spots[i];
      fill?.setAttribute("data-hit", "");
      for (const { el, from, to } of parts) {
        const line = fill ? null : rangeIn(el, from, to);
        if (line) lines.push(line);
        for (const [a, b] of markRanges(textOf(el).slice(from, to), terms)) {
          const mark = rangeIn(el, from + a, from + b);
          if (!mark) continue;
          marks.push(mark);
          // 表は値（右の印）、文は最初の印を見せる
          if (i === index && (fill || !first)) first = mark;
        }
      }
    }
    const paint = typeof CSS !== "undefined" && "highlights" in CSS;
    if (paint) {
      CSS.highlights.set(LINE, new Highlight(...lines));
      const top = new Highlight(...marks);
      top.priority = 1;
      CSS.highlights.set(MARK, top);
    }
    const row = spots[index].fill ?? lines[0] ?? root;
    reveal(scroller, first ?? row, row);
    return () => {
      for (const s of spots) s.fill?.removeAttribute("data-hit");
      if (paint) {
        CSS.highlights.delete(LINE);
        CSS.highlights.delete(MARK);
      }
    };
  }, [scrollerRef, rootRef, look, key]);
}
