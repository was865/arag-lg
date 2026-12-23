/** PDF の引用した箇所を、ページの大きさ・枠・行にして読む（原本の窓と、出典パネルの「原本」で使う。specs/053）。 */
import type { PDFPageProxy } from "pdfjs-dist";
import { locate } from "@/lib/chat/locate";
import { pdfLines, type PdfLine, type PdfTextItem, type SpotLines } from "@/lib/chat/source-window";
import { libraryApi } from "@/lib/library/api";
import { boxToRect, type Box, type Rect } from "@/lib/library/inspect";
import { pageText, sharedPdf } from "@/lib/pdf";

/** 1 つの箇所で調べるページの数。章が長くても、文字の層を読むのはここまで */
const MAX_PAGES = 4;

export interface PdfSpot extends SpotLines {
  proxy: PDFPageProxy;
  width: number;
  height: number;
}

/** 引用した箇所 */
export interface Cited {
  id: string;
  body: string;
  /** 解析で分かっているページ（スライド・シートの番号）。無ければ null */
  page: number | null;
}

async function linesOf(proxy: PDFPageProxy, transform: number[], boxes: Rect[]): Promise<PdfLine[]> {
  const items = (await pageText(proxy)).items.filter((i) => "str" in i) as unknown as PdfTextItem[];
  return pdfLines(items, transform, boxes);
}

/** 解析のときの位置（PDF だけにある）から決める */
export async function loadSpots(docId: string, itemId: string): Promise<PdfSpot[]> {
  const [pdf, passage] = await Promise.all([sharedPdf(docId), libraryApi.passage(docId, itemId)]);
  const all = passage.boxes as unknown as Box[];
  const pages = [...new Set(all.map((b) => b.page))].filter((p) => p >= 1 && p <= pdf.numPages).slice(0, MAX_PAGES);
  return Promise.all(
    pages.map(async (page) => {
      const proxy = await pdf.getPage(page);
      const view = proxy.getViewport({ scale: 1 });
      const boxes = all.filter((b) => b.page === page).map((b) => boxToRect(b, view.height, 1));
      return { page, proxy, width: view.width, height: view.height, boxes, lines: await linesOf(proxy, view.transform, boxes) };
    }),
  );
}

const whole = new WeakMap<PDFPageProxy, Promise<PdfLine[]>>();

/** Office を変換した PDF から、本文の一致で探す（specs/055 R8）。確かでなければ空 */
export async function findSpots(docId: string, cited: Cited): Promise<PdfSpot[]> {
  const pdf = await sharedPdf(docId, true);
  const pages = await Promise.all(
    Array.from({ length: pdf.numPages }, async (_, i) => {
      const proxy = await pdf.getPage(i + 1);
      const { width, height, transform } = proxy.getViewport({ scale: 1 });
      const lines = whole.get(proxy) ?? linesOf(proxy, transform, [{ left: 0, top: 0, width, height }]);
      whole.set(proxy, lines);
      return { page: i + 1, proxy, width, height, lines: await lines };
    }),
  );
  return locate(pages, cited.body, cited.page).map((s) => ({ ...pages[s.page - 1], ...s }));
}
