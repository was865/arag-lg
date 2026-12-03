# 040 — 設計

## 表（移行）

| 表 / 列 | 意味 |
|---|---|
| `document_access(document_id, subject_type, subject_id)` | 文書の絞り込み。`subject_type` は `user` / `department` / `everyone`（`kb_shares` と同じ書き方）。行が無い文書は絞り込み無し |
| `documents.restricted`（bool、既定 false） | 絞り込みの有無（行の有無を毎回数えないための写し。同じトランザクションで更新） |
| `knowledge_bases.external_ok`（bool） | 外部のモデルに送ってよい。既存の行の値は Q1 |
| `llm_models.locality`（`local` / `external`） | 既定 `external`。`.env` の `ARAG_CHAT_MODELS` は既定 `local`（GPU 機の vLLM が主なので） |

## 見えるかの判定（1 か所）

`kb/access.py` に置き、すべての読み出しがこれを使う。

```python
def visible_document_clause(a: Access, kb_ids: list[uuid.UUID]) -> ColumnElement[bool]:
    # KB が読めて、かつ（絞り込みが無いか、絞り込みに当たる）
    return Document.kb_id.in_(kb_ids) & (
        ~Document.restricted
        | exists(select(1).where(DocumentAccess.document_id == Document.id, _subject_match(a)))
    )
```

使う場所: `search/service._hydrate`・`search/scope.resolve_scope`・`agent/adapters/sql_documents.SqlDocumentStore` のすべての問い合わせ・
`kb/router_documents`（表示・ダウンロード・一覧）・出典の表示。

- `api/tests/test_document_access.py`: 絞り込んだ文書が各口から見えない・同じ内容の見える文書だけが出典になる・名前が結果と記録に出ない。
- `test_layering.py` と同じやり方で、`Document` を select する箇所が判定の句を通るかを走査する（例外は一覧に書く）。

## 検索の索引

payload に `acl_keys`（文字列の配列、keyword の索引）を足す。1 つの点（内容ハッシュの子チャンク）について、その内容を持つ生存文書ごとに:

- 絞り込みの無い文書 → `kb:<kb_id>`
- 絞り込みのある文書 → `doc:<document_id>`

filter は `kb_ids` の代わりに `acl_keys MatchAny [kb:<読める KB>…] + [doc:<読める KB の中の、自分に当たる絞り込み文書>…]`。
点はその内容を持つ文書のどれか 1 つでも見えれば候補になり、出典にする文書は `_hydrate` が判定の句で選ぶ（R3）。
自分に当たる絞り込み文書が多いとき（既定 2,000 件超）は `kb:` だけで粗く絞り、`_hydrate` に任せる（候補が減るだけで漏れはしない）。

- `ingest/index.set_refs` に `acl_keys` を足し、`cli.sync_payload` も同じ計算を使う。
- 利用範囲の変更は、API のトランザクションの後に `payload_sync` のジョブ（`ingest_jobs` の種類を 1 つ足す）を入れ、worker が合わせる（R4）。

## 会話の履歴（R5）

- `AgentPolicyMiddleware.awrap_model_call`（039 の `explore` にも同じ middleware を入れる）の手前で、履歴の `ToolMessage.artifact` にある文書 ID を集め、
  今見えないものを含む結果を「（利用できなくなった資料）」に置き換えたコピーをモデルに渡す。`CitationRegistry` の古い番号も外す。
- 記録: `access_revoked`（`input={"count": n}`。文書の名前は出さない）。

## 外部のモデル（R7〜R9）

- `build_context` で、`locality == "external"` なら `Scope` から `external_ok=false` の KB を外す。記録 `external_scope`、完了のイベントに `notice: "external_scope"`。
  画面は回答の上に「外部のモデルのため、N 件のナレッジベースを検索から外しました」。
- worker と補助のモデルも同じ印を見る。

## API と画面

- `GET/PUT /v1/documents/{id}/access`・`PUT /v1/kbs/{id}/documents/access`（一括）・`PATCH /v1/kbs/{id}` に `external_ok`・モデルの目録に `locality`。`make gen`。
- 監査: `document.access.changed`・`kb.external_ok.changed`。
- ライブラリ: 文書の「利用範囲」ダイアログ（`Dialog`）・KB の設定に印・管理画面のモデルに置き場所。
