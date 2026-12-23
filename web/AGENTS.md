<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# 画面の部品（`web/src/components/ui/`）

- 部品の見本は **http://localhost:3100/dev/ui**（開発構成のときだけ。ライトとダークを並べる）。新しい部品や形を足したら見本にも足す。Storybook は入れない（見本はアプリの Tailwind・テーマ・i18n をそのまま使えるこの 1 ページで足りる）。
- 画面を作る前に `ui/` と見本を見る。あるものを使い、同じ見た目の className を書き写さない。主なもの:
  - 面: `Card`（tone: surface・sunken・raised・linked）、文字列だけなら class の `card`・`card-sunken`・`card-raised`
  - 区切りの小見出し: class の `eyebrow`。処理中の輪: `Spinner`（画面の読み込みは `Skeleton`）。形式の札: `FileTile`
  - 印とカードが互いに光る連動: `ui/link-marks`（`data-on` を切り替えるだけ）
  - ボタン `Button`/`IconButton`、札 `Badge`、入力 `Input`/`SearchField`、切り替え `Segmented`/`Tabs`、一覧 `ListGroup`（項目と値）・`ui/data-list`（列のある一覧と、道具の行・空・失敗・知らせ）、接続の点 `StateDot`、メニュー `Menu`、ダイアログ `Dialog`
- ガラスは class の `glass`（後ろを中身が通る）と `glass-still`（後ろで何も動かない。ぼかさない）。中身の上に浮く操作の層だけに使い、文章・表・カード・ダイアログには使わない（例外は操作を選ぶだけの ⌘K。`DialogFrame` の `glass`）。画面に同時に出す `glass` は数枚まで、スクロールする一覧の行には付けない。設定で切れるので（`<html>` の `glass-off`）、面の色やぼかしを部品に直に書かず `--glass-*` を使う（`specs/052`）。
- 決まりは ESLint で止める（`web/eslint.config.mjs` の `UI_PARTS`・`UI_LOOKS`）。手書きのモーダル・メニュー・輪・小見出し・面・形式の札は lint で落ちる。わざと違う見た目（警告の面・強調の札など）は色を変えて書く。
- 2 つ以上の画面で同じ形が出たら `ui/` に移す。見た目の組み合わせは CSS（`globals.css` の `@utility`）、振る舞いを持つものは部品にする。表示の整形（頁 `pageLabel`・見出し `headingCrumb`・日付・大きさ）は `web/src/lib/` の純関数にしてテストする。
- class の定数（`tabsTriggerClass` など）を export するファイルには `"use client"` を付けない。付けるとサーバーの描画でその値が null になり、見た目が崩れる（hydration の不一致）。フォルダに分けた部品は入口のファイルだけに付ける。
- 色の使い分け: 朱（accent）は引用の印・送信・選択中だけ。警告は `danger`。接続の状態（社内システムの点など）だけ `ok`（緑）・`warn`（琥珀）を使い、色だけに頼らず文字も添える。文言は日本語（`web/src/i18n/locales/ja/`）。
- 画面の地は全画面 `bg-bg`、左の欄は 260px。`bg-surface` は地の上に載る面（カード・入力欄・選んだタブ）だけに使う。墨の地（`bg-fg`）の上の文字は `text-bg`（白を直接書くとダークで見えない）。一覧で選んでいる項目は `bg-accent-soft`。
- 件数・日付・大きさ・ページ・割合・時間は本文のフォントに `nums`（桁の幅をそろえる）を付ける。`font-mono` はコード・id・hash・URL・ファイルの道・キー操作と、技術者向けの「詳細」の中だけ。

