# 044 回答に原図を添える — 設計

## データ

- `chunks.asset`（`String(64)`、NULL 可）。移行 `0012_chunk_asset`。図チャンクだけが持つ。
- `ChunkDraft.asset: str | None`。`describe_figures` が `FigureCandidate.asset` を入れ、`pipeline` が行に写す。
- R2: `ingest/figures.py` の `fill_figure_boxes` を `fill_figure_refs` に広げ、位置と原図の名前を同じ規則で補う（`cli reparse-report` が呼ぶ）。
  頁の図から名前を引くために、`figure_candidates` と同じく `pictures[].image.uri`（`assets/fig-n.*`）を使う。

## 出典

- `agent/events.py` の `SourceSection` に `figures: list[FigureRef]`（`name`・`caption`、既定は空）。
- `agent/figures.py`（新規）:
  - `load_figures(session, section_ids)`: 1 回の SQL で `block_type='figure' AND asset IS NOT NULL` の図チャンクを節ごとに `ordinal` 順で引く。
  - `attach_figures(fin, figures_by_section)`（純粋）: 確定した引用（`FinalCitations.items`）の文書の箇所の `section_id`（read_section の箇所は
    自身、チャンクの箇所はそのチャンクの節）で引き、番号の小さい箇所から入れる。同じ文書の同じ原図は 1 度だけ。全体で 12 枚まで。
  - キャプションは図チャンクの本文が 2 行以上のときの 1 行目（`図: …` の後ろ）。1 行だけなら空（説明を題にしない）。
- runner の `_final_sources` を非同期にし、確定のとき（完了・取消・失敗の両方の経路）に `attach_figures` を通す。生成中の出典の event には付けない
  （`group_sources` は `figures: []` を入れておき、型の契約をそろえる）。読み込みに失敗したら記録だけして回答は出す。
- 箇所の `section_id` は `FinalCitations.items` の `Cited.section_id` から引く（画面の型には出さない）。

## 画面

- `web/src/lib/chat/figures.ts`（新規）: `answerFigures(citationMap, sources)` が引用番号の順に原図を並べる（同じ箇所・同じ原図は 1 度）。
- `web/src/components/chat/answer-figures.tsx`（新規）: 回答の下に図の列。`/api/v1/documents/{source_id}/assets/{name}` を `<img loading="lazy">` で。
  押すと既存のダイアログ（`ui/dialog`）で拡大。読み込み失敗は題と文言（`t.sources.imageLoadFailed` の言い回しに合わせた辞書の文言）。
- 右パネルの箇所（`right-panel.tsx`）: 本文の後に同じ部品の小さい版。図の説明の箇所（`block_type === "figure"`）に印。
- 型は `make gen` で OpenAPI から。
