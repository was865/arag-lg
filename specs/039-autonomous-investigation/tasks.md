# 039 — タスク

状態: 着手（2026-12-03）。評価の土台（E）を先に入れ、導く流れの基準を取ってから C を作る。各項目は先に失敗するテストを書く。

## E. 評価の土台（先に入れる）

- [x] T1 `--repeat`・平均と幅・`--budget-gate` — R19・R20
- [x] T2 期待の出典に `system:<name>`・引用精度の数え方の修正・既存の報告を数え直す — R21
- [x] T3 保留の題を選ぶ（`eval/suites/<題集>/holdout.yaml`・`arag.eval holdout`・`--split`） — R22
- [x] T4 今の導く流れの基準を取る（harukaze_mix・plant・systems・保留、各 3 回）— mix・systems は済み（`report.md`）。plant は Odoo の準備が要るので後で

## C. 自律の調査

- [x] T5 要求の `mode`・`understand` の種類 `explore`・`suggest_deep`・`flow.py` の `explore` のサブグラフと辺・`prompts/explore`・`make graph` — R2・R3・R5
  - テスト: `mode=deep` は `primer_search`・`guard`・`review` を通らず `finalize` を通る・`mode` 無しの経路は今のスナップショットと同じ
- [x] T6 `BudgetMiddleware`（残りの通知・使い切りの書き上げ・`no_answer_reason="budget"`・記録） — R6
- [x] T7 `update_plan`・状態の `plan`・聞き返しの答えで深く調べるを続ける（R11 の一部） — R7
- [x] T8 結果の退避と `read_note`・数字の照合が退避した本文を使う — R8
- [x] T9 `delegate`（子の予算・`domain/citations.renumber`・入れ子の記録・同時 3 つ） — R9
  - テスト: 子の `[1][2]` が親の番号に正しく替わる・子のステップが親の下に入る・子の出典の数字が照合で見つかる
- [x] T10 `compare_documents`・`grep_sections`・`list_documents` の絞り込み — R10
- [x] T11 聞き返しの後の続き（計画・退避・出典の引き継ぎ） — R11
- [x] T12 runner: deep の同時の枠・順番のイベント・再開・上限時間・月の上限の見込み — R12〜R15
- [x] T13 記録の表示（`system-fields.tsx` ほか）— R16
- [x] T14 画面: 入力欄の切り替え・勧めのボタン・実行中の計画と予算と順番・「詳細」の表示・`/dev/ui` の見本・`make up-prod` で見る — R2〜R4 — up-prod と 3100 で確かめた（経路が導く流れの形で出ていたのを直した）

## D. 新しい場面の評価

- [x] T15 `harukaze_explore`（場面ごとに 4〜5 題、rubric と期待の出典。足りない資料を足す） — R1・R17
  - [x] 版の比較 5 題・文書とシステムの突き合わせ 5 題（Q3 の 2 場面。値は元の文書と seed.py で確かめた。保留 3 題）
  - [x] 横断のまとめ・網羅の列挙・影響の洗い出し・調査の報告 各 4 題（今の資料と模擬の社内システムで足りたので資料は足していない。保留は場面ごとに 1 題）
  - [x] 16 題の導く / 深く調べる 各 3 回と Claude の判定（`report.md`・`judged/t15-new-claude.yaml`）
- [x] T16 rubric の採点（評価者モデル・重み・人の抜き取りの一致率） — R18
  - [x] 仕組み（`eval/rubric.py`・`answer --mode deep`・`rubric-sample`・`rubric-agree`）
  - [x] 人の抜き取りの一致率（T17 の実行で出す）— 利用者の判断で Claude の判定に任せ、行わなかった（`report.md`）。抜き取りの題は `judged/t17-039-human.yaml` に残す
- [x] T17 比べる表（導く / 深く調べる × モデル × explore / 保留、各 3 回）と、導く流れが T4 の基準から変わらないことを `report.md` に残す — R23
- [x] T19 T15 の実行で見つけた深く調べるの空回りを直す: `table_query` が文書名・文書 ID も受ける・同じ呼び出しが 3 回続いたら回答を求める・ツールを外した後の空の応答は依頼を足してやり直す・`list_documents` が名前で 0 件のときは本文を探す道具を案内する（繰り返しの止めだけでは、名前に無い語を繰り返して資料 0 件のまま止まった）
  - テスト: `test_table_query_takes_a_document_name_or_id`・`test_repeating_the_same_call_ends_the_investigation_with_an_answer`・`test_empty_final_answer_is_retried_with_a_request_to_write`
