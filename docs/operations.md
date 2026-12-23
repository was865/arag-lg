# 運用の手順

日々の起動・GPU 機・ingest と評価・止まったときの戻し方。決まりごと（何を守るか）は `AGENTS.md`、設計は `specs/`。

## 1. 開発機（Mac）で全体を起動する

```bash
cp .env.example .env   # 初回だけ。推論の構成 [A] GPU 機 / [B] 軽量 / [C] 混在 / [D] Mac 1 台（今の既定）は .env.example の先頭、切り替えは 2.1
make up                # compose で全体（postgres・qdrant・redis・api・worker・runner・web・mailpit・office）。開発構成
make up-prod           # 本番と同じ構成（build した image。compose.override.yaml を読まない）
```

| URL | 中身 |
|---|---|
| http://localhost:3100 | 画面（compose の `web`）。実際の質問はここで |
| http://localhost:8100 | API（`/healthz`・`/readyz`。readyz は推論の部品まで確かめる。会話のモデル `chat` は 1 トークンの生成で確かめ 60 秒使い回す。入口に載っていなければ `loading`、遅ければ `slow`（どちらも 503 にしない）） |
| http://localhost:8025 | mailpit（確認・再設定のメール） |
| http://localhost:3100/dev/ui | UI 部品の見本（開発構成のときだけ） |

- `.env` の値は画面・ログ・コミットに出さない。テスト用アカウントも `.env` にある。
- 開発構成（`make up`）ではソースを容器に載せているので、保存すれば反映する（`web` は next dev、`api` は --reload、`runner`・`worker` は watchfiles で再起動）。作り直しは依存（`pyproject.toml`・`package.json`）を変えたときだけ `make up`。
- 本番の構成（`make up-prod`）では image で動くので、変えたら作り直す: `docker compose -f compose.yaml up -d --build --no-deps runner web`。開発構成に戻すときは `make up`。

### 外から使う（Tailscale）

- `.env` に `ARAG_EXTRA_ORIGINS=https://<機名>.<tailnet>.ts.net,http://<Tailscale の IP>:3100` を書き、`docker compose up -d web` で作り直す。localhost:3100 もそのまま使える。
- HTTPS の名前で開くには Mac で `tailscale serve --bg 3100`（初回は tailnet の管理画面で Serve と HTTPS 証明書を有効にする。`tailscale serve` が出す URL を開く）。外すときは `tailscale serve reset`。
- 確認メール・再設定メールのリンクは `BETTER_AUTH_URL`（localhost）のまま。外ではリンクの頭を入口の URL に読み替える。

## 2. GPU 機（Windows + RTX 4090、Tailscale の `msi-rtx4090`）

2026-12-09 から GPU 機でも Mac と同じ local-inference（`was865/local-inference` の `win/`）を動かす（`specs/047`）。口は Mac と同じ:
入口 :8090（`qwen4-35b-a3b`・`bge-m3`・`bge-m3-hybrid`・`ruri-v3-reranker-310m`）と解析 :5001（使われないと 5 分で止まり、次の要求で起きる）。

| 操作（GPU 機の local-inference で） | コマンド |
|---|---|
| 起動・常駐（ログオンで起動） | `powershell -ExecutionPolicy Bypass -File win\li.ps1 up` |
| 状態・載っているモデル・VRAM | `... win\li.ps1 status` |
| 止める | `... win\li.ps1 down` |
| 設定の検査 / ログ | `... win\li.ps1 check` / `logs`（`D:\local-inference\logs\`） |

Mac から確かめる: `make infer`（両方の口の応答）。

### VRAM

24GB に会話のモデル・embedding・rerank・解析を同居させるため、会話のモデル（seppia）の expert（MoE）は VRAM に 12GB ぶんだけ置き（`win/llama-swap.yaml` の `--vram-budget`）、残りは pinned の主記憶に置く。
解析が起きている状態で 100K トークンの入力の最中でも約 1.9GB 空く（14GB では 1.5GB を割る）。値を替えるときは同じ状態で `nvidia-smi` を見て 1.5GB 以上残す。超えても OOM にならず、共有メモリに追い出されて静かに遅くなる（prefill が半分以下になった）。

### コードの更新

GPU 機では push しない。Mac で local-inference の変更を push し、GPU 機は `git pull` して `win\li.ps1 restart`。GPU 機の作業は、そこで動く Claude Code（Remote Control）に頼める。

古い構成（`compose.gpu.yaml` の TEI・docling・Gemma 4 12B）は 2026-12-09 に GPU 機から消し、ファイルも消した（git の履歴にある）。

## 2.1 推論を Mac と GPU 機で切り替える（`specs/047`）

容器は推論を名前 `inference` で指し、その番地は `.env` の `ARAG_INFERENCE_IP` が決める（空ならこの Mac）。`.env` の URL と管理画面の接続の base_url はすべて `http://inference:8090/v1`（解析は `http://inference:5001`）のままにする。

