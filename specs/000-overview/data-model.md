# 000 データモデル

## 1. 所有の境界

| 所有者 | 保存先 | 中身 | マイグレーション |
|---|---|---|---|
| Next.js（Better Auth） | Postgres スキーマ `auth` | ユーザー・セッション・アカウント（パスワードハッシュ）・検証トークン・JWKS | Better Auth CLI（`@better-auth/cli migrate`） |
| Python | Postgres スキーマ `app` | KB・文書・チャンク・ジョブ・スレッド・メッセージ・引用・フィードバック・run・監査・LLM 設定 | Alembic |
| Python（LangGraph） | Postgres スキーマ `lg` | checkpoint（`checkpoints` / `checkpoint_blobs` / `checkpoint_writes` / `checkpoint_migrations`） | `PostgresSaver.setup()` |
| Python | Qdrant | 子チャンクのベクトル（dense + BM25 sparse）と絞り込み用 payload | 起動時に collection を冪等作成 |
| Python | Redis | run イベントストリーム・取消フラグ・ingest ジョブキュー・レート制限 | — |
| Python | ファイルストレージ（ローカルボリューム / S3 互換） | 原本・解析成果物（Markdown・画像・レイアウト JSON） | — |

- 旧版は web（drizzle）が users / threads / messages / citations を持ち、rag（Alembic）が documents を持つ二重構造だった。新版は **Next は認証表のみ**、他はすべて Python（handoff 第 1 節）。
- スキーマをまたぐ外部キーは張らない（`user_id` は Better Auth の `user.id` を文字列で保持）。ユーザー削除の代わりに無効化（BAN）を使うため、孤児行は生じない運用とする。

## 2. Better Auth（`auth` スキーマ、Next 所有）

Better Auth 標準表 + 追加列。

| 表 | 主な列 | 備考 |
|---|---|---|
| `user` | id, email, emailVerified, name, image, createdAt, updatedAt, **role**（owner/admin/member）, **banned**, banReason, banExpires | role・ban は admin プラグイン |
| `session` | id, userId, token, expiresAt, ipAddress, userAgent, createdAt, updatedAt | セッション一覧 UI に使う |
| `account` | id, userId, providerId, accountId, password(hash), … | |
| `verification` | id, identifier, value, expiresAt | メール検証・パスワード再設定 |
| `jwks` | id, publicKey, privateKey, createdAt | jwt プラグイン（Python 検証用） |

旧版との対応: `users.first_name / initials / org` は表示用の派生値なので保存しない（name から算出、組織名は設定値）。`users.disabled_at` → `banned`。`users.onboarded_at` は後続。`session_tokens`（自前 jti 失効表）→ `session`。`auth_tokens` → `verification`。

## 3. Python（`app` スキーマ）

### 3.1 ナレッジベースと文書（内容のハッシュで持つ）

```
knowledge_bases 1─* documents *─1 contents 1─* sections 1─* chunks
       │                │                 └─* ingest_jobs
       └─* folders ─────┘(folder_id)
```

| 表 | 列 | 備考 |
|---|---|---|
| `knowledge_bases` | id, **kind**（personal / org）, owner_user_id（personal のみ）, name, status（active / archived）, deleted_at, deleted_by, created_at | 個人のナレッジベースは利用者ごとに 1 つ。共有のもの（org）を見られる人は `kb_shares` で決める |
| `kb_shares` | id, kb_id, subject_type（everyone / department / user）, subject_id, role, created_by, created_at | 共有リスト（024）。UNIQUE(kb_id, subject_type, subject_id) |
| `departments` | id, name, created_at | 部門（024） |
| `department_members` | department_id, user_id, role | 部門の所属と部門管理者 |
| `folders` | id, kb_id, parent_id, name, deleted_at, deleted_by, created_at | 表示専用のツリー。検索に影響しない |
| `contents` | **content_hash**（PK, sha256）, mime, ext, size, page_count, status, error, ref_count, parser, chunker_version, embed_model, sparse_version, parse_warnings, indexed_at, created_at | 同じ内容は 1 回だけ解析する。版の列は reindex の判定に使う |
| `documents` | id, kb_id, content_hash, folder_id, filename, uploaded_by, deleted_at, deleted_by, superseded_by, superseded_at, not_revision, created_at | UNIQUE(kb_id, content_hash)・UNIQUE(superseded_by)。引用・URL の識別子。`superseded_by` は改訂版（新しい側）を指す（057） |
| `sections` | id, content_hash, ordinal, heading_path, level, page_start, page_end, text, token_len | 親チャンク（章・節）。`read_section`・`get_outline`・出典の表示に使う |
| `chunks` | id, content_hash, section_id, ordinal, block_type, heading_path, page_start, page_end, text, **context**, context_source, token_len, boxes(jsonb), asset | 子チャンク。`boxes` はページの中の枠（原本の印）、`asset` は図の原図の名前（044） |
| `ingest_jobs` | id, content_hash, status, stage, progress, stage_detail, error, error_detail, attempts, run_after, locked_by, heartbeat_at, cancel_requested, usage(jsonb), created_at, started_at, finished_at | ingest のキューの本体 |

削除と GC: 文書・フォルダ・KB は `deleted_at` で論理削除 → 30 日後にワーカーが物理削除し、`contents.ref_count` が 0 になった実体（ファイル・行・Qdrant 点）を GC。

### 3.2 対話