- [x] T18 `make lint test`・3100 で R1 の場面を 1 つずつ実際に質問して確かめ、ぎこちない点を報告する
- [x] T20 計画の進み方を見せる（R24・R25）: 計画を直さないまま調べ続けたら更新を求める（`plan_stale`）・済まないまま回答したら記録する（`plan_unfinished`）・プロンプトで項目ごとに直すよう頼む・画面の計画を印と「済み n/m」にし、終わった後も畳んで残す
  - テスト: `test_stale_plan_is_nudged_and_recorded`・`test_answer_with_unfinished_plan_is_recorded`・`deep.test.ts`・`deep.test.tsx`
  - 3100 で確かめた: 報告の題は計画の更新 1 回 → 4 回（済み 2/4、最後の 2 項目は済まないまま回答し、そのことを記録した）
- [x] T21 計画を閉じる（R26）: 済まないまま回答したら、補助モデルにツールの記録と突き合わせて済んだ項目だけを済みにする（`plan_close`）・「回答を書く」を計画に入れない
  - テスト: `test_unfinished_plan_is_closed_by_asking_the_utility_model`・`test_closing_the_plan_ignores_unknown_ids_and_bad_json`・`deep.test.ts`
  - 3100 で確かめた: 報告の題は済み 3/4（更新を求めたあとモデルが直した。残りの 1 項目は検索語が違い、閉じる確認でも済みにならなかった）
- [x] T22 調べ残しを調べてから回答する（R27）: 閉じた後も調べ残しがあれば、回答を採らずに残りを調べるよう求める（ターンに 1 度、予算とツールを外した後は求めない）
  - テスト: `test_unfinished_plan_is_investigated_before_answering`・`test_investigating_the_rest_happens_only_once`
- [x] T23 上限と費用の予算を分ける（R28）: ローカルのモデルはトークンの予算と月の上限を外し、時間と回数の上限だけにする・画面は経過と最大の時間を出す
  - テスト: `test_budget_without_tokens_is_bounded_by_time_and_calls`・`test_model_is_metered_unless_tagged_local`・
    `test_local_model_tokens_do_not_count_toward_the_monthly_limit`・`test_monthly_token_limit`・`test_deep_asks_before_starting_with_less_quota_than_the_budget`・`deep.test.ts`・`deep.test.tsx`
  - 3100 で確かめた: Gemma 4 12B（local）の深く調べるは「経過 0:14（最大 10 分）」、開始の記録の上限は秒と回数だけ
- [x] T24 やめた理由を添える（R29）・補助モデルの確認を回答として流さない
  - テスト: `test_dropped_plan_item_keeps_its_reason`・`test_utility_checks_inside_the_model_step_are_not_streamed_as_the_answer`・`deep.test.ts`・`deep.test.tsx`
  - 3100 で確かめた: 作業指示が権限で見られない質問で「— 権限がないため閲覧不可」と出る。実行中の回答の欄に JSON は出ない
- [x] T25 確認できなかったものを出す（R30）・調べていないことを「見つからなかった」と書かせない・社内システムの見出しから時点を外す
  - きっかけ（2026-12-04）: 「作業指示や課題を確認する」の 1 項目で、作業指示は権限で拒まれ課題だけ取れたのに「済み」と出た。
    手順書の変更履歴は調べていないのに、回答は「特定に至りませんでした」と書いた。出典の見出しの「現在の値（14:52 取得）」が取り直した時刻と食い違った
  - テスト: `deep.test.ts`・`deep.test.tsx`・`turn.test.ts`・`test_forbidden_is_not_filled_in`・`test_continue_note_forbids_saying_not_found_for_what_was_not_searched`・`test_agent_mcp`（見出し）
- [x] T26 深く調べるで資料を調べずに書いた回答を差し戻す（R31）
  - きっかけ（2026-12-10）: 3100 で通常の回答のあと「深く調べる」の勧めを押すと、Qwen4 35B A3B が 4 回とも 1 度もツールを呼ばず、
    前の回答を写して 4 秒で終えた（引用は外れ、数字はすべて「確かめられなかった」）。最初から深く調べるにしたときは調べた
  - 差し戻しの文だけでは、3 回中 1 回はまた前の回答を写した。差し戻した後の呼び出しには前のターンを渡さない
  - テスト: `test_deep_answer_without_reading_is_sent_back_once`・`test_deep_answer_without_reading_is_kept_when_written_again`・
    `test_deep_resend_after_unread_answer_leaves_out_the_earlier_answers`
- [x] T27 勧めから深く調べ直すとき、元のターンをモデルに渡さない（R32）
  - T26 の差し戻しは後から気付く手当てで、写す元を最初から渡さないのが筋。勧めの要求に `redo_of`（元のメッセージ）を足し、
    runner は質問のメッセージ ID をターンのメッセージ ID にして、explore が元のターンを外す（checkpoint の履歴は変えない）
  - テスト: `test_deep_redo_leaves_out_the_turn_it_redoes`・`test_deep_redo_of_is_kept_in_the_request_and_checked`
