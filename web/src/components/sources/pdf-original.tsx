"use client";

/**
 * 出典パネルの「原本」（PDF。specs/053 R25〜R27）。全部のページを縦に続けて見せ、原本の窓と同じ行と値に印を引く。
 * - 開いたとき・ほかの印を押したときは、根拠の行を中央に送る。
 * - ページは近くに来てから描き、離れたら捨てる。文字の層を重ねるので、選んでコピーできる。
 * - 大きさは、利用者が変えるまでは引用した箇所の幅に合わせる（欄の幅を変えると付いてくる）。
 *
 * Office の文書は、変換した PDF を同じように見せる（specs/055）。位置は文字の一致で決め、長いシートは切り分けて描く。
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PDFPageProxy } from "pdfjs-dist";
import { PageCanvas, PageMarks, zoomRect } from "@/components/sources/pdf-canvas";
import { IconButton } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/context";
import { interpolate } from "@/i18n/interpolate";
import type { Look } from "@/lib/chat/passage";
import { findSpots, loadSpots, type Cited, type PdfSpot } from "@/lib/chat/pdf-spots";
import { fitScale, keepAt, lineStart, matchSpots, pageAt, panTo, sheetScale, tilesOf, type Tile } from "@/lib/chat/source-window";
import type { Rect } from "@/lib/library/inspect";
import { renderTextLayer, sharedPdf } from "@/lib/pdf";
import { cn } from "@/lib/utils";

/** ページの間の空き（px） */
const GAP = 10;
const ZOOM_STEP = 1.25;
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 4;
/** 欄の幅を動かしている間は描き直さず、止まってから描く（ms） */
const SETTLE = 160;
/** 見えている所の前後に、描いておく高さ（px） */
const AHEAD = 1200;
/** 描く範囲を見直す間隔（px）。スクロールのたびには見直さない */
const BAND = 800;
/** 字の高さの目安（pt）。引用した行が分からないシートで使う */
const TEXT_HEIGHT = 10;
/** 中身の無いシートは高さが 0 になる。白い紙として見せる */
const EMPTY_HEIGHT = 40;

interface Sheet {
  proxy: PDFPageProxy;
  width: number;
  height: number;
  empty: boolean;
}

interface Opened {
  key: string;
  sheets: Sheet[];
  spots: PdfSpot[];
}

export interface PdfOriginalProps {
  docId: string;
  /** Office を変換したもの。sheet は表計算 */
  converted?: "document" | "sheet";
  /** 引用した箇所（分からなければ null。startPage から見せる） */
  cited: Cited | null;
  look: Look | null;
  startPage: number;
  /** 開けなかった。status は応答の番号（通信の失敗などでは null） */
  onFail: (status: number | null) => void;
}

const statusOf = (e: unknown): number | null => (typeof (e as { status?: unknown })?.status === "number" ? (e as { status: number }).status : null);

