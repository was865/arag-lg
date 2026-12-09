# 047 — 設計

## 名前で指す

```
api・worker・runner（容器）── http://inference:8090 ──┬─ この Mac の local-inference（host-gateway。既定）
                              http://inference:5001     └─ GPU 機の local-inference（ARAG_INFERENCE_IP=<Tailscale の IP>）
```

- `compose.yaml` の api・worker・runner に `extra_hosts: ["inference:${ARAG_INFERENCE_IP:-host-gateway}"]`（api-eval は api を継ぐ）。
- 容器の中では Tailscale の名前（MagicDNS）が引けないので、GPU 機は IP で書く（2026-12-09、EAP の容器で確かめた）。
- `.env` の URL（`ARAG_EMBED_URL`・`ARAG_RERANK_URL`・`ARAG_DOCLING_URL`・`ARAG_CONTEXT_BASE_URL`・`ARAG_VLM_BASE_URL`・`ARAG_CHAT_MODELS` の base_url）と管理画面の接続はすべて `inference`。

## 切り替え（`scripts/infer.py`、`make infer` / `infer-mac` / `infer-win`）

1. 向き先の `/v1/models`（4 つの名前）と `:5001/__proxy/status` を確かめる。足りなければ止まる（R4）。
2. `.env` の `ARAG_INFERENCE_IP` を書き換える（Mac は行を消す）。
3. 動いている api・worker・runner・api-eval を、ラベル `com.docker.compose.project.config_files` の組ごとに `docker compose -f … up -d --no-deps` で作り直す。開発構成（上書きあり）と本番の構成・api-eval（`compose.yaml` だけ）を混ぜない。

回答・入庫の途中で切り替えると、その処理は切れる。

## GPU 機の local-inference

local-inference の `win/`（`llama-swap.yaml`・`li.ps1`）。Mac と違うのは、会話のモデルの引擎と重み（2026-12-09 から seppia v0.6.4 + DFlash2、UD-IQ4_XS）と、torch の device が cuda であること。
最初は llama.cpp（Q4_K_M・`--n-cpu-moe 29`・MTP なし）で置き、同じ日に seppia へ替えた（下の「会話の引擎の入れ替え」）。

| | Mac（M5 Pro 48GB） | GPU 機（RTX 4090 24GB・主記憶 64GB） |
|---|---|---|
| 会話 | llama.cpp・Q4_K_M・MTP・`-np 2`（1 本 128K、KV は q8_0） | seppia・UD-IQ4_XS・DFlash2・1 本ずつ（262K、KV は int8、待ち行列 64） |
| 生成（単独） | 約 50 tok/s（2 本同時で計 72） | chat 約 200 tok/s・code 約 270（2 本同時で計 約 180） |
| prefill | 約 890 tok/s | 100K トークンで 23 秒 |
| harukaze_mix の p50 / p95 | 8.1 / 24.6 秒（`-np 2`・q8_0） | 5.8 / 10.1 秒（2 回の平均） |

数字は 2026-12-09 の実測（GPU 機は埋め込み・rerank が常駐し、解析が起きているとき）。`--n-cpu-moe` 25 では空きが 0.2GB まで落ち、prefill が半分以下になった（WDDM が追い出す）。
2 本並べる案の比較: KV f16 の 2×128K は KV 6.4GB で 33 層を CPU に置く必要があり（単独 46.8 tok/s）、q8_0 の 2×256K は 38 層（単独 42.0 tok/s）。q8_0 の 2×128K は 29 層のままで収まった。

## 会話の引擎の入れ替え（2026-12-09）

GPU 機の会話のモデルを llama.cpp から seppia v0.6.4（C++/CUDA、DFlash2 の推測）に替えた。local-inference の `trial/backend_check.py` で同じ題を比べた（常駐 3 つと解析が起きている状態）:

| | llama.cpp（Q4_K_M・`--n-cpu-moe 29`・`-np 2`） | seppia（UD-IQ4_XS・DFlash2・`--vram-budget 12gb`） |
|---|---|---|
| 口（思考の切り替え・ツール・構造化出力・画像・長い入力の正答・同時の要求） | すべて通る（`tool_choice: none` は通らない） | すべて通る（`tool_choice: none` も通る） |
| 生成 chat / code | 53 / 53 tok/s | 205 / 266 tok/s |
| 100K の入力: 最初のトークンまで / そのあとの生成 | 26 秒 / 45 tok/s | 24 秒 / 426 tok/s |
| 2 本同時の合計 | 68 tok/s | 189 tok/s（1 本ずつ処理し、残りは並ぶ） |
| VRAM の空き（最小） / 主記憶の使用 | 2.3GB / 36GB | 1.9GB / 47GB |
| harukaze_mix（2 回の平均）引用再現率 / 引用精度 / 事実網羅 / p50 / p95 | 0.975 / 0.921 / 0.997 / 8.6 秒 / 16.8 秒（`049`） | 0.982 / 0.924 / 0.989 / 5.8 秒 / 10.1 秒（`050-win-seppia-dflash2`） |

- 事実網羅の差は hm58-noans の 1 回だけで、模擬の課題（tickets）にある「10月の出荷検査の不良率は 0.4%」を引いて答えたもの（作り話ではない）。題の前提が模擬の社内システムより古い。
- MTP（`--drafter mtp`）より DFlash2 が速かった（chat 179、100K のあと 145 tok/s）。
- seppia は GGUF の標本化の既定を読まない。要求に値が無いと答えが崩れたので、llama.cpp が使っていた値を起動の引数で渡す。
- `--kv-host-budget` は既定（auto）だと主記憶 57/64GB まで使ったので 4GB に絞った。
- seppia は BSL-1.1。正式の基盤は未定なので、開発機の推論にだけ使う例外として使う人が判断した。
- Mac は llama.cpp のまま（seppia は CUDA だけ）。Mac と GPU 機で会話の重みと引擎が違うので、回答は完全には一致しない。

## 採らなかった案

- URL を 1 つずつ書き換える: 7 か所と管理画面の接続を毎回書き換えることになり、041 T4 のように漏れる。
- Mac の 127.0.0.1 の口を GPU 機へ中継する: Mac の local-inference を止められず、障害の切り分けも難しくなる。
