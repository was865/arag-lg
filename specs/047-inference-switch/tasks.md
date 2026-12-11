# 047 — タスク

- [x] T1 GPU 機に Qwen4-35B-A3B（llama.cpp CUDA・llama-swap :8090）を置き、`--n-cpu-moe` を決める（25 → 解析と同居させて 29、MTP なし）
- [x] T2 local-inference を Windows でも動かす（`win/`、torch の CUDA 版、解析の代理の Windows 対応）
- [x] T3 GPU 機で 4 つのモデル名と解析をそろえ、旧構成（TEI・Gemma）を止める — R5
- [x] T4 `inference` の名前と切り替え（`compose.yaml` の extra_hosts、`scripts/infer.py`、`make infer*`、`.env.example`）— R1〜R4・R6
- [x] T5 管理画面の接続の base_url を `inference` にする — R7
- [x] T6 埋め込み・rerank・解析の一致を Mac と GPU 機で比べる（`trial.md`）— R5
- [x] T7 harukaze_mix を GPU 機で回し、Mac と比べる（trial.md）
- [x] T8 readiness が解析の backend を起こさず、起きている途中を fail にしない（`inference.docling_check`）— R8
- [x] T9 GPU 機の会話のモデルを seppia v0.6.4 + DFlash2（UD-IQ4_XS）に替える。local-inference の `trial/backend_check.py` で口・速さ・資源を比べ、harukaze_mix を 2 回回して質が同じことを確かめる（design の「会話の引擎の入れ替え」、2026-12-09）
- [x] T10 `make up`・`up-prod` の前に今の向き先の口を確かめる（`scripts/infer.py check`、`make infer-check`。2026-12-11）— R9
