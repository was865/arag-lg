# 依存ライセンス台帳

新しい依存を加えるたびに 1 行追記する（`docs/handoff.md` 授权原则）。判断の経緯は `decisions.md`。CI のライセンス走査（`pip-licenses` / `pnpm licenses list`）はこの台帳と突き合わせる。

| コンポーネント | 種別 | 版 | ライセンス | 確認日 | 出典 |
|---|---|---|---|---|---|
| langchain / langchain-core | Python | 1.4.9 / 1.7.6 | MIT | 2026-11-08 | https://pypi.org/project/langchain/ |
| langgraph / langgraph-checkpoint-postgres | Python | 1.2.20 / 3.2.0 | MIT | 2026-11-08 | https://pypi.org/project/langgraph/ |
| langgraph-prebuilt / langgraph-checkpoint / langgraph-sdk（langgraph の依存。029 で再確認） | Python | 1.1.1 / 4.3.1 / 0.4.14 | MIT（METADATA の License-Expression・同梱の LICENSE） | 2026-11-14 | https://pypi.org/project/langgraph-prebuilt/ |
| langchain-openai / -anthropic / -deepseek | Python | 1.7.4 / 1.7.10 / 1.1.1 | MIT | 2026-11-08 | https://pypi.org/project/langchain-openai/ |
| qdrant-client | Python | 1.20.0 | Apache-2.0 | 2026-11-08 | https://pypi.org/project/qdrant-client/ |
| docling / docling-core | Python | 2.148.0 / 2.109.0 | MIT | 2026-11-08 | https://github.com/docling-project/docling |
| SudachiPy / SudachiDict-core | Python | 0.7.0 / 20261015 | Apache-2.0 | 2026-11-08 | https://pypi.org/project/SudachiPy/ |
| fastapi / pydantic | Python | 0.162.2 / 2.14.3 | MIT | 2026-11-08 | https://pypi.org/project/fastapi/ |
| sqlalchemy / alembic | Python | 2.1.8 / 1.20.1 | MIT | 2026-11-08 | https://pypi.org/project/SQLAlchemy/ |
| uvicorn / sse-starlette | Python | 0.54.0 / 3.7.0 | BSD-3-Clause | 2026-11-08 | https://pypi.org/project/uvicorn/ |
| redis-py | Python | 8.1.0 | MIT | 2026-11-08 | https://pypi.org/project/redis/ |
| PyJWT（crypto） | Python | 2.15.1 | MIT | 2026-11-09 | https://pypi.org/project/PyJWT/ |
| cryptography | Python | 50.0.2 | Apache-2.0 / BSD-3-Clause | 2026-11-09 | https://pypi.org/project/cryptography/ |
| opentelemetry-sdk | Python | 1.45.2 | Apache-2.0 | 2026-11-08 | https://pypi.org/project/opentelemetry-sdk/ |
| langfuse（SDK、任意） | Python | 5.2.0 | MIT | 2026-11-08 | https://pypi.org/project/langfuse/ |
| psycopg / psycopg-binary（LGPL：改変なし・ライブラリ利用のみ。decisions.md §12 で許可） | Python | 3.3.8 | LGPL-3.0-only | 2026-11-08 | https://pypi.org/project/psycopg/ |
| pydantic-settings | Python | 2.16.2 | MIT | 2026-11-08 | https://pypi.org/project/pydantic-settings/ |
| structlog | Python | 26.1.0 | MIT OR Apache-2.0 | 2026-11-08 | https://pypi.org/project/structlog/ |
| httpx | Python | 0.28.1 | BSD-3-Clause | 2026-11-08 | https://pypi.org/project/httpx/ |
| mcp（Model Context Protocol の SDK。specs/032） | Python | 1.30.0 | MIT | 2026-11-19 | https://pypi.org/project/mcp/ |
| httpx-sse / jsonschema / python-multipart（mcp の依存） | Python | 0.4.3 / 4.26.0 / 0.0.33 | MIT / MIT / Apache-2.0 | 2026-11-19 | https://pypi.org/project/httpx-sse/ |
| 模擬の社内システム（`mock/systems`。評価用、本番に入れない）: mcp・PyJWT・uvicorn | Python | 1.30.0 / 2.15.1 / 0.54.0 | MIT / MIT / BSD-3-Clause | 2026-11-19 | https://pypi.org/project/mcp/ |
| certifi（推移的依存） | Python | 2026.10.23 | MPL-2.0（ファイル単位の弱いコピーレフト。改変しないため影響なし） | 2026-11-08 | https://pypi.org/project/certifi/ |
| ruff / mypy / pytest / pytest-asyncio（開発のみ） | Python | 0.17.4 / 2.4.1 / 9.2.0 / 1.4.1 | MIT / MIT / MIT / Apache-2.0 | 2026-11-08 | https://pypi.org/project/ruff/ |
| server-only | npm | 0.0.1 | MIT | 2026-11-08 | https://www.npmjs.com/package/server-only |
| caniuse-lite（Next の推移的依存・データ） | npm | — | CC-BY-4.0 | 2026-11-08 | https://www.npmjs.com/package/caniuse-lite |
| Mailpit（開発用メール受信） | コンテナ | v1.33.1 | MIT | 2026-11-09 | https://github.com/axllent/mailpit |
| docling-core[chunking] | Python | 2.109.0 | MIT | 2026-12-06 | https://pypi.org/project/docling-core/ |
| transformers / tokenizers / huggingface-hub（docling-core[chunking] 経由。トークナイザのみ使用） | Python | 5.22.2 / 0.23.3 / — | Apache-2.0 | 2026-11-08 | https://pypi.org/project/transformers/ |
| pypdf | Python | 7.0.0 | BSD-3-Clause | 2026-11-08 | https://pypi.org/project/pypdf/ |
| snowballstemmer | Python | 3.1.1 | BSD-3-Clause | 2026-11-08 | https://pypi.org/project/snowballstemmer/ |
| pyyaml / types-pyyaml（開発のみ） | Python | 6.0.3 / — | MIT / Apache-2.0 | 2026-11-08 | https://pypi.org/project/PyYAML/ |
| 評価データ: BEIR SciFact（取得のみ・配布しない） | データ | — | CC BY-NC 2.0（評価用途に限る） | 2026-11-08 | https://github.com/beir-cellar/beir |
| 評価データ: hotchpotch/JQaRA（取得のみ・配布しない） | データ | test | CC-BY-SA 4.0 | 2026-11-08 | https://huggingface.co/datasets/hotchpotch/JQaRA |
| python-multipart | Python | 0.0.33 | Apache-2.0 | 2026-11-08 | https://pypi.org/project/python-multipart/ |
| langgraph-checkpoint-postgres | Python | 3.2.0 | MIT | 2026-11-09 | https://pypi.org/project/langgraph-checkpoint-postgres/ |
| psycopg-pool（LGPL：改変なし・ライブラリ利用のみ。decisions.md §12 で許可） | Python | 3.3.3 | LGPL-3.0-only | 2026-11-09 | https://pypi.org/project/psycopg-pool/ |
| docling-serve（GPU 機 / CPU 版コンテナ） | コンテナ | v1.38.2 | MIT | 2026-11-08 | https://github.com/docling-project/docling-serve |
| pip-licenses（CI） | Python | 5.5.5 | MIT | 2026-11-08 | https://pypi.org/project/pip-licenses/ |
| sentence-transformers（tools/tei-verify 専用・開発のみ） | Python | 6.2.0 | Apache-2.0 | 2026-11-08 | https://pypi.org/project/sentence-transformers/ |
| FlagEmbedding（tools/tei-verify 専用・開発のみ。PyPI メタデータは UNKNOWN、リポジトリの LICENSE で確認） | Python | 1.4.2 | MIT | 2026-11-08 | https://github.com/FlagOpen/FlagEmbedding/blob/master/LICENSE |
| torch（CPU 版、tools/tei-verify 専用・開発のみ。BSL-1.0 は Boost Software License） | Python | 2.15.0 | BSD-3-Clause 系の複合（Apache-2.0 / BSD-2/3 / BSL-1.0 / ISC / MIT / Zlib） | 2026-11-08 | https://pypi.org/project/torch/ |
| transformers / huggingface-hub / accelerate / datasets / peft（同上・推移的依存） | Python | 5.22.2 / 2.4.0 / 1.15.0 / 5.1.0 / 0.21.2 | Apache-2.0 | 2026-11-08 | https://pypi.org/project/transformers/ |
| ir-datasets / sentencepiece / scikit-learn / numpy（同上・推移的依存） | Python | 0.6.3 / 0.2.3 / 1.9.1 / 2.5.4 | MIT / Apache-2.0 / BSD-3-Clause / BSD-3-Clause 系 | 2026-11-08 | https://pypi.org/project/ir-datasets/ |
| tqdm（同上・推移的依存） | Python | 4.70.1 | MPL-2.0 AND MIT（改変しないため影響なし） | 2026-11-08 | https://pypi.org/project/tqdm/ |
| next / react | npm | 16.4.5 / 19.3.1 | MIT | 2026-11-08 | https://github.com/vercel/next.js |
| tailwindcss | npm | 4.3.5 | MIT | 2026-11-08 | https://www.npmjs.com/package/tailwindcss |
| better-auth | npm | 1.7.18 | MIT | 2026-11-08 | https://github.com/better-auth/better-auth |
| pg | npm | 8.23.1 | MIT | 2026-11-09 | https://www.npmjs.com/package/pg |
| nodemailer | npm | 10.4.0 | MIT-0 | 2026-11-09 | https://www.npmjs.com/package/nodemailer |
| zod | npm | 4.6.7 | MIT | 2026-11-08 | https://www.npmjs.com/package/zod |
| openapi-typescript / openapi-fetch | npm | 7.13.0 / 0.17.0 | MIT | 2026-11-08 | https://www.npmjs.com/package/openapi-typescript |
| storybook / vitest | npm | 10.6.6 / 5.1.0 | MIT | 2026-11-08 | https://www.npmjs.com/package/storybook |
| @playwright/test | npm | 1.65.0 | Apache-2.0 | 2026-11-08 | https://www.npmjs.com/package/@playwright/test |
| clsx / tailwind-merge（旧版 UI から移植） | npm | 2.1.1 / 3.7.0 | MIT | 2026-11-09 | https://www.npmjs.com/package/tailwind-merge |
| react-markdown / remark-gfm / remark-math / rehype-katex | npm | 10.1.0 / 4.0.1 / 6.0.0 / 7.0.1 | MIT | 2026-11-09 | https://github.com/remarkjs/react-markdown |
| katex / mermaid（回答中の数式・図） | npm | 0.16.47 / 11.17.2 | MIT | 2026-11-09 | https://github.com/mermaid-js/mermaid |
| pdfjs-dist（解析の対照と、出典の原本のページを描く。specs/030・053） | npm | 6.5.438 | Apache-2.0 | 2026-11-18 | https://github.com/mozilla/pdf.js |
| @fontsource/inter / @fontsource/noto-sans-jp（フォント同梱） | npm | 5.3.0 / 5.3.1 | OFL-1.1 | 2026-11-09 | https://fontsource.org/fonts/noto-sans-jp |
| @tailwindcss/typography（開発のみ） | npm | — | MIT | 2026-11-09 | https://www.npmjs.com/package/@tailwindcss/typography |
| PostgreSQL | コンテナ | 17 系 | PostgreSQL | 2026-11-08 | https://www.postgresql.org/about/licence/ |
| Qdrant | コンテナ | v1.20.0 | Apache-2.0 | 2026-11-08 | https://github.com/qdrant/qdrant |
| Redis（RSALv2 を選択） | コンテナ | 8.10.3 | RSALv2 | 2026-11-08 | https://redis.io/legal/licenses/ |
| Valkey（代替） | コンテナ | 9.1.3 | BSD-3-Clause | 2026-11-08 | https://github.com/valkey-io/valkey |
| text-embeddings-inference | コンテナ | v1.9.4 | Apache-2.0 | 2026-11-08 | https://github.com/huggingface/text-embeddings-inference |
| Langfuse server（任意、`ee/` 不使用） | コンテナ | v4.76.0 | MIT | 2026-11-08 | https://github.com/langfuse/langfuse |
| Gotenberg（Office の原本の表示用 PDF。specs/055。別の容器で、改変せずに使う） | コンテナ | 9.16.0-libreoffice | MIT（中の LibreOffice は MPL-2.0） | 2026-12-23 | https://github.com/gotenberg/gotenberg |
| Gotenberg のイメージに入っているフォント | フォント | — | 使うもの: Noto CJK・Noto・Liberation・Carlito・Gelasio ほか（OFL-1.1）。**使わないもの: URW base35（AGPL-3.0、文書への埋め込みは例外で可）・Wine Tahoma（LGPL-2.1）。`office/fonts.conf` で外してある** | 2026-12-23 | イメージの `/usr/share/doc/fonts-*` |
| LibreOffice（旧 Office 形式変換） | コンテナ内バイナリ | — | MPL-2.0 | 2026-11-08 | https://www.libreoffice.org/about-us/licenses/ |
| BAAI/bge-m3 | モデル重み | — | MIT | 2026-11-08 | https://huggingface.co/BAAI/bge-m3 |
| BAAI/bge-reranker-v2-m3 | モデル重み | — | Apache-2.0 | 2026-11-08 | https://huggingface.co/BAAI/bge-reranker-v2-m3 |
| cl-nagoya/ruri-v3-310m・130m・reranker-310m（比較候補） | モデル重み | — | Apache-2.0 | 2026-11-08 | https://huggingface.co/cl-nagoya/ruri-v3-310m |
| Qwen/Qwen3-8B-AWQ（contextualization、開発・評価用） | モデル重み | — | Apache-2.0 | 2026-11-09 | https://huggingface.co/Qwen/Qwen3-8B-AWQ |
| Qwen/Qwen2.5-VL-7B-Instruct-AWQ（図の説明、自前構成の既定。specs/016） | モデル重み | — | Apache-2.0 | 2026-11-09 | https://huggingface.co/Qwen/Qwen2.5-VL-7B-Instruct-AWQ |
| Qwen/Qwen3-VL-8B-Instruct-FP8（図の説明の代替） | モデル重み | — | Apache-2.0 | 2026-11-09 | https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct-FP8 |
| vllm/vllm-openai（GPU 機、profile llm） | コンテナ | v0.32.0 | Apache-2.0 | 2026-11-09 | https://github.com/vllm-project/vllm |
| google/gemma-4-12B-it（会話・補助・contextualization・図の説明の既定。GPU 機は QAT INT4） | モデル重み | — | Apache-2.0（Gemma 4 の許諾の頁も素の Apache-2.0） | 2026-12-05 | https://huggingface.co/google/gemma-4-12B-it |
| google/gemma-4-26B-A4B-it（Mac 1 台の候補。specs/041） | モデル重み | — | Apache-2.0 | 2026-12-05 | https://huggingface.co/google/gemma-4-26B-A4B-it |
| Qwen/Qwen3.6-35B-A3B（Mac 1 台の候補。specs/041） | モデル重み | — | Apache-2.0 | 2026-12-05 | https://huggingface.co/Qwen/Qwen3.6-35B-A3B |
| Qwen/Qwen4-35B-A3B（Mac 1 台の候補。2026-12-03 公開。specs/041） | モデル重み | — | Apache-2.0 | 2026-12-05 | https://huggingface.co/Qwen/Qwen4-35B-A3B |
| ggml-org/Qwen4-35B-A3B-GGUF（上の GGUF。Q4_K_M・mmproj・MTP） | モデル重み | — | Apache-2.0（元と同じ） | 2026-12-05 | https://huggingface.co/ggml-org/Qwen4-35B-A3B-GGUF |
| Qwen/Qwen3.8-27B（Mac 1 台の対照。specs/041） | モデル重み | — | Apache-2.0 | 2026-12-05 | https://huggingface.co/Qwen/Qwen3.8-27B |
| llama.cpp（llama-server。Mac の推論、local-inference。製品に含めず HTTP で呼ぶ） | ネイティブ | — | MIT | 2026-12-05 | https://github.com/ggml-org/llama.cpp |
| llama-swap（Mac の推論の入口、local-inference） | ネイティブ | — | MIT | 2026-12-05 | https://github.com/mostlygeek/llama-swap |
| mlx / mlx-lm（Mac の推論の候補、local-inference） | ネイティブ | — | MIT | 2026-12-05 | https://github.com/ml-explore/mlx-lm |
| Odoo 18 Community（評価・デモ用の外部の ERP。製品に含めず JSON-RPC で呼ぶだけ。specs/033 R26・decisions.md §17） | コンテナ | 18.0 | LGPL-3.0 | 2026-11-20 | https://github.com/odoo/odoo |
| PostgreSQL（Odoo 専用、profile erp） | コンテナ | 16 系 | PostgreSQL | 2026-11-20 | https://www.postgresql.org/about/licence/ |
| mcp / pyjwt / uvicorn / httpx / pyyaml（ERP の MCP サーバ `mcp/erp/`） | Python | 1.30.0 / 2.10 系 / 0.31 系 / 0.28 系 / 6.0 系 | MIT / MIT / BSD-3-Clause / BSD-3-Clause / MIT | 2026-11-20 | https://pypi.org/project/mcp/ |
| 模擬器（`sim/`。評価用の文書と業務データを作る道具、本番に入れない。specs/034）: openpyxl・python-docx・python-pptx・reportlab | Python | 3.1.5 / 1.2.0 / 1.0.2 / 5.1.0 | MIT / MIT / MIT / BSD-3-Clause | 2026-11-20 | https://pypi.org/project/reportlab/ |
| docling-layout-heron | モデル重み | — | Apache-2.0 | 2026-11-08 | https://huggingface.co/docling-project/docling-layout-heron |
| docling-models（TableFormer 等） | モデル重み | — | CDLA-Permissive-2.0 / Apache-2.0 | 2026-11-08 | https://huggingface.co/docling-project/docling-models |
| OpenCC の辞書（`STCharacters.txt`・`JPShinjitaiCharacters.txt`。OCR の字形の対応表 `api/src/arag/ingest/ja_glyphs_table.py` の元。specs/050） | データ | 3c518094b40d | Apache-2.0 | 2026-12-10 | https://github.com/BYVoid/OpenCC |

