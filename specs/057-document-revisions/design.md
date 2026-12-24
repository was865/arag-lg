# 057 設計

## データ（migration 0013）

- `documents.superseded_by`（自己参照・UNIQUE・ON DELETE SET NULL）と `superseded_at`。古い側が新しい側を指す。
- `documents.not_revision`: 改訂の候補に挙げない（R5）。
- 過去の回答の状態は保存しない。引用（`messages.sources`・`citation_map`）と今の版の本文から、見るときに求める。改訂の解除・ごみ箱からの復元で食い違わず、裏の処理も要らない。

## 旧版の判定

`db/revisions.superseded_ids()`（再帰 CTE）: 改訂の鎖の先に、ごみ箱でない文書があるもの。先頭がごみ箱に入れば 1 つ前が今の版に戻る（R9）。

## 検索

- Qdrant の payload は、旧版の `document_ids` を残し、`kb_ids` から外す（`ingest/index.live_refs`）。文書を指定しない検索は `kb_ids` で絞るので当たらない。
- 文書を指定した検索は `document_ids` だけで絞る（`search/query.build_filter`）。指定された ID は `resolve_scope` が読めるものに絞っており、`_hydrate` も DB で確かめ直すので、権限は緩まない。
- payload の同期（`QdrantPayloadSync.sync`）は、渡された内容の前の版もたどって合わせる。呼び出し側（削除・復元・フォルダの操作）は変えない。
- `SearchResult.old_versions` に、結果に出た文書の旧版を入れ、`op_search` がモデルへの注意とステップの記録に使う（R8）。

## 比較（`revisions/diff.py`、純関数）

- 章の突き合わせは既存の `agent/domain/compare`。章の中は文（行と「。」）を単位に、同じ文を除いてから似た文をつなぐ。
- 文の中の違いは、数字・英単語・仮名漢字の 1 字を単位に求める。
- 過去の回答は、引用した箇所の文（回答のときのスナップショット）が今の版のどこかに同じ文であるかだけを見る。回答の文は読まない。

## API（`revisions/router.py`）

| エンドポイント | 中身 |
|---|---|
| `GET /v1/documents/{id}/changes?against=` | 変更点と、古い版を引用した回答の件数。`against` を省けば登録済みの前の版 |
| `PUT` / `DELETE /v1/documents/{id}/previous` | 改訂の登録・解除 |
| `GET /v1/revision-candidates?kb_id=` | 改訂の候補 |
| `POST /v1/documents/{id}/not-revision` | 候補から外す |
| `GET /v1/threads/{id}/revised-answers` | 引用した箇所が改訂で変わった自分の回答 |

`DocumentOut` に `previous`・`next` を足す。
