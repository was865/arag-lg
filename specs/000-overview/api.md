# 000 API 一覧

## 1. 全体の流れ

```
ブラウザ ──(同一オリジン Cookie)──▶ Next.js 16
   │                                 ├ /api/auth/*        Better Auth（Next が直接処理）
   │                                 └ /api/v1/*          Python へのプロキシ（Route Handler）
   │                                        │  Authorization: Bearer <Better Auth 発行 JWT>
   │                                        │  X-Request-Id 付与・SSE はそのまま流す
   │                                        ▼
   │                                 FastAPI（/v1/*）── Postgres / Qdrant / Redis / 推論
```

- ブラウザが Python を直接叩くことはない（Cookie・CORS・CSRF を Next に集約）。Next の `/api/v1/[...path]` は**認証付きの透過プロキシ**で、リクエスト・レスポンスともに中身を解釈しない（multipart と SSE をストリームのまま通す）。
- Python は JWT（EdDSA）を Better Auth の JWKS で検証し、`sub`（ユーザー ID）・`role`（owner/admin/member）・`email_verified` を使う。
- 型: FastAPI の OpenAPI → `openapi-typescript` で `web/src/lib/api/schema.d.ts` を生成、`openapi-fetch` で呼ぶ。手書き `rag-client.ts` は作らない。
- SSE のイベントは pydantic で定義して OpenAPI に出し、`web` の型を生成する（一致は CI の gen-check が確かめる）。
- 表記: パスは Python 側（`/v1/...`）。ブラウザからは `/api/v1/...`。権限は `user`（ログイン済み）/ `verified`（メール検証済み）/ `kb:read|write`（KB 権限）/ `admin`（owner または admin）。

## 2. Next.js が持つ API（Better Auth）

Better Auth の標準エンドポイントを `/api/auth/*` にそのまま公開する（自前のルートは 3 節）。

| 用途 | エンドポイント（Better Auth 標準） | 旧版 |
|---|---|---|
| 登録 / ログイン / ログアウト | `POST /sign-up/email`, `POST /sign-in/email`, `POST /sign-out` | `auth/{register,login,logout}` |
| 現在のセッション | `GET /get-session` | `auth/me` |
| メール検証・再送 | `GET /verify-email`, `POST /send-verification-email` | `auth/email/{verify,resend}` |
| パスワード忘れ・再設定・変更 | `POST /request-password-reset`, `POST /reset-password`, `POST /change-password` | `auth/password/*` |
| セッション一覧・個別失効・他端末失効・全失効 | `GET /list-sessions`, `POST /revoke-session`, `POST /revoke-other-sessions`, `POST /revoke-sessions` | `auth/sessions*`, `auth/revoke-all` |
| 表示名変更 | `POST /update-user` | `account/name` |
| Python 用 JWT・公開鍵 | `GET /token`, `GET /jwks` | （旧版は自前 JWT） |
| 管理: 一覧・役割・停止 | admin プラグイン。ブラウザからは呼べず、`/api/admin/members` がサーバの中で呼ぶ（3 節） | `admin/members/*` |

メールの送信は Better Auth の hook から SMTP（開発時は Mailpit）。操作ごとの回数制限は Better Auth の `rateLimit`（`web/src/lib/auth/server.ts`）。

## 3. Next.js の自前のルート

| メソッド・パス | 説明 | 権限 |
|---|---|---|
| `GET /api/healthz` | Next の生存確認 | なし |
| `GET /api/people` | 人の検索と名前の解決（共有や部門で人を選ぶため。停止中の人は出さない。024） | user |
| `GET・POST /api/admin/members` ・ `PATCH /api/admin/members/{id}` | メンバーの一覧と招待・役割の変更・停止など（010）。Better Auth の `/admin/*` はブラウザから直接呼べない | admin |

## 4. Python（FastAPI）が持つ API

型の正は `api/openapi.json`（`make gen` が書き出す）。ここは入口の一覧。「文書を読める人」などの判定は `api/src/arag/kb/permissions.py`。

