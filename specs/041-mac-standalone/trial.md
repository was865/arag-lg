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

## 残り

- rerank の手（Q2）: (a) TEI を Metal 付きで自分で build する（GPU 機と同じ引擎でずれが無い。Rust の道具が要る）・
  (b) sentence-transformers（MPS）で `/v1/rerank` を出す小さなサービスを local-inference に書く・(c) llama.cpp の変換を SentencePiece に対応させる（上流に手を入れることになる）。
- 第 2 回: 候補 3 つ（Gemma 4 26B A4B・Qwen3.6-35B-A3B・Qwen3.8-27B）の GGUF を llama.cpp で同じように測る。
