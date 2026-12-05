# 041 MacBook 1 台で動かす — 設計

状態: 草案（2026-12-04）。数字はどれも Web で調べた値か見積もりで、この機械ではまだ測っていない。tasks の 2 で測って書き直す。

## 1. 形

```
ARag（このリポジトリ）                          local-inference（別のリポジトリ。ARag に依存しない）
応用（Docker Desktop、メモリの上限 約 8GB）       推論（macOS の上、Metal。launchd で常駐）
web :3100・api :8100・runner・worker        ┌ 入口 :8090（llama-swap。OpenAI 互換 + /v1/rerank）
postgres・qdrant・redis・mailpit   ─ HTTP ─▶ │   ├ 会話・補助・文脈付与・図の説明（llama-server か mlx_lm.server）
mock-systems                                │   ├ embed（bge-m3）
                                            │   └ rerank（ruri-v3-reranker-310m）
  host.docker.internal で指す                 └ docling-serve :5001（MPS）
```

- 応用のコードは変えずに済む見込み。埋め込みの `openai`・rerank の `cohere` は specs/016 ですでに選べる（`ARAG_EMBED_PROVIDER`・`ARAG_RERANK_PROVIDER`）。
  会話のモデルは `ARAG_CHAT_MODELS` の `base_url` を入口に向けるだけ。
- 推論の置き場所の切り替えは `.env` の次の値だけ:

| 値 | GPU 機 | Mac 1 台 |
|---|---|---|
| `ARAG_EMBED_PROVIDER` / `ARAG_EMBED_URL` | `tei` / `http://<GPU機>:8081` | `openai` / `http://host.docker.internal:8090/v1` |
| `ARAG_RERANK_PROVIDER` / `ARAG_RERANK_URL` | `tei` / `http://<GPU機>:8084` | `cohere` / `http://host.docker.internal:8090/v1` |
| `ARAG_DOCLING_URL` | `http://<GPU機>:5001` | `http://host.docker.internal:5001` |
| `ARAG_CHAT_MODELS` の `base_url`・`ARAG_CONTEXT_BASE_URL`・`ARAG_VLM_BASE_URL` | `http://<GPU機>:8093/v1` | `http://host.docker.internal:8090/v1` |

- ポート :8090 は以前の Qwen3-8B と同じ番号だが、GPU 機では 2026-11-28 に外したので重ならない。Mac の応用のポート（3100・8100・5433・6343・6380・8025・8201〜8204）とも重ならない。

- GPU 機は変わらない。`compose.gpu.yaml` も GPU 機の上の動いているサービスもそのまま。作り直しも要らない。`.env` を GPU 機の値に戻せば、いつでも今の構成に戻る。

## 2. 推論の側（別のリポジトリ local-inference）

ARag の外に置き、ほかの項目からも同じ口で使う。ARag の名前は出さない。中身の設計は local-inference の README に書き、ここには ARag との約束だけを書く。

- 置き場所: `~/Documents/projects/local-inference`（git。push するかはユーザーが決める）。
- 中身（予定）: `llama-swap.yaml`（モデル名 → 起動の命令）・`launchd/*.plist`（入口と docling-serve の常駐）・`Makefile`（`up`・`down`・`status`・`logs`）・
  `models.md`（重みの取得の手順と版・ファイルの hash）。
- 名前: launchd のラベルは `local.inference.*`、ログは `~/Library/Logs/local-inference/`、重みは `~/Library/Caches/local-inference/models/`（git に入れない）。
- 入口は同じ機械の上だけで聞く（`127.0.0.1` と Docker の内側から届く口だけ）。LAN・Tailscale に出すときは llama-swap の API キーを付ける（今はやらない）。
- embed と rerank は常に載せる（`groups` で入れ替えの対象から外す）。入れ替わるのは会話のモデルだけ。ほかの項目が別の会話のモデルを呼ぶと ARag のモデルが下ろされるが、
  ARag の側は待った時間を `model_load` として記録する（§3）。

ARag との約束（ARag が使う名前と口。local-inference はこの名前で出す）:

| 役 | モデル名 | 口 |
|---|---|---|
| 会話・補助・文脈付与・図の説明 | `qwen4-35b-a3b`（2026-12-05 に決めた。基準は `gemma4-12b`。T9） | `POST /v1/chat/completions`（画像・ツール呼び出しを含む） |
| 埋め込み | `bge-m3` | `POST /v1/embeddings` |
| rerank | `ruri-v3-reranker-310m` | `POST /v1/rerank`（Cohere 互換） |
| 解析 | — | docling-serve `:5001`（今の API のまま） |

