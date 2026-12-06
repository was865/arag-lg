import { describe, expect, it } from "vitest";
import { answerFigures, figureUrl } from "./figures";
import type { Source } from "@/lib/types";

const src = (id: string, sections: Source["sections"]): Source => ({ id, type: "doc", title: "t", path: "t", author: "", date: "", sections });

describe("answerFigures", () => {
  it("引用番号の順に、箇所の原図を一度ずつ並べる", () => {
    const sources = [
      src("d1", [
        { id: "c1", heading: "h", body: "b", figures: [{ name: "fig-1.png", caption: "流れ" }] },
        { id: "c2", heading: "h", body: "b" },
      ]),
      src("d2", [{ id: "c3", heading: "h", body: "b", figures: [{ name: "fig-1.png", caption: "" }] }]),
    ];
    const map = {
      2: { sourceId: "d1", sectionId: "c1" },
      1: { sourceId: "d2", sectionId: "c3" },
      3: { sourceId: "d1", sectionId: "c2" },
      4: { sourceId: "d1", sectionId: "c1" },
    };
    expect(answerFigures(map, sources).map((f) => [f.n, f.sourceId, f.name])).toEqual([
      [1, "d2", "fig-1.png"],
      [2, "d1", "fig-1.png"],
    ]);
  });

  it("原図の無い回答・出典の欠けた番号は空", () => {
    expect(answerFigures({ 1: { sourceId: "x", sectionId: "y" } }, [])).toEqual([]);
  });

  it("URL は文書のアセット API", () => {
    expect(figureUrl("d 1", "fig-1.png")).toBe("/api/v1/documents/d%201/assets/fig-1.png");
  });
});
