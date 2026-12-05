# 043 基準日と、確かめられなかった数字の見せ方 — タスク

- [x] T1 api: `RunRequest.as_of`（dev 認証のときだけ。ほかは 403）、`runs.request.as_of` — R1・R2
- [x] T2 runner: `RunContext.as_of` をプロンプトの「今日」と身元の claim に使い、`kind="as_of"` を記録する — R3〜R5
- [x] T3 模擬の社内システム: 身元の `as_of` を要求の「今日」にする — R4
- [x] T4 評価: `golden.yaml` の `today` を基準日として渡す。harukaze_systems・harukaze_explore に書く — R6
- [x] T5 画面: 記録の `as_of` の表示、確かめられなかった数字の件数と前後の文 — R5・R7〜R9
- [x] T6 3100 と評価の api で確かめる（2026-12-06。harukaze_systems の 5 題を基準日つきで流し、ERP の取得の時刻も回答の日付も 2026-11-18 になった。模擬は MOCK_TODAY なし。3100 の深く調べるの回答で「資料で確かめられなかった数字（1 件）」と前後の文が出る）
