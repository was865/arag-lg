# 039 — 設計

導く流れ（`investigate` と確認の規則）は変えない。深く調べるを選ばない限り、今と同じノード・同じ辺を通る。

## 流れ（`flow.py`）

```
read_image → understand ─┬─ mode=deep ─────→ explore ─→ finalize ─→ followups
                         ├─ chat ──────────→ investigate …（今のまま）
                         └─ docs ─→ primer_search …（今のまま）
```

- `route_after_understand` は、要求の `mode == "deep"` を最初に見る。`understand` は deep のときも走らせ（問いの種類と検索語は `explore` のシステムの文に参考として渡す）、
  導くときに `kind == "explore"` なら完了のイベントに `suggest_deep: true` を載せる（R3）。
- `understand` の `Kind` に `"explore"` を足す。導く流れでは `explore` を `docs` と同じに扱う（今の振る舞いを変えない）。プロンプト `prompts/understand` に R1 の場面の説明を足す。
- `explore` は `create_agent` のサブグラフ。`investigate` と道具の実装（`ops.py`）・ステップの記録（`StepMiddleware`）・要約・モデルの切り替えを共有し、次を替える:

| | investigate（導く） | explore（自律） |
|---|---|---|
| 最初の検索 | primer が必ず行う | 行わない。システムの文に範囲の KB の概要（023）・文書の数・`understand` の検索語を参考として入れる |
| ツールの強制 | 最初は `tool_choice="any"` | 強制しない |
| 区切り | `max_steps`（5〜20） | 予算（トークン・時間・呼び出し数） |
| 確認 | `guard`・`review` の差し戻し | 無し。`explore` の後はそのまま `finalize` |
| 道具 | 9 + 社内システム | 9 + 社内システム + `update_plan`・`read_note`・`delegate`・`compare_documents`・`grep_sections`・絞り込みつき `list_documents` |
| 社内システムの回数（1 ターン） | `ARAG_MCP_MAX_CALLS`（6） | `ARAG_DEEP_MCP_MAX_CALLS`（30）。全体は予算で止める。T17 で 6 回では突き合わせの部品を回り切れなかった |
| 同じ呼び出しの繰り返し | 実行せず、前の結果を使うよう返す（031 R4） | 同じ。3 回続いたら、ツールを外して集めたもので回答を求める（`repeat_final`）。T15 の実行で、文書名で `table_query` を呼べず `list_documents` を 6 回繰り返して予算を使い切った |
| ツールを外した後の空の応答 | — | やり直すとき「集めた結果で回答を書いて」を足す（Gemma は履歴にツールの呼び出しがあってツールが無いと空を返すことがある） |
| 要約の閾値 | 今の値 | 今の値の 2 倍（モデルごとの文脈長は目録に無いため） |
| システムの文 | `prompts/agent_system` | `prompts/agent_explore` の「進め方」＋ `agent_system` の「ツールの使い分け」から後ろ（資料の扱い・回答の決まりは同じ）。理解の検索語を参考に添える |

- 空の生成のやり直しは `explore` の中の middleware（`ExplorePolicyMiddleware`）で 1 度だけ行う（`guard` を通らないため）。記録は今の `empty_generation` と同じ。
- `understand` は deep のとき質問文での検索を並行に走らせない。`ask_user` で止まったら、`finalize` は経路によらず聞き返しで確定する。
- 勧め: 完了のイベントの `deep_offer`（`suggest` = 探索の質問・回答の上 / `fallback` = 資料なし・回数の上限・下書きへの退避・回答の下）。

## 状態（checkpoint に入るもの）

`ExploreState(AgentState)` に足す。runner の停止から続けるとき（R12）と、聞き返しの後に続けるとき（R11）に要るので、`RunContext` ではなく状態に置く。

| 欄 | 中身 |
|---|---|
| `plan` | `[{id, text, status: todo|doing|done|dropped}]` |
| `notes` | `{n: {tool, args, text, artifact}}`（退避したツールの結果。R8） |
| `budget_used` | `{tokens, calls, started_at}`（再開しても時間を数え直さないため） |

