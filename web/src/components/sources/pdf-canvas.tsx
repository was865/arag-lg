"use client";

/** PDF の 1 ページを描く部品（原本の窓と、出典パネルの「原本」で使う。specs/053）。 */
import { useEffect, useRef } from "react";
import type { PDFPageProxy } from "pdfjs-dist";
import type { Tile } from "@/lib/chat/source-window";
import type { Rect } from "@/lib/library/inspect";

/** 1 枚の絵の広さの上限（画素）。列の多いシートでは、これに収まるまで細かさを下げる */
const MAX_AREA = 32e6;

export const zoomRect = (r: Rect, s: number): Rect => ({ left: r.left * s, top: r.top * s, width: r.width * s, height: r.height * s });

const grow = (r: Rect, by: number): Rect => ({ left: r.left - by, top: r.top - by, width: r.width + by * 2, height: r.height + by * 2 });

/** 親の大きさいっぱいに描く（tile があれば、ページのその範囲だけ）。大きさを変えたときは、描き終えるまで前の絵を残す。 */
export function PageCanvas({ proxy, scale, tile, onFail }: { proxy: PDFPageProxy; scale: number; tile?: Tile; onFail: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { top = 0, height = 0 } = tile ?? {};
  useEffect(() => {
    let cancelled = false;
    const page = proxy.getViewport({ scale });
    const tall = height ? height * scale : page.height;
    const density = Math.min(Math.max(2, window.devicePixelRatio || 1), Math.sqrt(MAX_AREA / (page.width * tall)));
    const viewport = proxy.getViewport({ scale: scale * density, offsetY: -top * scale * density });
    const draft = document.createElement("canvas");
    draft.width = Math.floor(viewport.width);
    draft.height = Math.floor(tall * density);
    const task = proxy.render({ canvas: draft, viewport });
    task.promise.then(
      () => {
        const canvas = ref.current;
        if (cancelled || !canvas) return;
        canvas.width = draft.width;
        canvas.height = draft.height;
        canvas.getContext("2d")?.drawImage(draft, 0, 0);
        canvas.setAttribute("data-drawn", "");
      },
      () => !cancelled && onFail(),
    );
    return () => {
      cancelled = true;
      task.cancel();
    };
  }, [proxy, scale, top, height, onFail]);
  return <canvas ref={ref} className="block h-full w-full bg-white opacity-0 transition-opacity duration-(--duration-mid) data-[drawn]:opacity-100 motion-reduce:transition-none" />;
}

/** 紙の上の印。対応する行があれば行と値、無ければ引用した箇所の枠。座標は描いた大きさ */
export function PageMarks({ lines, marks, boxes }: { lines: Rect[]; marks: Rect[]; boxes: Rect[] }) {
  if (!lines.length) return boxes.map((r, i) => <span key={i} className="pointer-events-none absolute rounded-[3px] border border-accent/40" style={grow(r, 2)} />);
  return (
    <div className="pointer-events-none mix-blend-multiply">
      {lines.map((r, i) => (
        <span key={i} className="source-line absolute rounded-[2px]" style={grow(r, 3)} />
      ))}
      {marks.map((r, i) => (
        <span key={i} className="source-mark absolute" style={grow(r, 1.5)} />
      ))}
    </div>
  );
}