### 4.1 健康状態

| メソッド・パス | 説明 | 権限 |
|---|---|---|
| `GET /healthz` | 生存確認 | なし |
| `GET /readyz` | Postgres・Qdrant・Redis・embedding・rerank・解析・会話のモデルの状態。会話のモデルが `loading`・`slow` でも 503 にしない | なし |

### 4.2 会話

| メソッド・パス | 説明 | 権限 |
|---|---|---|
| `GET /v1/threads` ・ `POST /v1/threads` | 自分のスレッドの一覧・作成 | user |
| `GET /v1/threads/search` | 題名・質問・回答の本文で探す（022） | user |
| `GET /v1/threads/{thread_id}` | スレッドと全ターン（ステップ・出典・評価） | 所有者 |
| `PATCH /v1/threads/{thread_id}` | 名前・ピン留め・公開範囲（private / org / public。008） | 所有者 |
| `DELETE /v1/threads/{thread_id}` | 削除 | 所有者 |
| `GET /v1/threads/{thread_id}/active-run` | 実行中の run（再読込の後の再接続用） | 所有者 |
| `GET /v1/threads/{thread_id}/messages/{message_id}/image` | 質問に添えた画像（017） | 所有者 |
| `GET /v1/shared/{token}` | 共有されたスレッド（008） | 公開範囲による |
| `POST /v1/runs` | 新しいスレッドを作って質問する | verified |
| `POST /v1/threads/{thread_id}/runs` | 質問を送って run を始める。本文は下の表 | 所有者・verified |
| `GET /v1/runs/{run_id}/stream` | SSE。`Last-Event-ID`（Redis Stream の entry id）から再開 | run の所有者 |
| `POST /v1/runs/{run_id}/cancel` | 取消の要求 | run の所有者 |
| `PUT /v1/messages/{message_id}/feedback` | 評価・理由・コメント | 所有者 |
| `POST /v1/messages/{message_id}/records/{section_id}/refresh` | 出典の社内システムの記録を、同じ引数で呼び直す（回答の文は変えない。033 R17） | 所有者 |
| `GET /v1/systems/status` | 使える社内システムと接続の状態（033 R19） | user |
| `GET /v1/models` | 選べるモデル（`available` つき） | user |

run の本文: `query`、`model_id`、`mode`（`guided` / `deep`）、`kb_ids`、`document_ids`（50 まで）、`include_archived`、`agent_cfg`、`image`、`from_message_id`（そのターン以降を捨てて分岐 = 再生成・質問の編集）、`redo_of`（深く調べるの勧めから調べ直す元。039 R32）、`confirm_partial`（今月の残りの分で深く調べる。039 R15）。
1 分あたりの数（`ARAG_RATE_LIMIT_RUNS_PER_MIN`）と月ごとのトークンの上限を超えると 429。

**SSE のイベント**: 定義は `api/src/arag/agent/events.py`。OpenAPI に出し、`web` の型を生成する。

| `type` | 中身 |
|---|---|
| `run.queued` | 深く調べるの実行が空きを待っている（`position`） |
| `run.started` | `run_id`・`thread_id`・`message_id`・`model_id` |
| `step` | 1 つのステップ（ツール・システムの処理。`steps.py`） |
| `answer.delta` ・ `answer.reset` | 回答の本文の続き・書き直しのための取り消し |
| `sources` | 出典と引用の対応（`sources`・`citation_map`） |
| `run.completed` | 確定した回答・出典・トークン・所要時間・`no_answer_reason`・`deep_offer`・`followups_pending` |
| `followups` | 続けて聞く質問の候補。`followups_pending` のとき、完了の後に届いて閉じる（028 T24） |
| `run.failed` ・ `run.cancelled` | 失敗（`code`・`message`）・取消 |

### 4.3 ナレッジベース・フォルダ

