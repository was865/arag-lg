/** 入力欄の道具の行のボタンの見た目（添付・検索範囲・社内システム・履歴など）。"use client" を付けない（AGENTS.md）。 */
export const composerToolBtn =
  "inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control border-0 bg-transparent px-2 text-footnote font-medium text-muted hover:bg-divider hover:text-fg max-md:h-8 max-md:px-1.5 @max-[360px]/composer:px-1.5";

/**
 * 欄の幅が足りないときに道具の文字を畳む順（specs/042 R17）。画面でなく欄そのもの（`@container/composer`）の幅で決める:
 * 出典パネルを開くと、広い画面でも欄は狭くなる。意味の落ちないものから畳み、モデル名は最後まで残す。
 */
export const composerFold = {
  /** 1. 社内システムの札の名前（状態と件数は残す） */
  systems: "@max-[620px]/composer:hidden",
  /** 2. 「深く調べる」の文字（印と、入れたときの面の色は残す） */
  deep: "@max-[530px]/composer:hidden",
  /** 3. 検索範囲が既定（すべて）のときの文字。絞っているときは畳まず、モデル名より先に省略する */
  scope: "@max-[460px]/composer:hidden",
  /** 4. いちばん狭いとき（携帯）: 社内システムの札の図標と総数。止まっている件数は残す */
  narrow: "@max-[420px]/composer:hidden",
  /** 5. 320px の携帯: 末尾の ▾ と、絞った検索範囲の図標（名前を残す） */
  tiny: "@max-[330px]/composer:hidden",
} as const;

/** 入力欄の道具のうち、押すと一覧が開くもの（検索範囲・社内システム・モデル）の末尾の ▾。 */
export function ComposerCaret() {
  return (
    <svg viewBox="0 0 16 16" width="9" height="9" aria-hidden className={`shrink-0 ${composerFold.tiny}`}>
      <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
