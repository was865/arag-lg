"use client";

/**
 * 原本の窓（specs/053）。回答の文に対応する箇所を、原本の見た目のまま見せる。
 * - PDF は実際のページを描き、その一部を窓に切り取る。それ以外は表・紙面の形にする。
 * - 文が変わると、窓は動かさず中の面を滑らせる（同じ文書の中だけ。文書が変われば入れ替える）。
 * - どの行かは文字の一致だけで決める（lib/chat/passage）。一致が無ければ印を引かない。
 * 面の位置は DOM に直接書く（滑らせるたびに描き直さない）。
 */
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { PageCanvas, PageMarks, zoomRect } from "@/components/sources/pdf-canvas";
import { isNumeric } from "@/components/sources/table-layout";
import { TeXText } from "@/components/sources/tex-text";
import { cardClass } from "@/components/ui/card";
import { Seal } from "@/components/ui/seal";
import { placeUnit, sectionLabel, type Evidence } from "@/lib/chat/evidence";
import { digitGroups, findPassages, foldTable, isNote, markRanges, passageRows, type Look, type PassageRow } from "@/lib/chat/passage";
import { loadSpots, type PdfSpot } from "@/lib/chat/pdf-spots";
import { lineStart, matchSpots, panTo } from "@/lib/chat/source-window";
import { SYSTEM_META, getFileMeta, isPdf } from "@/lib/file-types";
import type { Rect } from "@/lib/library/inspect";
import { useT } from "@/i18n/context";
import type { Dictionary } from "@/i18n/dictionary";
import { interpolate } from "@/i18n/interpolate";
import { cn } from "@/lib/utils";

/** 何を、どの文のために見せるか */
interface Shown {
  evidence: Evidence;
  look: Look;
}

const SHEET = "absolute left-0 top-0 transition-transform duration-(--duration-glide) ease-(--ease-glide) motion-reduce:transition-none";

/** 面を滑らせる。初めて置くときは滑らせない。窓の大きさが変わったら置き直す。 */
function useSheet(place: (view: HTMLElement) => { x: number; y: number } | null) {
  const viewRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const placed = useRef(false);
  const move = useCallback(() => {
    const sheet = sheetRef.current;
    const to = viewRef.current && viewRef.current.clientWidth > 0 ? place(viewRef.current) : null;
    if (!sheet || !to) return;
    if (!placed.current) sheet.style.transition = "none";
    sheet.style.transform = `translate(${-Math.round(to.x)}px, ${-Math.round(to.y)}px)`;
    // 表の注記は、面を横に送っても窓の中に残す（下の note）
    sheet.style.setProperty("--pan-x", `${Math.round(to.x)}px`);
    if (!placed.current) {
      void sheet.offsetHeight;
      sheet.style.transition = "";
      placed.current = true;
    }
  }, [place]);
  useLayoutEffect(move, [move]);
  useEffect(() => {
    const el = viewRef.current;
    if (!el) return;
    const ro = new ResizeObserver(move);
    ro.observe(el);
    return () => ro.disconnect();
  }, [move]);
  return { viewRef, sheetRef };
}

// ── 紙面・表 ─────────────────────────────────────────────────────────────

/** 目印と一致する所に印を引いた文字 */
function Marked({ text, terms, claims }: { text: string; terms: string[]; claims: string[] }) {
  const ranges = markRanges(text, terms);
  if (!ranges.length) return <TeXText text={text} />;
  return ranges.map(([a, b], i) => (
    <span key={a}>
      {text.slice(i ? ranges[i - 1][1] : 0, a)}
      <mark className="source-mark">
        {digitGroups(text.slice(a, b), claims).map((d, k) => <span key={k} className={k ? "ml-[0.22em]" : undefined}>{d}</span>)}
      </mark>
      {i === ranges.length - 1 && text.slice(b)}
    </span>
  ));
}

/** 続く表の行を 1 つの表にまとめる */
function groupRows(rows: PassageRow[]): { table: boolean; from: number; rows: PassageRow[] }[] {
  const out: { table: boolean; from: number; rows: PassageRow[] }[] = [];
  rows.forEach((r, i) => {
    const prev = out.at(-1);
    const first = prev?.rows[0];
    if (r.kind === "row" && first?.kind === "row" && first.table === r.table) prev!.rows.push(r);
    else out.push({ table: r.kind === "row", from: i, rows: [r] });
  });
  return out;
}