| | コマンド |
|---|---|
| 今の向き先と、両方の口の応答 | `make infer` |
| GPU 機へ | `make infer-win`（`.env` の `ARAG_INFERENCE_WIN_IP` に GPU 機の Tailscale の IP を書いておく） |
| Mac へ | `make infer-mac` |

- 切り替えは、向き先に 4 つのモデル名と :5001 が揃っていることを確かめてから、api・worker・runner・（動いていれば）api-eval を作り直す。揃っていなければ何も変えない。
- 回答・ingest・評価の途中で切り替えない（容器を作り直すので切れる）。
- embedding・rerank・解析は両方で同じ（64 チャンクで dense の cosine 平均 0.99999、rerank の差 3e-5、走査の PDF の解析も同じ。`specs/047`）。**索引は作り直さない**。
- GPU 機に向けている間、Mac の推論は止めてよい（local-inference で `make down`。メモリが約 30GB 空く）。戻す前に `make up`。
- 新しい管理画面の接続を足すときも base_url は `inference` で書く（`host.docker.internal` や IP で書くと、切り替えに付いてこない）。

## 2.2 推論の構成（Mac と GPU 機）

### Mac（launchd、`specs/041`）

- 入口 llama-swap :8090（OpenAI 互換と `/v1/rerank`）が名前で振り分ける。会話・補助・contextualization・図の説明は Qwen4-35B-A3B（`qwen4-35b-a3b`、2026-12-05 に決めた。役ごとに分けない）、embedding `bge-m3`・rerank `ruri-v3-reranker-310m` は常駐。解析は docling-serve :5001。
- 48GB のうち会話のモデルが約 25GB を使う（2 本を並べて受ける。1 本 128K、KV は q8_0。2026-12-09 から）。2 つ目の会話のモデルを常駐させない（入れ替えは 1 題の途中で起こさない。041 R14）。
- 操作は local-inference で `make up/down/status/check/logs`。重みの版は `models.md`。
- モデルを替えるときは harukaze_mix（69 題）で比べてから決める（`eval/.reports/`、手順は `docs/operations.md`）。

### GPU 機（local-inference の `win/`、`specs/047`）

