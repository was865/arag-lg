/** 原本の PDF をブラウザで開く（pdf.js）。解析の確認（specs/030）と原本の窓（specs/053）で使う。 */
import type { PDFDocumentProxy } from "pdfjs-dist";
import { originalUrl } from "@/lib/library/api";

export interface OpenPdf {
  promise: Promise<PDFDocumentProxy>;
  destroy: () => void;
}

export function openPdf(docId: string): OpenPdf {
  let destroyed = false;
  let destroy: (() => Promise<void>) | null = null;
  const promise = (async () => {
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
    if (destroyed) throw new Error("destroyed");
    const task = pdfjs.getDocument({
      url: originalUrl(docId),
      cMapUrl: "/pdfjs/cmaps/",
      cMapPacked: true,
      standardFontDataUrl: "/pdfjs/standard_fonts/",
      wasmUrl: "/pdfjs/wasm/",
    });
    destroy = () => task.destroy();
    return task.promise;
  })();
  return {
    promise,
    destroy: () => {
      destroyed = true;
      void destroy?.();
    },
  };
}

/** 覚えておく文書の数。会話を行き来しても読み直さない程度にとどめる */
const KEEP = 4;
const opened = new Map<string, OpenPdf>();

/** 同じ文書は 1 度だけ開く（specs/053 R7）。古いものから閉じる。失敗したものは覚えない。 */
export function sharedPdf(docId: string): Promise<PDFDocumentProxy> {
  const hit = opened.get(docId) ?? openPdf(docId);
  opened.delete(docId);
  opened.set(docId, hit);
  hit.promise.catch(() => opened.delete(docId));
  for (const [id, pdf] of opened) {
    if (opened.size <= KEEP) break;
    opened.delete(id);
    pdf.destroy();
  }
  return hit.promise;
}
