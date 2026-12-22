# 050 — タスク

- [x] T1 対応表を OpenCC から作る（`api/scripts/gen_ja_glyphs.py` → `api/src/arag/ingest/ja_glyphs_table.py`）。表の性質を試す — R2
- [x] T2 `fix_ocr_glyphs`（OCR の文の見分け・日本語の見分け・文だけを替える）と試し（`tests/test_ja_glyphs.py`）— R1・R3〜R5
- [x] T3 解析器で掛け、`meta["ocr_glyphs"]` に残す（`tests/test_parser.py`）— R6・R7
- [x] T4 解析の記録の警告 `ocr_glyph_fixed`・worker のログ・画面の札（`web/src/lib/library/inspect.ts`）— R6
- [x] T5 合成の走査セットと比べの道具（`eval/ocr/`）、結果を design §7 に — E1・E2
- [x] T6 点検票で「測定値」が出ることを確かめる — E3
- [x] T7 デモの KB の点検票を、新しい再解析の札で入れ直し、前の版（b6e955a1-…）をごみ箱へ（この変更が動いている api・worker で行う）
  - 2026-12-10: 札 ocrja20261210b で入れ直し（文書 b9d1fb4c-…）。表のセルは「測定値」「吐出圧力」。前の 2 版はごみ箱
- [x] T8 GPU 機の向きでも点検票を解析し、同じ記録になることを確かめる — R7
  - T7 の入れ直しは推論の向き先が GPU 機（make infer で確かめた）のときに行い、Mac の一時の docling で試したときと同じく「值→値」を直した
