/** 回答に添える原図の並び（specs/044 R6）。 */
import type { CitationMap, Source } from "@/lib/types";

export interface AnswerFigure {
  /** この図を添えた箇所の引用番号 */
  n: number;
  sourceId: string;
  sectionId: string;
  name: string;
  caption: string;
}

/** 文書のアセット API の URL。 */
export function figureUrl(docId: string, name: string): string {
  return `/api/v1/documents/${encodeURIComponent(docId)}/assets/${encodeURIComponent(name)}`;
}

/** 引用番号の順に、各箇所の原図を並べる。同じ箇所を指す番号が複数あっても 1 度だけ。 */
export function answerFigures(citationMap: CitationMap, sources: Source[]): AnswerFigure[] {
  const out: AnswerFigure[] = [];
  const seen = new Set<string>();
  for (const n of Object.keys(citationMap).map(Number).sort((a, b) => a - b)) {
    const { sourceId, sectionId } = citationMap[n];
    const section = sources.find((s) => s.id === sourceId)?.sections.find((s) => s.id === sectionId);
    for (const f of section?.figures ?? []) {
      const key = `${sourceId}|${f.name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ n, sourceId, sectionId, name: f.name, caption: f.caption });
    }
  }
  return out;
}
