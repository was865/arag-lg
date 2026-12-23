"""環境変数（ARAG_*）から読む設定。"""

from typing import Any, Literal

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # 既定値は compose.yaml のホスト側ポート（旧版 a-rag と衝突しない番号）に合わせる
    model_config = SettingsConfigDict(env_prefix="ARAG_", env_file=("../.env", ".env"), extra="ignore")

    database_url: str = "postgresql://arag:arag@localhost:5433/arag"
    qdrant_url: str = "http://localhost:6343"
    redis_url: str = "redis://localhost:6380/0"
    # 空文字は「未設定」= readiness で skipped（GPU 機が止まっていても開発を続けられる）
    tei_embed_url: str = ""
    tei_rerank_url: str = ""
    # --- 推論の部品（specs/016-inference-modules）---
    # embedding: tei（自前）か openai（OpenAI 互換 /embeddings）。URL 未設定なら tei_embed_url を使う
    embed_provider: Literal["tei", "openai"] = "tei"
    embed_url: str = ""
    embed_api_key: SecretStr = SecretStr("")
    embed_dimensions: int = 0  # 0 はモデルの既定（API が対応するときだけ送る）
    # rerank: tei（自前）か cohere（Cohere 互換 /rerank）。URL 未設定なら tei_rerank_url を使う
    rerank_provider: Literal["tei", "cohere"] = "tei"
    rerank_url: str = ""
    rerank_api_key: SecretStr = SecretStr("")
    ready_timeout_sec: float = 2.0
    log_level: str = "INFO"
    # 評価の再現用に「今日」を固定する（YYYY-MM-DD、specs/043）。空なら実際の日付。ふだんは空のまま
    today: str = ""

    # --- P1 ingest（specs/003-ingestion/design.md §6）---
    # dev: X-Dev-User-Id / X-Dev-Role ヘッダで利用者を指定（開発・評価用）
    # jwt: Better Auth の JWT を JWKS で検証する（specs/006-auth）
    auth_mode: Literal["dev", "jwt"] = "dev"
    auth_jwks_url: str = "http://localhost:3100/api/auth/jwks"
    auth_issuer: str = "http://localhost:3100"
    auth_audience: str = "arag-api"
    storage_dir: str = "./.data/storage"
    docling_url: str = ""
    docling_page_window: int = 20
    # OCR のエンジン（docling-serve の ocr_preset）と言語（specs/003 R43）。空ならサーバ既定（auto）。
    # 名指しするのは、サーバに入っているエンジンが変わっても結果が黙って変わらないため。
    # RapidOCR は 1 言語のみ（"iso:ja" は英字・型番も読む）。"ja,en" や "ja" は変換が失敗する
    docling_ocr_preset: str = "rapidocr"
    docling_ocr_lang: str = "iso:ja"
    docling_timeout_sec: float = 900.0
    # Office の原本を表示用の PDF に変換する容器（Gotenberg。specs/055）。空なら変換しない
    office_url: str = ""
    office_timeout_sec: float = 60.0
    upload_max_mb: int = 200
    chunk_max_tokens: int = 512
    section_max_tokens: int = 2000
    section_level: int = 2
    embed_tokenizer: str = "BAAI/bge-m3"
    embed_model: str = "BAAI/bge-m3"
    # モデル別の接頭辞（ruri-v3: "検索文書: " / "検索クエリ: "）
    embed_document_prefix: str = ""
    embed_query_prefix: str = ""
    embed_batch_size: int = 32
    context_model: str = ""
    context_concurrency: int = 8
    # 自前の OpenAI 互換サーバ（vLLM 等）。context_model は "openai:<served-model-name>" にする
    context_base_url: str = ""
    # init_chat_model への追加引数（JSON）。例: {"temperature": 0, "extra_body": {...}}
    context_model_kwargs: dict[str, Any] = {}
    # 全文を渡す上限（超えたら該当 ±2 セクション）。文脈長の短い自前モデルでは下げる
    context_max_document_tokens: int = 60_000
    vlm_model: str = ""
    # 自前の OpenAI 互換サーバ（vLLM の Qwen2.5-VL 等）。vlm_model は "openai:<served-model-name>" にする
    vlm_base_url: str = ""
    vlm_model_kwargs: dict[str, Any] = {}
    # 質問に添える画像（specs/017）。保存前に長辺をこの値まで縮め、受け付ける元の大きさの上限
    query_image_max_px: int = 1280
    query_image_max_bytes: int = 8_000_000
    sudachi_mode: Literal["A", "B", "C"] = "B"
    bm25_avgdl: float = 200.0
    # 英語の語幹化（Snowball）。既定は off（specs/004-retrieval §10 の評価で決める）
    sparse_en_stem: bool = False
    qdrant_collection: str = "chunks"
    # 検索（specs/004-retrieval §7）
    search_fusion: Literal["rrf", "dbsf"] = "rrf"
    search_rrf_k: int = 60
    search_weights: str = "1,1"  # dense,sparse
    rerank_enabled: bool = True
    rerank_input: Literal["heading+context+text", "context+text", "text"] = "heading+context+text"
    rerank_timeout_sec: float = 10.0
    # rerank のモデル名。TEI では記録用（載せているモデル）、API では要求に入れる（specs/004 report §4・016）
    rerank_model: str = "cl-nagoya/ruri-v3-reranker-310m"
    # rerank 入力（文脈 + 本文）の文字数上限。長い英語文書で所要時間が延びるのを抑える（0 は上限なし）
    rerank_max_chars: int = 0
    ingest_max_retries: int = 3
    ingest_concurrency: int = 2
    trash_retention_days: int = 30
    http_timeout_sec: float = 60.0

    # --- P3 エージェント（specs/005-agent/design.md §9）---
    # モデル目録（JSON）: [{id, label, model, base_url?, kwargs?, tags?}]。先頭の利用可能なものが既定
    chat_models: list[dict[str, Any]] = []
    # 書き換え・要約用（目録の id。空なら会話モデルと同じ）
    utility_model: str = ""
    # 続けて聞く候補の作成の打ち切り（秒。specs/028 T25・045 R13）
    followups_timeout_sec: float = 10.0
    # 会話の履歴を要約する閾値（概算のトークン。導く流れ・深く調べる共通。specs/045 R9）
    summarize_at_tokens: int = 24_000
    # 社内システムの値を差し込み {{n|行|列}} で書かせ、システムが入れる（specs/046）。比較・切り戻し用
    grounded_values: bool = True
    # 回答の文から、値を書いていない資料の引用番号を外す（specs/026 T31）
    citation_prune: bool = True
    # 画面で登録する API キーの暗号化鍵（Fernet。カンマ区切りで入れ替え。specs/013-llm-keys）
    secret_key: SecretStr = SecretStr("")
    # Web の中継と共有する合言葉。合うときだけ利用者の IP（X-ARag-Client-IP）を監査ログに使う
    forward_secret: SecretStr = SecretStr("")
    # 社内システム（MCP）に渡す利用者の身元（JWT）の署名鍵（specs/032 R13）。
    # 空なら identity 方式のサーバは使えない
    mcp_identity_key: SecretStr = SecretStr("")
    # 社内システムのツール 1 回の待ち時間（秒）・1 ターンで呼べる回数・結果の切り詰め（R17・R19）。
    # 回数はモデルの応答で数え、1 回の応答で並べて呼べるのは mcp_max_parallel 件まで（specs/045 R1）
    mcp_timeout_sec: float = 10.0
    mcp_max_calls: int = 6
    mcp_max_parallel: int = 10
    mcp_max_rows: int = 50
    mcp_max_chars: int = 8000
    run_concurrency: int = 8
    run_heartbeat_sec: float = 10.0
    run_stale_sec: float = 60.0
    run_events_ttl_sec: int = 3600
    rate_limit_runs_per_min: int = 20
    # 月の上限（トークン。0 は無制限）。費用の上限なので、従量のモデル（tags に local が無いもの）だけに
    # 掛け、その使った分だけを数える（039 R28）
    monthly_token_limit: int = 0
    # 深く調べるの上限（specs/039 R6・R28・Q2）。範囲の外は丸める（トークン 20k〜1M・60〜1800 秒・
    # 10〜200 回）。時間と回数はすべてのモデル、トークンは従量のモデルだけ
    deep_budget_tokens: int = 200_000
    deep_budget_seconds: int = 600
    deep_budget_calls: int = 80
    # 深く調べるの 1 ターンで社内システムを呼べる回数（導く流れは mcp_max_calls）
    deep_mcp_max_calls: int = 30
    # runner ごとの深く調べるの同時の数（通常の質問の run_concurrency とは別の枠。specs/039 R14）
    deep_concurrency: int = 2
    # 深く調べるが runner の停止で中断したとき、続きから動かし直す回数の上限（R12）
    deep_resume_max: int = 3
