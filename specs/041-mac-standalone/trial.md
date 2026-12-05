# 041 試しの記録（T2）

MacBook Pro 16（M5 Pro・48GB）、電源につないだ状態。道具は local-inference の `trial/`（`embed_compare.py`・`chat_bench.py`）。

## 第 1 回（2026-12-05）: Gemma 4 12B・bge-m3・ruri reranker

版: llama.cpp 1.1.0（Homebrew、commit 171527522）・mlx-lm 0.32.2・llama-swap v279。
重み: `google/gemma-4-12B-it-qat-q4_0-gguf`（mmproj 込み）・`mlx-community/gemma-4-12B-it-4bit`・`BAAI/bge-m3` と `cl-nagoya/ruri-v3-reranker-310m` を llama.cpp の変換で F16 の GGUF に。

### 埋め込み（bge-m3、llama.cpp F16・`--pooling cls`）

索引に保存済みのベクトル（GPU 機の TEI で作ったもの）と、同じ文（文脈 + 本文）を Mac で埋め込んだものの cosine。
harukaze の 3 KB の全チャンク 202 件 + jqara から 300 件。

| 件数 | 平均 | 最小 | 1 パーセンタイル | 0.995 未満 |
|---|---|---|---|---|
| 502 | 0.999997 | 0.999942 | 0.999980 | 0 |

→ 目安（平均 0.999・最小 0.995）を大きく超える。**埋め込みは作り直さなくてよい**（R16）。

### rerank（ruri-v3-reranker-310m）

llama.cpp の変換で失敗した。llama.cpp の ModernBERT は BPE（GPT-2 形式）の語彙だけに対応し、ruri は SentencePiece（Unigram）の語彙を使う。
→ Q2 が現実になった。次の手（下の「残り」）。

### 会話（Gemma 4 12B）

| 項目 | llama.cpp（llama-server） | MLX（mlx_lm.server） |
|---|---|---|
| 1.35 万トークンの最初のトークンまで | 17.6 秒 | 17.7 秒 |
| 同じ頭で 2 回目（キャッシュ） | **0.36 秒** | 14.3 秒（効かない） |
| prefill（キャッシュなし、1.9 万トークン） | 約 740 tok/s（`-fa on -ub 2048` でも約 710） | ほぼ同じ |
| 生成 | 約 27〜30 tok/s | 約 27〜31 tok/s |
| ツール呼び出し | 正しい引数で呼ぶ | 正しい引数で呼ぶ |
| 画像 + ツール（同じ要求） | 受ける（ツールを呼んだ） | **画像を受けない**（`Only 'text' content type is supported`） |
| 日本語 5 題に簡体字が混ざる | 0 / 5 | 0 / 5 |

- Q1 は **llama.cpp** に傾く。速さは同じで、キャッシュが効き、画像も受ける。MLX で画像を使うには mlx-vlm が別に要る。
- **prefill が GPU 機よりずっと遅い**。2 万トークンの初回で約 27 秒。harukaze_mix の 1 題の入力は 1.1〜2.8 万トークンなので、
  同じ流れの 2 回目以降はキャッシュが効いても、最初の呼び出しは 15〜40 秒かかる見込み（GPU 機の p50 は 2.7 秒）。
  深く調べる（約 6.7 万トークン）はさらに重い。速さの門は置かない（design §7）が、ユーザーに見せて判断を仰ぐ。
- active が約 4B の MoE（Gemma 4 26B A4B）なら prefill は数倍速いはず。第 2 回で測る。

## rerank の候補の比較（2026-12-05）

ruri を llama.cpp で動かせないので、llama.cpp で動く rerank のモデルに替えられるかを検索の評価で比べた。
同じ索引・同じ検索（混合検索の上位 50 を rerank）で、rerank のモデルだけを替える（`eval/variants.yaml` の `mac_*`、Cohere 互換の `/v1/rerank`）。
候補はどれも llama.cpp の変換で F16 の GGUF にし、llama-server `--rerank`（`-c 65536 -np 8 -ub 8192`）で出した。基準の ruri は GPU 機の TEI。

| 題集 | 指標 | ruri（GPU 機） | japanese-bge-reranker-v2-m3-v1 | Qwen3-Reranker-0.6B | Qwen3-Reranker-4B |
|---|---|---|---|---|---|
| jqara（100 題） | nDCG@10 / recall@5 | **0.831** / **0.503** | 0.706 / 0.402 | 0.647 / 0.365 | 0.748 / 0.430 |
| jqara_en（100 題） | nDCG@10 / recall@5 | **0.645** / **0.376** | 0.525 / 0.291 | 0.526 / 0.300 | 0.627 / 0.362 |
| scifact_ja（300 題） | nDCG@10 / recall@5 | **0.844** / 0.885 | 0.797 / 0.855 | 0.827 / **0.886** | （打ち切り） |
| harukaze_mix（69 題） | nDCG@10 / MRR | **0.988** / **0.984** | 0.965 / 0.953 | 0.954 / 0.938 | （打ち切り） |
| p50（jqara） | | 197ms | 843ms | 1,505ms | 8,241ms |

