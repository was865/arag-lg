# 048 — 設計

- `AgentCfg.review_off: tuple[str, ...]`。`clamped` が `REVIEW_LABELS` の種類だけを、確認の並びの順に残す（`all` は全部）。
- `middleware.pick_review` は済んだ種類と止めた種類を合わせて `review_rules.pick` に渡す。`reason_review`・`explore` の言語の書き直しも止めた種類を見る。
- `record_review_pass` は `off` を入力に足し、要約に「設定で止めた確認: …」を添える。
- 評価: `run_case` → 要求の `agent_cfg.review_off`。比べる構成は
  - `all-on`: 今の既定
  - `keep-core`: `slots`・`phantom`・`current`・`system_missed` だけを残す（他は `--review-off`）
  - `all-off`: `--review-off all`
  題集は harukaze_mix・harukaze_systems・harukaze_plant・handbook_structure。網羅・誤り・時間・トークンで比べる。