export function PdfOriginal({ docId, converted, cited, look, startPage, onFail }: PdfOriginalProps) {
  const { t } = useT();
  const viewRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ width: 0, height: 0 });
  const [opened, setOpened] = useState<Opened | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const [page, setPage] = useState<number | null>(null);
  const [band, setBand] = useState<number | null>(null);
  const failDraw = useCallback(() => onFail(null), [onFail]);

  useEffect(() => {
    const el = viewRef.current;
    if (!el) return;
    const measure = () => setView({ width: el.clientWidth, height: el.clientHeight });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, []);

  // 箇所は id で見分ける（同じ箇所の別の印を押したときに読み直さない）
  const citedRef = useRef(cited);
  useEffect(() => {
    citedRef.current = cited;
  });
  const itemId = cited?.id ?? null;
  const key = `${docId}|${itemId}`;
  useEffect(() => {
    let alive = true;
    (async () => {
      const pdf = await sharedPdf(docId, converted != null);
      const at = citedRef.current;
      const [sheets, spots] = await Promise.all([
        Promise.all(
          Array.from({ length: pdf.numPages }, async (_, i): Promise<Sheet> => {
            const proxy = await pdf.getPage(i + 1);
            const { width, height } = proxy.getViewport({ scale: 1 });
            return { proxy, width, height: Math.max(height, EMPTY_HEIGHT), empty: height < 1 };
          }),
        ),
        // 引用した箇所が読めなくても、原本は見せる
        at ? (converted ? findSpots(docId, at) : loadSpots(docId, at.id)).catch(() => []) : [],
      ]);
      if (alive) setOpened({ key, sheets, spots });
    })().catch((e) => alive && onFail(statusOf(e)));
    return () => {
      alive = false;
    };
  }, [docId, converted, key, onFail]);

  const match = useMemo(() => (opened ? matchSpots(opened.spots, look) : null), [opened, look]);
  const target = match?.page ?? startPage;

  const fit = useMemo(() => {
    const sheet = opened?.sheets[Math.min(target, opened.sheets.length) - 1];
    if (!sheet || !view.width) return 0;
    const spot = opened.spots.find((s) => s.page === target);
    const wide = fitScale(view.width, sheet.width, spot?.boxes ?? []);
    return converted === "sheet" ? sheetScale(wide, match?.line?.height ?? spot?.lines[0]?.height ?? TEXT_HEIGHT) : wide;
  }, [opened, target, view.width, converted, match]);
  const scale = zoom ?? fit;

  const stack = useMemo(() => {
    if (!opened || !scale) return null;
    let top = GAP;
    const tops = opened.sheets.map((s) => {
      const at = top;
      top += s.height * scale + GAP;
      return at;
    });
    // シートは紙の余白が無いので、欄の端に字が付かないようにする
    const edge = converted === "sheet" ? GAP * 2 : 0;
    const width = Math.max(view.width, ...opened.sheets.map((s) => s.width * scale + edge));
    // ページは中央にそろえ、シートは左にそろえる（1 列目の位置がシートごとに変わらない）
    const axis = edge ? GAP : width / 2;
    return { tops, width, height: top, axis, lefts: opened.sheets.map((s) => (edge ? axis : axis - (s.width * scale) / 2)) };
  }, [opened, scale, view.width, converted]);

  /** 根拠の行（無ければ枠の先頭、それも無ければページの始め）を見せる位置 */
  const place = useCallback(() => {
    if (!opened || !match || !stack) return null;
    const n = Math.min(target, opened.sheets.length);
    const spot = opened.spots.find((s) => s.page === n);
    const left = stack.lefts[n - 1];
    const on = (r: Rect): Rect => {
      const z = zoomRect(r, scale);
      return { ...z, left: z.left + left, top: z.top + stack.tops[n - 1] };
    };
    const box = spot?.boxes[0];
    if (match.line && spot) {
      const mark = match.line.cells ? match.marks.at(-1) : match.marks[0];
      return panTo(view, stack, on(lineStart(match.line, spot.boxes, view.width / scale)), mark && on(mark));
    }
    if (!box) return { x: 0, y: stack.tops[n - 1] - GAP };
    const r = on(box);
    return panTo(view, stack, { ...r, height: Math.min(r.height, view.height - 24) });
  }, [opened, match, stack, target, scale, view]);

  const goTo = useCallback(
    (smooth: boolean) => {
      const at = place();
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (at) viewRef.current?.scrollTo({ left: at.x, top: at.y, behavior: smooth && !calm ? "smooth" : "instant" });
    },
    [place],
  );

  // 開いたとき・箇所が替わったときは根拠へ送る。利用者が動かした後に大きさだけが変わったら、見ている所の中央を保つ
  const shown = useRef<{ opened: Opened; look: Look | null; scale: number; stack: NonNullable<typeof stack> } | null>(null);
  const touched = useRef(false);
  const touch = () => {
    touched.current = true;
  };
  useLayoutEffect(() => {
    const el = viewRef.current;
    if (!el || !opened || !stack) return;
    const was = shown.current;
    shown.current = { opened, look, scale, stack };
    if (!was || was.opened !== opened || was.look !== look) {
      touched.current = false;
      goTo(was != null);
    } else if (was.scale !== scale) {
      if (!touched.current) return goTo(false);
      const [w, h] = [el.clientWidth / 2, el.clientHeight / 2];
      const x = (el.scrollLeft + w - was.stack.axis) * (scale / was.scale) + stack.axis;
      const y = keepAt(was.stack.tops, stack.tops, scale / was.scale, el.scrollTop + h);
      el.scrollTo({ left: x - w, top: y - h, behavior: "instant" });
    }
  }, [opened, look, scale, stack, goTo]);

  const settled = useSettled(scale);
  const now = page ?? target;
  const count = opened?.sheets.length ?? 0;
  // 描くのは見えている所の前後だけ（長い文書・長いシートでも重くしない）
  const near = useMemo(() => {
    if (!opened || !stack || !settled) return [];
    const middle = band != null ? (band + 0.5) * BAND : (place()?.y ?? 0) + view.height / 2;
    const reach = (BAND + view.height) / 2 + AHEAD;
    const seen = (top: number, height: number) => top < middle + reach && top + height > middle - reach;
    return opened.sheets.flatMap((s, i) => {
      if (!seen(stack.tops[i], s.height * scale)) return [];
      return [{ n: i + 1, tiles: tilesOf(s.height, settled).filter((t) => seen(stack.tops[i] + t.top * scale, t.height * scale)) }];
    });
  }, [opened, stack, settled, scale, band, view.height, place]);

  const zoomBy = (k: number) => {
    touch();
    setZoom(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, scale * k)));
  };

  const lost = converted && cited && opened?.key === key && !opened.spots.length;
  return (
    <div className="flex h-full min-h-0 flex-col">
      {converted && (
        <p className="m-0 border-b-[0.5px] border-divider px-4 py-1.5 text-caption leading-[1.5] text-muted max-md:px-3.5">
          {t.sources.convertedNote}
          {lost && t.sources.convertedLost}
        </p>
      )}
      <div className="relative min-h-0 flex-1">
        <div
          ref={viewRef}
          tabIndex={0}
          role="region"
          aria-label={t.documents.tabOriginal}
          onWheel={touch}
          onPointerDown={touch}
          onKeyDown={touch}
          onScroll={(e) => {
            if (!stack) return;
            const middle = e.currentTarget.scrollTop + e.currentTarget.clientHeight / 2;
            setPage(pageAt(stack.tops, middle));
            setBand(Math.floor(middle / BAND));
          }}
          className="absolute inset-0 overflow-auto bg-bg-2 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50"
        >
          {opened && stack && match ? (
            <div className="relative" style={{ width: stack.width, height: stack.height }}>
              {near.map(({ n, tiles }) => {
                const s = opened.sheets[n - 1];
                const hits = match.hits.find((h) => h.page === n);
                const boxes = match.line ? [] : (opened.spots.find((x) => x.page === n)?.boxes ?? []);
                return (
                  <div
                    key={`${docId}|${n}`}
                    role="group"
                    aria-label={interpolate(t.sources.originalPage, { page: String(n) })}
                    className="absolute overflow-hidden bg-white shadow-e1"
                    style={{ left: stack.lefts[n - 1], top: stack.tops[n - 1], width: s.width * scale, height: s.height * scale }}
                  >
                    {!s.empty && tiles.map((x) => <PagePart key={`${x.top}|${x.height}`} proxy={s.proxy} scale={scale} drawn={settled} tile={x.height < s.height ? x : undefined} onFail={failDraw} />)}
                    <PageMarks
                      key={look?.claims.join()}
                      lines={hits?.lines.map((x) => zoomRect(x, scale)) ?? []}
                      marks={hits?.marks.map((x) => zoomRect(x, scale)) ?? []}
                      boxes={boxes.map((x) => zoomRect(x, scale))}
                    />
                  </div>
                );
              })}
            </div>
          ) : (
            <>
              <Skeleton className="m-2.5 h-[70%] rounded-[4px]" />
              {converted && (
                <p role="status" className="absolute inset-x-0 top-1/3 animate-[ar-fade-up_0.3s_var(--ease-out)_1.2s_both] text-center text-footnote text-muted">
                  {t.sources.converting}
                </p>
              )}
            </>
          )}
        </div>
        {opened && stack && (
          // 紙はどちらのテーマでも白いので、その上に浮く操作は明るい色で見せる。短いシートでは暗い地の上にも来るので、濃いめにする
          <div className="theme-light absolute bottom-3 left-1/2 z-10 inline-flex h-9 -translate-x-1/2 items-center gap-0.5 rounded-full glass px-1.5 [--glass-blur:8px] [--glass-tint:var(--glass-tint-dense)]">
            <IconButton label={t.sources.zoomOut} icon="minus" size="icon-sm" disabled={scale <= ZOOM_MIN} onClick={() => zoomBy(1 / ZOOM_STEP)} />
            <IconButton label={t.sources.zoomIn} icon="plus" size="icon-sm" disabled={scale >= ZOOM_MAX} onClick={() => zoomBy(ZOOM_STEP)} />
            <span className="nums min-w-[52px] px-1 text-center text-caption text-fg" aria-live="polite">
              {now} / {count}
            </span>
            {opened.spots.length > 0 && <IconButton label={t.sources.backToCited} icon="target" size="icon-sm" onClick={() => goTo(true)} />}
          </div>
        )}
      </div>
    </div>
  );
}

