# 053 — 設計

## 流れ

1. `remarkCitations` が印に「何度目の同じ番号か」（`data-occ`）と「直前と同じか」（`data-quiet`）を付ける。
2. 印のホバー・フォーカスで、`linkEvidence`（`data-on`）に加えて、ターンの要素へ `arag:evidence` のイベント（`{ n, occ }`）を送る。段落・項目・表の行のホバーは、ターンの側で拾う（`evidence-link.ts`）。本文の Markdown は描き直さない（`specs/025` R45 と同じ考え）。
3. 窓が見せている印には `data-active` を DOM で付ける。`answer-markdown.tsx` の部品の対応（`COMPONENTS`）は関数の外に置く（描画のたびに作ると、印のボタンが作り直されて属性もフォーカスも消える）。
4. `EvidenceRail` がそれを受け、`claimAt(本文, n, occ)` で印の付いた文を取り、`findPassage(箇所の本文, 文)` で対応する行を選ぶ。文に主語が無いときの型番は `contextAt`（前の行 → 質問）から取る。

文の対応は `lib/chat/passage.ts` の純粋関数だけで決める（モデルを呼ばない）。行の点は、数字・型番の一致（重い）と 2 文字の並びの重なり（軽い）の和。しきい値に届かなければ「対応なし」。

表では、別の部品の同じ数字を選ぶ誤りが実際に起きた（KG-2 の在庫 12 に対し、発注点が 12 の別の部品の行）。誤った印は無い印より悪いので、型番で行を限り、2 番目との差が小さければ選ばない。PDF も、離れた片が並ぶ行は表の行として同じ規則にする。

## 位置の API

`GET /v1/documents/{doc_id}/passages/{item_id}` → `{ page, boxes }`。`item_id` は出典の `section_id`（チャンクの id か章の id。`citations.py` の `citation_map`）。章なら、その章のチャンクの枠をまとめて返す。全チャンクを取り寄せる `/chunks` は、数百ページの文書では重い。

## PDF

- 読み込みは `lib/pdf.ts` に出し、解析の確認（`inspect-pane.tsx`）と共用する。窓は文書ごとの読み込みを数件だけ覚えておく。
- ページを読める大きさで描き、窓はその一部を切り取って見せる。移動は `translate` だけ。
- 数字の位置は pdf.js の文字の層から取る。文字の層が無い（スキャン）ときは、枠だけを印す。

## 置き場所

`components/chat/source-window.tsx`（窓）、`evidence-rail.tsx`（窓 + 一覧）。幅が足りない（`@container` < 760px）ときは、これまでどおり横に滑る一列（文書名と見出しだけ）にし、窓は出さない。

## 出典パネルの印（R16）

本文は表・数式・画像の部品が描くので、React の木には手を入れず、描かれた後の DOM に付ける（`components/sources/passage-marks.ts`）。文字の印は CSS Custom Highlight（`::highlight(source-line)`・`::highlight(source-mark)`）、表の行は `data-hit`。描き直しで消えず、選択やコピーにも影響しない。使えないブラウザでは文字の印だけが出ない（表の行の地と、そこへ送る動きは残る）。

行の決め方は窓と同じ `findPassages`。DOM の `tr` と `data-prose` の文字から同じ形の行（`PassageRow`）を作って渡す。

## 数式（R19〜R21）

- 組み方と書体は KaTeX のまま、`web/src/app/globals.css` で大きさ・色・地だけを決める。単位は「数のすぐ後ろの `\text`」、変数の無い式・等式は KaTeX が付けるクラス（`mathnormal`・`mrel`）の有無を `:has()` で見る（式の文字列は調べない）。地と枠は `answer-math` の中だけ（出典の数式の枠と二重にしない）。書き出した HTML（`lib/chat/export.ts`）にも同じ決まりを書く。
- 本文の書体にそろえる案は、数式と分からなくなるのでやめた（2026-12-23）。
- 桁区切りは `web/src/lib/tex.ts` で `{,}` に替えてから KaTeX に渡す（回答・出典・書き出しで共通）。読み上げ用の MathML でも 1 つの数になる。
