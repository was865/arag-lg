export const RP_WIDTH_DEFAULT = 420;
export const RP_WIDTH_MIN = 360;
export const RP_WIDTH_MAX = 720;

/** パネルを会話の横に並べ始める幅（--breakpoint-wide）。これより狭い画面では会話の上に重ねるので、会話は狭まらない */
const SIDE_BY_SIDE = 1181;
/** 並べたときに会話へ残す幅と、開いたサイドバーの幅。残さないと入力欄の道具が収まらない（specs/042 R17） */
const MAIN_MIN = 400;
const SIDEBAR = 260;

export const RP_WIDTH_STORAGE_KEY = "arag.rp-width";

/** 幅を [最小, min(最大, ビューポート50%, 会話に MAIN_MIN を残す幅)] に丸める。上限が下限を割る場合は上限を優先。 */
export function clampPanelWidth(px: number, viewportWidth: number): number {
  const room = viewportWidth >= SIDE_BY_SIDE ? viewportWidth - SIDEBAR - MAIN_MIN : Infinity;
  const max = Math.min(RP_WIDTH_MAX, Math.round(viewportWidth * 0.5), room);
  const lo = Math.min(RP_WIDTH_MIN, max);
  return Math.max(lo, Math.min(max, Math.round(px)));
}