- 2026-12-09 から GPU 機（Windows・RTX 4090 24GB・主記憶 64GB、Tailscale の `msi-rtx4090`）にも Mac と同じ local-inference を置いた。4 つのモデル名は同じ。embedding・rerank は同じ重み（sha256）で、embedding の差は cosine 平均 0.99999。索引は共有し、作り直さない。会話のモデルだけはエンジンと重みが Mac と違う（下）。
- 容器の中では Tailscale の名前が引けないので、`.env` の `ARAG_INFERENCE_WIN_IP` に IP を書く。
- 会話のモデルは seppia v0.6.4（DFlash2 の推測）+ Qwen4-35B-A3B の UD-IQ4_XS（2026-12-09 に llama.cpp から替えた。seppia は ggml-org の Q4_K_M を読めない）。1 本ずつ処理し、残りは待ち行列（`--max-queue 64`）に並ぶ。262K、KV は int8。生成は chat 約 200 tok/s・code 約 270、100K の入力のあと 約 360〜425、100K の prefill 23 秒、2 本同時の合計 約 180 tok/s（前の llama.cpp は約 53・45・68）。harukaze_mix の p50 / p95 は 5.8 / 10.1 秒（前は 8.6 / 16.8 秒）で、引用・Key-fact Recall は同じ（`eval/.reports/harukaze_mix/050-win-seppia-dflash2`）。値を替えるときは解析が起きている状態で長い入力の最中の空きを `nvidia-smi` で見て、1.5GB 以上残す（WDDM は溢れても OOM にならず、黙って遅くなる）。
- seppia は BSL-1.1。開発機の推論にだけ使う例外（正式の基盤は未定。local-inference の `licenses.md`）。要求に標本化の値が無いときの既定を llama.cpp と同じ値（temperature 1.0・top_p 0.95・top_k 20・min_p 0.05）に揃えてある（seppia は GGUF の既定を読まず、無しだと答えが崩れた）。
- 操作は GPU 機の local-inference で `powershell -ExecutionPolicy Bypass -File win\li.ps1 up/down/status/logs/check`（タスク スケジューラ、ログオンで起動）。

## 3. ingest・reindex・評価

評価と CLI は、開発用ヘッダで認証する api（127.0.0.1:8101）を使う。

```bash
make eval-api
cd api
uv run python -m arag.cli ingest-dir ../eval/assets/agentic_rag_demo --kb <KB の ID>   # まとめて ingest
uv run python -m arag.cli reindex --all          # 解析し直さずに reindex（--dry-run で対象だけ）
# 分割の版を上げたとき、結果の変わる文書が少なければ --content-hash で絞る（hybrid-md-v5 で変わるのは柱から章の決まる PDF だけ）
uv run python -m arag.cli gc                     # ごみ箱の期限切れと孤立した内容を回収
uv run python -m arag.cli sync-payload           # Qdrant の payload を DB に合わせる
uv run python -m arag.eval run --suite agentic_rag_demo --variant default dbsf   # 検索の評価
uv run python -m arag.eval answer --suite agentic_rag_demo_ext                  # 回答の評価
uv run python -m arag.eval answer --suite harukaze_clarify                      # 聞き返しの評価（harukaze_mix の KB を使う）
uv run python -m arag.eval answer --suite handbook_structure                    # 長い文書の構成（目次・最後の章）を続けて尋ねる評価
cd .. && make eval-api-down
```

- eval set は `eval/suites/`、構成の違いは `eval/variants.yaml`。指標と閾値は `specs/004-retrieval`・`specs/005-agent`。
- embedding のモデルや次元を変えたら `ARAG_QDRANT_COLLECTION` を別名にして reindex する（次元が違うと ingest が止まる）。

## 3.1 模擬の社内システム（MCP。`specs/032`）

評価資料の会社（ハルカゼ精工）の ERP・保全システム・社員名簿・課題の管理を模擬で動かし、MCP サーバとしてエージェントにつなぐ。
データは `mock/systems/src/mock_systems/seed.py`（9/30 の値は harukaze_mix の台帳と一致、その後 11/18 までの動き）。

```bash
# .env に ARAG_MCP_IDENTITY_KEY（32 文字以上の乱数）を書いてから
make up-mock          # mock-systems（:8201〜8204）を起動し、4 つのサーバを登録（使える範囲は全員）
make down             # 止める（mock も含む）
```

- 登録・ツールの選択・使える範囲・接続の確認は管理画面の「社内システム」（`/admin/systems`）。変更は次の質問から効く。
- 利用者ごとに切るのは「社内システムも調べる」（設定）。オフなら記録に「社内システムを使わない設定」が残る。
- 権限は模擬の側で決まる: 仕入単価は資材係・購買課だけ、作業指示は保全課・製造課だけ、個人の携帯番号はだれにも出さない。
- 障害の注入（評価・確認用）: 起動時の `MOCK_FAULTS="cmms=down,erp=slow:15,tickets=deny"` か、動かしたまま