| 表 | 列 | 備考 |
|---|---|---|
| `threads` | id, user_id, title, pinned, visibility（private / org / public）, share_token, created_at, updated_at | LangGraph の `thread_id` と同じ値。共有は 008 |
| `messages` | id, thread_id, ordinal, query, answer_text, status, model_id, tokens_in, tokens_out, duration_ms, steps(jsonb), sources(jsonb), citation_map(jsonb), no_answer_reason, request(jsonb), suggestions(jsonb), checkpoint_id, run_id, created_at | 1 ターン = 1 行。`steps` は実行の記録、`request` は送ったときの設定（画像・モードを含む）。`checkpoint_id` は分岐（再生成・質問の編集）の起点 |
| `citations` | id, message_id, ordinal(n), document_id, chunk_id, section_id, document_title, heading_path, snippet, block_type, page, score | 旧版と同じ。文書削除後も表示できるようスナップショットを保持 |
| `message_feedback` | id, message_id, user_id, rating（up / down）, reason_tags(jsonb), comment, trace_id, status（open / resolved）, resolved_by, resolved_at, created_at, updated_at | 評価と技術者への報告（028） |
| `runs` | id, thread_id, message_id, user_id, status（queued / running / completed / failed / cancelled）, request(jsonb), model_id, locked_by, heartbeat_at, error_code, error, created_at, started_at, finished_at | run のキューの本体で、再接続にも使う。イベントは Redis Stream |

**checkpoint と `messages` の関係**: LangGraph の checkpoint が**エージェント状態の正**（再開・分岐・interrupt に使う）。`messages` / `citations` は一覧・履歴表示・分析のための**確定済みビュー**で、run 完了時に 1 トランザクションで書く。履歴表示で checkpoint を読む必要は無い。

### 3.3 運用・管理

| 表 | 列 | 備考 |
|---|---|---|
| `audit_logs` | id, ts, actor_id, actor_email, action, resource_type, resource_id, result, ip, request_id, detail(jsonb) | 追記専用（011）。Next の側で起きたことは `POST /v1/admin/audit` で書く |
| `llm_credentials` | id, provider, label, secret_enc, key_hint, base_url, created_by, created_at, updated_at | モデルの接続（013）。API キーは暗号化し、画面には末尾だけを出す |
| `llm_models` | id, label, model, credential_id, kwargs(jsonb), tags(jsonb), enabled, position, created_at, updated_at | 会話で選べるモデル。`.env` の `ARAG_CHAT_MODELS` より前に並び、使える先頭が既定になる |
| `mcp_servers` | id, name, label, description, url, auth_kind（none / identity / bearer）, secret_enc, enabled, timeout_sec, checked_at, check_error, created_by, created_at, updated_at | 社内システム（032） |
| `mcp_server_shares` | server_id, subject_type（everyone / department）, subject_id | 使える範囲 |
| `mcp_tools` | server_id, name, description, input_schema(jsonb), read_only, enabled, fetched_at, def_hash, side_effect（read / write）, approved_hash, approved_description, approved_input_schema, approved_read_only, approved_by, approved_at, model_description | ツールの今の定義と、審査した定義（038）。有効で、読み取りで、審査済みのものだけを使う |

月ごとのトークンは表を持たず、`messages` を集計して上限と比べる。

## 4. Qdrant

collection `chunks`（embedding モデルを切り替えるときは `chunks__<model>` を並行作成して alias で切替）:

| 項目 | 内容 |
|---|---|
| point id | `chunks.id` |
| named vector `dense` | bge-m3（1024 次元, cosine）／比較候補 ruri-v3-310m（768 次元） |
| sparse vector `bm25` | Sudachi（モード C + 正規化形）で分かち書きした語の出現数、`modifier: idf` |
| payload | content_hash, section_id, document_ids[]（参照中の文書）, kb_ids[]（参照中のナレッジベース）, block_type, page_start, heading_path |
| payload index | content_hash, kb_ids, document_ids, block_type（keyword） |

- 旧版は検索時に SQL で可視 KB の content_hash 一覧を解決して渡していた。新版は payload に `kb_ids` / `document_ids` を持たせ、**文書の追加・移管・削除のたびに set_payload で更新**する（Qdrant フィルタで完結し、KB が大きくても検索リクエストが肥大しない）。整合性はワーカーの定期照合で担保する。
- 可視性の最終判定は必ず Python 側でも行う（payload は高速化のための複製であり権限の正ではない）。

## 5. Redis

| キー | 型 | 用途 | TTL |
|---|---|---|---|
| `run:{run_id}:events` | Stream | SSE 中継（entry id = `Last-Event-ID`） | 完了後 1 時間 |
| `run:{run_id}:cancel` | String | 取消フラグ | 1 時間 |
| `ingest:job:{id}` | Pub/Sub | ingest 進捗の通知（キュー本体は Postgres の `ingest_jobs`） | — |
| `rl:runs:{user_id}:{分}` | String | 1 分あたりの質問の数 | 窓の長さ |
| `arag:mcp:health:{name}` | String | 社内システムの接続の状態 | 30 秒 |

## 6. ファイルストレージ

```
<root>/contents/<hash[0:2]>/<hash>/
  original.<ext>         原本
  docling.json           Docling の DoclingDocument（再チャンク用に保存）
  rendered.md            プレビュー用 Markdown
  parse_report.json      解析の記録と警告（specs/030）
  preview.v1.pdf         Office の原本を変換した表示用の PDF（初回の表示で作る。specs/055）
  assets/                抽出画像
```

`docling.json` を保存しておくことで、チャンク戦略や contextualization を変えたときに**再解析なしで reindex**できる。
