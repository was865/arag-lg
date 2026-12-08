/** 入力欄の道具の行のボタンの見た目（添付・検索範囲・社内システム・履歴など）。"use client" を付けない（AGENTS.md）。 */
export const composerToolBtn =
  "inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control border-0 bg-transparent px-2 text-footnote font-medium text-muted hover:bg-divider hover:text-fg max-md:h-8 max-md:px-1.5";

/** 入力欄の道具のうち、押すと一覧が開くもの（検索範囲・社内システム・モデル）の末尾の ▾。 */
export function ComposerCaret() {
  return (
    <svg viewBox="0 0 16 16" width="9" height="9" aria-hidden className="shrink-0">
      <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
