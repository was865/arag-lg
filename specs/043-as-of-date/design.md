# 043 基準日と、確かめられなかった数字の見せ方 — 設計

## 基準日の流れ

```
arag.eval answer（golden.yaml の today）
  → POST /v1/runs { as_of: "2026-11-18" }   … 評価用の api（auth_mode=dev）だけ受ける（R2）
  → runs.request.as_of
  → runner: RunContext.as_of
      ├ system_prompt の「今日は …」（R3。深く調べるは同じプロンプトから取る）
      ├ McpRun.caller（Caller.as_of）→ 身元の JWT の claim `as_of`（R4）
      └ 記録: record_system(kind="as_of")（R5。「画像」のノードを通ったように見せないよう、質問の理解の段に出す）
  → 模擬の社内システム: verify_identity が claim を読み、要求ごとの contextvar に入れる → today() が先に見る
```

- `Caller` に `as_of: str | None = None` を足す。`identity_token` は値があるときだけ claim に入れる（無ければ今までと同じトークン）。
- 模擬の `today()` の順: 要求の基準日 → `MOCK_TODAY` → 実際の今日（JST）。`current_basis()`（時点）も同じ日付を使う。
- 本物のシステムは claim を知らないので無視する。基準日は評価用の api でしか受けないので、本番の回答に混ざらない。

## 数字の注意

- `UnverifiedNumbersNotice` に回答の本文を渡し、純関数 `numberContext(answer, n)`（`web/src/lib/chat/`）で前後 12 文字ほどを切り出す。
  数字の前後が数字・小数点のとき（`19` が `2019` の一部など）は同じ数字とみなさない。引用の印 `[n]` は外してから探す。
