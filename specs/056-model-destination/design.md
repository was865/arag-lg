# 056 設計

- `ModelSpec.destination`（`agent/config.py`）が R1 を決める。`GET /v1/models` の各モデルに `destination`（`internal` / `external` / null）を足す。
- `ModelCatalog.fallback` が R5・R6 を持つ。呼び出し側（runner・評価）は変えない。
- 混雑: `runner._record_crowded` が、実行の始めに `app.runs` から同じ `model_id` の `running` を数える（自分を除く。続けて聞く候補だけを作っている run は完了済みなので入らない）。従量でない（社内の）モデルだけ。
  ステップの `node` は `understand`。`explore` にすると、画面が「深く調べる」のターンと見なす（029・039）。
- 画面: `lib/chat/destination.ts` が文言と残すタグを決め、`model-picker.tsx`・`composer.tsx`・`use-models.ts` が使う。混雑の案内は `agent-activity.tsx`。
