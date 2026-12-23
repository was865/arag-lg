import { describe, expect, it } from "vitest";
import { steadyColumn } from "@/lib/steady-column";

describe("steadyColumn（サイドバーの開閉で会話の列を動かす値。specs/052 R12）", () => {
  it("上限より広い画面では幅を変えず、中央の位置だけを動かす", () => {
    expect(steadyColumn({ mainEnd: 1412, left: 90, max: 1020 })).toEqual({ width: 1020, fromMargin: 90, toMargin: 196 });
  });
  it("狭い画面では最初から終わりの幅にし、左端は主列に付けたままにする", () => {
    expect(steadyColumn({ mainEnd: 944, left: 0, max: 1020 })).toEqual({ width: 944, fromMargin: 0, toMargin: 0 });
    expect(steadyColumn({ mainEnd: 732, left: 0, max: 1020 })).toEqual({ width: 732, fromMargin: 0, toMargin: 0 });
  });
  it("開くと上限を割るときは、今の位置から左端へ寄せる", () => {
    expect(steadyColumn({ mainEnd: 888, left: 40, max: 1020 })).toEqual({ width: 888, fromMargin: 40, toMargin: 0 });
  });
});
