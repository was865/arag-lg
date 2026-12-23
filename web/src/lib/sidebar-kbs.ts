/** サイドバーに出すナレッジベースの選び方（specs/053 R14）。 */

/** これ以上あるときだけ畳む（1〜2 個を隠すためにボタンを足さない） */
const FOLD_FROM = 7;
const SHOWN = 5;

/** 畳んで出すもの。開いているナレッジベースは、後ろにあっても残す。hidden は隠した数 */
export function foldKbs<T extends { id: string }>(kbs: T[], activeId: string | null | undefined, open: boolean): { shown: T[]; hidden: number } {
  if (open || kbs.length < FOLD_FROM) return { shown: kbs, hidden: 0 };
  const shown = kbs.filter((k, i) => i < SHOWN || k.id === activeId);
  return { shown, hidden: kbs.length - shown.length };
}

/** 畳めるだけの数があるか（開いているときに「畳む」を出すか） */
export const foldable = (count: number): boolean => count >= FOLD_FROM;