| メソッド・パス | 説明 | 権限 |
|---|---|---|
| `GET /v1/kbs` | 見られるナレッジベース（書き込みの可否・文書数つき） | user |
| `POST /v1/kbs` | 共有のナレッジベースを作る | admin・部門管理者（自分の部門向け） |
| `PATCH /v1/kbs/{kb_id}` | 名前の変更 | 管理できる人・本人（マイ文書） |
| `POST /v1/kbs/{kb_id}/archive` ・ `POST /v1/kbs/{kb_id}/unarchive` | アーカイブの切り替え | 管理できる人 |
| `DELETE /v1/kbs/{kb_id}` ・ `POST /v1/kbs/{kb_id}/restore` | ごみ箱へ・復元 | 管理できる人 |
| `GET /v1/kbs/{kb_id}/shares` ・ `PUT /v1/kbs/{kb_id}/shares` | 共有リスト（全員・部門・個人）の取得・置き換え（024） | 読める人 / 管理できる人 |
| `GET /v1/kbs/{kb_id}/folders` ・ `POST /v1/kbs/{kb_id}/folders` | フォルダの一覧・作成 | 読める人 / 書ける人 |
| `PATCH /v1/folders/{folder_id}` | 名前の変更・移動 | 書ける人 |
| `DELETE /v1/folders/{folder_id}` ・ `POST /v1/folders/{folder_id}/restore` | ごみ箱へ（配下も）・復元 | 書ける人 |
| `DELETE /v1/folders/{folder_id}/purge` | 配下ごと完全に削除 | 文書の完全削除と同じ |

### 4.4 文書・アップロード

| メソッド・パス | 説明 | 権限 |
|---|---|---|
| `POST /v1/kbs/{kb_id}/uploads` | multipart で 1 つ以上のファイル（相対パスつき可）。内容ハッシュで重複を判定 | 書ける人・verified |
| `GET /v1/jobs/events` | 複数のジョブの進み具合を 1 本の SSE で | user |
| `GET /v1/jobs/{job_id}` ・ `POST /v1/jobs/{job_id}/retry` ・ `POST /v1/jobs/{job_id}/cancel` | 状態・再試行・取消 | 文書による |
| `GET /v1/documents` | 一覧（ナレッジベース・フォルダ・状態で絞る） | 読める人 |
| `GET /v1/documents/stats` ・ `GET /v1/documents/overview` | 件数など・ナレッジベースの概要（023） | user |
| `GET /v1/documents/{doc_id}` ・ `PATCH /v1/documents/{doc_id}` | 情報・名前の変更とフォルダの移動 | 読める人 / 書ける人 |
| `POST /v1/documents/bulk-move` ・ `POST /v1/documents/bulk-delete` | 一括の移動・一括でごみ箱へ（009） | 書ける人 |
| `DELETE /v1/documents/{doc_id}` ・ `POST /v1/documents/{doc_id}/restore` | ごみ箱へ・復元 | 書ける人 |
| `DELETE /v1/documents/{doc_id}/purge` | 完全削除（管理できる人はいつでも、アップロードした本人は 24 時間以内） | 左のとおり |
| `GET /v1/documents/{doc_id}/original` | 原本のファイル（Range 対応） | 読める人 |
| `GET /v1/documents/{doc_id}/preview` | Office の原本を PDF に変換した表示用のファイル（初回に変換して保存。055） | 読める人 |
| `GET /v1/documents/{doc_id}/rendered` | 解析した Markdown | 読める人 |
| `GET /v1/documents/{doc_id}/outline` ・ `GET /v1/documents/{doc_id}/sections` ・ `GET /v1/documents/{doc_id}/sections/{section_id}` | 目次・章の本文 | 読める人 |
| `GET /v1/documents/{doc_id}/chunks` | チャンクの一覧 | 読める人 |
| `GET /v1/documents/{doc_id}/passages/{item_id}` | 引用した箇所のページと枠（053） | 読める人 |
| `GET /v1/documents/{doc_id}/assets/{name}` | 抜き出した画像 | 読める人 |
| `GET /v1/documents/{doc_id}/parse-report` | 解析の記録と警告（030） | 読める人 |
| `GET /v1/documents/{doc_id}/docling` | Docling の JSON（030 R4） | admin |
| `GET /v1/documents/{doc_id}/changes` | 前の版（`against` で指定も可）からの変更点（057） | 読める人 |
| `PUT /v1/documents/{doc_id}/previous` ・ `DELETE /v1/documents/{doc_id}/previous` | 改訂の登録・解除（057） | 書ける人 |
| `GET /v1/revision-candidates` ・ `POST /v1/documents/{doc_id}/not-revision` | ファイル名から見た改訂の候補・候補に出さない（057） | 書ける人 |
| `GET /v1/threads/{thread_id}/revised-answers` | 引用した箇所が改訂で変わった自分の回答（057） | 本人 |
| `GET /v1/trash` | 自分が復元できるもの | user |