- 出典（`CitationRegistry`）は今どおり実行の文脈で持ち、確定のときに保存する。続きのターン（聞き返しの答え）では出典番号は振り直しになるので、
  前のターンの結果は `notes` と計画で引き継ぐ（システムの文に「今の計画」と「退避した結果」の一覧を毎回出し、`read_note` で読み直せる）。

## 予算（`BudgetMiddleware`、R6）

- 既定は `settings` の `ARAG_DEEP_BUDGET_TOKENS`・`ARAG_DEEP_BUDGET_SECONDS`・`ARAG_DEEP_BUDGET_CALLS`（値は Q2。範囲の外は `DeepBudget.clamped` で丸める）。
  管理者は `.env` で変える（実行時の設定を持つ画面がまだ無いので、設定画面は作らない。要るようになったら別の仕様で）。
- `awrap_model_call`: システムの文の末尾に「残りの予算: 約 N トークン・M 分・ツール K 回」を付け、応答の後に使ったトークンとツールの呼び出し数を `budget_used` に足す。
  使った割合（3 つのうち最大）が 85% を超えたら「新しい調査を始めず、集めたもので回答を書く」を足し、ツールを渡さずに呼ぶ（その 1 回は予算を少し超えてよい）。
- それでも回答が空なら `no_answer_reason = "budget"`。回答があれば普通に確定する（予算で打ち切ったことは記録に残る）。
- 記録: `budget_status`（25%・50%・75% を超えたとき）・`budget_final`（ツールを外して回答を求めたとき）。

## 計画（`update_plan`、R7）

- `explore_tools.update_plan(items)`。`plan` を置き換える（`Command` で状態を更新。項目の整えと差は `domain/plan.py` の純関数）。
- 記録: ツールのステップ（`update_plan`）の出力に、今の計画と前との差（足した・外した・状態が変わった）を入れる。
  画面は最後の `update_plan` のステップから今の計画を出す（別のイベントは足さない）。ツールの記録に構造を足す口は `RunContext.tool_extras`。
- 計画は呼ぶたびにシステムの文の「今の計画」に出す（要約で古いメッセージが消えても見失わない）。
- 計画は回答の一部ではない。ターンの始めに空にする。深く調べるの聞き返しに答えたターンだけ引き継ぐ（R11、`deep_continue` を記録）。

## 結果の退避（`read_note`、R8）

- `explore` 用の `NoteMiddleware.awrap_tool_call`: ツールの文が 4,000 字（`domain/notes.NOTE_MIN_CHARS`）を超えたら、本文を `notes[n]` に入れ、
  モデルには資料の一覧（出典番号・文書・見出し。資料のタグから読む）と「全文は read_note("note:n")」を返す。`StepMiddleware` より外側に置くので、ステップの出力には本文が残る。
  `read_note`・`update_plan`・`ask_user`・`calculate` の結果は退避しない。記録: `note_saved`。
- `notes` は reducer で合わせる（並行のツールが同じ段で退避しても衝突しない。空の辞書でターンの始めに空にする）。番号は `RunContext.notes_used` で重ならないように振る。
- `read_note(ref, start=0, length=4000)`。
- 数字の照合（`record_number_check` → `draft_of`）は、深く調べるとき、ターンのメッセージに加えて `notes` の本文と出典の本文を資料として数える
  （退避で照合が「見当たらない」と誤らないため）。`draft_of` に資料の追加の引数を足す。

## 子の調査（`delegate`、R9）

- `delegate(task: str, document_ids?: list[str], budget_share: float = 0.2)`（`explore.make_delegate`）。
  ツールの中で子の `create_agent`（`explore` と同じ道具から `delegate`・`ask_user` を除いたもの、`checkpointer=False`）を `astream` する。
  親の会話を持ち込まず、結果だけ返す。子の実行文脈は親の写し（出典・統計・予算を別にし、`child=True` でシステムの文に「任された調査」を足す）。
  子の checkpoint は取らない（runner が止まったら、親の再開で子はやり直しになる）。`kb_ids` の絞り込みは入れない（文書の絞り込みで足りる）。
