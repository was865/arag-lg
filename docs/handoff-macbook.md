# MacBook Pro への引き継ぎ（2026-12-04）

作業の場所を、今の Mac（Apple M6・16GB）から MacBook Pro 16 インチ（M5 Pro・48GB）に移す。
この文書は移した先の Claude Code（Remote Control のセッション）が最初に読むもの。読み終えて移行が済んだら、
決まったことは `AGENTS.md`・`specs/041`・`docs/operations.md` に移し、この文書は歴史的な資料として残す。

## 1. 今の状態

- ブランチは `main` だけ。作業中のブランチは無い。`legacy/ui-v1`（作り直す前の画面）はユーザーの判断で消した（中身は main の祖先）。CI は `85eba5a` まで通っている。
- 直近の作業（specs/039 の R27〜R30 まで）: 深く調べるの計画の進み方・予算を「上限」と「費用」に分ける（ローカルのモデルは時間で見せる）・やめた項目の理由・
  「見られなかったもの」・技術の用語を無理に訳さない、など。詳しくは `git log` と `specs/039-autonomous-investigation/`。
- 製品のデモ動画は完成（`.devdata/demo/film/arag-demo.ja.mp4`・`.srt`・章の一覧）。手順は dotfiles の skill `demo-film`。

## 2. 移すもの（git に入っていないもの）

今の Mac の `~/arag-migrate/` にまとめ、1 つの `arag-migrate.tar`（2.1GB）にしてユーザーが AirDrop で送る。受け取ったら `tar xf arag-migrate.tar` で `arag-migrate/` に戻し、`SHA256SUMS` で照合する。

| ファイル | 中身 | 戻し方 |
|---|---|---|
| `volumes/arag_*.tgz` | docker の volume をそのまま固めたもの（postgres・qdrant・保存した文書・Odoo・ERP の監査） | 下の 3 |
| `repo-ignored.tgz` | `.data/`（Odoo の dump）・`eval/.reports/`（評価の生データ）・`eval/.cache/`・`.claude/settings.local.json` | リポジトリの直下で `tar xzf` |
| `devdata.tgz` | `.devdata/`（デモの録画・台本・音声。node_modules は除いた） | リポジトリの直下で `tar xzf`。録画を使うなら `cd .devdata/demo/rec && npm i` |
| `claude-memory/` | Claude Code の auto memory | 下の 5 |

**`.env` は束に入れていない。** 値（API キー・`BETTER_AUTH_SECRET`・`ARAG_SECRET_KEY`・`ARAG_FORWARD_SECRET`・テスト用アカウント）は、ユーザーの指示でセッション間のメッセージで別に送った。
`.tmp/env.bak-*` は古い `.env` の控えなので移さない。値を出力・コミットしない決まりは変わらない。

## 3. 移した先での手順

```bash
# 1) 取得と依存（Docker Desktop・uv・pnpm・Node は先に入れる）
git clone https://github.com/was865/arag-lg.git ~/Documents/Projects/playground/arag-lg
cd ~/Documents/Projects/playground/arag-lg
# .env は別に受け取ったものを置く（chmod 600）
make setup

# 2) git で無視するだけのもの（今の Mac の .git/info/exclude と同じにする）
cat >> .git/info/exclude <<'EOF'
**/.claude/scheduled_tasks.lock
**/.claude/scheduled_tasks.json
**/.claude/routines/.state/
**/.claude/worktrees/
**/.claude/checkpoints/
**/.claude/mailbox/
**/.claude/agent-registry.json
**/.claude/agent-memory-local
**/.claude/first-run
**/.claude/assistant-daemon-state.json
.devdata/
EOF

# 3) docker の volume を戻す（compose の name は arag。両方 arm64 の Mac で、イメージの版も同じなので、そのまま戻せる）
M=<運んだ arag-migrate>
(cd $M && shasum -a 256 -c SHA256SUMS)
for v in arag_pgdata arag_qdrant arag_storage arag_odoo-dbdata arag_odoo-data arag_erp-audit; do
  docker volume create $v
  docker run --rm -v $v:/v -v $M/volumes:/in alpine tar xzf /in/$v.tgz -C /v
done

# 4) git の外のファイル
tar xzf $M/repo-ignored.tgz
tar xzf $M/devdata.tgz

# 5) 起動して確かめる
make up          # 開発構成
make up-mock     # 模擬の社内システム（評価の前提の日付にするなら make up-mock-eval）
```

