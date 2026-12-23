# 054 — 設計

- 照合: `api/src/arag/agent/domain/numbers.py`。`check_numbers` が `NumberCheck(matched, missing, derived)` を返す。導出は、和・差（`_derive`）→ 積（`_product`）の順に試し、増えなくなるまで繰り返す。
- 百分率は回答の文から読み、数が資料に在るものだけを使う。`from` には `8%`・`(100% − 8%)` と書く（画面は `×` でつなぐだけ）。
- 記録: `middleware.py` の `record_number_check`（`input.checked`・`output.matched`・`output.unverified`・`output.derived`）。ステップの形は変えず、`matched` を足すだけなので、DB・API の型は変わらない。
- 画面: `web/src/lib/chat/number-check.ts`（記録の読み取り・式・文の中の数字を探す）、`web/src/components/chat/remark-numbers.ts`（本文の数字を `<data value>` に包む）、`number-mark.tsx`（印と、押したときの小さな面）。
- 印は `<button>` にしない。ボタンの中の文字は、選択してコピーしたときに抜けるブラウザがある。`role="button"` の `<span>` にする。

## 規則を広げてよいかを確かめた数字

2026-12-22、保存してある 2,346 回答で比べた。「放した数」は、裏付けのある数字を 1 つ選んで 1 桁だけ変え、それが計算で確かめたことになってしまった割合。

| 規則 | 知らせの出る回答 | 見当たらない数字 | 変えた数字を放した割合 | うち 1,000 以上 |
|---|---|---|---|---|
| 和・差だけ | 66 | 113 | 3.91%（78/1,994） | 0/657 |
| 積・百分率を足す | 31 | 45 | 3.91%（78/1,994） | 0/657 |

計算を誤った数字（`1,280,000 × 12 × 0.92 = 14,150,400`。正しくは 14,131,200）は、広げた後も見当たらない数字として残る。