- 子の予算は親の残りから `budget_share` を切り出す（時間は親の残りすべて）。子が使ったトークンと呼び出し数は親の実行文脈（`RunStats.child_*`）に足し、
  親の予算の判断と run のトークン（月の上限）に入れる。同時に 3 つまで（`RunContext.delegate_slots`）。
- 子のモデルの出力はツールの中で動くので、親のストリームには `tools:` の名前空間で届く。runner はそれを回答の本文・トークンに数えない。
- 出典: 子は自分の `CitationRegistry` を持つ。親は `CitationRegistry.adopt` で子の引用した資料を登録し、`domain/citations.renumber` で
  子の `[n]` を親の番号に付け直してからモデルに渡す（資料の抜粋も添える）。子の出典は親の出典になるので、数字の照合にも使われる。
- 記録: 子のステップは ID を `<delegate の呼び出し ID>/<子の ID>` にし、`parent_id` を delegate の呼び出し（子の中の入れ子はその下）にする。

## 新しい道具（R10）

- `compare_documents(a, b)`: 2 つの文書の章を見出しで突き合わせ（正規化した見出しの一致 → 残りは `difflib` の近さ。`domain/compare.py`）、
  増えた・消えた・変わった章と、変わった章の行の差分を返す。`DocumentStore.sections` を使う。出典は両方の文書の章（変わった章は前と後の両方）。
- `grep_sections(pattern, document_ids?)`: 範囲の章の本文を Postgres の正規表現（`~*`、大文字小文字を区別しない）で探す（`DocumentStore.grep_sections`）。
  100 件・1 文書 10 件まで。パターンは 200 字まで、入れ子の量指定（`(a+)+` の形）と Python で読めないものを弾く。`SET LOCAL statement_timeout = '3s'`。
  Postgres で失敗したら理由の文を返す（例外にしない）。一致した章を出典にし、一致の前後だけを見せる。
- `list_documents(query?, kind?, registered_after?, folder?)`: 深く調べるだけ絞り込みのある版に替える（`DocumentStore.list_filtered`）。
  導く流れのツールの説明は変えない（導く流れの評価を動かさないため）。文書に更新日は無いので、登録日で絞る。

## 実行（runner）

- `Run.request.mode`（`"guided"` 既定 / `"deep"`）。
- 同時の数（R14）: `Runner.tick` が `mode` を見て、deep は `ARAG_DEEP_CONCURRENCY`（既定 2）の枠でしか取らない。
  取る問い合わせを 2 つに分ける（`claim(kind="guided")` を先に、枠に空きがあるときだけ `claim(kind="deep")`）。
  待っている deep の run には `run.queued`（`position` は 1 から）を送る（順番が変わったときだけ）。取ったときは `deep_queued`（待った秒数）を記録する。
- 再開（R12）: `reap_stale` は `mode == "deep"` の run を `failed` にせず `queued` に戻し、`request.resume_count` を増やす（`ARAG_DEEP_RESUME_MAX`、既定 3 回まで）。
  runner は checkpoint の最後から `astream(None, config)` で続ける（中断の前のモデル呼び出しはやり直さない）。
  中断の前に送ったステップは Redis Stream から読み戻して保存に含め、`run_resumed` を記録する。
  分岐の位置は最初の実行で `request.start_checkpoint_id` に覚えておき、再開でも同じ位置を保存する。
- 1 つの run の上限時間は `mode` ごと（deep は予算の時間 + 60 秒。超えたら `failed`・`timeout`）。`recursion_limit` も deep は呼び出しの予算から決める。
- 月の上限（R15）: `monthly_token_limit` が設定されていて、今月の残りが deep の予算のトークンより少なければ 409 `deep_quota_short`（残りを文に添える）を返す。
  画面で確かめた後に `confirm_partial: true` を付けて送り直すと、予算のトークンを残りまで減らして（`request.budget_tokens`）始める。

## 画面

- 入力欄: モデル選びの隣に「深く調べる」の切り替え（`DeepToggle`、`aria-pressed`）。予算の目安（「最大 10 分ほど」）は title に出す。
  送ったら切り替えを戻す（時間とトークンを多く使うので、続けては使わない）。
