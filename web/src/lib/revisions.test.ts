import { describe, expect, it } from "vitest";
import { changeHeading, tidySegments } from "@/lib/revisions";

describe("tidySegments", () => {
  it("表の行の縦線を外し、違いの印は残す", () => {
    expect(
      tidySegments([
        { op: "same", text: "| 締付トルク | " },
        { op: "del", text: "45" },
        { op: "ins", text: "52" },
        { op: "same", text: " N·m |" },
      ]),
    ).toEqual([
      { op: "same", text: "締付トルク　" },
      { op: "del", text: "45" },
      { op: "ins", text: "52" },
      { op: "same", text: " N·m" },
    ]);
  });
  it("箇条書き・見出し・太字の記号を外す", () => {
    expect(tidySegments([{ op: "ins", text: "- **消耗品**: グリス KG-5" }])).toEqual([{ op: "ins", text: "消耗品: グリス KG-5" }]);
    expect(tidySegments([{ op: "same", text: "## 組立" }])).toEqual([{ op: "same", text: "組立" }]);
  });
  it("負の数の符号は箇条書きと間違えない", () => {
    expect(tidySegments([{ op: "same", text: "-5 ℃ 以下" }])).toEqual([{ op: "same", text: "-5 ℃ 以下" }]);
  });
});

describe("changeHeading", () => {
  it("文書の題を除く", () => {
    expect(changeHeading("手順書（第3版） > 3. 組立")).toBe("3. 組立");
    expect(changeHeading("手順書（第3版）")).toBe("手順書（第3版）");
    expect(changeHeading("")).toBe("");
  });
});