- auto memory: `$M/claude-memory/` を `~/.claude/projects/<リポジトリのパスの / を - にした名前>/memory/` に置く
  （同じパスに clone すれば `-Users-ansen-Documents-Projects-playground-arag-lg`）。
- dotfiles（skill の `demo-film`・`tts` など）は別のリポジトリ。`tts` のモデル（`~/.local/share/tts`・`cosyvoice`）は束に入れていない。動画の作り直しが要るときに入れ直す。
- 推論は、移行の直後は今までどおり GPU 機（Windows）を `.env` の URL で指す。GPU 機が同じ LAN に居れば、そのまま動く。
- 確かめること: 3100 で「検証 オーナー」で入れる・浜松第二工場の KB の文書が見える・質問に出典つきで答える・社内システムの札が 4 つつながる。

## 4. 次の仕事: MacBook 1 台で動かす（specs/041 を書くところから）

ユーザーと決めたこと（2026-12-04）:

- **1 台で動かす。Docker は残す。** 応用（web・api・runner・worker・postgres・qdrant・redis・mailpit・mock-systems）は今の compose のまま。
- **応用と推論（算力）は分ける。** 同じ機械でも境界は HTTP（OpenAI 互換・Cohere 互換）のまま。後で推論を別の機械（GPU 機・社内のサーバ・クラウド）に移せる。
- Docker の中からは Metal（GPU）を使えないので、推論は macOS の上で直接動かす（launchd で常駐）。容器からは `host.docker.internal` で指す。ポートは `compose.gpu.yaml` と同じにする。

設計の案（ユーザーと話した段階。仕様にするのはこれから）:

```
応用（Docker、メモリの上限 約 8GB）            推論（macOS の上、Metal）
web・api・runner・worker                  ┌ 入口 :8090（OpenAI 互換。モデル名で振り分け、必要なときに読み込む）
postgres・qdrant・redis      ── HTTP ─▶   │   ├ 会話・補助（llama-server か mlx_lm.server）
                                          │   ├ embed（bge-m3）・rerank（ruri-v3-reranker-310m）
  ARAG_INFERENCE_URL と目録だけを知る       │   └（後で: GPU 機・クラウド）
                                          └ docling-serve :5001（MPS）
```

- 入口の候補は llama-swap（llama-server の前に置き、モデル名で起動・切り替え。MIT と言われているので採る前に確かめる）。自前では書かない。LiteLLM は重く、enterprise の部分の許可も要確認なので後回し。
- **入口は黙ってモデルを替えない**（`AGENTS.md`「後端の動きはすべて記録に出す」）。替えるなら応用の側で決めてステップに残す。応答の `model` を記録する。
  モデルの読み込みを待った時間もステップに出し、画面に「モデルを読み込み中」を出す。
- 健康の確かめは `/health` だけにしない（vLLM が固まっても 200 を返したことがある）。短い生成を 1 回投げる。
- 48GB の配分の目安: macOS・アプリ 約 10GB・Docker 約 8GB・embed + rerank 約 2GB・docling（解析中）約 3GB → 会話のモデルに約 23GB。
  macOS の既定では GPU が使えるのはメモリの約 3/4（上げるには `sysctl`。システムの設定なのでユーザーが決める）。
- embed・rerank: llama.cpp（GGUF）で動くかを先に確かめる。ruri の reranker は ModernBERT なので怪しい。だめなら sentence-transformers（MPS）で `/v1/embeddings`・`/v1/rerank` を出す小さなサービス。
  引擎を替えるとベクトルが少し変わるので、`arag.cli reindex` で埋め込みだけ作り直す（reindex が解析をやり直さないことを先に確かめる）。

モデルの候補（どれも Apache-2.0・文字と画像の入力に対応。2026-12-04 に Web で調べた値で、この機械では未計測）:

| 役 | モデル | 4bit の大きさ | M5 Pro の生成の目安 | 見どころ |
|---|---|---|---|---|
| 基準 | Gemma 4 12B（今の既定） | 約 8GB | — | 引擎だけ替えた差を測る |
| 本命 | Gemma 4 26B A4B（MoE・active 約 4B） | 約 16GB | 約 58〜78 tok/s | 同じ系列でテンプレート・ツール呼び出しの形が同じ。移行の危険が最も小さい |
| 本命 | Qwen3.6-35B-A3B（MoE・active 約 3B） | 約 20GB | 約 52〜102 tok/s | エージェント・ツール呼び出しが強いとされる。日本語に中国語が混ざらないかを見る。予算はきつい |
| 対照 | Qwen3.8-27B（dense） | 約 16GB | 約 16 tok/s | 能力の上限を見る。prefill が重く、深く調べるには遅いはず |