- 回答: `deep_offer` が `suggest` なら回答の上、`fallback` なら回答の下に「深く調べる」（`DeepOffer`）。最後のターンにだけ出す。
  押すと同じ質問を `mode: "deep"` で新しく聞く。勧めはメッセージの `request.deep_offer` に残し、`MessageOut.deep_offer` で読み直しても出す。
- 実行中: `DeepProgressPanel`（今の計画を状態の `Badge` つきで・予算の割合の細い棒・子の調査の数・待っているときは順番）。
  中身はステップから組み立てる（`lib/chat/deep.ts` の `deepProgress`。最後の `update_plan`・最後の `budget_status`/`budget_final`・動いている `delegate`）。
  計画の状態は濃淡で分ける（朱は使わない）。予算が尽きてまとめに入ったら棒を `danger` にする。
- 計画の見せ方（R25。2026-12-04）: 状態の `Badge`（まだ・調べ中…）をやめ、Claude Code の作業一覧と同じく印で出す
  （まだ＝空の丸・調べ中＝回る輪・済み＝印・やめた＝横線と取り消し線）。見出しに「済み n/m」（やめた項目は数えない）。
  終わった後は予算を出さず、見出しのボタン（`aria-expanded`）で開く畳んだカードとして回答の上に残す。調べ中のまま終わった項目は半分を塗った丸。
  `plan_unfinished` があれば「n 項目は、モデルが済みにしないまま回答しました」。
- 計画の更新を求める（R24）: `ExplorePolicyMiddleware` が、最後の `update_plan` からツールを呼んだ応答の数を数え（`rounds_since_plan`）、
  済んでいない項目があって 2 以上なら、システムの文に「## 計画の更新」を足す（予算・繰り返しでツールを外した後は足さない）。
  記録はちょうど 2 になった呼び出しで 1 度。回答（ツール呼び出しの無い、空でない応答）を書いた時点で済んでいない項目があれば `plan_unfinished`。
  Gemma 4 12B は計画を最初に立てたきり直さないことが多かった（報告の題で 5 項目すべて「まだ」のまま回答）。プロンプトの一文と合わせ、
  直したあとは 1 ツールごとに計画を直すようになった。
- 計画を閉じる（R26）: 回答を書いた応答で済んでいない項目があれば、`plan_close.close_plan` が補助モデルに
  済んでいない項目（番号つき）と、呼んだツール（引数と結果の冒頭 200 字、最大 40 件）を渡し、`{"done": [番号]}` を受ける。
  番号は済んでいない項目のものだけを採る。閉じた計画は状態（`plan`）と記録（`plan_close` の出力の `plan`）に入れ、画面の計画はこれを最後の計画とする。
  「報告書を作成する」が毎回残るのは規則の作りの問題だった（回答を書くと調査が終わるので、済みにする機会が無い）ので、計画に入れないよう頼む。
  3100 の報告の題: 「課題の管理」の項目は、検索語が HP-300 で PM-04 を調べていなかったため、正しく済みにならなかった。
- 調べ残しを調べる（R27）: `ExplorePolicyMiddleware` が、閉じた後の残りがあり `can_continue`（ターンに 1 度・予算や繰り返しで
  ツールを外していない・子の調査でない）なら、同じ要求のシステムの文に「## 調べ残し」（残りの項目）を足してモデルを呼び直し、
  その応答を返す（最初の回答は返さないので履歴に入らない）。モデルの強さに依らない流れの決まり（計画が済まないまま提出しない）。
- 上限と費用の予算（R28。2026-12-04）: ローカルのモデルはトークンに費用が掛からないので、トークンで調査を区切ると回答が悪くなるだけだった。
  `ModelSpec.metered`（tags に `local` が無ければ従量。分からなければ安全側で従量）。runner はローカルなら `DeepBudget.tokens=None`、
  `used_fraction`・`remaining_text`・`share` はトークンを外す。`_check_limits` は従量のモデルにだけ月の上限を掛け、
  ローカルのモデルの id のメッセージを数えない（model_id の無い古いメッセージは数える）。深く調べるの開始（`deep_queued`）に上限を記録し、
  画面は始めから「経過 m:ss（最大 n 分）」を 1 秒ごとに進める（送った時刻＋枠を待った秒から数える）。従量のモデルは今までどおり割合の棒。
  上限の決まり（時間・回数）は、使った割合が 85% を超えたらツールを外してまとめる、で変わらない。
