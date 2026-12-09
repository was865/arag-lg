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

local-inference の `win/`（`llama-swap.yaml`・`li.ps1`）。Mac と違うのは、会話のモデルの専門家の 29 層を CPU に置くこと（`--n-cpu-moe 29`）、
MTP を使わないこと（専門家の一部が CPU だと受理率約 25% で遅くなる）、torch の device が cuda であること。

| | Mac（M5 Pro 48GB） | GPU 機（RTX 4090 24GB・主記憶 64GB） |
|---|---|---|
| 会話 | Q4_K_M・MTP・`-np 2`（1 本 128K、KV は q8_0） | Q4_K_M・`--n-cpu-moe 29`・MTP なし・`-np 2`（1 本 128K、KV は q8_0） |
| 生成（単独） | 約 50 tok/s（2 本同時で計 72） | 約 49 tok/s（2 本同時で各 約 37、計 73） |
| prefill | 約 890 tok/s | 111K トークンで 47 秒（約 2,400 tok/s） |
| harukaze_mix の p50 / p95 | 8.1 / 24.6 秒（`-np 2`・q8_0） | 10.0 / 23.4 秒（`-np 1`・f16 のとき） |

数字は 2026-12-09 の実測（GPU 機は埋め込み・rerank が常駐し、解析が起きているとき）。`--n-cpu-moe` 25 では空きが 0.2GB まで落ち、prefill が半分以下になった（WDDM が追い出す）。
2 本並べる案の比較: KV f16 の 2×128K は KV 6.4GB で 33 層を CPU に置く必要があり（単独 46.8 tok/s）、q8_0 の 2×256K は 38 層（単独 42.0 tok/s）。q8_0 の 2×128K は 29 層のままで収まった。

## 採らなかった案

- URL を 1 つずつ書き換える: 7 か所と管理画面の接続を毎回書き換えることになり、041 T4 のように漏れる。
- Mac の 127.0.0.1 の口を GPU 機へ中継する: Mac の local-inference を止められず、障害の切り分けも難しくなる。
