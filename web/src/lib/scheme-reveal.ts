import { flushSync } from "react-dom";

type StartViewTransition = (update: () => void) => { ready: Promise<void> };

/** 円が広がる時間（ms） */
export const REVEAL_MS = 420;

/**
 * 配色を切り替える。新しい配色が押したボタン（origin）を中心に円で広がる。
 * ブラウザが画面のスナップショットを取り、apply を同期で行い（flushSync で React の描画も済ませる）、
 * 新しい画面を広がる円で見せる。View Transitions が無いとき・動きを減らす設定のときは、すぐ切り替える。
 * 円を使ったかを返す。
 */
export function revealScheme(origin: Element | null, apply: () => void): boolean {
  const start = (document as Document & { startViewTransition?: StartViewTransition }).startViewTransition;
  const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!origin || typeof start !== "function" || reduced) {
    apply();
    return false;
  }
  const box = origin.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  // 画面のいちばん遠い角まで届く半径
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  const transition = start.call(document, () => {
    flushSync(apply);
  });
  void transition.ready
    .then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: REVEAL_MS, easing: "cubic-bezier(0.2, 0, 0, 1)", pseudoElement: "::view-transition-new(root)" },
      );
    })
    .catch(() => {
      // 別の遷移が始まった・タブが隠れたなどで飛ばされた。配色はもう切り替わっている
    });
  return true;
}
