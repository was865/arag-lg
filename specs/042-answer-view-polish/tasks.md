# 042 — タスク

## 1. 配色

- [x] T1 危険色の値と検査（`globals.css`・`lib/palette.test.ts`）（R1）
- [x] T2 `Seal` の `tone`（soft・solid）、本文の印と根拠カードの番号を soft に（R2・R3）
- [x] T3 入力欄: 社内システムの札を「N 件停止」に、モデルの点を外す（R4・R5）
- [x] T3a 入力欄の道具の見た目を揃える（R5a）
- [x] T4 朱をやめるもの（R6）
- [x] T5 見本 `/dev/ui`（R7）
- [x] T6 3100 で両テーマを見る

## 2. 「詳細」

- [x] T7 システムの処理を動作の行に添える（R8）
- [x] T8 同じ呼び出しをまとめる（R9）
- [x] T9 行の雑音を減らす・枠を重ねない（R10）
- [x] T10 表示の誤り（計画の札・失敗の印・時間）（R11）
  - [x] 計画の札（進み具合の記録が無いときは「済み 0/n」を出さない）・時間を右の列だけに
  - [x] 失敗の印: `ToolOutput.failed`（指定が正しくない・見つからない）と社内システムの失敗（時間切れ・応答なし・多すぎる・拒否）で、ステップを error に。要約はモデルに返した文の 1 行目。回答の分類（`tool_errors`）は変えない

## 3. SQL

- [x] T11 SQL の整形（R12）
- [x] T12 用途の一言（MCP の trace と推し量り）（R13）
  - [x] 画面: trace の `purpose` を優先し、無ければ SQL から推し量る
  - [x] 模擬の社内システムが `purpose` を返す（`common.describe` で文の一部に用途を登録）
- [x] T13 呼び出しの中身を 1 つの流れに・件数と時間（R14）
  - [x] 画面: 切り替えを外し、式 → SQL → 結果 →（畳んで）MCP。件数と時間は分かるときに添える
  - [x] 模擬の社内システムが SQL ごとの件数・時間を返す（`traced` が接続を包み、execute ごとに測る）
- [x] T14 読んだものを名前で書く（R15）・表のセルの `<br>` を改行にする（R16）
  - テスト: `test_read_document_marks_truncation_as_omitted`・`test_read_section_outside_scope_is_not_found`・`test_artifact_round_trip`・`remark-br.test.ts`
- [x] T15 入力欄の道具を欄の幅で畳む（R17、`composerFold`）。幅 340〜1020px と 375px の画面で、送信ボタンがはみ出さないことをブラウザで測る