- M5 Pro の帯域は約 307GB/s（Max の半分）。この用途で効くのは生成の速さより **prefill**（評価では 1 題の入力が導く 1.1〜2.8 万・深く調べる 6.7 万トークン）。
  MoE を優先するのはこのため。プロンプトの頭（system・ツールの定義）を固定し、キャッシュを効かせる。
- ユーザーへの予想は「Gemma 4 26B A4B が最も無難、Qwen3.6-35B-A3B が上回るかもしれない」。決めるのは計測と評価。

データの扱い（ユーザーと決めた。2026-12-04）:

- **会話のモデルを替えても、作り直す必要は無い。** dense は bge-m3、sparse は Sudachi（ローカル）で、会話のモデルに依らない。
  bge-m3 のまま引擎だけ替えるなら、今の TEI とのずれ（cosine）を測り、ずれるなら `reindex` で埋め込みだけ作り直す。
  埋め込みのモデルを替えるのと、文脈付与を強いモデルで作り直すのは、別の実験として扱う（検索の題集 jqara・scifact で決める）。
- **古いデータは、まずそのまま戻す。** モデルの比較は「同じ文書・同じ索引で、モデルだけ替える」ことで成り立つ。先に入庫し直すと、
  解析・文脈・ベクトルが一緒に変わり、点の差がどこから来たか分からなくなる（上の基準の値も使えなくなる）。
- **新しい入庫は、比べる相手がある状態でやる（下の 4）。** Mac の docling と新しいモデルで harukaze を別の KB に入れ直し、同じ題集で古い索引と比べる。
- **片付けは新しい形が通ってから（下の 6）。** 評価で溜まったスレッド（約 4,200）・監査ログ・古い KB・使わない検索の題集（jqara 約 1 万件・beir_scifact）を消す。消す前にユーザーに一覧を見せて確かめる。

進め方:

1. `specs/041-mac-standalone/{requirements,design,tasks}.md` を書く（上の設計と候補とデータの扱いをもとに。ユーザーに見せてから実装）。
2. 試し（約 1 日）: llama-server と MLX で、上の 4 つの 2 万トークンの最初のトークンまでの時間・生成の速さ・画像の入力とツール呼び出しが両方使えるか・日本語。embed / rerank が今の TEI と合うか。
3. 同じモデル（Gemma 4 12B）・同じ索引で 1 台に移し、harukaze_mix・harukaze_systems・harukaze_explore を各 3 回。GPU 機の値（下）から落ちないことを確かめる。続けて候補を同じ索引で比べて決める。
4. 新しい入庫の確かめ: Mac の docling と決めたモデルで harukaze の資料を新しい KB に入れ直し、同じ題集で古い索引と比べる。役ごとにモデルを分けるか（補助・文脈付与・図の説明）もここで決める。
5. `AGENTS.md` の地図と「GPU 機」の節、`docs/operations.md` を直す。評価は電源につないだ状態で測る（電池・低電力モードでは遅くなる）。
6. 片付け（上の「データの扱い」。ユーザーに確かめてから）。

比べる基準（GPU 機・Gemma 4 12B、`specs/039-autonomous-investigation/report.md`）:

- harukaze_mix（69 題）: 引用精度 0.936・事実網羅 0.986・p50 2.7 秒
- harukaze_systems（30 題）: 引用精度 0.678・事実網羅 0.970・p50 7.4 秒
- harukaze_explore: 導く 0.616 → 深く調べる 0.832（rubric の網羅。評価者は Claude 1 者）

## 5. 気をつけること

- ユーザーとの会話は中国語。コード・コメント・コミット・UI 文言は日本語（`CLAUDE.md`・`AGENTS.md`）。main への push は毎回ユーザーの了承を得る。
- 「検証 オーナー」はどの部署にも属さない。保全システムの作業指示（保全課・製造課だけ）は見られず、深く調べるで「見られなかったもの」に出る。これは意図どおり（デモでもそのまま見せた）。
- 模擬の社内システムの「今日」は、`MOCK_TODAY` が無ければ本当の日付。評価・デモで 2026-11-18 の前提に合わせるときは `make up-mock-eval`。本当の日付だと Q-004 の期限（11-25）は過ぎている。
- Gemma 4 12B は「残りを調べる」の依頼（plan_continue）に従わないことが多い。済まないまま回答した項目は記録に残る（意図どおり）。モデルを替えたらこの率も見る。
- GPU 機を止めるかどうかはまだ決めていない（移行が済むまで残す）。
