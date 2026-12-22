/**
 * 主列の幅が動く間、会話の列の折り返しを 1 度しか変えないための値（specs/052 R12）。
 * 列は動き始めに終わりの幅へ組み直し、左端だけを今の位置から終わりの位置へ動かす。
 */
export interface SteadyColumn {
  width: number;
  fromMargin: number;
  toMargin: number;
}

export function steadyColumn(o: {
  /** 終わりの主列の幅 */
  mainEnd: number;
  /** 今の列の、主列の左端からの位置 */
  left: number;
  /** 列の幅の上限（無ければ Infinity） */
  max: number;
}): SteadyColumn {
  const width = Math.min(o.max, o.mainEnd);
  return { width, fromMargin: o.left, toMargin: (o.mainEnd - width) / 2 };
}
