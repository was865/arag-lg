# 025 設計（第 1 段階）

## 動きの値（R1・R2・R10）

`web/src/lib/motion.ts` に置き、`globals.css` の `@theme` と同じ値にする。テストは `globals.css` を読んで一致を確かめる。

| 名前 | 値 | 用途 |
|---|---|---|
| `--duration-fast` | 120ms | ホバー・押下 |
| `--duration-mid` | 200ms | メニュー・ポップオーバー・カード |
| `--duration-slow` | 320ms | ダイアログ・画面の切り替え |
| `--ease-spring` | `cubic-bezier(0.3, 1.3, 0.5, 1)` | 出るとき（わずかに行き過ぎて戻る） |
| `--ease-out` | `cubic-bezier(0.2, 0.8, 0.2, 1)` | 淡く現れるだけのとき |
| `--ease-in` | `cubic-bezier(0.4, 0, 1, 1)` | 消えるとき（出る時間の約 2/3） |

Tailwind v4 の `--ease-*` は `ease-spring` などのクラスになる。時間は `--animate-*` の中で使う。
Motion にはばね（`SPRING = { type: "spring", stiffness: 520, damping: 38, mass: 0.9 }`）を渡す。CSS の `--ease-spring` に見た目を合わせた値。

## 閉じるときの動き（R11）

Radix の Presence は、`data-state="closed"` になった要素の `animation-name` が変わると、そのアニメーションが終わるまで DOM に残す。
よって Motion は使わず CSS だけで足りる。

- メニュー・ポップオーバー: `data-[state=open]:animate-menu-in data-[state=closed]:animate-menu-out`。
  拡大の起点は Radix が出す `--radix-dropdown-menu-content-transform-origin` / `--radix-popover-content-transform-origin`。
- ダイアログ: 暗転は `overlay-in/out`、本体は広い画面で `dialog-in/out`（拡大 + 淡く）、狭い画面で `sheet-in/out`（下から）。
- `motion-reduce:` では `animate-none`（R5）。Presence はアニメーションが無ければすぐに外す。

## Motion の土台（R5・R7）

- `motion@14.7.1`（MIT、2026-10-27 公開。2 週間以上前の版）を固定版で入れる。
- `components/motion-provider.tsx`（"use client"）で `<MotionConfig reducedMotion="user" transition={SPRING}>` を全体に被せる。
- `motion/react` の `m` + `LazyMotion features={domAnimation}` で読み込みを小さくする（layout は `domMax` が要るので `domMax`）。

## セグメント（R12）

選択中の背景を別の要素にし、`<m.span layoutId={...}>` で移す。`layoutId` は `useId()` で部品ごとに分ける（同じ画面に 2 つあっても混ざらない）。
読み上げは今のまま `role="radio"` と `aria-checked`。

## トースト（R13）

- `AnimatePresence` で出入りを動かす。各トーストは `m.div` で、同じ格子のマス（`grid-area: 1 / 1`）に重ねて y と拡大だけを動かす。
- 束: 新しい順に i 番目を `y = -i*14px`、`scale = 1 - i*0.05`、`opacity = 1 - i*0.18`。i ≥ 3 は `opacity 0`（読み上げからも隠す: `aria-hidden`）。
- 束の上にポインタがある、または中にフォーカスがあるときは広げる: `y = -(高さ + 8) * i`、拡大 1、すべて表示。
- 位置の計算は純粋関数 `stackStyle(index, expanded)` に分けてテストする。
- 束の容器は `<section aria-label="通知">`（region として読み上げる）、各トーストの中身は今のまま。

## ボタンの押下（R14）

`buttonVariants` の基底に `active:scale-[0.97]`・`motion-reduce:active:scale-100` と、transition に transform を足す。`disabled` は既に pointer-events-none なので縮まない。
IconButton も同じ基底を使うので同時に効く。

# 025 設計（第 5 段階: つながりの見直し）

- **ダイアログ（R54）**: `ui/dialog` の `Dialog` が Motion の `usePresence()` を見る。親が `<AnimatePresence>` の中で外すと、`Dialog` は Radix に `open={false}` を渡して CSS の閉じる動きを流し、`DIALOG_EXIT_MS`（いちばん長いシートの 200ms）の後に外す許可を出す。呼び出し側は `<AnimatePresence>` で包むだけでよい。`useConfirm` は中身を残したまま `open` だけを false にする。
- **サイドバー（R55）**: グリッドの列を `auto` にし、幅は `aside` 自身が持つ（`width` の transition）。`grid-template-columns` を動かさないので、出典パネルの幅のドラッグが遅れない。全体の中身は常に描き、畳んだら `inert` + 透明。狭い画面で開いているかは `drawerOpen`（`isMobile && !collapsed`）で決め、SSR では閉じた形で描く。初回ガイドは `inert` の中の対象を「見えない」とみなす。
- **出典パネル（R56）**: 3 列目は場所だけを空け、パネルは `AppShell` が右端に重ねて `translateX` で出し入れする。列の幅はすぐ変わるので、本文の折り返しは 1 度しか変わらない。
- **追従（R57）**: `lib/chat/follow-scroll` の `followAfterScroll`（純関数）。前回より上へ動き、かつ下端から離れたら止める。下端から 24px 以内で再開する。中身が縮んで下端に丸められただけのときは止めない。止めている間は、見えている所までの高さを中身の `min-height` に残す（確認での書き直しで下書きが消えても位置が飛ばない）。
- **描き直し（R59）**: 会話の `key` を スレッドの id でなく「開いた回数」にする。
- **題（R60）・日付の区分（R61）**: `lib/chat/tab-title`・`lib/chat/thread-groups` の純関数。
- **記号の入れ替え（R62）**: `ui/icon-swap` の `IconSwap`（質問のコピーにあったものを部品にする）。
- **タブ（R63）**: `tabsListClass` に `tabs-slide` を足し、`globals.css` の `@supports (anchor-scope: …)` の中で `::before` を選択中のタブに留める。
