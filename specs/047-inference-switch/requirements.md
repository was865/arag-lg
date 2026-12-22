# 047 — 推論を Mac と GPU 機で切り替える（同じ local-inference を 2 か所に）

041 で推論を Mac の local-inference（入口 :8090・解析 :5001）に移した。GPU 機（Windows + RTX 4090）にも同じ local-inference を置き、
アプリはどちらにも同じ値で向けられるようにする。GPU 機の旧構成（TEI・Gemma 4 12B、`compose.gpu.yaml`）は使わない。

## 要求（EARS）

- R1. システムは、推論（会話・補助・文脈付与・図の説明・埋め込み・rerank・解析）を名前 `inference` で指す。どの機械を指すかは `.env` の `ARAG_INFERENCE_IP` だけで決まり、空ならこの Mac（host-gateway）を指す。
- R2. 利用者が `make infer-win` を実行したとき、システムは GPU 機（`ARAG_INFERENCE_WIN_IP`）の :8090 に 4 つのモデル名（`qwen4-35b-a3b`・`bge-m3`・`bge-m3-hybrid`・`ruri-v3-reranker-310m`）があり、:5001 が応えることを確かめてから、`ARAG_INFERENCE_IP` を書き換え、推論を使う容器（api・worker・runner・動いていれば api-eval）を、それぞれ起動したときの compose のファイルの組のまま作り直す。
- R3. 利用者が `make infer-mac` を実行したとき、システムはこの Mac の口を同じように確かめてから `ARAG_INFERENCE_IP` を消し、同じ容器を作り直す。
- R4. 向き先の口が揃っていないとき、システムは何も書き換えず、足りないものを示して止まる。
- R5. 両方の機械は同じ重み（sha256 が一致）を出し、埋め込みの差は平均 0.999 以上・最小 0.995 以上とする。満たすとき索引は作り直さない。
- R6. `make infer` は今の向き先と、両方の機械の口の応答を示す。
- R7. 管理画面で登録した接続の base_url も `http://inference:8090/v1` で書き、切り替えのたびに書き換えなくてよいようにする。
- R8. 解析の口が local-inference の代理（使われないと backend を止め、要求で起こす）のとき、readiness は backend を起こさない。止めているなら ok、起きている途中なら loading（失敗に数えない）、動いているなら /health で確かめる。代理の無い docling-serve はこれまでどおり /health。
- R9. 利用者が `make up`・`make up-prod` を実行したとき、システムは起動の前に今の向き先の口を R2 と同じように確かめ、揃っていなければ起動せず、足りないものと直し方を示す。Mac の local-inference は全部を出す `full` と会話のモデルだけの `code`（出先で opencode を使う型）を持つので、`code` のまま起動して回答の途中で失敗するのを防ぐ。`INFER_CHECK=0` で飛ばす。
