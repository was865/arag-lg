/** 原本の PDF をブラウザで開く（pdf.js）。解析の確認（specs/030）と原本の窓（specs/053）で使う。 */
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { itemsIn, type Tile } from "@/lib/chat/source-window";
import { originalUrl, previewUrl } from "@/lib/library/api";

export interface OpenPdf {
  promise: Promise<PDFDocumentProxy>;
  destroy: () => void;
}

/** converted: Office の原本を変換したもの（specs/055）。初回は変換を待つ */
export function openPdf(docId: string, converted = false): OpenPdf {
  let destroyed = false;
  let destroy: (() => Promise<void>) | null = null;
  const promise = (async () => {
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
    if (destroyed) throw new Error("destroyed");
    const task = pdfjs.getDocument({
      url: converted ? previewUrl(docId) : originalUrl(docId),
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

type TextContent = Awaited<ReturnType<PDFPageProxy["getTextContent"]>>;
const texts = new WeakMap<PDFPageProxy, Promise<TextContent>>();

/** ページの文字。長いシートでは読むだけで時間がかかるので、1 度だけ読む */
export function pageText(proxy: PDFPageProxy): Promise<TextContent> {
  const hit = texts.get(proxy) ?? proxy.getTextContent();
  texts.set(proxy, hit);
  hit.catch(() => texts.delete(proxy));
  return hit;
}

/** 選んでコピーするための文字の層を作る（tile があれば、その範囲だけ）。返り値で止める。文字が読めなくても、絵はそのまま見せる */
export function renderTextLayer(proxy: PDFPageProxy, container: HTMLElement, tile?: Tile): () => void {
  let stopped = false;
  let layer: { cancel: () => void } | null = null;
  void (async () => {
    const { TextLayer } = await import("pdfjs-dist");
    const viewport = proxy.getViewport({ scale: 1 });
    const text = tile && (await pageText(proxy));
    if (stopped) return;
    const part = text && { ...text, items: itemsIn(text.items.filter((i) => "str" in i), viewport.transform, tile) };
    const made = new TextLayer({ textContentSource: part ?? proxy.streamTextContent(), container, viewport });
    layer = made;
    await made.render();
  })().catch(() => {});
  return () => {
    stopped = true;
    layer?.cancel();
  };
}

/** 覚えておく文書の数。会話を行き来しても読み直さない程度にとどめる */
const KEEP = 4;
const opened = new Map<string, OpenPdf>();

/** 同じ文書は 1 度だけ開く（specs/053 R7）。古いものから閉じる。失敗したものは覚えない。 */
export function sharedPdf(docId: string, converted = false): Promise<PDFDocumentProxy> {
  const hit = opened.get(docId) ?? openPdf(docId, converted);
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