- どの候補も ruri に負ける。日本語（jqara）で nDCG が 0.08〜0.18 低い。harukaze_mix でも順位（MRR）が落ちる。
- Qwen3-Reranker-4B は 1 回の検索に約 8 秒かかり、使えないので scifact_ja の途中で打ち切った。
- Qwen3-Reranker-0.6B が japanese-bge より日本語で低いのは、llama.cpp の組むプロンプトの形が合っていない恐れがある。ただ、合わせても ruri に届く見込みは薄く、追わない。
- **決定（Q2）: rerank は ruri-v3-reranker-310m のまま、sentence-transformers（PyTorch・MPS）の小さなサービスで出す**（2026-12-05、ユーザーと決めた）。
  ruri は ModernBERT-Ja（約 3 億パラメータ）でメモリの心配は無い。llama.cpp・Ollama（中身は llama.cpp）では語彙を変換できない。
  型は 310m のまま（索引・評価の基準を変えない）。埋め込みは llama.cpp の bge-m3 のまま（ずれが無いことを確かめた）。

## ruri の rerank サービス（2026-12-05）

local-inference の `rerank/server.py`（sentence-transformers 6.3・torch 2.15・MPS・SDPA、Cohere 互換の `/v1/rerank`、Starlette）。

**TEI（GPU 機）との合い**（`trial/rerank_compare.py`）: harukaze_mix の 69 問 × harukaze のチャンクから 32 件（TEI の 1 回の上限）。

| 精度 | 上位 10 の重なり（平均 / 最小） | 順位の相関（Spearman） | スコアの差の最大 |
|---|---|---|---|
| float32 | 0.991 / 0.9 | 0.99925 | 0.0021 |
| float16 | 0.996 / 0.9 | 0.99929 | 0.0027 |

→ 目安（重なり 0.9 以上）を満たす。

**速さ**（50 件・中央 183 トークン、サービスの中だけ）: float32・8 件ずつ 1.84 秒 → **float16・8 件ずつ 0.75 秒**（bfloat16 も同じ速さだがスコアの差が 0.004）。
長さで並べ替えても変わらない（sentence-transformers が中で並べている）。既定を float16・8 件ずつにした。

**検索の評価**（float16、同じ索引）:

| 題集 | 指標 | ruri（GPU 機 TEI） | ruri（Mac） |
|---|---|---|---|
| jqara | nDCG@10 / MRR / recall@5 | 0.831 / 0.917 / 0.503 | 0.830 / 0.912 / 0.503 |
| jqara_en（float32） | nDCG@10 / recall@5 | 0.645 / 0.376 | 0.644 / 0.376 |
| harukaze_mix | nDCG@10 / MRR | 0.988 / 0.984 | 0.988 / 0.984 |
| p50 / p95（jqara） | | 199 / 224ms | 506 / 612ms |

- 点は変わらない。検索の 1 回が約 0.3 秒遅くなるが、会話のモデルの prefill（15〜40 秒）に比べれば小さい。
- FastAPI は新しい版（0.165）がテレメトリ（OpenTelemetry）を積んでおり、要求のたびに落ちた。外へ出ない決まりにも合わないので Starlette だけで書いた。

## 第 2 回の 1（2026-12-05）: Qwen4-35B-A3B

2026-12-03 に公開（Apache-2.0）。MoE（35B・1 トークンあたり約 3.8B）+ n-gram の表（20.5B）+ MTP。注意は線形（Gated DeltaNet）3 層 + 疎（QSA）1 層の繰り返し。画像・ツール呼び出しに対応。
Qwen3.6-35B-A3B の後継なので、候補を入れ替えた。

- 版: llama.cpp 1.1.1-dev（commit 1579b0254、`qwen4_moe` の対応 PR #33626 は 12-03 に入った。Homebrew は 1.1.0 のままなので源から build）。
- 重み: `ggml-org/Qwen4-35B-A3B-GGUF` の Q4_K_M（計 33GB。n-gram の表は IQ4_NL で、既定の `--lazy-mode auto` でディスクから必要なところだけ読む）・mmproj Q8_0・MTP Q4_0。
- 起動: `-c 65536 -ngl 99 -np 1 -b 2048 -ub 2048 --jinja --spec-type draft-mtp --spec-draft-n-max 3`。思考は `chat_template_kwargs.enable_thinking=false` で切れる（`reasoning_content` は空）。