```bash
curl -s -X POST localhost:8201/_faults -H 'content-type: application/json' -d '{"cmms":"down"}'   # 止める
curl -s -X POST localhost:8201/_faults -H 'content-type: application/json' -d '{}'                # 戻す
```

- 社内システムの評価（harukaze_systems。KB は harukaze_mix を使う）。評価の前に `make up-mock-eval` で、エージェント（runner）と模擬の社内システムの「今日」を題の前提の 2026-11-18 に固定する（specs/043。固定した run は「詳細」に「基準日」と出る）。終わったら `make up-mock-real` で実際の日付に戻す（固定している間は 3100 の回答も 11-18 になる）:

```bash
cd api
uv run python -m arag.cli eval-users --suite harukaze_systems   # 評価用の利用者（部門・所属・KB の閲覧）
uv run python -m arag.eval answer --suite harukaze_systems --out ../eval/.reports/hs-qwen4-35b-a3b
```

題ごとの利用者（`as_user`）と障害（`faults`）は eval set に書く。結果には期待したシステムを呼んだ率・権限の無い値の漏れ・
注意（時点・権限・停止）を書いた率が出る。

## 3.2 本物の ERP（Odoo）と大きい世界（`specs/033`・`specs/034`）

ERP を Odoo 18（外部のシステムとして compose の profile `erp` で動かす）にし、その前に ERP の MCP サーバ
（`mcp/erp/`、compose の `erp-mcp` :8211）を置く。データは模擬器（`sim/`）が 2026-04-01〜11-18 の業務の流れとして入れたもの
（部品 424・発注 1,475・入出庫 約 1 万 2 千）。名簿・保全・課題は模擬（`make up-mock`）のまま。

```bash
# .env に ERP_ODOO_SECRET（32 文字以上の乱数。Odoo の技術利用者のパスワードの元）を書いてから
make sim-odoo         # 初回だけ: Odoo を空から作り、模擬器の世界を入れてスナップショット（.data/erp/harukaze-034.dump、10 分前後）
make erp-reset        # スナップショットに戻す（評価の前に毎回）
make up-erp           # Odoo と erp-mcp を起こし、ARag の「erp」を erp-mcp に替える（ツール名 erp__* は同じ）
make up-mock          # 名簿・保全・課題（と模擬の ERP の登録）。ERP を模擬に戻すときもこれ
```

- 「今日」: erp-mcp の `ERP_TODAY`。空（compose の既定）なら実際の日付で、画面で見るとき（取得の時刻と「◯秒前」が本当になる）。
  評価は世界の日付で `ERP_TODAY=2026-11-18 make up-erp`（納期を過ぎたかの判定がこの日で決まる）。
- 模擬の ERP（SQLite）を erp-mcp で出す: `ERP_BACKEND=mock ERP_TODAY=2026-11-18 make up-erp`（`eval/assets/harukaze_plant/world.db` を読む）。
  Odoo と同じ答えになることは `mcp/erp` の契約のテスト（`ERP_ODOO_TEST=1 uv run pytest tests/test_contract.py`）が確かめる。
- 権限: 部門 → ERP の利用者は `mcp/erp/config/users.yaml`（購買課・資材係は erp-kobai、現場は erp-genba で仕入単価を伏せる、
  部門の無い人は erp-viewer で発注を見られない＝Odoo が拒否）。監査の行ログは erp-mcp の `/data/audit.jsonl`（volume `erp-audit`）。
- 世界・文書・答えを作り直す（決定的。種 `SIM_SEED`）:

```bash
cd sim
uv run python -m harukaze_sim sqlite ../eval/assets/harukaze_plant/world.db
uv run python -m harukaze_sim docs ../eval/assets/harukaze_plant/world.db ../eval/assets/harukaze_plant/docs
uv run python -m harukaze_sim answers ../eval/assets/harukaze_plant/world.db   # eval set の cases（根拠付き）
```

- 大きい世界の評価（harukaze_plant、35 題。KB は harukaze_plant の文書 8 つ）:

```bash
cd api
uv run python -m arag.eval ingest --suite harukaze_plant
uv run python -m arag.cli eval-users --suite harukaze_plant
uv run python -m arag.eval answer --suite harukaze_plant --out ../eval/.reports/hp-qwen4-35b-a3b-odoo
```