- ARag の設定は今の Hugging Face の名前（`BAAI/bge-m3`・`cl-nagoya/ruri-v3-reranker-310m`）のまま変えない。local-inference は llama-swap の別名（`aliases`）で
  この名前も受ける。ARag の `ARAG_EMBED_MODEL` を変えると `Content.embed_model` と食い違い、全件が `reindex` の対象に見えるため。

## 3. 記録（R8〜R11）

- 応答の `model`: `ChatOpenAI` の応答の `response_metadata["model_name"]` を、モデル呼び出しのステップに入れる。頼んだ名前と違えば `system` のステップ `model_mismatch`。
- 読み込みの待ち（R10）: llama-swap は読み込みが済むまで要求を止めて待たせる。応用は呼ぶ前に入口の `/running` を見て、目的のモデルが載っていなければ
  `model_load` のステップを始め、`GET /upstream/<モデル>/health`（読み込みが済むまで返らない）で読み込ませてから閉じる（待ち時間・前に載っていたモデル）。
  生成の時間と混ざらず、補助モデルの時間切れ（質問の理解は 15 秒）にもかからない。`/running` が無い入口（vLLM・外部 API）では何もしない（`arag/model_entry.py`・`agent/model_load.py`）。
  画面は `model_load` が開いている間「モデルを読み込み中」を出す（`system-fields.tsx`・`chat.ts`）。
- readiness（R11）: `chat` の確かめを足す。目録の先頭の自前のモデルに `max_tokens=1` の生成を投げ、結果を 60 秒キャッシュする。
  読み込み中で返事が遅いときは `loading`（失敗にはしない）。

## 4. メモリの配分（48GB、見積もり）

| 用途 | 目安 |
|---|---|
| macOS・アプリ | 約 10GB |
| Docker（応用） | 約 8GB（今の Docker Desktop の設定 8GB） |
| embed + rerank | 約 2GB |
| docling（解析中だけ） | 約 3GB |
| 会話のモデル（重み + KV） | 残り約 23GB |

- macOS の既定で GPU が使えるのはメモリの約 3/4（約 36GB）。上の配分なら既定のままで足りる見込み。足りなければ Q3。
- 会話のモデルの KV は、深く調べるの 1 題の入力（約 6.7 万トークン）が入る長さを取る。足りなければ文脈長を 32k に抑え（今の GPU 機と同じ）、それで評価する。

## 5. 候補と試し（R16〜R18、tasks の 2・3）

| 役 | モデル | 4bit の大きさ | 見どころ |
|---|---|---|---|
| 基準 | Gemma 4 12B | 約 8GB | 引擎だけ替えた差を測る |
| 本命 | Gemma 4 26B A4B（MoE） | 約 16GB | 同じ系列。テンプレート・ツール呼び出しの形が同じで危険が最も小さい |
| 本命 | Qwen4-35B-A3B（MoE、2026-12-03 公開。Qwen3.6-35B-A3B と入れ替え） | 約 33GB（うち n-gram の表 11.5GB は必要なときにディスクから読む。常駐は約 22〜27GB） | 線形注意 + 疎な注意で長い入力に強いとされる。中国語・英語が混ざらないか。配分はきつい |
| 対照 | Qwen3.8-27B（dense） | 約 16GB | 能力の上限。prefill が重い |

- 試しで測るもの（各候補 × 引擎 2 つ）: 2 万トークンの入力の最初のトークンまでの時間・生成の速さ・同じ頭の 2 回目（キャッシュの効き）・
  画像の入力とツール呼び出しが同時に使えるか・日本語の短い回答 10 題で中国語が混ざるか。結果は `specs/041-mac-standalone/trial.md`。
- M5 Pro の帯域は約 307GB/s。効くのは prefill なので MoE を優先する。プロンプトの頭（system・ツールの定義）は固定のままにして、キャッシュを効かせる。

## 6. 埋め込み・rerank の合わせ（R16）

- 埋め込み: harukaze_mix の全チャンクから 500 本を選び、TEI（GPU 機）と Mac の引擎で埋め込み、cosine を比べる。
  目安は平均 0.999 以上・最小 0.995 以上。下回るなら Mac の引擎で埋め込みだけを作り直してから R17 を回す。
