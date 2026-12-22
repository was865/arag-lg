# 051 — 設計

## 構成

- `lib/admin/nav.ts`: 入口とページの表（`ADMIN_SECTIONS`）と、パスから今いる場所を決める `locateAdmin(pathname)`（区切り単位の最長一致）。左の欄・見出し・タブはこの表だけから描く。
- `app/admin/layout.tsx`: 権限を確かめてから `AdminShell` で包む。権限が無ければ子だけを描く（layout は移動のたびに確かめ直されないので、実際の番は各ページの `requireAdminPage(path)`。Next の authentication の指針）。
- `components/admin/admin-shell.tsx`: 左の欄・見出し・タブ。地は `bg-bg`、左の欄は 260px（会話・ライブラリと同じ）、本体の幅は 1120px。フィードバックだけは高さを画面に合わせる（`fill`）。
- `components/admin/admin-status.tsx`: 左の欄の件数と概要が使う状態。報告の件数・LLM・MCP・社内システムの今の状態の 4 つを、開いたとき・ページを移ったとき・`reload()` で読む。値は `undefined`＝読み込み中、`null`＝取れなかった。
- `lib/admin/overview.ts`: 状態 → 対応が必要なことの一覧（`attentionItems`）・取れなかったものの名前（`unknownSources`）・入口ごとの件数（`sectionCounts`）・利用状況の文（`usageSentence`）。純関数。
- `components/ui/data-list.tsx`: `Toolbar`・`Section`・`Notice`・`Empty`・`ErrorText`・一覧の見出しと行の class（ライブラリの列見出しも同じもの）。接続の点は `ui/state-dot`（会話の札と同じもの）。見本は `/dev/ui`。

## 見た目

- 本体の地はほかの画面と同じ紙の色（`bg-bg`）1 枚にし、一覧はカードに入れず細い区切り線だけで並べる。灰色の地に白いカードが浮く形はやめる。
- 目立たせるのは概要の利用状況の文だけ（`text-hero`）。ほかは小さく静かに保つ。
- 朱は選択中だけ。頭文字の丸・状態の文字に使っていた朱はやめる。

## 決めたこと

- 利用状況は独立したページにせず概要に入れる（入口を減らす。開いて最初に見たいものと同じ）。
- 左の欄に 8 ページを分類して並べる案は採らない（数が減らず、目で探す量が変わらない）。
- 社内システムの今の状態は会話の画面と同じ口（`/v1/systems/status` 相当、`chatApi.systemsStatus`）から取る。管理者自身が使える範囲のものだけが返る。