| 項目 | Gemma 4 12B（第 1 回） | Qwen4-35B-A3B |
|---|---|---|
| 1.4 万トークンの最初のトークンまで | 17.6 秒 | 14.5 秒（`-ub 2048` で 12.9 秒） |
| prefill（キャッシュなし） | 約 740 tok/s | 約 960 tok/s（`-ub 2048` で約 1,080。2.8 万・5.6 万トークンでも落ちない） |
| 同じ頭で 2 回目（キャッシュ） | 0.36 秒 | **0.60 秒**（線形注意の層があってもキャッシュが効く） |
| 生成（MTP あり） | 約 27〜30 tok/s | **約 66〜77 tok/s** |
| ツール呼び出し | 正しい引数で呼ぶ | 正しい引数で呼ぶ |
| 画像 + ツール | 受ける | 受ける |
| 日本語に簡体字・英語が混ざる | 0 / 5 | **1 / 5**（「后」。同じ問いを 3 回: 「变形」の变・「gas」「leaks」が混ざった） |
| 常駐のメモリ（RSS） | — | 起動直後 24.6GB → 5.6 万トークンの後 27.4GB |

- prefill は Gemma 4 12B の約 1.4 倍にとどまる。期待した「数倍」ではない。最初の呼び出しの重さ（2 万トークンで約 19 秒）は残る。
- 生成は 2 倍以上速い。キャッシュも効く。
- **言語の混ざり**が気になる。ARag の system プロンプト（日本語で答える指示）の下でどうかは評価（harukaze_mix）で確かめる。
  モデルの頁は非思考で `presence_penalty=1.5` を勧めるが、高くすると言語が混ざることがあるとも書いている（今回は 0）。
- メモリは design §4 の会話のモデルの枠（約 23GB）を 4GB ほど超える。Docker（応用）を動かしたままでも swap は 42MB、空きは 24%。
- MLX（oMLX）は n-gram の表を SSD に置く・専用の Metal の kernel があるとされるが、mlx-lm の公式の対応はまだ（第三者の oMLX は採らない）。

### ARag で harukaze_mix（2026-12-05、1 回）

会話のモデルだけを Qwen4-35B-A3B（Mac の llama-server :8311、`-c 196608 -np 2`）にした。埋め込み・rerank・文脈付与・図の説明は GPU 機のまま（同じ索引）。
`ARAG_CHAT_MODELS` に `qwen4-35b-a3b`（`host.docker.internal:8311`、temperature 0.3・思考なし、Gemma と同じ設定）を足し、`arag.eval answer --suite harukaze_mix --model qwen4-35b-a3b`。
基準は 039 T4（GPU 機・Gemma 4 12B・3 回の平均、2026-12-04。その後のコードの変更は文書と評価の構成だけ）。

| 指標 | Gemma 4 12B（GPU 機） | Qwen4-35B-A3B（Mac） | 差 | 下限（design §7） |
|---|---|---|---|---|
| 引用再現 | 1.000 | 1.000 | 0 | |
| 引用精度 | 0.936 | **0.882** | −0.054 | −0.02 を超えて落ちた |
| 事実網羅 | 0.986 | **0.964** | −0.022 | わずかに超えた |
| 回答不能率 | 0.014 | 0.000 | | |
| トークン | 11,280 | 12,091 | +7% | |
| p50 / p95 | 2.7 / 7.1 秒 | **5.4 / 14.5 秒** | 約 2 倍 | 門にしない |

落ちた題（Gemma の 1 回目と比べて）:
- **引用精度 1.0 → 0.5 が 8 題**。誤りではなく、頼まれていない関連の資料を足して引用する癖。例: 第 2 版の値を聞かれて第 3 版の値も添える（hm10・12・13）、
  台帳の単価に ERP の値を添えて「両方で同じ」と書く（hm16・17）。`rescore`（システムの出典を当たりにする）でも変わらない（0.882 のまま。Gemma も変わらない）。
- hm60-noans（答えの無い題）: 「見つからない」とまず書くが、関連の資料（担当者名・納期・購買課の内線）を 3 つ引用して付け足したので、回答不能と数えられなかった。
- hm54-multi: 事実網羅 1.0 → 0.5。
- **言語の混ざり 1 題**（hm63「前回の点検**时的**な測定値」。中国語の「时的」）。残りの 68 題は日本語のまま。
- 速さは心配したほど悪くない（キャッシュが効き、生成が速い）。p50 は GPU 機の約 2 倍。

→ 1 回だけで揺れは未確認。落ちた分の大半は「聞かれたことだけに答え、聞かれた資料だけを引く」の守り方の差で、プロンプトは Gemma に合わせて調えてある。

## 残り

- Qwen4 の harukaze_mix をあと 2 回（揺れ）。harukaze_systems・harukaze_explore も回す。
- 引用精度の差がプロンプトで縮むか（関連の資料を足さない・答えの無いときは引用しない）。Gemma を悪くしないことも確かめる。
- 第 2 回の残り: Gemma 4 26B A4B・Qwen3.8-27Bの GGUF を llama.cpp で同じように測る。KV の量子化（`--cache-type-k/v q8_0`）も比べる。
