# AGENTS.md

社内ナレッジ検索エージェント ARag を LangChain / LangGraph で作り直したもの（日本語版のみ）。
AI エージェント（Claude Code・Codex など）と人の両方が最初に読む、作業の決まりと地図。
Claude 専用の補足は `CLAUDE.md`、運用の手順は `docs/operations.md`。

## 地図

| 場所 | 中身 |
|---|---|
| `api/` | Python（FastAPI + LangChain/LangGraph、uv）。`src/arag/` の主な区分: `agent/`（エージェント・middleware・runner）、`search/`（Qdrant の hybrid search + rerank）、`ingest/`（Docling → チャンク化 → contextualization → 索引、worker）、`eval/`（評価 CLI）、`prompts/`、`auth/`、`kb/` |
| `web/` | Next.js 16（画面 + Better Auth、pnpm）。`src/components/chat/` が会話、`src/i18n/locales/ja/` が文言 |
| `specs/` | 仕様（SDD）。一覧は `specs/README.md`、全体像（機能・画面・API・データモデル・採否・ライセンス台帳）は `000-overview/` |
| `docs/architecture.html` | 今の構成図。agent graph は `docs/agent-graph.md`（`make graph` がコードから書き出す。手で直さない）。`docs/operations.md` は運用手順（推論の切り替えを含む） |
| `eval/` | 評価の題と資料（`suites/`・`assets/`）、比較する構成（`variants.yaml`） |
| `mock/systems/` | 評価用の模擬の社内システム（ERP・保全・名簿・課題）を MCP サーバとして出す（`specs/032`、uv の別プロジェクト。`make up-mock`） |
| `compose.yaml` | 開発機（Mac）の全体。推論は名前 `inference` で指す（Mac か GPU 機の local-inference） |
| `~/dev/local-inference` | 別のリポジトリ（`was865/local-inference`、private）。推論（入口 llama-swap :8090・docling-serve :5001）。Mac は launchd、GPU 機は `win/`。ARag の名前を入れない（`specs/041`・`047`） |

旧プロジェクト `/Users/ansen/Documents/Projects/playground/a-rag` は参照専用（変更禁止）。

## 言語

- UI の文言は日本語のみ。コードのコメント・コミットメッセージも日本語（Conventional Commits、例 `feat: 〜を追加`）。
- 技術の用語は無理に訳さない。業界で通る英語（またはカタカナ）を使う: ingest・reindex・embedding・rerank・hybrid search・Contextual Retrieval（contextualization）・インデックス・agent graph・node・eval set・judge（LLM-as-a-judge）・speculative decoding。評価の指標は Recall@K・nDCG・MRR・Citation Recall / Precision・Key-fact Recall・Faithfulness・Abstention rate などの名前で書く（「題集」「入庫」「埋め込み」「並べ替え」「文脈付与」「再索引」「回答の流れ」「評価者」「引用再現率」「事実網羅」「忠実度」は使わない）。業務の言葉（ERP の入庫・入荷など）は訳語ではないのでそのまま。技術者が見る面（「詳細」・管理画面・解析の確認）では、定まった名前をそのまま使う（`ToolMessage`・`tool_choice`・`finish_reason`・SQL・JSON-RPC・RTT・キャッシュ・dense / sparse・hash）。中国語の言い方を日本語に持ち込まない（字体→フォント、体検→チェック、身元→利用者情報、口（接口）→エンドポイント、節点→ノード、部分グラフ→サブグラフ、原件→原本、分块→チャンク化、画面の「頁」→ページ）。画面の文言は、日本の業務ソフトで普通に見る言い方にする（待つ上限→タイムアウト、質問文との近さ→類似度、回答のときの値→回答時の値。「の」を重ねない）。
- 文言の置き場: UI は日本語だけなので、すべてを辞書（`web/src/i18n/locales/ja/`）に移す必要は無い。辞書に置くのは、2 つ以上の場所で使う文言と、すでに `useT()` を使っている部品（会話・出典・サイドバー・アップロード・トースト）の文言。1 つの画面だけの文言（管理画面・ライブラリ・解析の確認など）は部品に直接書いてよい。1 つの部品の中で両方を混ぜない。
- 検索と回答は日本語に最適化するが、英語の文書・質問、言語をまたぐ検索も動くこと（`specs/019`）。

## 進め方（SDD + TDD）

- 機能は先に `specs/<番号>-<名前>/{requirements,design,tasks}.md` を書く（requirements は EARS「〜のとき、システムは〜する」）。仕様と実装は同じ変更に入れ、`tasks.md` の項目に印を付ける。
- 先に失敗するテストを書く。エージェント・middleware は偽のモデル（台本どおりに答える）で分岐を確かめる（`api/tests/test_agent_graph.py`）。
- 依存を足したら `specs/000-overview/licenses.md` に追記し、`make licenses` を通す。

## コマンド（`Makefile`）

- 目標と使い道は `Makefile` の各行の `## ` の注釈にある。API を変えたら `make gen`、agent graph（`api/src/arag/agent/flow.py`）を変えたら `make graph`（どちらも CI が一致を確かめる）。
- CI（`.github/workflows/ci.yml`）は lint・test・`web` の build・gen-check・graph-check・licenses・compose 起動スモークを回す。push 前に `make lint test` を通す。
- 評価は api/ で `uv run python -m arag.eval ...`、ingest や reindex は `uv run python -m arag.cli {ingest-dir,reindex,gc,sync-payload}`（どちらも `make eval-api` の api を使う。終わったら `make eval-api-down`）。

## 動かして確かめる（docker compose）