/** 変わり続けている間は前の値のまま。始めの値（0 の次）はすぐに使う */
function useSettled(value: number): number {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), SETTLE);
    return () => clearTimeout(id);
  }, [value]);
  return settled || value;
}

/** ページの絵と文字。長いシートでは、その一部（tile） */
function PagePart({ proxy, scale, drawn, tile, onFail }: { proxy: PDFPageProxy; scale: number; drawn: number; tile?: Tile; onFail: () => void }) {
  return (
    <>
      <div className="absolute inset-x-0" style={tile ? { top: tile.top * scale, height: tile.height * scale } : { top: 0, height: "100%" }}>
        <PageCanvas proxy={proxy} scale={drawn} tile={tile} onFail={onFail} />
      </div>
      <TextLayer proxy={proxy} scale={scale} tile={tile} />
    </>
  );
}

/** 選んでコピーするための、見えない文字（pdf.js）。大きさは CSS の変数で付いてくるので、作り直さない */
function TextLayer({ proxy, scale, tile }: { proxy: PDFPageProxy; scale: number; tile?: Tile }) {
  const ref = useRef<HTMLDivElement>(null);
  const { top = 0, height = 0 } = tile ?? {};
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const stop = renderTextLayer(proxy, el, height ? { top, height } : undefined);
    return () => {
      stop();
      el.replaceChildren();
    };
  }, [proxy, top, height]);
  // 範囲ごとの層はページ全体に重なるので、字の無い所では下の層を選べるようにする
  return (
    <div
      ref={ref}
      className={cn("pdf-text", tile && "pointer-events-none *:pointer-events-auto")}
      style={{ "--total-scale-factor": scale * (proxy.userUnit || 1) } as React.CSSProperties}
    />
  );
}
