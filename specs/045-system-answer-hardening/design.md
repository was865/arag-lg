# 045 — 設計

## 呼び出しの数え方（R1・R2・R4・R5）

- `McpRun` に `rounds`（社内システムを呼んだモデルの応答の ID）・`round_calls`（応答ごとの件数）・`max_parallel`・`blocked`（上限で呼ばなかった呼び出し）を足す。
  `max_calls` は「応答の回数」の上限になる（名前は設定と合わせて残す）。
- 応答の ID は、ツールの `ToolRuntime.state["messages"]` から、その `tool_call_id` を持つ `AIMessage` を探して決める（見つからなければ呼び出しの ID）。
- `invoke` は上限で呼ばなかったとき `m.blocked` に足し、`exhausted`（新しい応答では呼べない）を立てる。
- `StepMiddleware` は、ツールの後で呼び出しが `m.blocked_ids` に入っていたら `tool_seen` から外す（例外で失敗した呼び出しは外さない）。
- `review_rules` の `_current`・`_system_missed`・`_system_gap` は `McpRun.exhausted` のとき見ない。

## 時点の違う値・番号ごとの引用（R6・R8、取り下げ）

正規表現で回答の行と出典の行を突き合わせる規則（`domain/stale.py`・番号ごとの `uncited`）を一度作ったが、
規則を増やす方向なので外した。値を出典に結び付ける設計は `specs/046`。

## 数字の照合（R7）

`Draft.numbers` は出典の台帳（本文と `record` の `basis`・`fetched_at`）も照合先に入れる。`numbers.strip_codes` が番号と時刻を消してから数を拾う。

## 要約（R9・R10）

`settings.summarize_at_tokens` を `Deps` → `build_agent` に渡す。深く調べるも同じ値（以前は 12,000 の 2 倍で 24,000）。
指示は `prompts/agent_summarize.md`（`{messages}` を含む）。

## 貼られた文（R11）

`system_questions.own_words(question)` が長い引用を除いた文を返し、`missed_systems` はそれを使う。

## 最初の検索（R12）

`op_search(..., rewrite=False)`。`primer._search` は今の値を問う質問で社内システムを使えるとき `rewrite=False` を渡し、書き換えるはずだったときに `system` の記録（`rewrite_skipped`）を残す。