## 不採用（記録のみ）

| コンポーネント | ライセンス | 理由 | 確認日 |
|---|---|---|---|
| LangGraph Agent Server | ELv2 + ライセンスキー | 本番自己ホストにキーが必要 | 2026-11-08 |
| langgraph-api 0.18.0 / langgraph-runtime-inmem 0.38.0（`langgraph dev`・Studio の土台） | Elastic-2.0（PyPI の license 欄） | ELv2。`langgraph-api` は `langsmith[otel]` に依存する。`langgraph-cli` 0.4.43 自体は MIT だが、`dev` は `[inmem]` でこの 2 つを入れる（specs/029 T1） | 2026-11-14 |
| MinerU 4.x | MinerU Open Source License（Apache-2.0 + 規模閾値・使用表示義務） | 表示義務が製品に及ぶ | 2026-11-08 |
| Infinity v3 | Infinity Restricted MIT 1.0 | 特定 25 事業者上での利用禁止（配備先を制約） | 2026-11-08 |
| MinIO | AGPL-3.0 | Langfuse 用 S3 は SeaweedFS か既存 S3 を使う | 2026-11-08 |
| arq | MIT | redis-py < 6 に固定され Redis 8 クライアントと共存不可。キューは Postgres で自作（specs/003-ingestion/design.md §3.0） | 2026-11-08 |
| license-checker（npm） | BSD-3-Clause | 2019 年以降更新なし。`pnpm licenses` を使う | 2026-11-08 |
