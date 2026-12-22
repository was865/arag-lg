/** 生成中の会話の、下への追従（specs/025 R57）。 */

/** 下端からこの距離（px）以内に戻したら、追従を再開する */
const RESUME_WITHIN = 24;

/**
 * スクロールの後も下へ追従するか。
 * 利用者が上へ送ったら（前回より上で、下端から離れた）すぐ止める。中身が縮んで下端に丸められたときは
 * 上へ動いても下端にいるので止めない。
 */
export function followAfterScroll({ following, top, lastTop, distance }: {
  following: boolean;
  top: number;
  lastTop: number;
  /** 下端までの残り（px） */
  distance: number;
}): boolean {
  if (top < lastTop - 1 && distance > 4) return false;
  if (distance <= RESUME_WITHIN) return true;
  return following;
}