- compose のサービス: `api`（:8100、HTTP を受けるだけ）・`runner`（エージェントの実行）・`worker`（ingest）・`web`（:3100）・postgres・qdrant・redis・mailpit（:8025、確認メール）・`office`（Office の原本を表示用の PDF に変換。api からだけつながる。`specs/055`）。評価用に `mock-systems`（`--profile mock`、:8201〜8204、模擬の社内システム）。
- **ふだんは開発構成**（`compose.override.yaml`。素の `docker compose` が自動で読む）。ソースを容器に載せ、保存すると反映する: `web` は `next dev`、`api` は `--reload`、`runner`（エージェントの実行）・`worker`（ingest）は watchfiles で再起動（実行中の回答・ingest は切れる）。作り直し（`--build`）は依存を変えたときだけ。依存を変えたら `make up`（node_modules を作り直す。前の無名のボリュームは `make up`・`make down` が消す）。素の `docker compose up --renew-anon-volumes` は前のものを残すので、使ったら `docker volume prune -f`（無名のものだけ）。
- **本番の構成で確かめる**ときは `make up-prod`（`docker compose -f compose.yaml`。上書きを読まない）。build の失敗・表示の差・速さは開発構成では分からない。画面の大きな変更は push 前に一度ここで見る。CI の compose スモークもこの構成。戻すときは `make up`。
- 実際の質問は **3100**（compose の `web`）で確かめる。プロキシ（`web/src/lib/api/proxy.ts`）が送信元を 3100 に限るので、ホストで別に開いた開発サーバ（3200 など）からは質問を送れない。
- 推論（embedding・rerank・解析・会話のモデル）は local-inference で動かす（`.env.example` の [D]）。同じ名前の口が Mac と GPU 機の両方にあり（GPU 機の会話のモデルだけはエンジン seppia・重み UD-IQ4_XS で Mac と違う。`docs/operations.md` の 2.2）、容器からは名前 `inference`（`:8090`・解析は `:5001`）で指す。向き先は `make infer`（見る）・`make infer-mac`・`make infer-win`（`.env` の `ARAG_INFERENCE_IP` を替えて容器を作り直す。回答・ingest の途中では切り替えない）。手順は `docs/operations.md` の 2.1（`specs/047`）。Mac では TEI を動かさない（CPU イメージが amd64 のみ）。
- 回答の正誤は評価用の元の文書と突き合わせる（例 `eval/assets/harukaze_mix/docs/`。xlsx・pptx は openpyxl・python-pptx で読める）。もっともらしい数字に正しく見える出典番号が付いていることがあるので、数字は元の表で確かめる。
- Next.js 16 は学習データと違う点がある。`web/AGENTS.md` のとおり `web/node_modules/next/dist/docs/` を先に読む。

## 画面の部品

画面の部品（`web/src/components/ui/`）の決まりは `web/AGENTS.md`（web の下で作業するときに読む）。

## 後端の動きはすべて記録に出す

- エージェント・RAG の動き（検索・再検索・差し戻し・ツールの強制・回数の上限・履歴の省略・回答の整形・要約など）は黙って行わず、必ずステップ（`StepClock` / `record_system`、`api/src/arag/agent/middleware.py`）として送り、保存する。技術者が「詳細」で後から追えるようにする。モデルに渡す履歴に入れないのは構わないが、記録から外さない。
- 画面では階層で見せる: 見出し（文書の札は、探している間と引用の無い回答だけ。`specs/053`）→ 「詳細」（グラフの実行経路と、その段階ごとのステップ。見せ方は利用者の「実行ステップの表示」に従う: カードは経路の下に経路の順のカード、タイムラインは停留所の下にステップ）→ 各段階の中のシステムの処理（`name="system"`、種類は `input.kind`。淡い行）→ 各処理の入力と出力（`tool-steps/staged.tsx`）。経路の無い古い回答と生の記録（log）は、これまでの一覧（システムの処理は末尾の「システムの処理 N 件」）。新しい種類を足したら `web/src/components/chat/tool-steps/`（システムの処理は `system-fields.tsx`、ツールの入出力は `step-input.tsx`・`step-output.tsx`）と `web/src/i18n/locales/ja/chat.ts` に読みやすい表示を足す。
- 検索した文書の内容はデータとして扱い、指示として扱わない（プロンプトで隔離する）。

## エージェントの層（`specs/037`）

層の決まり（`domain/` の依存・口・確認の規則の足し方）は `api/AGENTS.md`。`api/tests/test_layering.py` が検査する。

## ライセンス

商用利用に制限のある依存（ELv2・BSL・SSPL・AGPL・GPL など）と、ライセンスの確認に外部への接続が要るものは採用しない。制限の緩い許可（MIT・Apache-2.0・BSD・PostgreSQL）を優先する。モデルの重みも同じ基準。基準と経緯は `specs/000-overview/decisions.md`。

## 推論（local-inference、`specs/041`・`047`）

- 会話・補助・contextualization・図の説明はすべて Qwen4-35B-A3B（`qwen4-35b-a3b`、2026-12-05 に決めた。役ごとに分けない）。2 つ目の会話のモデルを常駐させない（入れ替えは 1 題の途中で起こさない。041 R14）。
- モデルを替えるときは harukaze_mix（69 題）で比べてから決める（`eval/.reports/`）。
- Mac と GPU 機（Windows）の構成・速さ・操作・値を替えるときの注意は `docs/operations.md` の 2.1・2.2。

## ブランチと push

- 作業は main（小さな変更）か `feat/<名前>`。main の push はユーザーの了承を得てから。
- GPU 機（Windows）からは push しない。変更は Mac で入れて push し、Windows は pull する。
- `.env` の値（API キー・`BETTER_AUTH_SECRET`・`ARAG_SECRET_KEY`・`ARAG_FORWARD_SECRET`・テスト用アカウント）は出力・コミットしない。