- **今の `reindex` は埋め込みだけの作り直しにならない**（2026-12-04 にコードで確かめた）。`reindex` は入庫のジョブを再投入し、
  保存済みの docling.json で再解析は省くが、図の説明（`describe_figures`）と文脈付与（`contextualize`）は LLM でやり直す（`ingest/pipeline.py`）。
  それでは索引の文が変わり R15 が崩れる。そこで新しく `arag.cli reembed` を作る: DB に保存したチャンクの文・文脈をそのまま使い、
  dense ベクトルだけを計算して Qdrant の点を上書きする（sparse・payload・チャンクの ID は変えない）。作り直した件数・モデル名を出力し、
  `Content.embed_model` を更新する。偽の埋め込みでテストし、チャンクの文と文脈が変わらないことを確かめる。
- rerank: harukaze_mix の質問ごとの候補（今の検索の上位 50）で、TEI と Mac の順位の上位 10 の重なりを比べる。目安 0.9 以上。
- llama.cpp で ruri-v3-reranker（ModernBERT）は動かなかった（語彙が SentencePiece）。llama.cpp で動く rerank の候補 3 つも ruri に負けた（`trial.md`）。
  そこで rerank だけは local-inference に小さなサービスを置く: sentence-transformers の `CrossEncoder`（`device="mps"`、SDPA）で ruri-v3-reranker-310m を載せ、
  Cohere 互換の `POST /v1/rerank` だけを出す。launchd で常駐、`127.0.0.1` だけで聞き、`HF_HUB_OFFLINE=1`。入口の llama-swap はこのサービスへ振り分ける
  （llama-swap の `proxy` で外の口を指す）。

## 6a. 入れ直しの比べ（R19・R19a）

- 内容（`contents`）は内容ハッシュで全 KB が共有する。同じファイルを別の KB に上げても解析・文脈・ベクトルを使い回すので、そのままでは新しい入庫を比べられない。
- アップロードに札（`reparse=T`、管理者だけ）を付けると、内容ハッシュを `sha256("<元のハッシュ>:reparse:<T>")` にして別の内容として積む。原本は同じ bytes を別の場所に置く。同じ札なら同じハッシュになり、やり直しても重複にならない。ごみ箱・GC・payload の同期は普通の内容と同じに扱う。
- 評価は `--kb-tag T` で KB「評価: <題集>（T）」を作って使う（`ingest`・`answer`・`eval-users`）。古い KB と同じ題集・同じ利用者で比べる。

## 7. 落ちてよい幅（R17）

GPU 機・Gemma 4 12B の値（`specs/039-autonomous-investigation/report.md`）を基準に、3 回の平均で比べる。

| 題集 | 基準 | 下限（案） |
|---|---|---|
| harukaze_mix（69 題） | 引用精度 0.936・事実網羅 0.986 | 各 −0.02 |
| harukaze_systems（30 題） | 引用精度 0.678・事実網羅 0.970 | 各 −0.03（題が少なく揺れが大きい） |
| harukaze_explore | 深く調べる 0.832 | −0.03 |

- 速さは門にしない（機械が違うので）が、p50・p90・最初のトークンまでを並べて報告する。GPU 機の p50 は mix 2.7 秒・systems 7.4 秒。
- 3 回の揺れが下限の幅より大きいときは、門を決め直す前にユーザーに見せる。

## 8. 採らなかったもの

- 推論も Docker に入れる: Metal が使えず CPU になる。
- LiteLLM を入口にする: 重い。enterprise の部分のライセンスを確かめる手間がある。今は要らない機能が多い。後で外部 API と混ぜるときに見直す。
- 入口を自前で書く: 読み込み・入れ替え・待たせ方を作り直すことになる。
- 先に入庫し直す: 解析・文脈・ベクトルが一緒に変わり、点の差の出どころが分からなくなる（R15）。

## 9. ライセンス（採る前に確かめる）

llama.cpp（MIT）・llama-swap（MIT と言われている）・mlx-lm（MIT）・docling-serve（MIT）・sentence-transformers（Apache-2.0、Q2 のときだけ）。
モデルの重みは候補のどれも Apache-2.0 と言われている。どれも原本で確かめて `specs/000-overview/licenses.md` に書いてから使う。