- 止まったとき: erp-mcp は Odoo が 3 回続けて失敗すると 30 秒だけ呼ばない（`unavailable`）。`docker compose --profile erp logs odoo erp-mcp`。

## 4. 回答を確かめる

- 「詳細」でエージェントの段階（検索・読む・計算・見直し）と、末尾の「システムの処理」（ツールの必須化・回数の上限・履歴の省略・回答の整形・要約）を見る。
- 数字は元の文書で確かめる（例 `eval/assets/harukaze_mix/docs/`。xlsx は openpyxl、pptx は python-pptx）。出典番号が付いていても、その資料に数字が無いことがある。

## 4.1 解析（Docling）を確かめる

回答の誤りが「Docling の抽出」「チャンク化」「contextualization」のどれかを切り分ける（`specs/030-parse-inspection`）。

- 文書を開き「解析の確認」タブ: 左に原本のページ（PDF）とチャンクの枠、右にそのページのチャンクと、**Docling の抽出文・文脈・embedding に送った本文**。回答の出典パネルの「解析を確かめる」から、引用された章を選んだ状態で開ける。
- 警告のあるページには札が付く（空のページ・図だけのページ・文字化け・崩れた表・図の欠け・ページの外に出た枠など）。ライブラリの詳細には警告の件数が出る。
- 記録は `contents/<hash>/parse_report.json`（docling-serve の status・errors・所要時間、ページごとの数、警告）。Docling の生 JSON は管理者だけ `GET /v1/documents/{id}/docling`（画面の「Docling の JSON」）。
- 記録の無い古い文書は `docker compose exec worker python -m arag.cli reparse-report [--content-hash H]` で、保存済みの `docling.json` から作り直す（Docling は呼ばない）。位置・原図の名前を持たない図チャンクには、このとき図の位置と原図の名前も補う（specs/044。回答に原図を添えるのに使う）。
- 枠を重ねるのは PDF だけ。docx・xlsx・pptx はチャンクの一覧と 3 つの本文を見る。
- 切り分けの目安: 抽出文が原本と違う → Docling（OCR・表・読み順）。抽出文は正しいが枠や切れ目がおかしい → チャンク化。文脈が的外れ → contextualization。

## 5. よくある詰まり

| 症状 | 原因と対処 |
|---|---|
| 変えたはずのエージェントの動きが変わらない | 本番の構成（`make up-prod`）で動いている。`make up` で開発構成に戻すか、`docker compose -f compose.yaml up -d --build --no-deps runner`。開発構成なら `docker compose logs runner` に `change detected` が出ているか見る |
| 開発サーバから質問が送れない | 送信元を 3100 に限っている。3100 で確かめる |
| Tailscale の URL でログイン・質問が 403 | その入口が `ARAG_EXTRA_ORIGINS` に無い。足して `docker compose up -d web` |
| 回答がすぐ失敗する・モデルが切り替わる | 推論の入口（`:8090`）が落ちているか会話のモデルが載っていない（`make infer` で確かめる）、または外部 API の残高切れ（402）。「詳細」のモデル切り替えのステップに理由が出る。社内のモデルが使えないとき、外部のモデルへは自動で切り替えない（`specs/056`）。使うときは入力欄でモデルを選び直す |
| ingest が進まない | `worker` のログ、api の `/readyz`、docling-serve（5001）の `/health` を見る |
| Office の「原本」が「いまは表示できません」になる | 変換の容器 `office` が止まっているか、時間切れ（55 秒）。`docker compose ps office`・`logs office`、api のログの `office_preview_*`。使わない構成では `.env` に `ARAG_OFFICE_URL=` と書く |
| Office の「原本」のフォントや字形がおかしい | `office/fonts.conf` を直して `docker compose restart office`。すでに変換したものは残るので、`api/src/arag/kb/office.py` の `PREVIEW_NAME` の番号を上げる |
| `make gen-check` が CI で落ちる | API を変えて `make gen` をしていない |
