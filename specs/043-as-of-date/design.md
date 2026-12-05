# 043 評価の「今日」と、確かめられなかった数字の見せ方 — 設計

## 評価の「今日」

```
make up-mock-eval
  ├ runner: ARAG_TODAY=2026-11-18 → Settings.today → RunnerDeps.today → RunContext.as_of
  │    ├ system_prompt の「今日は …」（R1。深く調べるは同じプロンプトから取る）
  │    └ 記録: record_system(kind="as_of")（R3。「画像」のノードを通ったように見せないよう、質問の理解の段に出す）
  └ mock-systems: MOCK_TODAY=2026-11-18 → today()
```

- 日付は環境変数で全体に 1 つ。評価の api（api-eval）は run を runs 表に入れるだけで、答えるのは共通の runner なので、runner の環境に入れる。
- 本物の ERP（Odoo の erp-mcp）は今までどおり `ERP_TODAY`。
- 要求ごとに基準日を渡す案（run の要求の `as_of` → 身元の JWT → 模擬の要求ごとの日付）は、api・MCP の身元・模擬・評価・題集にまたがって複雑なので採らなかった。

## 数字の注意

- `UnverifiedNumbersNotice` に回答の本文を渡し、純関数 `numberContext(answer, n)`（`web/src/lib/chat/`）で前後 12 文字ほどを切り出す。
  数字の前後が数字・小数点のとき（`19` が `2019` の一部など）は同じ数字とみなさない。引用の印 `[n]` は外してから探す。
