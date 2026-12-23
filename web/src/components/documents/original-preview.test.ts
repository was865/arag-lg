import { describe, expect, it } from "vitest";
import { canPreview } from "@/components/documents/original-preview";

describe("canPreview（原本を画面で見せられる形式。specs/053 R28、specs/055 R7）", () => {
  it("PDF と画像と、PDF に変換できる Office", () => {
    expect(["a.pdf", "図.PNG", "写真.jpeg"].map(canPreview)).toEqual([true, true, true]);
    expect(["a.docx", "b.XLSX", "c.pptx", "旧.doc"].map(canPreview)).toEqual([true, true, true, true]);
    expect(["d.md", "e", "f.zip"].map(canPreview)).toEqual([false, false, false]);
  });
});