function PaperView({ evidence, look }: Shown) {
  const rows = useMemo(() => passageRows(evidence.body), [evidence.body]);
  const { index: target, hits } = useMemo(() => findPassages(rows, look.claims, look.context), [rows, look]);
  const heading = sectionLabel(evidence.heading);
  const { viewRef, sheetRef } = useSheet(
    useCallback(
      (view) => {
        const sheet = view.firstElementChild as HTMLElement;
        const line = target < 0 ? null : sheet.querySelector<HTMLElement>(`[data-row="${target}"]`);
        if (!line) return { x: 0, y: 0 };
        // 面はずらして置いてあるので、面からの位置で測る
        const base = sheet.getBoundingClientRect();
        const rect = (el: Element): Rect => {
          const r = el.getBoundingClientRect();
          return { left: r.left - base.left, top: r.top - base.top, width: r.width, height: r.height };
        };
        // 注記は窓の幅で折り返してあるので、印まで横に送らなくても全文が見える
        const marks = line.hasAttribute("data-note") ? [] : line.querySelectorAll("mark");
        return panTo(
          { width: view.clientWidth, height: view.clientHeight },
          { width: sheet.offsetWidth, height: sheet.offsetHeight },
          rect(line),
          marks.length ? rect(marks[marks.length - 1]) : undefined,
        );
      },
      [target],
    ),
  );
  const lineCls = (i: number) => (hits.has(i) ? "source-line" : undefined);
  return (
    <div ref={viewRef} className="absolute inset-0 overflow-hidden bg-surface">
      <div ref={sheetRef} className={cn(SHEET, "flex w-max min-w-full flex-col gap-1.5 px-3.5 py-3 text-caption leading-[1.7] text-fg-2")}>
        {heading && <div className="max-w-[270px] truncate font-semibold text-fg">{heading}</div>}
        {groupRows(rows).map((g) => {
          const columns = Math.max(...g.rows.map((r) => (r.kind === "row" ? r.cells.length : 0)));
          return g.table ? (
            <table key={g.from} className="w-max border-collapse self-start text-caption">
              <tbody>
                {foldTable(g.rows.length, target >= g.from && target < g.from + g.rows.length ? target - g.from : -1).map(([from, to], part) => (
                  <Fragment key={part}>
                    {part > 0 && (
                      <tr>
                        <td colSpan={99} className="px-2 text-mini leading-[1.2] text-muted-2">⋯</td>
                      </tr>
                    )}
                    {g.rows.slice(from, to).map((r, k) => {
                      const i = g.from + from + k;
                      if (r.kind !== "row") return null;
                      const cell = (c: string) => (hits.has(i) ? <Marked text={c} terms={hits.get(i)!} claims={look.claims} /> : c);
                      if (!r.field && isNote(r.cells, columns))
                        return (
                          // 隣の空いたセルへ伸びる文（Excel の見え方）。窓の幅で折り返して全文を見せる（R22）
                          <tr key={i} data-row={i} data-note="" className={cn(r.header && "bg-surface-2 text-muted", lineCls(i))}>
                            <td colSpan={columns} className="border-[0.5px] border-divider-strong px-2 py-[3px]">
                              <div className="w-[232px] translate-x-(--pan-x) leading-[1.55] transition-transform duration-(--duration-glide) ease-(--ease-glide) [overflow-wrap:anywhere] motion-reduce:transition-none">{cell(r.cells[0])}</div>
                            </td>
                          </tr>
                        );
                      return (
                        <tr key={i} data-row={i} className={cn(r.header && "bg-surface-2 text-muted", lineCls(i))}>
                          {r.cells.map((c, j) => (
                            <td key={j} className={cn("max-w-[150px] truncate border-[0.5px] border-divider-strong px-2 py-[3px]", !r.field && isNumeric(c) && "nums text-right")}>
                              {cell(c)}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </Fragment>
                ))}
              </tbody>
            </table>
          ) : (
            g.rows.map((r) =>
              r.kind === "image" ? (
                // eslint-disable-next-line @next/next/no-img-element -- 認証付きの動的アセットのため next/image は使わない
                <img key={g.from} data-row={g.from} src={r.src} alt={r.alt} loading="lazy" className="max-h-[180px] max-w-[270px] self-start object-contain" />
              ) : r.kind === "text" ? (
                <div key={g.from} data-row={g.from} className={cn("-mx-1 w-[280px] rounded-[3px] px-1 [overflow-wrap:anywhere]", lineCls(g.from))}>
                  {hits.has(g.from) ? <Marked text={r.text} terms={hits.get(g.from)!} claims={look.claims} /> : <TeXText text={r.text} />}
                </div>
              ) : null,
            )
          );
        })}
      </div>
    </div>
  );
}

// ── PDF ─────────────────────────────────────────────────────────────────

/** 幅の広いスライドは縮めて、10pt の字がそのまま読める大きさを保つ */
const MAX_SHEET = 640;

function PdfView({ evidence, look, onFail, onPage }: Shown & { onFail: () => void; onPage: (page: number) => void }) {
  // 同じ文書の別の箇所へ移るときは、次が読めるまで前の箇所を見せておく
  const [spots, setSpots] = useState<PdfSpot[]>([]);
  useEffect(() => {
    let alive = true;
    loadSpots(evidence.sourceId, evidence.sectionId).then(
      (s) => alive && (s.length ? setSpots(s) : onFail()),
      () => alive && onFail(),
    );
    return () => {
      alive = false;
    };
  }, [evidence.sourceId, evidence.sectionId, onFail]);

  const found = useMemo(() => {
    const match = matchSpots(spots, look);
    const spot = spots.find((x) => x.page === match.page);
    if (!spot) return null;
    const s = Math.min(1, MAX_SHEET / spot.width);
    // 同じページにある、対応する行のすべて（始めの行が見せる行）
    const hits = match.hits.find((h) => h.page === spot.page);
    return {
      spot,
      scale: s,
      width: spot.width * s,
      height: spot.height * s,
      boxes: spot.boxes.map((b) => zoomRect(b, s)),
      line: match.line && zoomRect(lineStart(match.line, spot.boxes), s),
      cells: Boolean(match.line?.cells),
      own: match.marks.map((m) => zoomRect(m, s)),
      lines: hits?.lines.map((l) => zoomRect(l, s)) ?? [],
      marks: hits?.marks.map((m) => zoomRect(m, s)) ?? [],
    };
  }, [spots, look]);
  const { viewRef, sheetRef } = useSheet(
    useCallback(
      (view) => {
        if (!found) return null;
        const size = { width: view.clientWidth, height: view.clientHeight };
        // 行が分からないときは、枠の先頭を見せる
        const box = found.boxes[0];
        if (!found.line) return panTo(size, found, { ...box, height: Math.min(box.height, size.height - 24) });
        // 表の行は値（右の印）まで、文は最初の印が入る所までを見せる
        return panTo(size, found, found.line, found.cells ? found.own.at(-1) : found.own[0]);
      },
      [found],
    ),
  );
  const page = found?.spot.page;
  useEffect(() => {
    if (page != null) onPage(page);
  }, [page, onPage]);

  return (
    <div ref={viewRef} className="absolute inset-0 overflow-hidden bg-bg-2">
      <div ref={sheetRef} className={SHEET} style={found ? { width: found.width, height: found.height } : undefined}>
        {found && (
          <>
            <PageCanvas key={found.spot.page} proxy={found.spot.proxy} scale={found.scale} onFail={onFail} />
            <PageMarks key={look.claims.join()} lines={found.lines} marks={found.marks} boxes={found.boxes} />
          </>
        )}
      </div>
      {!found && <div aria-hidden className="absolute inset-0 animate-soft-pulse bg-fg/5 motion-reduce:animate-none" />}
    </div>
  );
}

// ── 窓 ──────────────────────────────────────────────────────────────────

/** 画面の近くに来たか（来るまで原本を読まない。specs/053 R7）。1 度来たら戻さない。 */
function useNear() {
  const ref = useRef<HTMLButtonElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), { rootMargin: "400px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  return { ref, near };
}

export function placeLabel(t: Dictionary, title: string, page: number): string {
  const unit = { page: t.chat.evidencePage, sheet: t.chat.evidenceSheet, slide: t.chat.evidenceSlide }[placeUnit(title)];
  return interpolate(unit, { n: String(page) });
}

export function SourceWindow({ evidence, n, look, onOpen, className }: Shown & {
  /** 見せている印の番号 */
  n: number;
  onOpen: () => void;
  className?: string;
}) {
  const { t } = useT();
  const { ref, near } = useNear();
  // 開けなかった PDF は紙面の形で見せる（R6）
  const [failed, setFailed] = useState<string | null>(null);
  const [pdfPage, setPdfPage] = useState<number | null>(null);
  const place = `${evidence.sourceId}|${evidence.sectionId}`;
  const onFail = useCallback(() => setFailed(place), [place]);
  const pdf = !evidence.system && isPdf(evidence.title) && failed !== place;
  const page = (pdf ? pdfPage : null) ?? evidence.page;
  const meta = evidence.system ? SYSTEM_META : getFileMeta(evidence.title);
  return (
    <button
      ref={ref}
      type="button"
      onClick={onOpen}
      data-evidence={evidence.numbers.join(" ")}
      aria-label={interpolate(t.chat.windowOpen, { title: evidence.title })}
      className={cn(cardClass({ tone: "raised" }), "group/win flex w-full min-w-0 shrink-0 flex-col overflow-hidden p-0 text-left outline-none transition-shadow duration-(--duration-mid) hover:shadow-e2 focus-visible:ring-2 focus-visible:ring-accent/50", className)}
    >
      <span className="flex h-9 w-full shrink-0 items-center gap-1.5 border-b-[0.5px] border-divider px-2.5">
        <Seal n={n} />
        <span className="shrink-0" style={{ color: meta.color }}>
          <Icon name={meta.iconName} size={12} />
        </span>
        <span className="min-w-0 flex-1 truncate text-caption font-semibold text-fg">{evidence.title}</span>
        {page != null && <span className="nums shrink-0 text-mini text-muted">{placeLabel(t, evidence.title, page)}</span>}
      </span>
      <span aria-hidden className="relative block min-h-0 w-full flex-1">
        {near &&
          (pdf ? (
            <PdfView key={evidence.sourceId} evidence={evidence} look={look} onFail={onFail} onPage={setPdfPage} />
          ) : (
            <PaperView key={place} evidence={evidence} look={look} />
          ))}
      </span>
    </button>
  );
}