- やめた理由（R29）: `PlanItem.note`（80 字まで）。`plan.normalize` が残し、`render` は「（理由）」を添え、`close` は保つ。
- 補助モデルの確認を流さない: 計画を閉じる確認（R26）と理由の確認は model のノードの中で補助モデルを呼ぶ。runner は model のノードの
  断片を回答として流すので、補助モデルの呼び出しには LangGraph の `nostream` の tag を付ける（付けないと `{"done": …}` が回答の欄に出た）。
- 月の上限の確認（R15）: 409 `deep_quota_short` のとき、送った体のターンを外し、確認のダイアログ（`alert`）を出す。「残りの分で始める」で `confirm_partial: true` を付けて送り直す。
- 「詳細」: 経路の `explore` の下に、計画の移り変わり・子の調査（入れ子）・退避した結果。
- 文言は `ja/chat.ts`（会話の部品は辞書を使う）。新しい部品の形は `/dev/ui` の見本に足す。

## 評価

- `harukaze_explore`: R1 の場面ごとに題を作る。題の書式に `rubric: [{fact, weight}]`・`expected_sources: [文書名 | system:<name>]`・`scenario` を足す。
  資料は harukaze_mix・plant の資料と模擬の社内システム（`make up-mock`）をそのまま使う。足りない場面（影響の洗い出し・調査の報告）は資料を 2〜3 点足す。
- 採点: rubric の各項目を評価者モデルで「書かれている / 書かれていない / 誤り」に判定し、重みつきで網羅を出す（`eval/rubric.py`。評価者は `--judge` と同じ）。
  要約に `rubric_coverage`（重みつきの網羅の平均）と `rubric_wrong_rate`（誤りを書いた題の率）。答えが無い題は網羅 0。
  抜き取り: `arag.eval rubric-sample --suite <題集> <報告.json>` が 5 題を `<報告>.review.yaml` に書き、人が `human` を埋めて
  `arag.eval rubric-agree <yaml>` で一致率を出す。報告の名前は `answer__<model>__deep`（`--mode deep`）。
- `arag.eval answer` に `--mode deep`・`--repeat N`・`--budget-gate <基準の json> --max-token-increase 0.10 --max-p95-increase 0.15` を足す。
  N 回のときは各回を `answer__<model>__r<k>.{json,md}`、平均と最小〜最大を `answer__<model>.{json,md}` に書く（基準にはどちらの json も使える）。
- 引用精度: 引用したシステムの出典は `system:<サーバ>` と数え（出典の ID は `system_source_id(サーバ)`）、題の `expect_tools` のシステムなら当たりにする。
  期待の出典に `system:<name>` を直接書いてもよい。数え直した値（2026-12-03）: hs-037-after 0.209 → 0.652・hp-037-after 0.357 → 0.752。
  残りの差は、題が期待していない文書（在庫の題で部品台帳を添えるなど）を引用したもので、題の注記の問題として 039 では扱わない。
- 保留の題: `eval/suites/<題集>/holdout.yaml`（harukaze_mix 23・plant 12・systems 10 題。`arag.eval holdout` が tags の組ごとに並べて 3 つに 1 つを選ぶ）。
  題は動かさない（plant の題は sim が書き出すので動かせず、過去の 69 題の報告とも比べられなくなるため）。`answer --split dev|holdout|all`。
- 既存の報告の数え直し: `arag.eval rescore --suite <題集> <報告.json>…`（文書の一覧に無い出典名をシステムの出典とみなす）。

## 記録（AGENTS.md「後端の動きはすべて記録に出す」）

新しい `input.kind`: `budget_status`・`budget_final`・`deep_continue`・`note_saved`・`run_resumed`・`deep_queued`。
新しいツール: `update_plan`・`read_note`・`delegate`・`compare_documents`・`grep_sections`。
それぞれ `system-fields.tsx`・`step-input.tsx`・`step-output.tsx`・`ja/chat.ts` に読みやすい表示を足す。

## 依存

新しい依存は無い（`difflib`・`re` は標準）。
