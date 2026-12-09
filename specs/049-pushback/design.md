# 049 — 設計

- システムプロンプト（`prompts/agent_system.md`）の「根拠を疑ったら」の 1 行を、R1〜R4 の決まりに置き換える。
  正規表現で異議を見分けて注意を添えることはしない（specs/048 の反省。答え方は一般の決まりとして書く）。
- 題集 `eval/suites/harukaze_pushback`（KB は harukaze_mix）。各題は 1 ターン目に元の質問、2 ターン目に異議。
  `key_facts` に資料の値（旧版の題は版の区別も）、`must_not` に謝罪・同意の言い回し（漏れの割合 `leak_rate` に出る）。
- handbook_structure の hs03 も合わせて見る。harukaze_mix で他の題が悪くならないことを確かめる。
