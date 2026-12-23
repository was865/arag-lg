# 011 監査ログ — タスク

- [x] A1 API: 一覧（権限・絞り込み・カーソル）と member.* の書き込み — R1〜R3
- [x] A2 中継で書き込みを止める・メンバー管理から書く — R3, R4
- [x] B1 監査ログ画面と管理画面の共通ヘッダ — R5
- [x] C1 ブラウザで確認
- [x] D1 `gc.purge` に名前を残す（`ingest/gc.py`）— R6・R7
- [x] D2 画面で日本語にする（`lib/admin/audit.ts` の `purgeLines`）— R8

## 実装メモ

- 一覧のカーソルは (ts, id) の降順。操作者の検索は ID の一致かメールの部分一致（大小無視）。
- IP は利用者のもの: Web の中継（`/api/v1/*` とサーバからの呼び出し）が `X-ARag-Client-IP` と合言葉 `X-ARag-Forward-Token`（`ARAG_FORWARD_SECRET`）を付け、API は合言葉が一致し形が IP のときだけ採用する。未設定・不一致なら接続元（Web のコンテナ）。利用者の IP は Next が付ける `X-Forwarded-For` の先頭なので、前段にリバースプロキシを置くときはそこで `X-Forwarded-For` を正しく付けること。
- C1: 役割の変更 2 回が member.role（操作者・前後の役割つき）として残る、ブラウザからの POST は 403、画面で「メンバー管理」に絞り込み・行を開いて詳細を確認。