### 4.5 部門

| メソッド・パス | 説明 | 権限 |
|---|---|---|
| `GET /v1/departments` ・ `GET /v1/departments/{dept_id}/members` | 部門の一覧・所属の一覧 | user |
| `POST /v1/departments` ・ `PATCH /v1/departments/{dept_id}` ・ `DELETE /v1/departments/{dept_id}` | 作成・名前の変更・削除 | admin |
| `PUT /v1/departments/{dept_id}/members/{user_id}` ・ `DELETE /v1/departments/{dept_id}/members/{user_id}` | 所属の追加と役割・削除 | admin・部門管理者（メンバーだけ） |

### 4.6 検索（評価・診断用）

| メソッド・パス | 説明 | 権限 |
|---|---|---|
| `POST /v1/search` | hybrid search + rerank の結果をそのまま返す（エージェントのツールと同じ関数） | admin |

### 4.7 管理

権限はすべて admin（owner を含む）。

| メソッド・パス | 説明 | 仕様 |
|---|---|---|
| `GET /v1/admin/analytics` | 利用状況・回答できなかった質問 | 012 |
| `GET /v1/admin/audit` ・ `POST /v1/admin/audit` | 監査ログの一覧・Next の側で起きたことの記録 | 011 |
| `GET /v1/admin/feedback` ・ `GET /v1/admin/feedback/{feedback_id}` | 報告の一覧・ターンの全記録 | 028 |
| `POST /v1/admin/feedback/{feedback_id}/resolve` ・ `POST /v1/admin/feedback/{feedback_id}/reopen` | 対応済みにする・戻す | 028 |
| `GET /v1/admin/llm` | 接続とモデルの一覧 | 013 |
| `POST /v1/admin/llm/credentials` ・ `PATCH /v1/admin/llm/credentials/{cred_id}` ・ `DELETE /v1/admin/llm/credentials/{cred_id}` | 接続（API キーは暗号化して保存し、末尾だけ返す） | 013 |
| `POST /v1/admin/llm/models` ・ `PATCH /v1/admin/llm/models/{model_id}` ・ `DELETE /v1/admin/llm/models/{model_id}` | モデル | 013 |
| `PUT /v1/admin/llm/models/order` ・ `POST /v1/admin/llm/models/{model_id}/test` | 並び順（使える先頭が既定）・接続の確認 | 013 |
| `GET /v1/admin/mcp-servers` ・ `POST /v1/admin/mcp-servers` ・ `PATCH /v1/admin/mcp-servers/{server_id}` ・ `DELETE /v1/admin/mcp-servers/{server_id}` | 社内システムの登録 | 032 |
| `POST /v1/admin/mcp-servers/{server_id}/refresh` ・ `PUT /v1/admin/mcp-servers/{server_id}/shares` ・ `GET /v1/admin/mcp-servers/{server_id}/stats` | ツールの取り直し・使える範囲・呼び出しの集計 | 032・033 |
| `PUT /v1/admin/mcp-servers/{server_id}/tools` ・ `POST /v1/admin/mcp-servers/{server_id}/tools/review` | ツールの有効・無効・定義の審査 | 038 |
| `GET /v1/admin/users/{user_id}/access` | その人が見られる共有のナレッジベースと理由 | 024 |
