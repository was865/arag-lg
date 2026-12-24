/** 改訂の変更点の整形（specs/057）。 */
import type { ChangesOut } from "@/lib/library/api";

export type ChangeRowData = ChangesOut["sections"][number]["rows"][number];
export type Segment = ChangeRowData["segments"][number];

/** 表の行（| a | b |）と見出しの記号を、読みやすい形にする。違いの印（op）はそのまま。 */
export function tidySegments(segments: Segment[]): Segment[] {
  const last = segments.length - 1;
  return segments
    .map((s, i) => {
      let text = s.text.replace(/\*\*/g, "");
      if (i === 0) text = text.replace(/^\s*(?:\|\s*|#{1,6}\s+|[-*]\s+)/, "");
      if (i === last) text = text.replace(/\s*\|\s*$/, "");
      return { ...s, text: text.replace(/\s*\|\s*/g, "　") };
    })
    .filter((s) => s.text);
}

/** 見出しの道（「章 > 節」）から、先頭の題（どの章でも同じ）を除いたもの。 */
export function changeHeading(path: string): string {
  const parts = path.split(/\s*>\s*/).filter(Boolean);
  return (parts.length > 1 ? parts.slice(1) : parts).join(" › ");
}
